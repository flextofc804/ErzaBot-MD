import makeWASocket, {
  fetchLatestBaileysVersion,
  fetchLatestWaWebVersion,
  DisconnectReason,
  Browsers,
  makeCacheableSignalKeyStore,
  proto
} from "@whiskeysockets/baileys"
import { useMultiFileAuthStateEncrypted as useMultiFileAuthState, leerCredsEnDisco } from "./lib/auth-state-cifrado.js"
import pino from "pino"
import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"
import { envolverEnvioCanal } from "./lib/canal.js"
import { cargarComandos, procesarMensaje, desenvuelto, extraerTexto } from "./lib/handler.js"
import { logSubbot, logEvento, logError, logCodigo, logEnvio, logEntrante } from "./lib/logger.js"
import { registrarEventosGrupo } from "./lib/eventos-grupo.js"

process.on("uncaughtException", (err) => console.error("[CRASH EVITADO]", err))
process.on("unhandledRejection", (reason) => console.error("[PROMESA RECHAZADA]", reason))

let apagandoAhora = false

function apagarLimpio() {
  if (apagandoAhora) return
  apagandoAhora = true
  if (heartbeatTimer) clearInterval(heartbeatTimer)
  heartbeatTimer = null
  if (pairingTimer) clearTimeout(pairingTimer)
  pairingTimer = null
  try {
    sock?.end(undefined)
  } catch {}
  // Se espera antes de salir: Baileys guarda creds.json al cerrar y salir en
  // el acto dejaba el archivo a medio escribir. El maestro leía ese archivo
  // roto, creía que la sesión no estaba vinculada y la borraba.
  setTimeout(() => process.exit(0), 600)
}

process.on("SIGTERM", apagarLimpio)
process.on("SIGINT", apagarLimpio)
process.on("disconnect", apagarLimpio)

const RAIZ = path.dirname(fileURLToPath(import.meta.url))
const CARPETA_COMANDOS = path.join(RAIZ, "comandos")
const NUMERO = String(process.env.SUBBOT_NUM || "").replace(/[^0-9]/g, "")
const MODO_QR = process.env.MODO_QR === "1"
const SILENCIOSO = process.env.SILENCIOSO === "1"
const RESPUESTA_JID = process.env.RESPUESTA_JID || `${NUMERO}@s.whatsapp.net`
const CARPETA_SESION = path.join(RAIZ, "sessions", "subbots", NUMERO)
const ARCHIVO_SALIDA = path.join(CARPETA_SESION, "salida.json")
const BACKOFF = [3, 6, 12, 25, 45]
const TTL_PAIRING_MS = Number(process.env.SUBBOT_PAIRING_TTL_MS || 120000)

let sock = null
let token = `t${Date.now()}${Math.random().toString(36).slice(2, 8)}`
let intentos = 0
let conectando = false
let reconectando = false
let fallosSesion = 0
let heartbeatTimer = null
let pairingTimer = null
// Una vez que la conexión abrió, la sesión ES buena: ni un cierre raro ni un
// creds.json a medio escribir pueden hacer que se borre.
let estuvoConectado = false
const metaGrupos = new Map()
const mensajes = new Map()
// Ids de mensajes que mando este mismo sub-bot: su eco no se vuelve a procesar.
const idsEnviados = new Map()
const PREFIJOS_TEXTO = "# $ % & / . ! ? ;"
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

// Latido constante hacia el maestro: cualquier worker vivo (conectado o
// reconectando) avisa que sigue ahí, así la vigilancia no lo mata por error
// cuando la red tarda en responder.
setInterval(() => {
  if (!apagandoAhora) enviarIPC({ type: "latido" })
}, 30000).unref()

// Deja anotado POR QUÉ se cierra la sesión. El proceso maestro lee este
// archivo antes de revivir el sub-bot: si la sesión se cerró a propósito
// (WhatsApp la cerró o venció el código) no se reconecta nunca.
// Se usa un archivo porque el aviso por IPC se puede perder si el proceso
// termina justo después de mandarlo.
function marcarSalida(motivo) {
  try {
    fs.mkdirSync(CARPETA_SESION, { recursive: true })
    fs.writeFileSync(ARCHIVO_SALIDA, JSON.stringify({ motivo, t: Date.now() }), "utf8")
  } catch {}
}

// Manda el último aviso al maestro y recién después termina el proceso.
function salirLimpio(mensaje, motivo = "", codigo = 0) {
  if (motivo) marcarSalida(motivo)
  let terminado = false
  const terminar = () => {
    if (terminado) return
    terminado = true
    process.exit(codigo)
  }
  try {
    if (typeof process.send === "function") {
      process.send(mensaje, () => setTimeout(terminar, 30))
      setTimeout(terminar, 700)
      return
    }
  } catch {}
  terminar()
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
  return leerCredsEnDisco(path.join(RAIZ, "sessions", "subbots", soloDigitos(numero))).vinculada
}

// Lee creds.json del disco. "existe" dice si el archivo está; "legible" si se
// pudo parsear; "vinculada" si el contenido confirma la sesión. Un JSON a
// medio escribir deja existe=true y legible=false: NO se debe borrar nada.
function leerCredsDisco() {
  const r = leerCredsEnDisco(CARPETA_SESION)
  return { existe: r.existe, legible: r.legible, vinculada: r.vinculada }
}

function credsRegistradoEnDisco() {
  return leerCredsDisco().vinculada
}

// Reintenta la lectura: Baileys escribe creds.json sin bloqueo y una lectura
// justo en ese momento devuelve JSON incompleto. Con 6 intentos una sesión
// buena nunca se confunde con una sin vincular.
async function sesionVinculadaEnDisco(intentos = 6) {
  for (let intento = 0; intento < intentos; intento += 1) {
    if (leerCredsDisco().vinculada) return true
    if (intento < intentos - 1) await esperar(400)
  }
  return false
}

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
  // Tope de espera: si la red está caída, no se queda colgado sin conectar.
  const señal = () => (typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(10000) : undefined)
  try {
    const r1 = await fetchLatestWaWebVersion({}, { signal: señal() })
    if (r1?.isLatest && Array.isArray(r1?.version)) return r1.version
  } catch {}
  try {
    const r2 = await fetchLatestBaileysVersion({ signal: señal() })
    if (r2?.isLatest && Array.isArray(r2?.version)) return r2.version
  } catch {}
  return undefined
}

async function conectar(reconexion = false) {
  if (conectando) {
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
    try {
      const disco = leerCredsDisco()
      // Solo se limpia una sesión que se pudo leer y NO está vinculada.
      // Si el archivo no se puede leer (a medio escribir o cifrado sin clave)
      // se conserva para no perder una sesión buena.
      if (disco.existe && disco.legible && !disco.vinculada) fs.rmSync(CARPETA_SESION, { recursive: true, force: true })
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
        idsEnviados.set(String(resultado.key.id), Date.now())
        if (mensajes.size > 500) {
          const primero = mensajes.keys().next().value
          mensajes.delete(primero)
        }
        if (idsEnviados.size > 3000) idsEnviados.clear()
      }
      logEnvio({ instancia: `SUB-BOT +${NUMERO}`, destino: args[0], contenido: args[1] })
      return resultado
    }

    registrarEventosGrupo(newSock, `SUB-BOT +${NUMERO}`)
    envolverEnvioCanal(newSock)
    newSock.ev.on("creds.update", saveCreds)

    newSock.ev.on("messages.upsert", async (evento) => {
      const tipo = evento?.type
      if (tipo !== "notify" && tipo !== "append") return
      for (const mensaje of evento.messages || []) {
        const idEntrante = String(mensaje?.key?.id || "")
        if (idEntrante && idsEnviados.has(idEntrante)) continue
        // Mensajes escritos desde el telefono de la propia cuenta del sub-bot
        // (llegan como "append"): se procesan si traen un comando, asi el
        // sub-bot responde en su chat, en privado o en grupos.
        if (tipo === "append") {
          if (!mensaje?.key?.fromMe) continue
          const cuerpo = extraerTexto(desenvuelto(mensaje?.message)).trim()
          if (!cuerpo || !PREFIJOS_TEXTO.includes(cuerpo[0])) continue
        }
        if (mensaje?.key?.id && mensaje?.message) {
          mensajes.set(mensaje.key.id, mensaje.message)
        }
        logEntrante({ instancia: `SUB-BOT +${NUMERO}`, mensaje })
        procesarMensaje(newSock, mensaje, { instancia: `SUB-BOT +${NUMERO}`, subbotManager: subbotGestor, numeroBot: NUMERO }).catch((error) =>
          logError(`SUB-BOT +${NUMERO}`, error, "messages.upsert")
        )
      }
    })

    newSock.ev.on("connection.update", async (actualizacion) => {
      if (newSock !== sock) return
      if (actualizacion?.qr) {
        if (MODO_QR) enviarIPC({ type: "qr", qr: actualizacion.qr })
        return
      }
      const { connection, lastDisconnect } = actualizacion || {}
      if (connection === "open") {
        intentos = 0
        fallosSesion = 0
        estuvoConectado = true
        if (pairingTimer) {
          clearTimeout(pairingTimer)
          pairingTimer = null
        }
        if (heartbeatTimer) clearInterval(heartbeatTimer)
        let fallosLatido = 0
        heartbeatTimer = setInterval(async () => {
          // El latido al maestro va primero: si WhatsApp corta la presencia,
          // el maestro igual sabe que este worker está vivo.
          enviarIPC({ type: "latido" })
          try {
            await newSock.sendPresenceUpdate("available")
            fallosLatido = 0
          } catch {
            fallosLatido += 1
            if (fallosLatido >= 6) {
              fallosLatido = 0
              try {
                newSock.end(undefined)
              } catch {}
            }
          }
        }, 45000)
        enviarIPC({ type: "status", conectado: true })
        logSubbot(`+${NUMERO}`, "conectado correctamente ✅")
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

      if (codigo === DisconnectReason.restartRequired || codigo === 515) {
        await esperar(500)
      }

      // Se relee creds.json con reintentos: el archivo se escribe sin bloqueo
      // y una lectura en el momento justo devolvía "sin vincular". Antes eso
      // borraba una sesión buena y el sub-bot quedaba apagado.
      const credsEnMemoria = Boolean(newSock.authState?.creds?.registered || newSock.authState?.creds?.me?.id || newSock.authState?.creds?.me?.lid)
      let sesionRegistrada = credsEnMemoria || estuvoConectado || (await sesionVinculadaEnDisco())
      const cierreReal =
        codigo === DisconnectReason.loggedOut ||
        codigo === 401 ||
        codigo === DisconnectReason.forbidden ||
        codigo === 403
      if (codigo === DisconnectReason.badSession || codigo === 500) fallosSesion += 1
      else if (codigo) fallosSesion = 0
      // Solo un cierre real (loggedOut/401/403) desvincula. badSession/500 se
      // reintenta siempre: un error pasajero no debe borrar una sesión buena.
      const desvinculacion = cierreReal
      if (!sesionRegistrada) {
        const disco = leerCredsDisco()
        // Archivo ilegible (se estaba guardando o cifrado sin clave): NO es
        // una sesión sin vincular. Se reconecta sin borrar nada.
        if (disco.existe && !disco.legible) {
          logSubbot(`+${NUMERO}`, "creds.json ilegible al desconectar: se reconecta sin borrar la sesión")
          sesionRegistrada = true
        } else {
          logSubbot(`+${NUMERO}`, `sesión no vinculada (${codigo ?? "sin código"}): deteniendo sin reintentar`)
          try {
            fs.rmSync(CARPETA_SESION, { recursive: true, force: true })
          } catch {}
          salirLimpio({ type: "expired" }, "expirada")
          return
        }
      }

      if (desvinculacion) {
        logSubbot(`+${NUMERO}`, "sesión cerrada desde el teléfono: se cierra sin reconectar")
        try {
          fs.rmSync(CARPETA_SESION, { recursive: true, force: true })
        } catch {}
        salirLimpio({ type: "loggedOut" }, "cerrada")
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
    for (let intento = 1; intento <= 5; intento += 1) {
      try {
        const codigo = await newSock.requestPairingCode(numeroParaPairing(NUMERO))
        const formateado = formatearCodigo(codigo)
        logCodigo(NUMERO, formateado)
        enviarIPC({ type: "pairing", code: formateado, vence: Date.now() + 60000 })
        if (pairingTimer) clearTimeout(pairingTimer)
        pairingTimer = setTimeout(() => {
          if (newSock.authState?.creds?.registered || credsRegistradoEnDisco()) return
          logSubbot(`+${NUMERO}`, "código vencido sin vincular: cerrando y borrando la sesión")
          try {
            fs.rmSync(CARPETA_SESION, { recursive: true, force: true })
          } catch {}
          salirLimpio({ type: "expired" }, "expirada")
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
  // Restos de un cierre anterior: no deben confundir al maestro ahora.
  try {
    fs.rmSync(ARCHIVO_SALIDA, { force: true })
  } catch {}
  await cargarComandos(CARPETA_COMANDOS)
  logEvento(`SUB-BOT +${NUMERO}`, `iniciando (modoQR=${MODO_QR}, silencioso=${SILENCIOSO})`, "ok")
  await conectar(false)
}

main().catch((error) => {
  logError(`SUB-BOT +${NUMERO}`, error, "arranque")
  process.exit(1)
})
