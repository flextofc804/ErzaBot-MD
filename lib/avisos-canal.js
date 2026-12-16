import os from "os"
import { obtenerDB, guardarDB } from "./db.js"
import { CANAL_JID } from "../config.js"
import { logEvento, logError } from "./logger.js"

const INTERVALO_ESTADO_MS = 24 * 60 * 60 * 1000
const REINTENTO_ESTADO_MS = 15 * 60 * 1000
const AVISO_SUBBOT_TTL_MS = 10 * 60 * 1000
const SEPARADOR = "┈".repeat(18)

let sockCanal = null
let gestorSubbots = null
let temporizador = null
let enviandoEstado = false
const subbotsAvisados = new Map()
let vigilanciaSubbots = null
let baseSubbots = false
const estadoSubbots = new Map()
const subbotsArranque = new Set()

function ajustes() {
  const db = obtenerDB()
  if (!db.settings || typeof db.settings !== "object") db.settings = {}
  if (!db.settings.avisoCanal || typeof db.settings.avisoCanal !== "object") {
    db.settings.avisoCanal = { activo: false, ultimoEstado: 0 }
  }
  return db.settings.avisoCanal
}

export function estadoAvisoCanal() {
  const actual = ajustes()
  return { activo: actual.activo === true, ultimoEstado: Number(actual.ultimoEstado) || 0 }
}

export function avisosCanalActivos() {
  return estadoAvisoCanal().activo
}

export function registrarSockAvisosCanal(sock, { subbots = null } = {}) {
  if (sock) sockCanal = sock
  if (subbots) gestorSubbots = subbots
  iniciarVigilanciaSubbots()
}

function revisarSubbots() {
  if (!gestorSubbots || typeof gestorSubbots.listar !== "function") return
  let lista = []
  try {
    lista = gestorSubbots.listar() || []
  } catch {
    return
  }
  const vistos = new Set()
  for (const sub of lista) {
    const numero = String(sub?.numero || "").replace(/[^0-9]/g, "")
    if (!numero) continue
    vistos.add(numero)
    const conectado = Boolean(sub?.conectado)
    const previo = estadoSubbots.get(numero)
    estadoSubbots.set(numero, { conectado, desde: Number(sub?.desde) || Date.now() })
    if (!baseSubbots) {
      if (conectado) subbotsArranque.delete(numero)
      else subbotsArranque.add(numero)
      continue
    }
    if (!conectado) continue
    if (!previo?.conectado) {
      if (subbotsArranque.has(numero)) {
        subbotsArranque.delete(numero)
        continue
      }
      avisarSubbotConectadoCanal(numero, sub?.desde).catch(() => {})
    }
  }
  for (const numero of [...estadoSubbots.keys()]) {
    if (!vistos.has(numero)) estadoSubbots.delete(numero)
  }
  baseSubbots = true
}

function iniciarVigilanciaSubbots() {
  if (vigilanciaSubbots) return
  revisarSubbots()
  vigilanciaSubbots = setInterval(revisarSubbots, 2000)
  if (typeof vigilanciaSubbots.unref === "function") vigilanciaSubbots.unref()
}

function formatoNumero(numero) {
  const d = String(numero ?? "").replace(/[^0-9]/g, "")
  if (!d) return "-"
  if (d.startsWith("549") && d.length > 4) return `+54 9 ${d.slice(3)}`
  if (d.startsWith("54") && d.length > 2) return `+54 ${d.slice(2)}`
  return `+${d}`
}

function formatearTiempo(segundos) {
  const s = Math.max(0, Math.floor(segundos))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const seg = s % 60
  return `${h}h ${m}m ${seg}s`
}

function formatearActivo() {
  const total = Math.floor(process.uptime())
  const dias = Math.floor(total / 86400)
  const horas = Math.floor((total % 86400) / 3600)
  const minutos = Math.floor((total % 3600) / 60)
  if (dias > 0) return `${dias}d ${horas}h`
  if (horas > 0) return `${horas}h ${minutos}m`
  return `${minutos}m`
}

function formatearRam() {
  const usadoMb = Math.round(process.memoryUsage().rss / 1024 / 1024)
  const totalGb = os.totalmem() / 1024 / 1024 / 1024
  const total = totalGb >= 10 ? Math.round(totalGb) : Math.round(totalGb * 10) / 10
  return `${usadoMb} MB / ${total} GB`
}

function horaArgentina() {
  try {
    return new Intl.DateTimeFormat("es-AR", {
      timeZone: "America/Argentina/Buenos_Aires",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false
    }).format(new Date())
  } catch {
    return new Date().toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false })
  }
}

export function textoSubbotConectado(numero, desde = Date.now()) {
  const segundos = Math.max(1, Math.floor((Date.now() - Number(desde || Date.now())) / 1000))
  return [
    "🎄「 ✦ 𝐒𝐔𝐁𝐁𝐎𝐓 𝐂𝐎𝐍𝐄𝐂𝐓𝐀𝐃𝐎 ✦ 」",
    `🎅 𝐍𝐮𝐦𝐞𝐫𝐨 » ${formatoNumero(numero)}`,
    "🎁 𝐄𝐬𝐭𝐚𝐝𝐨 » ✅ En línea",
    `⛄ 𝐓𝐢𝐞𝐦𝐩𝐨 » ${formatearTiempo(segundos)}`,
    "( :̲̅:̲̅:[̲̅:★:]̲̅:̲̅:̲̅:̲̅ )",
    "✦ 𝐆𝐫𝐚𝐜𝐢𝐚𝐬 𝐩𝐨𝐫 𝐬𝐮𝐦𝐚𝐫𝐭𝐞 ✦"
  ].join("\n")
}

export function textoEstadoServidor({ ping = null, cpu = 0 } = {}) {
  const conectados = typeof gestorSubbots?.conectados === "function" ? gestorSubbots.conectados() : 0
  const total = typeof gestorSubbots?.total === "function" ? gestorSubbots.total() : 0
  return [
    "🗽⃢⃢🗿「 ✦ 𝐄𝐒𝐓𝐀𝐃𝐎 𝐃𝐄𝐋 𝐒𝐄𝐑𝐕𝐈𝐃𝐎𝐑 ✦ 」🗽⃢⃢🗿",
    `🎄 𝐀𝐜𝐭𝐢𝐯𝐨 » ${formatearActivo()}`,
    `🎅 𝐏𝐢𝐧𝐠 » ${ping == null ? "—" : `${ping} ms`}`,
    `🎁 𝐑𝐀𝐌 » ${formatearRam()}`,
    `❄️ 𝐂𝐏𝐔 » ${Math.round(Number(cpu) || 0)} %`,
    `⛄ 𝐒𝐮𝐛𝐛𝐨𝐭𝐬 » ${conectados} / ${total}`,
    `🕒 𝐀𝐜𝐭𝐮𝐚𝐥𝐢𝐳𝐚𝐝𝐨 » ${horaArgentina()}`,
    SEPARADOR,
    "✦ 𝐄𝐫𝐳𝐚𝐁𝐨𝐭-𝐌𝐃/𝐎𝐅𝐂 ✦"
  ].join("\n")
}

async function medirPing(sock) {
  if (!sock?.sendPresenceUpdate) return null
  const inicio = Date.now()
  try {
    await Promise.race([
      sock.sendPresenceUpdate("available"),
      new Promise((_, rechazar) => setTimeout(() => rechazar(new Error("timeout")), 2500))
    ])
    return Math.max(1, Date.now() - inicio)
  } catch {
    return null
  }
}

async function medirCpu() {
  try {
    const nucleos = Math.max(1, os.cpus().length)
    const inicioUso = process.cpuUsage()
    const inicio = process.hrtime.bigint()
    await new Promise((resolver) => setTimeout(resolver, 180))
    const finUso = process.cpuUsage(inicioUso)
    const transcurrido = Number(process.hrtime.bigint() - inicio) / 1000
    if (!transcurrido) return 0
    const porcentaje = ((finUso.user + finUso.system) / transcurrido / nucleos) * 100
    return Math.min(100, Math.max(0, Math.round(porcentaje)))
  } catch {
    return 0
  }
}

async function publicar(texto, sock = null) {
  const cliente = sock || sockCanal
  if (!CANAL_JID || !cliente?.sendMessage) return false
  try {
    await cliente.sendMessage(CANAL_JID, { text: texto })
    return true
  } catch (error) {
    logError("AVISOS CANAL", error, "publicando en el canal")
    return false
  }
}

export async function publicarEstadoServidor(sock = null) {
  const cliente = sock || sockCanal
  if (!cliente?.sendMessage) return false
  const [ping, cpu] = await Promise.all([medirPing(cliente), medirCpu()])
  return publicar(textoEstadoServidor({ ping, cpu }), cliente)
}

export async function avisarSubbotConectadoCanal(numero, desde = Date.now()) {
  if (!avisosCanalActivos()) return false
  const clave = String(numero || "").replace(/[^0-9]/g, "")
  if (!clave) return false
  const marca = subbotsAvisados.get(clave) || 0
  if (Date.now() - marca < AVISO_SUBBOT_TTL_MS) return false
  if (subbotsAvisados.size > 500) subbotsAvisados.clear()
  subbotsAvisados.set(clave, Date.now())
  const ok = await publicar(textoSubbotConectado(clave, desde))
  if (!ok) subbotsAvisados.delete(clave)
  return ok
}

function programarSiguiente(esperaForzada = null) {
  if (temporizador) {
    clearTimeout(temporizador)
    temporizador = null
  }
  const actual = ajustes()
  if (!actual.activo) return
  const ultimo = Number(actual.ultimoEstado) || 0
  const espera =
    esperaForzada != null
      ? Math.max(1000, esperaForzada)
      : Math.max(1000, INTERVALO_ESTADO_MS - (Date.now() - ultimo))
  temporizador = setTimeout(() => {
    temporizador = null
    enviarEstadoProgramado().catch(() => {})
  }, espera)
  if (typeof temporizador.unref === "function") temporizador.unref()
}

async function enviarEstadoProgramado() {
  if (!ajustes().activo) return false
  if (enviandoEstado) return false
  enviandoEstado = true
  let ok = false
  try {
    ok = await publicarEstadoServidor()
    if (ok) {
      if (ajustes().activo) {
        ajustes().ultimoEstado = Date.now()
        guardarDB()
      }
      programarSiguiente()
    } else {
      programarSiguiente(REINTENTO_ESTADO_MS)
    }
  } finally {
    enviandoEstado = false
  }
  return ok
}

export async function activarAvisosCanal(sock = null, { subbots = null } = {}) {
  if (sock) sockCanal = sock
  if (subbots) gestorSubbots = subbots
  iniciarVigilanciaSubbots()
  ajustes().activo = true
  guardarDB()
  const ok = await publicarEstadoServidor()
  if (ok) {
    ajustes().ultimoEstado = Date.now()
    guardarDB()
    programarSiguiente()
    logEvento("AVISOS CANAL", "avisos activados en el canal oficial", "ok")
  } else {
    ajustes().activo = false
    guardarDB()
    if (temporizador) {
      clearTimeout(temporizador)
      temporizador = null
    }
  }
  return ok
}

export function desactivarAvisosCanal() {
  const actual = ajustes()
  actual.activo = false
  guardarDB()
  if (temporizador) {
    clearTimeout(temporizador)
    temporizador = null
  }
  logEvento("AVISOS CANAL", "avisos desactivados", "warn")
  return true
}

export function iniciarAvisosCanal(sock = null, { subbots = null } = {}) {
  if (sock) sockCanal = sock
  if (subbots) gestorSubbots = subbots
  iniciarVigilanciaSubbots()
  const actual = ajustes()
  if (temporizador) {
    clearTimeout(temporizador)
    temporizador = null
  }
  if (!actual.activo) return
  const ultimo = Number(actual.ultimoEstado) || 0
  if (!ultimo || Date.now() - ultimo >= INTERVALO_ESTADO_MS) {
    enviarEstadoProgramado().catch(() => {})
  } else {
    programarSiguiente()
  }
}
