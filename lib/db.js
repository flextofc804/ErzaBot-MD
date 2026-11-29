import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"
import { OWNER_NUMERO } from "../config.js"

const RAIZ = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
export const ARCHIVO_DB = path.join(RAIZ, "database.json")
const ARCHIVO_TMP = path.join(RAIZ, "database.json.tmp")
const CARPETA_BACKUPS = path.join(RAIZ, "backups")

let db = null
let guardando = false
let guardadoPendiente = false

function objeto(valor) {
  return valor && typeof valor === "object" && !Array.isArray(valor) ? valor : {}
}

function limpiarNumero(valor) {
  return String(valor ?? "").replace(/[^0-9]/g, "")
}

function normalizar(cargada) {
  const base = objeto(cargada)
  const settings = objeto(base.settings)
  return {
    economy: objeto(base.economy),
    gacha: objeto(base.gacha),
    profiles: objeto(base.profiles),
    warns: objeto(base.warns),
    levels: objeto(base.levels),
    stickers: objeto(base.stickers),
    uno: objeto(base.uno),
    groups: objeto(base.groups),
    subbots: objeto(base.subbots),
    settings: {
      ...settings,
      owners: Array.isArray(settings.owners) ? settings.owners.map(limpiarNumero).filter(Boolean) : [],
      modoPrivado: settings.modoPrivado === true,
      comandosOff: Array.isArray(settings.comandosOff) ? settings.comandosOff.map((c) => String(c).toLowerCase()) : [],
      subbotsAvisados: Array.isArray(settings.subbotsAvisados) ? settings.subbotsAvisados.map(String) : [],
      avisoPrivado: objeto(settings.avisoPrivado),
      mapLid: objeto(settings.mapLid)
    }
  }
}

function escribirAtomico(contenido) {
  fs.writeFileSync(ARCHIVO_TMP, contenido, "utf8")
  fs.renameSync(ARCHIVO_TMP, ARCHIVO_DB)
}

function respaldarArchivoCorrupto() {
  try {
    if (!fs.existsSync(ARCHIVO_DB)) return ""
    const destino = path.join(RAIZ, `database.corrupto-${Date.now()}.json`)
    fs.copyFileSync(ARCHIVO_DB, destino)
    return destino
  } catch {
    return ""
  }
}

export function cargarDB() {
  try {
    if (!fs.existsSync(ARCHIVO_DB)) return normalizar({})
    const crudo = fs.readFileSync(ARCHIVO_DB, "utf8").trim()
    if (!crudo) return normalizar({})
    return normalizar(JSON.parse(crudo))
  } catch {
    respaldarArchivoCorrupto()
    return normalizar({})
  }
}

export function obtenerDB() {
  if (!db) db = cargarDB()
  return db
}

export function reemplazarDB(nueva) {
  db = normalizar(nueva)
  return db
}

export function recargarDB() {
  db = cargarDB()
  return db
}

export function guardarDB() {
  if (!db) return false
  if (guardando) {
    guardadoPendiente = true
    return false
  }
  guardando = true
  try {
    escribirAtomico(JSON.stringify(db, null, 2))
    return true
  } catch (error) {
    try {
      fs.writeFileSync(ARCHIVO_DB, JSON.stringify(db, null, 2), "utf8")
      return true
    } catch {
      return false
    }
  } finally {
    guardando = false
    if (guardadoPendiente) {
      guardadoPendiente = false
      setTimeout(() => {
        try {
          guardarDB()
        } catch {}
      }, 250)
    }
  }
}

export function backupDB() {
  try {
    if (!fs.existsSync(CARPETA_BACKUPS)) fs.mkdirSync(CARPETA_BACKUPS, { recursive: true })
    const destino = path.join(CARPETA_BACKUPS, `database-${new Date().toISOString().replace(/[:.]/g, "-")}.json`)
    fs.writeFileSync(destino, JSON.stringify(obtenerDB(), null, 2), "utf8")
    return destino
  } catch {
    return ""
  }
}

export function ajustesGrupo(groupId) {
  const actual = obtenerDB()
  if (!actual.groups[groupId] || typeof actual.groups[groupId] !== "object") {
    actual.groups[groupId] = {}
  }
  const grupo = actual.groups[groupId]
  if (typeof grupo.antilink !== "boolean") grupo.antilink = false
  if (typeof grupo.botOff !== "boolean") grupo.botOff = false
  if (typeof grupo.onlyadmin !== "boolean") grupo.onlyadmin = false
  if (!Array.isArray(grupo.comandosOff)) grupo.comandosOff = []
  return grupo
}

export function estaDesactivado(groupId, comando) {
  const actual = obtenerDB()
  const nombre = String(comando || "").toLowerCase()
  if (!nombre) return false
  const globales = Array.isArray(actual.settings.comandosOff) ? actual.settings.comandosOff : []
  if (globales.includes(nombre)) return true
  if (!groupId) return false
  const grupo = actual.groups[groupId]
  const locales = grupo && Array.isArray(grupo.comandosOff) ? grupo.comandosOff : []
  return locales.includes(nombre)
}

export function numerosOwner() {
  const actual = obtenerDB()
  const configurados = Array.isArray(actual.settings.owners) ? actual.settings.owners : []
  const numeros = new Set(configurados.map(limpiarNumero).filter(Boolean))
  // El dueño definido en config.js siempre cuenta como owner, aunque
  // database.json no tenga settings.owners (caso habitual).
  const principal = limpiarNumero(OWNER_NUMERO)
  if (principal) numeros.add(principal)
  return numeros
}

export { RAIZ }
