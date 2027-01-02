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
import { execSync } from "node:child_process"
import QRCode from "qrcode"
import { obtenerDB, guardarDB } from "./lib/db.js"
import { envolverEnvioCanal, resolverCanal } from "./lib/canal.js"
import { cargarComandos, procesarMensaje, comandosDisponibles, desenvuelto, extraerTexto } from "./lib/handler.js"
import subbots from "./lib/subbotManager.js"
import { iniciarPanelWeb } from "./web/panel.js"
import { logBanner, logArranque, logActivo, logEvento, logError, logSistema, logEnvio, logEntrante, esErrorIgnorable, horaActual } from "./lib/logger.js"
import { registrarEventosGrupo } from "./lib/eventos-grupo.js"
import { crearPresencia } from "./lib/presencia.js"
import { iniciarRecolectorTemporales } from "./lib/tmp-dir.js"
import { esperaReconexion, motivoCierre } from "./lib/conexionEstado.js"
import { usarActividad, registrarMensaje, registrarRespuesta, registrarSesionGuardada, volcarAhora as volcarActividad } from "./lib/actividadInstancia.js"

const RAIZ = path.dirname(fileURLToPath(import.meta.url))
const CARPETA_COMANDOS = path.join(RAIZ, "comandos")
const CARPETA_SESIONES = path.join(RAIZ, "sessions")
const SESION_PRINCIPAL = path.join(CARPETA_SESIONES, "principal")
const SESION_HEREDADA = path.join(RAIZ, "zenith_session")
const VERSION_BOT = "2.1.0"
let COMMIT_BOT = "desconocido"
try { COMMIT_BOT = execSync("git rev-parse --short HEAD", { cwd: RAIZ, encoding: "utf8", timeout: 5000 }).trim() } catch {}
logSistema(`Commit del bot: ${COMMIT_BOT}`)
const PREFIJOS_TEXTO = "# $ % & / . ! ? ;"
usarActividad("principal")
const LIMPIEZA_MS = 10 * 60 * 1000
const TTL_IDS_PROPIOS_MS = 5 * 60 * 1000

let sockPrincipal = null
let presenciaPrincipal = null
let watchdogTimer = null
let tokenSocket = null
let temporizadorReconexion = null
let yaAvisoConectado = false
let limpiezaTimer = null
let apagando = false
let erroresGlobales = 0
const idsPropios = new Map()
const metaGrupos = new Map()
const mensajes = new Map()

// Listeners propios que se registran en cada socket. Al reconectar se sacan del
// socket viejo para no acumular listeners ni procesar eventos dos veces.
const EVENTOS_SOCKET = ["creds.update", "connection.update", "messages.upsert", "chats.phoneNumberShare", "group-participants.update"]
function soltarListeners(socket) {
  try {
    if (!socket?.ev) return
    if (typeof socket.ev.removeAllListeners === "function") {
      for (const nombre of EVENTOS_SOCKET) socket.ev.removeAllListeners(nombre)
    }
  } catch {}
}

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

let fallosRedPrincipal = 0
let principalReconexiones = 0
let sesionPrincipalCerrada = false
let errorPrincipal = null

function programarReconexion(espera) {
  if (apagando || sesionPrincipalCerrada) return
  let retraso = espera
  if (typeof retraso !== "number" || retraso < 0) {
    retraso = esperaReconexion(fallosRedPrincipal)
    fallosRedPrincipal += 1
  }
  const numP = String(sockPrincipal?.user?.id || subbots.estadoPrincipal().numero || "").split(":")[0].split("@")[0]
  logEvento("BOT PRINCIPAL", `+${numP || "?"} reconexión en ${Math.round(retraso / 1000)}s · motivo: ${errorPrincipal?.motivo || "red/timeout"} · ${horaActual()}`)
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
  if (sesionPrincipalCerrada) {
    logEvento("BOT PRINCIPAL", "la sesión requiere revincular (código rechazado): no se reintenta en bucle", "error")
    return null
  }
  const token = `p${Date.now()}${Math.random().toString(36).slice(2, 6)}`
  tokenSocket = token
  subbots.actualizarPrincipal({ estado: "conectando", conectado: false, presenciaOk: false })
  const carpeta = carpetaSesionPrincipal()
  const { state, saveCreds } = await useMultiFileAuthState(carpeta)
  let version
  try {
    // Con límite de 8 s: si la consulta de versión se cuelga, el bot arranca igual.
    const conLimite = (promesa) =>
      Promise.race([
        promesa,
        new Promise((_, rechazar) => setTimeout(() => rechazar(new Error("tiempo de espera agotado")), 8000))
      ])
    const r1 = await conLimite(fetchLatestWaWebVersion())
    if (r1?.isLatest && Array.isArray(r1?.version)) version = r1.version
    else {
      const r2 = await conLimite(fetchLatestBaileysVersion())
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
    browser: ["୲୳ ᴇʀᴢᴀʙᴏᴛ-ᴍᴅ/OFC", "Chrome", VERSION_BOT],
    // false a propósito: la presencia "available" la maneja lib/presencia.js
    // (al conectar y renovándola cada 5 minutos), no Baileys solo.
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
      presenciaPrincipal?.alCerrar("socket reemplazado")
    } catch {}
    soltarListeners(sockPrincipal)
    try {
      sockPrincipal.end(undefined)
    } catch {}
  }
  sockPrincipal = sock
  const presencia = crearPresencia({
    sock,
    etiqueta: "BOT PRINCIPAL",
    numero: () => String(sock.user?.id || "").split(":")[0].split("@")[0]
  })
  presenciaPrincipal = presencia
  registrarEventosGrupo(sock, "BOT PRINCIPAL")
  subbots.registrarSockAvisos(sock)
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
    let resultado
    try {
      resultado = await envioBase(...args)
    } catch (error) {
      logError("BOT PRINCIPAL", error, `enviando mensaje a ${String(args[0] || "destino")}`)
      throw error
    }
    if (resultado?.key?.id) {
      mensajes.set(resultado.key.id, args[1] || {})
      idsPropios.set(String(resultado.key.id), Date.now())
      if (idsPropios.size > 5000) idsPropios.clear()
    }
    logEnvio({ instancia: "BOT PRINCIPAL", destino: args[0], contenido: args[1] })
    registrarRespuesta()
    return resultado
  }

  sock.ev.on("creds.update", async () => {
    if (tokenSocket !== token) return
    try {
      await saveCreds()
      registrarSesionGuardada()
    } catch (error) {
      logError("BOT PRINCIPAL", error, "guardando credenciales")
      throw error
    }
  })

  sock.ev.on("connection.update", async (actualizacion) => {
    if (tokenSocket !== token) return
    const { connection, lastDisconnect, qr } = actualizacion
    if (connection === "close" && presenciaPrincipal === presencia) presenciaPrincipal = null
    if (qr && !state.creds?.registered) await mostrarQrEnTerminal(qr)
    if (connection === "open") {
      clearTimeout(temporizadorReconexion)
      fallosRedPrincipal = 0
      const propio = String(sock.user?.id || "").split(":")[0].split("@")[0]
      subbots.actualizarPrincipal({
        numero: propio,
        conectado: true,
        estado: "abierto",
        codigoCierre: null,
        presenciaOk: false,
        reconexiones: principalReconexiones
      })
      logEvento("BOT PRINCIPAL", `socket abierto (conexión WhatsApp) como +${propio}`)
      resolverCanal(sock).catch(() => {})
      if (!yaAvisoConectado) {
        yaAvisoConectado = true
        logActivo({ numero: propio, version: VERSION_BOT, subbots: subbots.total() })
      }
      // Primero presencia; recién si WhatsApp la acepta se dice "listo ✅ en línea".
      presencia
        .alConectar()
        .then((ok) => {
          if (tokenSocket !== token) return
          subbots.actualizarPrincipal({ presenciaOk: Boolean(ok) })
          if (ok) logEvento("BOT PRINCIPAL", `listo ✅ en línea (+${propio})`, "ok")
          else logEvento("BOT PRINCIPAL", "socket abierto pero sendPresenceUpdate falló: NO está marcado en línea", "error")
        })
        .catch((error) => {
          subbots.actualizarPrincipal({ presenciaOk: false })
          logError("BOT PRINCIPAL", error, "presencia al conectar")
        })
      return
    }
    if (connection !== "close") return
    presencia.alCerrar("conexión cerrada")
    const codigo = lastDisconnect?.error?.output?.statusCode
    const motivo = motivoCierre(codigo)
    errorPrincipal = { codigo: codigo ?? null, motivo: motivo.texto, hora: horaActual(), t: Date.now() }
    logEvento("BOT PRINCIPAL", `connection.update: conexión cerrada (código ${codigo ?? "sin código"} · ${motivo.texto})`)
    if (motivo.tipo === "rechazo") {
      sesionPrincipalCerrada = true
      subbots.actualizarPrincipal({
        conectado: false,
        estado: "cerrado",
        codigoCierre: codigo ?? null,
        ultimoError: errorPrincipal,
        presenciaOk: false
      })
      logEvento("BOT PRINCIPAL", `WhatsApp rechazó la sesión (código ${codigo}): no reintento en bucle. Hay que revincular el principal.`, "error")
      return
    }
    if (motivo.tipo === "conflicto") {
      sesionPrincipalCerrada = true
      subbots.actualizarPrincipal({
        conectado: false,
        estado: "conflicto",
        codigoCierre: codigo ?? 440,
        ultimoError: errorPrincipal,
        presenciaOk: false
      })
      logEvento("BOT PRINCIPAL", "conflicto (código 440): la sesión se abrió en otro lado; no reconecto para no pelear. Cerrá la otra sesión y reiniciá el bot.", "warn")
      return
    }
    principalReconexiones += 1
    subbots.actualizarPrincipal({
      conectado: false,
      estado: "reconectando",
      codigoCierre: codigo ?? null,
      ultimoError: errorPrincipal,
      presenciaOk: false,
      reconexiones: principalReconexiones
    })
    programarReconexion()
  })

  sock.ev.on("messages.upsert", async (evento) => {
    if (tokenSocket !== token) return
    const tipo = evento?.type
    if (tipo !== "notify" && tipo !== "append") return
    if ((evento.messages || []).some((m) => m?.key && !m.key.fromMe)) {
      presencia.alRecibir().catch(() => {})
    }
    for (const m of evento.messages || []) {
      if (m?.key && !m.key.fromMe) registrarMensaje()
    }
    for (const mensaje of evento.messages || []) {
      if (mensaje?.key?.fromMe && mensaje?.key?.id && idsPropios.has(String(mensaje.key.id))) continue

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
  try {
    volcarActividad()
  } catch {}
  clearTimeout(temporizadorReconexion)
  if (limpiezaTimer) {
    clearInterval(limpiezaTimer)
    limpiezaTimer = null
  }
  subbots.prepararApagado()
  soltarListeners(sockPrincipal)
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
  logSistema(`Proceso iniciado (PID ${process.pid})`)
  fs.mkdirSync(CARPETA_SESIONES, { recursive: true })
  obtenerDB()
  await cargarComandos(CARPETA_COMANDOS)
  // Limpia temporales de más de 1 hora (tmp, temp_viewonce, yt-tmp). No toca sessions/.
  try {
    iniciarRecolectorTemporales()
  } catch (error) {
    logError("PROCESO", error, "limpieza de temporales")
  }

  limpiezaTimer = setInterval(limpiarCaches, LIMPIEZA_MS)
  if (typeof limpiezaTimer.unref === "function") limpiezaTimer.unref()

  // Watchdog del principal: mismo criterio que los sub-bots (15 min sin poder
  // enviar presencia con el socket abierto = reconectar).
  watchdogTimer = setInterval(() => {
    if (apagando || sesionPrincipalCerrada) return
    if (!sockPrincipal?.user || !presenciaPrincipal?.estaAbierto()) return
    const ultimo = presenciaPrincipal.ultimoEnvioOk()
    if (!ultimo) return
    const sinPresencia = Date.now() - ultimo
    if (sinPresencia < 15 * 60 * 1000) return
    const numP = String(sockPrincipal?.user?.id || "").split(":")[0].split("@")[0]
    errorPrincipal = { codigo: null, motivo: `watchdog: ${Math.round(sinPresencia / 60000)} min sin poder enviar presencia`, hora: horaActual(), t: Date.now() }
    logEvento("BOT PRINCIPAL", `watchdog: ${Math.round(sinPresencia / 60000)} min sin poder enviar presencia; reconecto (${horaActual()})`)
    principalReconexiones += 1
    subbots.actualizarPrincipal({ conectado: false, estado: "reconectando", ultimoError: errorPrincipal, presenciaOk: false, reconexiones: principalReconexiones })
    const viejo = sockPrincipal
    sockPrincipal = null
    tokenSocket = null
    try {
      presenciaPrincipal?.alCerrar("watchdog")
    } catch {}
    presenciaPrincipal = null
    soltarListeners(viejo)
    try {
      viejo?.end(undefined)
    } catch {}
    programarReconexion(2000)
  }, 60 * 1000)
  if (typeof watchdogTimer.unref === "function") watchdogTimer.unref()

  logArranque({
    version: VERSION_BOT,
    prefijos: PREFIJOS_TEXTO,
    comandos: comandosDisponibles().length,
    subbots: subbots.total()
  })

  subbots.autoarrancar().catch((error) => logError("SUB-BOTS", error, "autoarranque"))
  subbots.actualizarPrincipal({ estado: "conectando", conectado: false })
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
