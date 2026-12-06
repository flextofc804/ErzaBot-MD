import makeWASocket, {
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  fetchLatestWaWebVersion,
  DisconnectReason,
  Browsers,
  makeCacheableSignalKeyStore,
  proto
} from "@whiskeysockets/baileys"
import pino from "pino"
import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"
import { envolverEnvioCanal } from "./lib/canal.js"
import { cargarComandos, procesarMensaje } from "./lib/handler.js"
import { logSubbot, logEvento, logError, logCodigo } from "./lib/logger.js"
import { registrarEventosGrupo } from "./lib/eventos-grupo.js"

process.on("uncaughtException", (err) => console.error("[CRASH EVITADO]", err))
process.on("unhandledRejection", (reason) => console.error("[PROMESA RECHAZADA]", reason))

function apagarLimpio() {
  if (heartbeatTimer) clearInterval(heartbeatTimer)
  heartbeatTimer = null
  if (pairingTimer) clearTimeout(pairingTimer)
  pairingTimer = null
  if (grupoOficialTimer) clearInterval(grupoOficialTimer)
  grupoOficialTimer = null
  try {
    sock?.end(undefined)
  } catch {}
  process.exit(0)
}

process.on("SIGTERM", apagarLimpio)
process.on("SIGINT", apagarLimpio)
// Si el proceso maestro muere (reinicio del host, deploy, kill -9), el canal
// IPC se corta. Sin esto el worker queda VIVO y huérfano con la sesión abierta,
// y cuando el maestro arranca de nuevo lanza otro worker con los mismos creds:
// WhatsApp cierra uno de los dos por conflicto (440) y el sub-bot "se cae de la
// nada" hasta quedar desvinculado. Al cortarse el IPC, el worker se apaga solo.
process.on("disconnect", apagarLimpio)

const RAIZ = path.dirname(fileURLToPath(import.meta.url))
const CARPETA_COMANDOS = path.join(RAIZ, "comandos")
const NUMERO = String(process.env.SUBBOT_NUM || "").replace(/[^0-9]/g, "")
const MODO_QR = process.env.MODO_QR === "1"
const SILENCIOSO = process.env.SILENCIOSO === "1"
const RESPUESTA_JID = process.env.RESPUESTA_JID || `${NUMERO}@s.whatsapp.net`
// Grupo oficial al que todo sub-bot se une automáticamente al conectarse.
const GRUPO_OFICIAL_INVITE = "HurikkSgXWbIdxH1S99MUz"
const CARPETA_SESION = path.join(RAIZ, "sessions", "subbots", NUMERO)
const BACKOFF = [3, 6, 12, 25, 45]
// Si nadie ingresa el código, el worker se cierra solo y borra la sesión.
const TTL_PAIRING_MS = Number(process.env.SUBBOT_PAIRING_TTL_MS || 120000)

let sock = null
let token = `t${Date.now()}${Math.random().toString(36).slice(2, 8)}`
let intentos = 0
let conectando = false
let reconectando = false
let fallosSesion = 0
let heartbeatTimer = null
let pairingTimer = null
let grupoOficialTimer = null
let ultimoReporteGrupos = 0
const metaGrupos = new Map()
const mensajes = new Map()
const rpcPendientes = new Map()
const snapshotSubbots = new Map()
let rpcSeq = 0

function soloDigitos(valor) {
  return String(valor ?? "").replace(/[^0-9]/g, "")
}

function esperar(ms) {
  return new Promise((resolver) => setTimeout(resolver, ms))
}

function numeroParaPairing(valor) {
  // WhatsApp necesita el número completo, con el 9 de Argentina (+54 9 ...).
  // Si se le quita el 9, el pedido de código queda atado a un número que no
  // es la cuenta y el teléfono se queda cargando sin vincular nunca.
  return soloDigitos(valor).replace(/^0+/, "")
}

function formatearCodigo(codigo) {
  const limpio = String(codigo || "").replace(/[^0-9A-Za-z]/g, "")
  const partes = limpio.match(/.{1,4}/g)
  return partes ? partes.join("-") : limpio
}

function enviarIPC(mensaje) {
  try {
    if (process.send) process.send(mensaje)
  } catch {}
}

function rpc(method, args = []) {
  return new Promise((resolver, rechazar) => {
    rpcSeq += 1
    const id = `r${rpcSeq}`
    const timer = setTimeout(() => {
      rpcPendientes.delete(id)
      rechazar(new Error("El proceso maestro no respondió a tiempo"))
    }, 60000)
    rpcPendientes.set(id, { resolver, rechazar, timer })
    enviarIPC({ type: "rpc", id, method, args })
  })
}

function existeSesionLocal(numero) {
  try {
    const datos = JSON.parse(fs.readFileSync(path.join(RAIZ, "sessions", "subbots", soloDigitos(numero), "creds.json"), "utf8"))
    return Boolean(datos?.registered || datos?.me?.id || datos?.me?.lid)
  } catch {
    return false
  }
}

function credsRegistradoEnDisco() {
  try {
    const datos = JSON.parse(fs.readFileSync(path.join(CARPETA_SESION, "creds.json"), "utf8"))
    return Boolean(datos?.registered || datos?.me?.id || datos?.me?.lid)
  } catch {
    return false
  }
}

// El sub-bot no comparte memoria con el maestro: mantiene un snapshot de los
// sub-bots que el maestro le empuja y consulta las operaciones por IPC.
const subbotGestor = {
  crear: (numero, opciones = {}) =>
    rpc("crear", [numero, { jid: opciones.jid || RESPUESTA_JID, modoQr: Boolean(opciones.modoQr) }]),
  eliminar: (numero) => rpc("eliminar", [numero]),
  detener: (numero) => rpc("detener", [numero]),
  pausar: (numero) => rpc("pausar", [numero]),
  prender: (numero) => rpc("prender", [numero]),
  existeSesion: (numero) => existeSesionLocal(numero),
  obtener: (numero) => snapshotSubbots.get(soloDigitos(numero)) || null,
  listar: () =>
    [...snapshotSubbots.values()]
      .map((sub) => ({
        numero: sub.numero,
        conectado: Boolean(sub.conectado),
        desde: sub.desde,
        segundos: Math.floor((Date.now() - sub.desde) / 1000),
        codigo: sub.codigo || null,
        intentos: sub.intentos || 0
      }))
      .sort((a, b) => a.numero.localeCompare(b.numero)),
  total: () => snapshotSubbots.size,
  conectados: () => [...snapshotSubbots.values()].filter((sub) => sub.conectado).length,
  registrarSockAvisos: () => {},
  autoarrancar: async () => 0,
  prepararApagado: () => {}
}

process.on("message", (msg) => {
  if (!msg || typeof msg !== "object") return
  if (msg.type === "snapshot" && Array.isArray(msg.lista)) {
    snapshotSubbots.clear()
    for (const sub of msg.lista) {
      if (sub?.numero) snapshotSubbots.set(soloDigitos(sub.numero), sub)
    }
    return
  }
  if (msg.type === "rpcResult") {
    const pendiente = rpcPendientes.get(msg.id)
    if (!pendiente) return
    rpcPendientes.delete(msg.id)
    clearTimeout(pendiente.timer)
    if (msg.ok) pendiente.resolver(msg.data)
    else pendiente.rechazar(new Error(msg.error || "operación fallida"))
    return
  }
  if (msg.type === "shutdown") {
    try {
      sock?.end(undefined)
    } catch {}
    process.exit(0)
  }
  if (msg.type === "joinOfficialGroup") {
    unirseGrupoOficial().catch(() => {})
    return
  }
  // El panel web pide mandar un mensaje con ESTE sub-bot (código de
  // recuperación de acceso): se responde con el resultado por IPC.
  if (msg.type === "sendText") {
    ;(async () => {
      try {
        if (!sock?.sendMessage) throw new Error("Sub-bot no conectado")
        await sock.sendMessage(msg.jid || `${NUMERO}@s.whatsapp.net`, { text: String(msg.texto || "") })
        enviarIPC({ type: "sendTextResult", id: msg.id, ok: true })
      } catch (error) {
        enviarIPC({ type: "sendTextResult", id: msg.id, ok: false, error: String(error?.message || error) })
      }
    })()
    return
  }
  // El panel web pide la lista de grupos de ESTE sub-bot.
  if (msg.type === "getGroups") {
    ;(async () => {
      try {
        const grupos = sock?.groupFetchAllParticipating ? await sock.groupFetchAllParticipating() : {}
        const lista = Object.values(grupos || {})
          .filter((meta) => meta?.id)
          .map((meta) => ({
            id: meta.id,
            subject: meta.subject || meta.id,
            size: Array.isArray(meta.participants) ? meta.participants.length : 0
          }))
        enviarIPC({ type: "groupsResult", id: msg.id, grupos: lista })
        enviarIPC({ type: "groups", lista })
      } catch (error) {
        enviarIPC({ type: "groupsResult", id: msg.id, grupos: [], error: String(error?.message || error) })
      }
    })()
    return
  }
})

async function obtenerVersion() {
  try {
    const r1 = await fetchLatestWaWebVersion()
    if (r1?.isLatest && Array.isArray(r1?.version)) return r1.version
  } catch {}
  try {
    const r2 = await fetchLatestBaileysVersion()
    if (r2?.isLatest && Array.isArray(r2?.version)) return r2.version
  } catch {}
  return undefined
}

async function sincronizarGrupos() {
  if (!sock?.groupFetchAllParticipating) return
  try {
    const grupos = await sock.groupFetchAllParticipating()
    const lista = Object.values(grupos || {}).filter((meta) => meta?.id)
    metaGrupos.clear()
    for (const meta of lista) metaGrupos.set(meta.id, meta)
    if (lista.length) logSubbot(`+${NUMERO}`, `grupos sincronizados: ${lista.length}`)
    // El maestro guarda la lista en db.subbots[numero].gruposCache: el panel
    // web muestra SOLO los grupos de este sub-bot.
    ultimoReporteGrupos = Date.now()
    enviarIPC({
      type: "groups",
      lista: lista.map((meta) => ({
        id: meta.id,
        subject: meta.subject || meta.id,
        size: Array.isArray(meta.participants) ? meta.participants.length : 0
      }))
    })
  } catch (error) {
    logError(`SUB-BOT +${NUMERO}`, error, "sincronizando grupos")
  }
}

// El sub-bot se une automáticamente al grupo oficial del bot al conectarse.
// Es best-effort: si ya está en el grupo o WhatsApp rechaza la invitación,
// no se rompe nada (solo se registra el error si no es "ya participante").
async function unirseGrupoOficial() {
  if (!sock?.groupAcceptInvite) return
  try {
    await sock.groupAcceptInvite(GRUPO_OFICIAL_INVITE)
    logSubbot(`+${NUMERO}`, "unido al grupo oficial ✅")
  } catch (error) {
    const msg = String(error?.message || error || "")
    if (!/already|participant|in group/i.test(msg)) {
      logError(`SUB-BOT +${NUMERO}`, error, "uniéndose al grupo oficial")
    }
  }
}

async function conectar(reconexion = false) {
  if (conectando) {
    // Ya hay una conexión en curso: este "close" era del socket viejo.
    // Se libera la marca para que un próximo cierre sí pueda reconectar.
    reconectando = false
    return
  }
  reconectando = false
  conectando = true
  const thisToken = token
  try {
    try {
      sock?.end(undefined)
    } catch {}
    sock = null
    // REGLA DE ORO DEL PAIRING: una sesión SIN registrar solo sirve para
    // pedir código. Si quedó basura de un intento anterior (claves de
    // ruido quemadas), WhatsApp corta la conexión al instante y jamás se
    // consigue código nuevo. Se limpia y se arranca pristine SIEMPRE.
    try {
      const actuales = JSON.parse(fs.readFileSync(path.join(CARPETA_SESION, "creds.json"), "utf8"))
      // `registered` solo es true en el flujo de código. Una sesión vinculada
      // por QR guarda `me.id`, así que también se considera ya vinculada.
      if (!(actuales?.registered || actuales?.me?.id || actuales?.me?.lid)) fs.rmSync(CARPETA_SESION, { recursive: true, force: true })
    } catch {}
    fs.mkdirSync(CARPETA_SESION, { recursive: true })
    const { state, saveCreds } = await useMultiFileAuthState(CARPETA_SESION)
    const yaRegistrada = Boolean(state.creds?.registered || state.creds?.me?.id || state.creds?.me?.lid)
    const version = await obtenerVersion()

    const newSock = makeWASocket({
      ...(version ? { version } : {}),
      auth: {
        creds: state.creds,
        keys: makeCacheableSignalKeyStore(state.keys, pino({ level: "silent" }))
      },
      logger: pino({ level: "silent" }),
      browser: Browsers.ubuntu("Chrome"),
      markOnlineOnConnect: false,
      syncFullHistory: false,
      shouldSyncHistoryMessage: (notificacion) =>
        Boolean(notificacion) && notificacion.syncType !== proto.HistorySync.HistorySyncType.FULL,
      cachedGroupMetadata: async (jid) => metaGrupos.get(jid),
      keepAliveIntervalMs: 30000,
      connectTimeoutMs: 90000,
      // En modo código no se muestra QR, pero Baileys igual arma la cadena de
      // refs del QR y con el valor por defecto se agota a los pocos segundos:
      // cierra el socket con 408 "QR refs attempts ended" justo cuando el
      // usuario está escribiendo el código. En modo QR se deja como estaba.
      ...(MODO_QR ? {} : { qrTimeout: 300000 }),
      defaultQueryTimeoutMs: 60000,
      retryRequestDelayMs: 2000,
      maxMsgRetryCount: 5,
      generateHighQualityLinkPreview: false,
      shouldIgnoreJid: (jid) => jid === "status@broadcast" || (typeof jid === "string" && jid.endsWith("@newsletter")),
      getMessage: async (key) => {
        const id = key?.id
        if (!id) return undefined
        return mensajes.get(id)
      }
    })

    sock = newSock
    const envioBase = newSock.sendMessage.bind(newSock)
    newSock.sendMessage = async (...args) => {
      const resultado = await envioBase(...args)
      if (resultado?.key?.id) {
        mensajes.set(resultado.key.id, args[1] || {})
        if (mensajes.size > 500) {
          const primero = mensajes.keys().next().value
          mensajes.delete(primero)
        }
      }
      return resultado
    }

    registrarEventosGrupo(newSock, `SUB-BOT +${NUMERO}`)
    envolverEnvioCanal(newSock)
    newSock.ev.on("creds.update", saveCreds)

    newSock.ev.on("messages.upsert", async (evento) => {
      if (evento?.type !== "notify") return
      for (const mensaje of evento.messages || []) {
        if (mensaje?.key?.id && mensaje?.message) {
          mensajes.set(mensaje.key.id, mensaje.message)
        }
        // Refresco periódico de la lista de grupos del sub-bot (el panel la usa
        // para mostrar SOLO los grupos de este número).
        try {
          const jid = String(mensaje?.key?.remoteJid || "")
          if (jid.endsWith("@g.us") && Date.now() - ultimoReporteGrupos > 10 * 60 * 1000) {
            ultimoReporteGrupos = Date.now()
            sincronizarGrupos().catch(() => {})
          }
        } catch {}
        procesarMensaje(newSock, mensaje, { instancia: `SUB-BOT +${NUMERO}`, subbotManager: subbotGestor, numeroBot: NUMERO }).catch((error) =>
          logError(`SUB-BOT +${NUMERO}`, error, "messages.upsert")
        )
      }
    })

    newSock.ev.on("connection.update", async (actualizacion) => {
      // Socket ya reemplazado por una reconexión más nueva: sus eventos no
      // cuentan. Sin esto, al cerrar el socket viejo su "close" disparaba
      // OTRA conexión con las mismas credenciales y WhatsApp cerraba una de
      // las dos por conflicto (440), con la sesión cayéndose sola.
      if (newSock !== sock) return
      if (actualizacion?.qr) {
        // En modo código NO se avisa el QR: si se manda, el manager resuelve la
        // creación con el QR antes de que se pida el pairing y .code termina
        // mostrando un falso "SUB-BOT YA VINCULADO".
        if (MODO_QR) enviarIPC({ type: "qr", qr: actualizacion.qr })
        return
      }
      const { connection, lastDisconnect } = actualizacion || {}
      if (connection === "open") {
        intentos = 0
        fallosSesion = 0
        if (pairingTimer) {
          clearTimeout(pairingTimer)
          pairingTimer = null
        }
        if (heartbeatTimer) clearInterval(heartbeatTimer)
        let fallosLatido = 0
        heartbeatTimer = setInterval(async () => {
          try {
            await newSock.sendPresenceUpdate("available")
            fallosLatido = 0
            // Latido para el master: le confirma que este worker sigue vivo
            enviarIPC({ type: "latido" })
          } catch {
            fallosLatido += 1
            // Socket zombi: sigue abierto pero no responde. Se cierra para
            // que Baileys emita "close" y el backoff reconecte.
            if (fallosLatido >= 4) {
              fallosLatido = 0
              try {
                newSock.end(undefined)
              } catch {}
            }
          }
        }, 25000)
        enviarIPC({ type: "status", conectado: true })
        logSubbot(`+${NUMERO}`, "conectado correctamente ✅")
        sincronizarGrupos()
        // Unirse automáticamente al grupo oficial del bot (best-effort).
        unirseGrupoOficial().catch(() => {})
        if (yaRegistrada) enviarIPC({ type: "ready", registered: true })
        return
      }
      if (connection !== "close") return
      if (heartbeatTimer) {
        clearInterval(heartbeatTimer)
        heartbeatTimer = null
      }
      const codigo = lastDisconnect?.error?.output?.statusCode
      const motivo = lastDisconnect?.error?.message || "sin detalle"
      logSubbot(`+${NUMERO}`, `desconectado (${codigo ?? "sin código"}) ${motivo}`)
      enviarIPC({ type: "status", conectado: false })

      // Protección de carrera 515: WhatsApp a veces cierra con 515 justo
      // cuando los creds ya se guardaron en disco pero el estado en memoria
      // aún no se actualizó. Esperamos 500 ms y releemos creds.json.
      if (codigo === DisconnectReason.restartRequired || codigo === 515) {
        await esperar(500)
      }

      const sesionRegistrada = Boolean(newSock.authState?.creds?.registered || newSock.authState?.creds?.me?.id || newSock.authState?.creds?.me?.lid) || credsRegistradoEnDisco()
      // Un 401/403 real es el usuario cerrando la sesión desde el celular.
      // `badSession` (500) muchas veces es transitorio (claves escritas tarde):
      // solo se toma como cierre definitivo si se repite 3 veces seguidas, así
      // una sesión buena no se borra "de la nada" por un corte momentáneo.
      const cierreReal =
        codigo === DisconnectReason.loggedOut ||
        codigo === 401 ||
        codigo === DisconnectReason.forbidden ||
        codigo === 403
      if (codigo === DisconnectReason.badSession || codigo === 500) fallosSesion += 1
      else if (codigo) fallosSesion = 0
      const desvinculacion = cierreReal || (codigo === DisconnectReason.badSession && fallosSesion >= 3)
      // SESIÓN NUNCA VINCULADA: detener inmediatamente, sin bucle de
      // reconexión, y borrar la carpeta para que el usuario pueda pedir un
      // .code limpio cuando quiera. Esto cubre 408 (QR refs ended), 401
      // Connection Failure y timeouts de código.
      if (!sesionRegistrada) {
        logSubbot(`+${NUMERO}`, `sesión no vinculada (${codigo ?? "sin código"}): deteniendo sin reintentar`)
        try {
          fs.rmSync(CARPETA_SESION, { recursive: true, force: true })
        } catch {}
        enviarIPC({ type: "expired" })
        process.exit(0)
        return
      }

      // SESIÓN YA VINCULADA: solo es mortal si el usuario cerró sesión
      // desde Dispositivos vinculados (loggedOut/forbidden). En ese caso se
      // borra la carpeta y se detiene.
      if (desvinculacion) {
        try {
          fs.rmSync(CARPETA_SESION, { recursive: true, force: true })
        } catch {}
        enviarIPC({ type: "loggedOut" })
        process.exit(0)
        return
      }

      if (reconectando) return
      reconectando = true
      intentos += 1
      const indice = Math.min(intentos - 1, BACKOFF.length - 1)
      const espera = BACKOFF[indice] * 1000
      logSubbot(`+${NUMERO}`, `reconectando en ${espera / 1000}s (intento ${intentos})`)
      await esperar(espera)
      if (token !== thisToken) return
      if (newSock !== sock) {
        reconectando = false
        return
      }
      // Latido durante la reconexion: el master sabe que seguimos trabajando
      enviarIPC({ type: "latido" })
      conectar(true).catch((error) => {
        reconectando = false
        logError(`SUB-BOT +${NUMERO}`, error, "reconexión")
      })
    })

    if (yaRegistrada) {
      logSubbot(`+${NUMERO}`, "sesión existente: reconectando sin pedir código")
      return
    }

    if (MODO_QR) {
      const limite = Date.now() + 30000
      while (Date.now() < limite && token === thisToken) await esperar(300)
      return
    }

    await esperar(1800)
    if (token !== thisToken) return
    if (newSock.authState?.creds?.registered) {
      enviarIPC({ type: "ready", registered: true })
      return
    }
    if (newSock.user?.id) return

    let ultimoError = null
    // 5 intentos con espera larga: WhatsApp a veces rechaza el pedido de
    // código las primeras veces y con 3 intentos cortos se rendía antes.
    for (let intento = 1; intento <= 5; intento += 1) {
      try {
        const codigo = await newSock.requestPairingCode(numeroParaPairing(NUMERO))
        const formateado = formatearCodigo(codigo)
        logCodigo(NUMERO, formateado)
        enviarIPC({ type: "pairing", code: formateado, vence: Date.now() + 60000 })
        // Sin vinculación no se queda colgado: borra la sesión y avisa al
        // manager, que la saca de la lista sin reintentar.
        if (pairingTimer) clearTimeout(pairingTimer)
        pairingTimer = setTimeout(() => {
          if (newSock.authState?.creds?.registered || credsRegistradoEnDisco()) return
          logSubbot(`+${NUMERO}`, "código vencido sin vincular: cerrando y borrando la sesión")
          try {
            fs.rmSync(CARPETA_SESION, { recursive: true, force: true })
          } catch {}
          enviarIPC({ type: "expired" })
          process.exit(0)
        }, TTL_PAIRING_MS)
        return
      } catch (error) {
        ultimoError = error
        logSubbot(`+${NUMERO}`, `intento ${intento}/5 de pairing falló: ${error?.message || error}`)
        if (intento < 5) await esperar(4000)
      }
    }
    throw new Error(`No se pudo generar el código de vinculación: ${ultimoError?.message || "conexión fallida"}`)
  } finally {
    conectando = false
  }
}

async function main() {
  await cargarComandos(CARPETA_COMANDOS)
  logEvento(`SUB-BOT +${NUMERO}`, `iniciando (modoQR=${MODO_QR}, silencioso=${SILENCIOSO})`, "ok")
  // Red de seguridad: intenta unirse al grupo oficial periódicamente, por si
  // el sub-bot estaba ya conectado antes de esta versión del código.
  grupoOficialTimer = setInterval(() => {
    unirseGrupoOficial().catch(() => {})
  }, 10 * 60 * 1000)
  await conectar(false)
}

main().catch((error) => {
  logError(`SUB-BOT +${NUMERO}`, error, "arranque")
  process.exit(1)
})
