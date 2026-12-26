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
import { logBanner, logArranque, logActivo, logEvento, logError, logSistema, logEnvio, logEntrante, esErrorIgnorable } from "./lib/logger.js"
import { registrarEventosGrupo } from "./lib/eventos-grupo.js"

const RAIZ = path.dirname(fileURLToPath(import.meta.url))
const CARPETA_COMANDOS = path.join(RAIZ, "comandos")
const CARPETA_SESIONES = path.join(RAIZ, "sessions")
const SESION_PRINCIPAL = path.join(CARPETA_SESIONES, "principal")
const SESION_HEREDADA = path.join(RAIZ, "zenith_session")
const VERSION_BOT = "2.1.0"
const PREFIJOS_TEXTO = "# $ % & / . ! ? ;"
const LIMPIEZA_MS = 10 * 60 * 1000
const TTL_IDS_PROPIOS_MS = 5 * 60 * 1000

let sockPrincipal = null
let tokenSocket = null
let temporizadorReconexion = null
let yaAvisoConectado = false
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

// Reconexión silenciosa: si WhatsApp corta el stream, se abre un socket nuevo
// al instante sin avisos ni intentos visibles. El bot sigue conectado y listo.
// Si las caídas se repiten, la espera crece hasta 30s (red).
const ESPERAS_RED_MS = [400, 800, 1500, 3000, 5000, 10000, 20000, 30000]
// Si WhatsApp rechaza la sesión (401/403), casi siempre es un cruce de
// conexiones por un reinicio. Se reintenta con la MISMA sesión guardada:
// espera creciente hasta 5 minutos y nunca se rinde ni borra la sesión.
const ESPERAS_RECHAZO_MS = [3000, 5000, 10000, 20000, 40000, 60000, 300000]
let fallosRedPrincipal = 0
let rechazosSesionPrincipal = 0

function programarReconexion(espera) {
  if (apagando) return
  let retraso = espera
  if (typeof retraso !== "number" || retraso < 0) {
    retraso = ESPERAS_RED_MS[Math.min(fallosRedPrincipal, ESPERAS_RED_MS.length - 1)]
    fallosRedPrincipal += 1
  }
  clearTimeout(temporizadorReconexion)
  temporizadorReconexion = setTimeout(() => {
    if (apagando) return
    iniciarPrincipal().catch((error) => {
      logError("BOT PRINCIPAL", error, "reconexión")
      programarReconexion()
    })
  }, retraso)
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
      clearTimeout(temporizadorReconexion)
      fallosRedPrincipal = 0
      rechazosSesionPrincipal = 0
      const propio = String(sock.user?.id || "").split(":")[0].split("@")[0]
      if (!yaAvisoConectado) {
        yaAvisoConectado = true
        logEvento("BOT PRINCIPAL", `conectado como +${propio} ✅`, "ok")
        logActivo({ numero: propio, version: VERSION_BOT, subbots: subbots.total() })
      }
      iniciarAvisosCanal(sock, { subbots })
      return
    }
    if (connection !== "close") return
    const codigo = lastDisconnect?.error?.output?.statusCode
    const registrada = Boolean(state.creds?.registered)
    const rechazo =
      codigo === DisconnectReason.loggedOut ||
      codigo === 401 ||
      codigo === DisconnectReason.forbidden ||
      codigo === 403
    if (registrada && rechazo) {
      rechazosSesionPrincipal += 1
      const espera = ESPERAS_RECHAZO_MS[Math.min(rechazosSesionPrincipal - 1, ESPERAS_RECHAZO_MS.length - 1)]
      // Un 401 suelto casi siempre es un cruce de conexiones (reinicio de red
      // o del servidor): se reintenta con la misma sesión. Nunca se rinde.
      if (rechazosSesionPrincipal === 3) {
        logEvento("BOT PRINCIPAL", "WhatsApp rechazó la sesión: se sigue intentando con la sesión guardada", "error")
      }
      programarReconexion(espera)
      return
    }
    // Cualquier otro cierre (500, 428, red, etc.): se reabre el socket en
    // silencio. No se avisa ni se cuenta como intento.
    programarReconexion()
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
  if (esErrorIgnorable(error)) return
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
