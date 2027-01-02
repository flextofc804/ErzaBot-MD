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
import { envolverEnvioCanal, resolverCanal } from "./lib/canal.js"
import { cargarComandos, procesarMensaje, desenvuelto, extraerTexto } from "./lib/handler.js"
import { logSubbot, logSubbotDebug, logEvento, logError, logCodigo, logEnvio, logEntrante, esErrorIgnorable, horaActual } from "./lib/logger.js"
import { registrarEventosGrupo } from "./lib/eventos-grupo.js"
import { crearPresencia } from "./lib/presencia.js"
import { esperaReconexion, motivoCierre } from "./lib/conexionEstado.js"
import { usarActividad, registrarMensaje, registrarRespuesta, registrarSesionGuardada, volcarAhora as volcarActividad } from "./lib/actividadInstancia.js"

process.on("uncaughtException", (err) => {
  if (esErrorIgnorable(err)) return
  console.error("[CRASH EVITADO]", err?.message || err)
})
process.on("unhandledRejection", (reason) => {
  if (esErrorIgnorable(reason)) return
  console.error("[PROMESA RECHAZADA]", reason?.message || reason)
})

const RAIZ = path.dirname(fileURLToPath(import.meta.url))
const CARPETA_COMANDOS = path.join(RAIZ, "comandos")
const NUMERO = String(process.env.SUBBOT_NUM || "").replace(/[^0-9]/g, "")
const MODO_QR = process.env.MODO_QR === "1"
const SILENCIOSO = process.env.SILENCIOSO === "1"
const RESPUESTA_JID = process.env.RESPUESTA_JID || `${NUMERO}@s.whatsapp.net`
const CARPETA_SESION = path.join(RAIZ, "sessions", "subbots", NUMERO)
const ARCHIVO_SALIDA = path.join(CARPETA_SESION, "salida.json")
const TTL_PAIRING_MS = Number(process.env.SUBBOT_PAIRING_TTL_MS || 120000)
const SALUD_MS = Math.max(30000, Number(process.env.SUBBOT_SALUD_MS) || 5 * 60 * 1000)
// Cada cuánto se revisa la salud de la conexión (watchdog interno).
const WATCHDOG_MS = 15 * 1000
// Si sigue en "conectando" más que esto sin abrir, se reinicia esa conexión.
const CONECTANDO_MAX_MS = Number(process.env.SUBBOT_CONECTANDO_MAX_MS || 120000)
// Watchdog de presencia: si el socket dice estar conectado pero no se pudo enviar
// presencia (que se renueva cada ~5 min) en 15 min, se reconecta. No depende de
// recibir mensajes: en un grupo tranquilo no hay mensajes y el bot sigue sano.
const WATCHDOG_SIN_PRESENCIA_MS = 15 * 60 * 1000

let apagandoAhora = false

// ---------- estado de la conexión ----------
// Estados posibles: "desconectado" | "conectando" | "conectado" | "reconectando" | "sesion_muerta" | "conflicto"
let estadoActual = "desconectado"
let estadoDesde = Date.now()
let conectadoDesde = 0
let sock = null
let presenciaActual = null
let tokenSeq = 0
let token = "t0"
let intentos = 0
let ultimoMensajeRecibido = 0
let ultimaRespuesta = 0
let conectando = false
let pendienteReconexion = false
let sesionInvalida = false
let conectadoAhora = false
let ultimaConexionOk = 0
let timerReconexion = null
let fallosSesion = 0
let reconexiones = 0
let ultimoError = null
let presenciaOk = false
let pairingTimer = null
let renovandoCodigo = false

let estuvoConectado = false
// Carga lo último guardado en sessions/actividad/<numero>.json: un reinicio no
// vuelve a "nunca".
{
  const guardada = usarActividad(NUMERO)
  ultimoMensajeRecibido = guardada.ultimoMensaje || 0
  ultimaRespuesta = guardada.ultimaRespuesta || 0
}
const metaGrupos = new Map()
const mensajes = new Map()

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

function nuevoToken() {
  tokenSeq += 1
  token = `t${Date.now()}${tokenSeq}`
  return token
}

function limpiaTimerReconexion() {
  if (timerReconexion) {
    clearTimeout(timerReconexion)
    timerReconexion = null
  }
}

function haceCuanto(t) {
  if (!t) return "nunca"
  const s = Math.max(0, Math.round((Date.now() - t) / 1000))
  if (s < 60) return `hace ${s} s`
  const m = Math.round(s / 60)
  if (m < 60) return `hace ${m} min`
  const h = Math.round(m / 60)
  return `hace ${h} h`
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

// Cambia el estado real y avisa al proceso maestro para que .bots muestre la verdad.
function cambiarEstado(nuevo, extra = {}) {
  const cambio = nuevo !== estadoActual
  if (cambio) {
    estadoDesde = Date.now()
    logSubbotDebug(`+${NUMERO}`, `estado: ${estadoActual} → ${nuevo}${extra.motivo ? ` (${extra.motivo})` : ""}`)
  }
  estadoActual = nuevo
  if (extra.codigo !== undefined) ultimoError = extra.detalle || ultimoError
  enviarIPC({
    type: "status",
    conectado: nuevo === "conectado",
    estado: nuevo,
    codigo: extra.codigo ?? null,
    codigoCierre: extra.codigo ?? null,
    intentos,
    reconexiones,
    ultimoError,
    presenciaOk,
    conectadoDesde,
    estadoDesde
  })
}

// Saca los listeners que registramos en un socket viejo (evita comandos dobles
// y listeners acumulados en cada reconexión).
const EVENTOS_PROPIOS = ["connection.update", "messages.upsert", "creds.update", "chats.phoneNumberShare", "group-participants.update"]
function soltarListeners(socket) {
  try {
    if (!socket?.ev) return
    if (typeof socket.ev.removeAllListeners === "function") {
      for (const nombre of EVENTOS_PROPIOS) socket.ev.removeAllListeners(nombre)
    }
  } catch {}
}

// Cierra el socket actual de forma limpia: presencia, timers, listeners y socket.
function cerrarSocketActual(motivo = "cierre") {
  limpiaTimerReconexion()
  if (pairingTimer) {
    clearTimeout(pairingTimer)
    pairingTimer = null
  }
  try {
    presenciaActual?.alCerrar(motivo)
  } catch {}
  presenciaActual = null
  const viejo = sock
  sock = null
  if (viejo) {
    soltarListeners(viejo)
    try {
      viejo.end(undefined)
    } catch {}
  }
}

function apagarLimpio() {
  if (apagandoAhora) return
  apagandoAhora = true
  try {
    volcarActividad()
  } catch {}
  try {
    cerrarSocketActual("apagado")
  } catch {}
  setTimeout(() => process.exit(0), 600)
}

process.on("SIGTERM", apagarLimpio)
process.on("SIGINT", apagarLimpio)
process.on("disconnect", apagarLimpio)

function programarNuevoCodigo(motivo = "") {
  if (apagandoAhora || renovandoCodigo) return
  renovandoCodigo = true
  const esperado = nuevoToken()
  limpiaTimerReconexion()
  reconexiones = 0
  if (motivo) logSubbot(`+${NUMERO}`, `vinculación incompleta (${motivo}): se borra la sesión y se pide otro código`)
  cambiarEstado("desconectado", { motivo: "vinculación incompleta" })
  cerrarSocketActual("vinculación incompleta")
  try {
    fs.rmSync(CARPETA_SESION, { recursive: true, force: true })
  } catch {}
  setTimeout(() => {
    renovandoCodigo = false
    if (apagandoAhora) return
    if (token !== esperado) return
    conectar(true).catch(() => {})
  }, 1500)
}

setInterval(() => {
  if (!apagandoAhora) {
    enviarIPC({
      type: "latido",
      conectado: conectadoAhora,
      estado: estadoActual,
      conectarColgado: estadoActual === "conectando",
      ultimoMensaje: ultimoMensajeRecibido,
      ultimaRespuesta,
      reconexiones,
      intentos,
      ultimoError,
      presenciaOk,
      conectadoDesde
    })
  }
}, 30000).unref()

// Watchdog interno: nada de quedarse pegado en "conectando" ni sockets zombis.
setInterval(() => {
  if (apagandoAhora || sesionInvalida) return
  // 1) Colgado en "conectando" demasiado tiempo: se corta y se reintenta.
  if (estadoActual === "conectando" && !timerReconexion && Date.now() - estadoDesde > CONECTANDO_MAX_MS) {
    const segundos = Math.round((Date.now() - estadoDesde) / 1000)
    logSubbotDebug(`+${NUMERO}`, `watchdog: sigue en "conectando" hace ${segundos}s; reinicio esta conexión`)
    ultimoError = { codigo: null, motivo: `watchdog: conexión colgada en conectando (${segundos}s)`, hora: horaActual(), t: Date.now() }
    nuevoToken() // invalida la conexión colgada
    conectando = false
    cerrarSocketActual("watchdog conectando")
    programarReconexion(null, { tipo: "red", texto: "watchdog: conexión colgada en conectando" }, token)
    return
  }
  // 2) Se cayó y por algún motivo no quedó una reconexión programada.
  if (estuvoConectado && !conectadoAhora && estadoActual === "desconectado" && !conectando && !timerReconexion) {
    logSubbotDebug(`+${NUMERO}`, "conexión caída sin reintento programado: se programa la reconexión")
    programarReconexion(null, { tipo: "red", texto: "conexión caída detectada" }, token)
    return
  }
  // 3) Presencia: socket abierto pero hace 15 min que no se logra enviar presencia.
  if (conectadoAhora && estadoActual === "conectado" && !conectando && presenciaActual?.estaAbierto()) {
    const ultimo = presenciaActual.ultimoEnvioOk()
    if (!ultimo) return
    const sinPresencia = Date.now() - ultimo
    if (sinPresencia < WATCHDOG_SIN_PRESENCIA_MS) return
    logSubbotDebug(`+${NUMERO}`, `watchdog: ${Math.round(sinPresencia / 60000)} min sin poder enviar presencia; reconecto (${horaActual()})`)
    ultimoError = {
      codigo: null,
      motivo: `watchdog: ${Math.round(sinPresencia / 60000)} min sin poder enviar presencia`,
      hora: horaActual(),
      t: Date.now()
    }
    reconexiones += 1
    const thisToken = token
    conectadoAhora = false
    presenciaOk = false
    cerrarSocketActual("watchdog presencia")
    programarReconexion(null, { tipo: "red", texto: "watchdog: sin presencia" }, thisToken)
  }
}, WATCHDOG_MS).unref()

// Log de salud cortito, cada cierto tiempo, para ver si el sub-bot está vivo.
setInterval(() => {
  if (apagandoAhora) return
  const tiempos = `último mensaje ${haceCuanto(ultimoMensajeRecibido)}, última respuesta ${haceCuanto(ultimaRespuesta)}`
  if (conectadoAhora) {
    logSubbotDebug(`+${NUMERO}`, `conectado, ${tiempos}`)
    if (!ultimoMensajeRecibido) {
      logSubbotDebug(`+${NUMERO}`, "socket abierto y presencia enviada, pero todavía no llegó ningún mensaje a este número; si no contesta un .menu privado, revisar el teléfono de este número o revincular")
    }
  } else if (sesionInvalida) {
    logSubbotDebug(`+${NUMERO}`, `sesión cerrada por WhatsApp (hay que vincular con .code ${NUMERO}), ${tiempos}`)
  } else {
    const estado = estadoActual === "reconectando" || estadoActual === "conectando" ? "reintentando conexión" : "desconectado"
    logSubbotDebug(`+${NUMERO}`, `${estado} (estado: ${estadoActual}, intentos: ${intentos}), ${tiempos}`)
  }
}, SALUD_MS).unref()

function marcarSalida(motivo) {
  try {
    fs.mkdirSync(CARPETA_SESION, { recursive: true })
    fs.writeFileSync(ARCHIVO_SALIDA, JSON.stringify({ motivo, t: Date.now() }), "utf8")
  } catch {}
}

function salirLimpio(mensaje, motivo = "", codigo = 0) {
  if (motivo) marcarSalida(motivo)
  try {
    cerrarSocketActual("salida")
  } catch {}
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

function leerCredsDisco() {
  const r = leerCredsEnDisco(CARPETA_SESION)
  return { existe: r.existe, legible: r.legible, vinculada: r.vinculada }
}

function credsRegistradoEnDisco() {
  return leerCredsDisco().vinculada
}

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
    apagarLimpio()
    return
  }
  if (msg.type === "estado") {
    enviarIPC({
      type: "estadoResult",
      id: msg.id,
      ok: true,
      data: {
        conectado: conectadoAhora,
        estado: estadoActual,
        conectando: estadoActual === "conectando",
        reconectando: estadoActual === "reconectando",
        intentos,
        sesionCerrada: sesionInvalida,
        ultimoMensaje: ultimoMensajeRecibido,
        ultimaRespuesta,
        conectadoDesde,
        reconexiones,
        ultimoError,
        presenciaOk
      }
    })
    return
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

// Programa UNA reconexión con espera según el motivo y el intento. Nunca
// reconecta en bucle apretado: backoff exponencial + azar, y un solo timer.
function programarReconexion(codigo, motivo, thisToken) {
  if (apagandoAhora || sesionInvalida) return
  if (timerReconexion) return
  if (token !== thisToken) return
  const reinicio = motivo?.tipo === "reinicio" || codigo === DisconnectReason.restartRequired || codigo === 515
  const espera = reinicio ? 400 + Math.floor(Math.random() * 600) : esperaReconexion(intentos)
  intentos += 1
  reconexiones += 1
  cambiarEstado("reconectando", { codigo: codigo ?? null })
  logSubbotDebug(
    `+${NUMERO}`,
    `${reinicio ? "WhatsApp pidió reiniciar: reconecto enseguida" : "reconexión programada"} en ${(espera / 1000).toFixed(1)}s (intento ${intentos}) · motivo: ${motivo?.texto || "desconocido"} · código ${codigo ?? "sin código"} · ${horaActual()}`
  )
  timerReconexion = setTimeout(() => {
    timerReconexion = null
    if (apagandoAhora || sesionInvalida) return
    if (token !== thisToken) return
    conectar(true).catch((error) => {
      logError(`SUB-BOT +${NUMERO}`, error, "reconectando")
      if (apagandoAhora || sesionInvalida) return
      programarReconexion(null, { tipo: "red", texto: "falló el intento de conexión" }, token)
    })
  }, espera)
}

async function conectar(reconexion = false) {
  if (apagandoAhora || sesionInvalida) return
  if (conectando) {
    pendienteReconexion = true
    return
  }
  limpiaTimerReconexion()
  conectando = true
  const thisToken = nuevoToken()
  cambiarEstado("conectando", { motivo: reconexion ? "reconexión" : "arranque" })
  try {
    cerrarSocketActual("reconexión")
    try {
      const disco = leerCredsDisco()
      if (disco.existe && disco.legible && !disco.vinculada) fs.rmSync(CARPETA_SESION, { recursive: true, force: true })
    } catch {}
    fs.mkdirSync(CARPETA_SESION, { recursive: true })
    const { state, saveCreds } = await useMultiFileAuthState(CARPETA_SESION)
    if (token !== thisToken) return
    const yaRegistrada = Boolean(state.creds?.registered || state.creds?.me?.id || state.creds?.me?.lid)
    const version = await obtenerVersion()
    if (token !== thisToken) return

    const newSock = makeWASocket({
      ...(version ? { version } : {}),
      auth: {
        creds: state.creds,
        keys: makeCacheableSignalKeyStore(state.keys, pino({ level: "silent" }))
      },
      logger: pino({ level: "silent" }),
      browser: Browsers.ubuntu("Chrome"),
      // false a propósito: la presencia "available" la maneja lib/presencia.js
      // (al conectar y renovándola cada 5 minutos), no Baileys solo.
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
    if (token !== thisToken || apagandoAhora) {
      try {
        newSock.end(undefined)
      } catch {}
      return
    }

    sock = newSock
    const presenciaConexion = crearPresencia({
      sock: newSock,
      tipo: "sub",
      etiqueta: `SUB-BOT +${NUMERO}`,
      numero: NUMERO,
      alEnviar: () => {
        if (newSock !== sock) return
        presenciaOk = true
        enviarIPC({ type: "presencia", ok: true, reconexiones })
      },
      alFallar: () => {
        if (newSock !== sock) return
        presenciaOk = false
        enviarIPC({ type: "presencia", ok: false, reconexiones })
      }
    })
    presenciaActual = presenciaConexion
    envolverEnvioCanal(newSock)
    const envioBase = newSock.sendMessage.bind(newSock)
    newSock.sendMessage = async (...args) => {
      if (newSock !== sock) throw new Error("Sub-bot no conectado")
      let resultado
      try {
        resultado = await envioBase(...args)
      } catch (error) {
        // Si WhatsApp rechaza un envío, queda en el log con número y motivo.
        logError(`SUB-BOT +${NUMERO}`, error, `enviando mensaje a ${String(args[0] || "destino")}`)
        throw error
      }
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
      ultimaRespuesta = Date.now()
      registrarRespuesta(ultimaRespuesta)
      return resultado
    }

    registrarEventosGrupo(newSock, `SUB-BOT +${NUMERO}`)
    newSock.ev.on("creds.update", async () => {
      if (newSock !== sock) return
      try {
        await saveCreds()
        if (newSock !== sock) return
        registrarSesionGuardada()
      } catch (error) {
        logError(`SUB-BOT +${NUMERO}`, error, "guardando credenciales")
      }
    })

    newSock.ev.on("messages.upsert", async (evento) => {
      if (newSock !== sock) return
      const tipo = evento?.type
      if (tipo !== "notify" && tipo !== "append") return
      for (const mensaje of evento.messages || []) {
        if (newSock !== sock) return
        const idEntrante = String(mensaje?.key?.id || "")
        if (mensaje?.key?.fromMe && idEntrante && idsEnviados.has(idEntrante)) continue

        if (tipo === "append") {
          if (!mensaje?.key?.fromMe) continue
          const cuerpo = extraerTexto(desenvuelto(mensaje?.message)).trim()
          if (!cuerpo || !PREFIJOS_TEXTO.includes(cuerpo[0])) continue
        }
        if (mensaje?.key?.id && mensaje?.message) {
          mensajes.set(mensaje.key.id, mensaje.message)
          if (mensajes.size > 500) {
            const primero = mensajes.keys().next().value
            mensajes.delete(primero)
          }
        }
        logEntrante({ instancia: `SUB-BOT +${NUMERO}`, mensaje })
        if (!mensaje?.key?.fromMe) presenciaConexion.alRecibir().catch(() => {})
        const esGrupoMsg = String(mensaje?.key?.remoteJid || "").endsWith("@g.us")
        const remitenteMsg = String(mensaje?.key?.participant || mensaje?.key?.participantAlt || mensaje?.key?.remoteJid || "")
          .split("@")[0]
          .split(":")[0]
          .replace(/[^0-9]/g, "")
        const textoMsg = extraerTexto(desenvuelto(mensaje?.message)).trim()
        if (!mensaje?.key?.fromMe) {
          ultimoMensajeRecibido = Date.now()
          registrarMensaje(ultimoMensajeRecibido)
        }
        logSubbotDebug(
          `+${NUMERO}`,
          `mensaje recibido (${esGrupoMsg ? "grupo" : "privado"}) de ${mensaje?.pushName || "sin nombre"}${remitenteMsg ? ` (+${remitenteMsg})` : ""}: ${(textoMsg || "[sin texto]").slice(0, 160)}`
        )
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
        if (estadoActual === "conectado" && conectadoAhora) return
        logSubbotDebug(`+${NUMERO}`, "socket abierto (conexión WhatsApp)")
        resolverCanal(newSock).catch(() => {})
        intentos = 0
        fallosSesion = 0
        conectadoAhora = true
        presenciaOk = false
        ultimaConexionOk = Date.now()
        conectadoDesde = Date.now()
        limpiaTimerReconexion()
        if (pairingTimer) {
          clearTimeout(pairingTimer)
          pairingTimer = null
        }
        estuvoConectado = true
        cambiarEstado("conectado")
        // Primero presencia; recién si WhatsApp la acepta se dice "listo ✅ en línea".
        presenciaConexion
          .alConectar()
          .then((ok) => {
            if (newSock !== sock) return
            presenciaOk = Boolean(ok)
            if (ok) logSubbot(`+${NUMERO}`, "listo en línea")
            else logSubbot(`+${NUMERO}`, "sendPresenceUpdate falló: se reintenta solo, la conexión sigue")
            enviarIPC({ type: "presencia", ok: Boolean(ok), reconexiones })
          })
          .catch((error) => {
            if (newSock !== sock) return
            presenciaOk = false
            logError(`SUB-BOT +${NUMERO}`, error, "presencia al conectar")
            enviarIPC({ type: "presencia", ok: false, reconexiones })
          })
        if (yaRegistrada) enviarIPC({ type: "ready", registered: true })
        return
      }
      if (connection !== "close") return
      conectadoAhora = false
      presenciaOk = false
      presenciaConexion.alCerrar("conexión cerrada")
      const codigo = lastDisconnect?.error?.output?.statusCode
      const motivo = motivoCierre(codigo)
      ultimoError = { codigo: codigo ?? null, motivo: motivo.texto, hora: horaActual(), t: Date.now() }
      const siguiente =
        motivo.tipo === "rechazo"
          ? "la sesión quedó muerta: no se reintenta, hay que revincular con .code"
          : motivo.tipo === "conflicto"
            ? "la sesión se abrió en otro lado: no se reintenta"
            : motivo.tipo === "reinicio"
              ? "se reconecta enseguida"
              : "se reconecta solo con espera"
      logSubbotDebug(`+${NUMERO}`, `connection.update: conexión cerrada (código ${codigo ?? "sin código"} · ${motivo.texto}) · qué sigue: ${siguiente}`)

      if (motivo.tipo === "conflicto") {
        sesionInvalida = true
        cambiarEstado("conflicto", { codigo: codigo ?? 440 })
        enviarIPC({ type: "conflicto", codigo: codigo ?? 440, ultimoError, reconexiones })
        salirLimpio({ type: "conflicto", codigo: codigo ?? 440 })
        return
      }

      const credsEnMemoria = Boolean(newSock.authState?.creds?.registered || newSock.authState?.creds?.me?.id || newSock.authState?.creds?.me?.lid)
      let sesionRegistrada = credsEnMemoria || estuvoConectado || (await sesionVinculadaEnDisco())
      if (newSock !== sock) return
      if (codigo === DisconnectReason.badSession || codigo === 500) fallosSesion += 1
      else if (codigo) fallosSesion = 0

      if (!sesionRegistrada) {
        const disco = leerCredsDisco()
        if (disco.existe && !disco.legible) {
          logSubbotDebug(`+${NUMERO}`, "creds.json ilegible al desconectar: se reconecta sin borrar la sesión")
          sesionRegistrada = true
        } else {
          programarNuevoCodigo(`sesión no vinculada (${codigo ?? "sin código"})`)
          return
        }
      }

      if (motivo.tipo === "rechazo") {
        // WhatsApp rechazó la sesión (401/403/loggedOut): no reintentar en bucle.
        // La sesión NO se borra: queda guardada para revisar. Se avisa claro y se sale.
        sesionInvalida = true
        logSubbot(`+${NUMERO}`, `SESIÓN MUERTA POR WHATSAPP (código ${codigo}): no reintento más y no borro la sesión. Para volver a vincular este número usá: .code ${NUMERO}`)
        cambiarEstado("sesion_muerta", { codigo })
        salirLimpio({ type: "loggedOut", codigo }, "cerrada")
        return
      }

      if (motivo.maxIntentos && fallosSesion >= motivo.maxIntentos) {
        sesionInvalida = true
        logSubbot(`+${NUMERO}`, `SESIÓN DAÑADA: ${fallosSesion} cierres seguidos con código ${codigo}. No reintento automático; probá .reiniciarbot ${NUMERO} o revincular con .code ${NUMERO}`)
        cambiarEstado("sesion_muerta", { codigo })
        salirLimpio({ type: "sesionDanada", codigo, motivo: motivo.texto }, "danada")
        return
      }

      programarReconexion(codigo, motivo, thisToken)
    })

    if (yaRegistrada) return

    if (MODO_QR) {
      const limite = Date.now() + 30000
      while (Date.now() < limite && token === thisToken) await esperar(300)
      return
    }

    await esperar(1800)
    if (token !== thisToken || newSock !== sock) return
    if (newSock.authState?.creds?.registered) {
      enviarIPC({ type: "ready", registered: true })
      return
    }
    if (newSock.user?.id) return

    let codigo = ""
    let ultimoErrorPairing = null
    for (let intento = 0; intento < 5 && !codigo; intento += 1) {
      if (token !== thisToken || newSock !== sock) return
      if (newSock.authState?.creds?.registered || newSock.user?.id) return
      try {
        codigo = await newSock.requestPairingCode(numeroParaPairing(NUMERO))
      } catch (error) {
        ultimoErrorPairing = error
        await esperar(2000)
      }
    }
    if (!codigo) {
      logSubbot(`+${NUMERO}`, `no se pudo generar el código: ${ultimoErrorPairing?.message || ultimoErrorPairing}`)
      programarNuevoCodigo("sin código")
      return
    }
    const formateado = formatearCodigo(codigo)
    logCodigo(NUMERO, formateado)
    enviarIPC({ type: "pairing", code: formateado, vence: Date.now() + 60000 })
    if (pairingTimer) clearTimeout(pairingTimer)
    pairingTimer = setTimeout(() => {
      if (newSock.authState?.creds?.registered || credsRegistradoEnDisco() || conectadoAhora) return
      if (newSock !== sock) return
      programarNuevoCodigo("código vencido")
    }, TTL_PAIRING_MS)
  } finally {
    conectando = false
    if (!apagandoAhora && !sesionInvalida && pendienteReconexion && token === thisToken) {
      pendienteReconexion = false
      setTimeout(() => {
        if (!apagandoAhora && !sesionInvalida && token === thisToken) {
          conectar(true).catch((error) => {
            logError(`SUB-BOT +${NUMERO}`, error, "conexión pendiente")
            programarReconexion(null, { tipo: "red", texto: "falló la conexión pendiente" }, token)
          })
        }
      }, 800)
    }
  }
}

async function main() {
  try {
    fs.rmSync(ARCHIVO_SALIDA, { force: true })
  } catch {}
  await cargarComandos(CARPETA_COMANDOS)
  await conectar(false)
}

main().catch((error) => {
  logError(`SUB-BOT +${NUMERO}`, error, "arranque")
  // Sin salida.json: el maestro lo trata como caída y lo relanza con espera.
  process.exit(1)
})
