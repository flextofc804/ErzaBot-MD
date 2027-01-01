// ---------- CONTADOR DE MENSAJES POR GRUPO ----------
// Guarda en database.json, dentro de cada grupo, cuántos mensajes y comandos
// mandó cada persona por día:
//   groups[<jid del grupo>].msgCount = { "2026-12-26": { "<jid>": [mensajes, comandos] } }
// Solo se guardan 9 días: alcanza para el top de los últimos 7 días.
// El guardado se hace como mucho cada pocos segundos para no trabar el bot.
import { obtenerDB, guardarDB } from "./db.js"

export const DIAS_TOP = 7
const DIAS_GUARDADOS = 9
const ZONA = "America/Argentina/Buenos_Aires"
const GUARDAR_CADA_MS = 6000

let ultimoGuardado = 0
let temporizador = null

function jidBase(valor) {
  const texto = String(valor || "").trim()
  if (!texto) return ""
  const arroba = texto.lastIndexOf("@")
  if (arroba === -1) return texto.split(":")[0]
  return texto.slice(0, arroba).split(":")[0] + texto.slice(arroba)
}

// Día en formato YYYY-MM-DD, con la hora de Argentina.
export function diaClave(momento = Date.now()) {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: ZONA,
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).format(new Date(momento))
  } catch {
    return new Date(momento).toISOString().slice(0, 10)
  }
}

export function fechasUltimosDias(dias = DIAS_TOP, ahora = Date.now()) {
  const salida = []
  const total = Math.max(1, Number(dias) || DIAS_TOP)
  for (let i = total - 1; i >= 0; i -= 1) salida.push(diaClave(ahora - i * 86400000))
  return salida
}

function programarGuardado() {
  if (temporizador) return
  const espera = Math.max(0, GUARDAR_CADA_MS - (Date.now() - ultimoGuardado))
  temporizador = setTimeout(() => {
    temporizador = null
    ultimoGuardado = Date.now()
    try {
      guardarDB()
    } catch {}
  }, espera)
  if (typeof temporizador.unref === "function") temporizador.unref()
}

// Si el remitente llega como @lid, se usa el teléfono real cuando ya se conoce.
function claveRemitente(db, jid) {
  const base = jidBase(jid)
  if (!base) return ""
  if (base.endsWith("@lid")) {
    const lid = base.split("@")[0].replace(/[^0-9]/g, "")
    const telefono = String(db?.settings?.mapLid?.[lid] || "").replace(/[^0-9]/g, "")
    if (telefono.length >= 8) return `${telefono}@s.whatsapp.net`
  }
  return base
}

function sumar(grupoJid, remitenteJid, campo) {
  if (!grupoJid || !remitenteJid) return 0
  try {
    const db = obtenerDB()
    const clave = claveRemitente(db, remitenteJid)
    if (!clave) return 0
    if (!db.groups[grupoJid] || typeof db.groups[grupoJid] !== "object") db.groups[grupoJid] = {}
    const grupo = db.groups[grupoJid]
    if (!grupo.msgCount || typeof grupo.msgCount !== "object") grupo.msgCount = {}
    const hoy = diaClave()
    if (!grupo.msgCount[hoy] || typeof grupo.msgCount[hoy] !== "object") grupo.msgCount[hoy] = {}
    const registro = Array.isArray(grupo.msgCount[hoy][clave])
      ? grupo.msgCount[hoy][clave]
      : [Number(grupo.msgCount[hoy][clave]) || 0, 0]
    registro[campo] = (Number(registro[campo]) || 0) + 1
    grupo.msgCount[hoy][clave] = registro
    const fechas = Object.keys(grupo.msgCount).sort()
    if (fechas.length > DIAS_GUARDADOS) {
      for (const vieja of fechas.slice(0, fechas.length - DIAS_GUARDADOS)) delete grupo.msgCount[vieja]
    }
    programarGuardado()
    return registro[campo]
  } catch {
    return 0
  }
}

// Se llama por cada mensaje de un miembro del grupo (no del propio bot).
export function contarMensaje(grupoJid, remitenteJid) {
  return sumar(grupoJid, remitenteJid, 0)
}

// Se llama por cada comando válido de un miembro del grupo.
export function contarComando(grupoJid, remitenteJid) {
  return sumar(grupoJid, remitenteJid, 1)
}

// Devuelve la actividad del grupo en los últimos días:
//   { porUsuario: [{ jid, mensajes, comandos }], total, fechas }
// Ordenado de más a menos mensajes.
export function resumenGrupo(grupoJid, dias = DIAS_TOP, db = obtenerDB()) {
  const conteo = db?.groups?.[grupoJid]?.msgCount || {}
  const fechas = fechasUltimosDias(dias)
  const permitidas = new Set(fechas)
  const mapa = new Map()
  for (const [fecha, usuarios] of Object.entries(conteo)) {
    if (!permitidas.has(fecha) || !usuarios || typeof usuarios !== "object") continue
    for (const [jid, valor] of Object.entries(usuarios)) {
      const registro = Array.isArray(valor)
        ? valor
        : [Number(valor) || 0, 0]
      const actual = mapa.get(jid) || { jid, mensajes: 0, comandos: 0 }
      actual.mensajes += Number(registro[0]) || 0
      actual.comandos += Number(registro[1]) || 0
      if (actual.mensajes > 0 || actual.comandos > 0) mapa.set(jid, actual)
    }
  }
  const porUsuario = [...mapa.values()].sort(
    (a, b) => b.mensajes - a.mensajes || b.comandos - a.comandos || a.jid.localeCompare(b.jid)
  )
  const total = porUsuario.reduce((suma, usuario) => suma + usuario.mensajes, 0)
  return { porUsuario, total, fechas }
}

export default {
  DIAS_TOP,
  diaClave,
  fechasUltimosDias,
  contarMensaje,
  contarComando,
  resumenGrupo
}
