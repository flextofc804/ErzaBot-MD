import makeWASocket, {
  fetchLatestBaileysVersion,
  fetchLatestWaWebVersion,
  DisconnectReason,
  makeCacheableSignalKeyStore
} from "@whiskeysockets/baileys"
import { useMultiFileAuthStateEncrypted as useMultiFileAuthState } from "./lib/auth-state-cifrado.js"
import pino from "pino"
import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"
import QRCode from "qrcode"
import { obtenerDB, guardarDB } from "./lib/db.js"
import { envolverEnvioCanal } from "./lib/canal.js"
import { registrarSockAvisosCanal, iniciarAvisosCanal } from "./lib/avisos-canal.js"
import { cargarComandos, procesarMensaje, comandosDisponibles, desenvuelto, extraerTexto } from "./lib/handler.js"
import subbots from "./lib/subbotManager.js"
import { iniciarPanelWeb } from "./web/panel.js"
import { logBanner, logArranque, logActivo, logEvento, logError, logSistema, logEnvio, logEntrante } from "./lib/logger.js"
import { registrarEventosGrupo } from "./lib/eventos-grupo.js"

const RAIZ = path.dirname(fileURLToPath(import.meta.url))
const CARPETA_COMANDOS = path.join(RAIZ, "comandos")
const CARPETA_SESIONES = path.join(RAIZ, "sessions")
const SESION_PRINCIPAL = path.join(CARPETA_SESIONES, "principal")
const SESION_HEREDADA = path.join(RAIZ, "zenith_session")
const VERSION_BOT = "2.1.0"
const PREFIJOS_TEXTO = "# $ % & / . ! ? ;"
// Backoff exponencial con techo fijo: 3s -> 6s -> 12s -> 25s -> 45s (nunca deja de reintentar)
const BACKOFF = [3, 6, 12, 25, 45]
const HEARTBEAT_MS = 25000
const LIMPIEZA_MS = 10 * 60 * 1000
const TTL_IDS_PROPIOS_MS = 5 * 60 * 1000

let sockPrincipal = null
let tokenSocket = null
let intentosReconexion = 0
let temporizadorReconexion = null
let heartbeatTimer = null
let limpiezaTimer = null
let apagando = false
let erroresGlobales = 0
const idsPropios = new Map()
const metaGrupos = new Map()
const mensajes = new Map()

function carpetaSesionPrincipal() {
  const tieneNueva = fs.existsSync(path.join(SESION_PRINCIPAL, "creds.json"))
  const tieneVieja = fs.existsSync(path.join(SESION_HEREDADA, "creds.json"))
  if (!tieneNueva && tieneVieja) return SESION_HEREDADA
  fs.mkdirSync(SESION_PRINCIPAL, { recursive: true })
  return SESION_PRINCIPAL
}

async function mostrarQrEnTerminal(qr) {
  try {
    const dibujo = await QRCode.toString(qr, { type: "terminal", small: true })
    process.stdout.write("\n" + dibujo + "\n")
    logSistema("Escaneá el QR desde WhatsApp > Dispositivos vinculados")
  } catch (error) {
    logError("BOT PRINCIPAL", error, "generando QR en terminal")
  }
}

function detenerHeartbeat() {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer)
    heartbeatTimer = null
  }
}

function iniciarHeartbeat(sock) {
  detenerHeartbeat()
  let fallosLatido = 0
  heartbeatTimer = setInterval(async () => {
    try {
      await sock.sendPresenceUpdate("available")
      fallosLatido = 0
    } catch {
      fallosLatido += 1
      // Socket zombi: se cierra para forzar el "close" y que el backoff actúe.
      if (fallosLatido >= 4) {
        fallosLatido = 0
        try {
          sock.end(undefined)
        } catch {}
      }
    }
  }, HEARTBEAT_MS)
}

function programarReconexion(motivo) {
  if (apagando) return
  const indice = Math.min(intentosReconexion, BACKOFF.length - 1)
  const espera = BACKOFF[indice] * 1000
  intentosReconexion += 1
  logEvento("BOT PRINCIPAL", `${motivo}: reconectando en ${espera / 1000}s (intento ${intentosReconexion})`, "warn")
  clearTimeout(temporizadorReconexion)
  temporizadorReconexion = setTimeout(() => {
    iniciarPrincipal().catch((error) => {
      logError("BOT PRINCIPAL", error, "reconexión")
      programarReconexion("fallo al reconectar")
    })
  }, espera)
}

function limpiarCaches() {
  const ahora = Date.now()
  for (const [id, tiempo] of idsPropios) {
    if (ahora - tiempo > TTL_IDS_PROPIOS_MS) idsPropios.delete(id)
  }
  if (idsPropios.size > 4000) idsPropios.clear()
  if (metaGrupos.size > 200) metaGrupos.clear()
  if (mensajes.size > 500) {
    const sobrantes = mensajes.size - 500
    let borrados = 0
    for (const id of mensajes.keys()) {
      mensajes.delete(id)
      borrados += 1
      if (borrados >= sobrantes) break
    }
  }
}

async function iniciarPrincipal() {
  const token = `p${Date.now()}${Math.random().toString(36).slice(2, 6)}`
  tokenSocket = token
  const carpeta = carpetaSesionPrincipal()
  const { state, saveCreds } = await useMultiFileAuthState(carpeta)
  let version
  try {
    const r1 = await fetchLatestWaWebVersion()
    if (r1?.isLatest && Array.isArray(r1?.version)) version = r1.version
    else {
      const r2 = await fetchLatestBaileysVersion()
      if (r2?.isLatest && Array.isArray(r2?.version)) version = r2.version
    }
  } catch {}

  const sock = makeWASocket({
    version,
    auth: {
      creds: state.creds,
      keys: makeCacheableSignalKeyStore(state.keys, pino({ level: "silent" }))
    },
    logger: pino({ level: "silent" }),
    browser: ["୲୳ EʀᴢᴀBᴏᴛ-MD/OFC", "Chrome", VERSION_BOT],
    markOnlineOnConnect: false,
    syncFullHistory: false,
    generateHighQualityLinkPreview: false,
    shouldIgnoreJid: (jid) => jid === "status@broadcast" || (typeof jid === "string" && jid.endsWith("@newsletter")),
    cachedGroupMetadata: async (jid) => metaGrupos.get(jid),
    keepAliveIntervalMs: 30000,
    connectTimeoutMs: 90000,
    defaultQueryTimeoutMs: 60000
  })

  if (sockPrincipal && sockPrincipal !== sock) {
    try {
      sockPrincipal.end(undefined)
    } catch {}
  }
  sockPrincipal = sock
  registrarEventosGrupo(sock, "BOT PRINCIPAL")
  subbots.registrarSockAvisos(sock)
  registrarSockAvisosCanal(sock, { subbots })
  envolverEnvioCanal(sock, {
    alEnviar: (respuesta) => {
      if (respuesta?.key?.id) {
        idsPropios.set(String(respuesta.key.id), Date.now())
        if (idsPropios.size > 5000) idsPropios.clear()
      }
    }
  })

  const envioBase = sock.sendMessage.bind(sock)
  sock.sendMessage = async (...args) => {
    const resultado = await envioBase(...args)
    if (resultado?.key?.id) mensajes.set(resultado.key.id, args[1] || {})
    logEnvio({ instancia: "BOT PRINCIPAL", destino: args[0], contenido: args[1] })
    return resultado
  }

  sock.ev.on("creds.update", saveCreds)

  sock.ev.on("connection.update", async (actualizacion) => {
    if (tokenSocket !== token) return
    const { connection, lastDisconnect, qr } = actualizacion
    if (qr && !state.creds?.registered) await mostrarQrEnTerminal(qr)
    if (connection === "open") {
      intentosReconexion = 0
      clearTimeout(temporizadorReconexion)
      iniciarHeartbeat(sock)
      const propio = String(sock.user?.id || "").split(":")[0].split("@")[0]
      logEvento("BOT PRINCIPAL", `conectado como +${propio} ✅`, "ok")
      logActivo({ numero: propio, version: VERSION_BOT, subbots: subbots.total() })
      iniciarAvisosCanal(sock, { subbots })
      return
    }
    if (connection !== "close") return
    detenerHeartbeat()
    const codigo = lastDisconnect?.error?.output?.statusCode
    const motivo = lastDisconnect?.error?.message || "sin detalle"
    logEvento("BOT PRINCIPAL", `desconectado (${codigo ?? "sin código"}) ${motivo}`, "warn")
    const registrada = Boolean(state.creds?.registered)
    if (registrada && (codigo === DisconnectReason.loggedOut || codigo === 401 || codigo === DisconnectReason.forbidden || codigo === 403)) {
      logEvento("BOT PRINCIPAL", "sesión cerrada desde el teléfono: no se reconecta automáticamente", "error")
      return
    }
    if (codigo === DisconnectReason.restartRequired || codigo === 515) {
      await new Promise((resolver) => setTimeout(resolver, 500))
    }
    programarReconexion("conexión cerrada")
  })

  sock.ev.on("messages.upsert", async (evento) => {
    const tipo = evento?.type
    if (tipo !== "notify" && tipo !== "append") return
    for (const mensaje of evento.messages || []) {
      if (mensaje?.key?.id && idsPropios.has(String(mensaje.key.id))) continue
      // Los mensajes escritos desde el telefono de la propia cuenta del bot
      // llegan como "append" (sincronizacion entre dispositivos). Se procesan
      // los propios que traen un comando: asi el bot oficial responde en su
      // chat, en privado o en grupos. El resto del "append" se ignora.
      if (tipo === "append") {
        if (!mensaje?.key?.fromMe) continue
        const cuerpo = extraerTexto(desenvuelto(mensaje?.message)).trim()
        if (!cuerpo || !PREFIJOS_TEXTO.includes(cuerpo[0])) continue
      }
      if (mensaje?.key?.id && mensaje?.message) {
        mensajes.set(mensaje.key.id, mensaje.message)
      }
      logEntrante({ instancia: "BOT PRINCIPAL", mensaje })
      procesarMensaje(sock, mensaje, { instancia: "BOT PRINCIPAL", subbotManager: subbots }).catch((error) =>
        logError("BOT PRINCIPAL", error, "messages.upsert")
      )
    }
  })

  return sock
}

function registrarErrorGlobal(tipo, error) {
  erroresGlobales += 1
  logError("PROCESO", error, tipo)
  if (erroresGlobales % 100 === 0) {
    logSistema(`${erroresGlobales} errores capturados: el proceso sigue vivo (sin reinicio forzado)`)
    limpiarCaches()
  }
}

function cierreOrdenado(senal) {
  if (apagando) return
  apagando = true
  logSistema(`Señal ${senal}: guardando base de datos y cerrando sockets`)
  try {
    guardarDB()
  } catch {}
  clearTimeout(temporizadorReconexion)
  detenerHeartbeat()
  if (limpiezaTimer) {
    clearInterval(limpiezaTimer)
    limpiezaTimer = null
  }
  subbots.prepararApagado()
  try {
    sockPrincipal?.end(undefined)
  } catch {}
  setTimeout(() => process.exit(0), 1200)
}

function cargarEnv() {
  try {
    const envPath = path.join(RAIZ, ".env")
    if (!fs.existsSync(envPath)) return
    const contenido = fs.readFileSync(envPath, "utf8")
    for (const linea of contenido.split(/\r?\n/)) {
      const m = linea.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/)
      if (!m) continue
      const key = m[1]
      let val = m[2].trim()
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) val = val.slice(1, -1)
      if (process.env[key] === undefined) process.env[key] = val
    }
  } catch {}
}

async function arrancar() {
  cargarEnv()
  process.on("uncaughtException", (error) => registrarErrorGlobal("uncaughtException", error))
  process.on("unhandledRejection", (error) => registrarErrorGlobal("unhandledRejection", error))
  process.on("SIGINT", () => cierreOrdenado("SIGINT"))
  process.on("SIGTERM", () => cierreOrdenado("SIGTERM"))

  logBanner()
  fs.mkdirSync(CARPETA_SESIONES, { recursive: true })
  obtenerDB()
  await cargarComandos(CARPETA_COMANDOS)

  limpiezaTimer = setInterval(limpiarCaches, LIMPIEZA_MS)
  if (typeof limpiezaTimer.unref === "function") limpiezaTimer.unref()

  logArranque({
    version: VERSION_BOT,
    prefijos: PREFIJOS_TEXTO,
    comandos: comandosDisponibles().length,
    subbots: subbots.total()
  })

  subbots.autoarrancar().catch((error) => logError("SUB-BOTS", error, "autoarranque"))
  await iniciarPrincipal()
  iniciarPanelWeb(() => sockPrincipal, comandosDisponibles)
}

arrancar().catch((error) => {
  logError("ARRANQUE", error, "iniciando el bot")
  setTimeout(() => {
    iniciarPrincipal().catch((fallo) => {
      logError("ARRANQUE", fallo, "reconexión")
      programarReconexion("arranque fallido")
    })
  }, 3000)
})
