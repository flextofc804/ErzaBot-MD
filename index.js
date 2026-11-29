import makeWASocket, {
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  DisconnectReason,
  Browsers,
  makeCacheableSignalKeyStore
} from "@whiskeysockets/baileys"
import pino from "pino"
import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"
import QRCode from "qrcode"
import { OWNER_NUMERO, CANAL_JID, CANAL_NOMBRE } from "./config.js"
import { obtenerDB, guardarDB } from "./lib/db.js"
import { cargarComandos, procesarMensaje, comandosDisponibles } from "./lib/handler.js"
import subbots from "./lib/subbotManager.js"
import { logArranque, logEvento, logError, logSistema } from "./lib/logger.js"

const RAIZ = path.dirname(fileURLToPath(import.meta.url))
const CARPETA_COMANDOS = path.join(RAIZ, "comandos")
const CARPETA_SESIONES = path.join(RAIZ, "sessions")
const SESION_PRINCIPAL = path.join(CARPETA_SESIONES, "principal")
const SESION_HEREDADA = path.join(RAIZ, "zenith_session")
const VERSION_BOT = "2.0.0"
const PREFIJOS_TEXTO = "# $ % & / . ! ? ;"
const BACKOFF = [3, 6, 12, 24, 48, 60]
const MAX_ERRORES_GLOBALES = 50

let sockPrincipal = null
let tokenSocket = null
let intentosReconexion = 0
let temporizadorReconexion = null
let apagando = false
let erroresGlobales = 0
const idsPropios = new Set()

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

function envolverEnvio(sock) {
  const enviarOriginal = sock.sendMessage.bind(sock)
  sock.sendMessage = async (jid, contenido, extra) => {
    let payload = contenido
    if (
      CANAL_JID &&
      payload &&
      typeof payload === "object" &&
      !payload.react &&
      !payload.delete &&
      !payload.edit &&
      !payload.sticker &&
      (payload.text || payload.image || payload.video || payload.audio || payload.document)
    ) {
      payload = {
        ...payload,
        contextInfo: {
          ...(payload.contextInfo || {}),
          isForwarded: true,
          forwardingScore: 999,
          forwardedNewsletterMessageInfo: {
            newsletterJid: CANAL_JID,
            newsletterName: CANAL_NOMBRE || "Canal Oficial",
            serverMessageId: 100
          }
        }
      }
    }
    const respuesta = await enviarOriginal(jid, payload, extra)
    if (respuesta?.key?.id) {
      idsPropios.add(String(respuesta.key.id))
      if (idsPropios.size > 5000) idsPropios.clear()
    }
    return respuesta
  }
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

async function iniciarPrincipal() {
  const token = `p${Date.now()}${Math.random().toString(36).slice(2, 6)}`
  tokenSocket = token
  const carpeta = carpetaSesionPrincipal()
  const { state, saveCreds } = await useMultiFileAuthState(carpeta)
  const { version } = await fetchLatestBaileysVersion()

  const sock = makeWASocket({
    version,
    auth: {
      creds: state.creds,
      keys: makeCacheableSignalKeyStore(state.keys, pino({ level: "silent" }))
    },
    logger: pino({ level: "silent" }),
    browser: ["୲୳ EʀᴢᴀBᴏᴛ-MD/OFC", "Chrome", VERSION_BOT],
    markOnlineOnConnect: false,
    syncFullHistory: false
  })

  sockPrincipal = sock
  subbots.registrarSockAvisos(sock)
  envolverEnvio(sock)

  sock.ev.on("creds.update", saveCreds)

  sock.ev.on("connection.update", async (actualizacion) => {
    if (tokenSocket !== token) return
    const { connection, lastDisconnect, qr } = actualizacion
    if (qr && !state.creds?.registered) await mostrarQrEnTerminal(qr)
    if (connection === "open") {
      intentosReconexion = 0
      clearTimeout(temporizadorReconexion)
      logEvento("BOT PRINCIPAL", `conectado como +${String(sock.user?.id || "").split(":")[0].split("@")[0]} ✅`, "ok")
      return
    }
    if (connection !== "close") return
    const codigo = lastDisconnect?.error?.output?.statusCode
    const motivo = lastDisconnect?.error?.message || "sin detalle"
    logEvento("BOT PRINCIPAL", `desconectado (${codigo ?? "sin código"}) ${motivo}`, "warn")
    if (codigo === DisconnectReason.loggedOut || codigo === 401 || codigo === 403 || codigo === DisconnectReason.forbidden) {
      logEvento("BOT PRINCIPAL", "sesión cerrada desde el teléfono: no se reconecta automáticamente", "error")
      return
    }
    programarReconexion("conexión cerrada")
  })

  sock.ev.on("messages.upsert", async (evento) => {
    if (evento?.type !== "notify") return
    for (const mensaje of evento.messages || []) {
      if (mensaje?.key?.id && idsPropios.has(String(mensaje.key.id))) continue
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
  if (erroresGlobales >= MAX_ERRORES_GLOBALES) {
    logSistema(`Se acumularon ${erroresGlobales} errores globales: reiniciando proceso para limpiar estado`)
    process.exit(1)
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
  subbots.prepararApagado()
  try {
    sockPrincipal?.end(undefined)
  } catch {}
  setTimeout(() => process.exit(0), 800)
}

async function arrancar() {
  process.on("uncaughtException", (error) => registrarErrorGlobal("uncaughtException", error))
  process.on("unhandledRejection", (error) => registrarErrorGlobal("unhandledRejection", error))
  process.on("SIGINT", () => cierreOrdenado("SIGINT"))
  process.on("SIGTERM", () => cierreOrdenado("SIGTERM"))

  fs.mkdirSync(CARPETA_SESIONES, { recursive: true })
  obtenerDB()
  await cargarComandos(CARPETA_COMANDOS)

  logArranque({
    version: VERSION_BOT,
    prefijos: PREFIJOS_TEXTO,
    comandos: comandosDisponibles().length,
    subbots: subbots.total()
  })

  await subbots.autoarrancar()
  await iniciarPrincipal()
}

arrancar().catch((error) => {
  logError("ARRANQUE", error, "iniciando el bot")
  process.exit(1)
})
