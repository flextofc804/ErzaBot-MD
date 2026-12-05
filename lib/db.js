import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"
import { OWNER_NUMERO } from "../config.js"

const RAIZ = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
export const ARCHIVO_DB = path.join(RAIZ, "database.json")
const ARCHIVO_TMP = path.join(RAIZ, "database.json.tmp")
const CARPETA_BACKUPS = path.join(RAIZ, "backups")

const ARCHIVO_BLOQUEO = path.join(RAIZ, "database.json.lock")
const BLOQUEO_ESPERA_MS = 25
const BLOQUEO_INTENTOS = 60
const BLOQUEO_CADUCO_MS = 5000

let db = null
let guardando = false
let guardadoPendiente = false
// Texto exacto que este proceso leyó/escribió por última vez: sirve para saber
// si otro proceso (un sub-bot en su propio hijo) escribió mientras tanto.
let baseGuardada = ""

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
    if (!fs.existsSync(ARCHIVO_DB)) {
      baseGuardada = ""
      return normalizar({})
    }
    const crudo = fs.readFileSync(ARCHIVO_DB, "utf8").trim()
    if (!crudo) {
      baseGuardada = ""
      return normalizar({})
    }
    baseGuardada = crudo
    return normalizar(JSON.parse(crudo))
  } catch {
    respaldarArchivoCorrupto()
    baseGuardada = ""
    return normalizar({})
  }
}

function dormir(ms) {
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
  } catch {
    const limite = Date.now() + ms
    while (Date.now() < limite) {}
  }
}

// Bloqueo entre procesos: el bot principal y cada sub-bot escriben el mismo
// database.json, así que las escrituras se serializan con un archivo de lock.
function tomarBloqueo() {
  for (let intento = 0; intento < BLOQUEO_INTENTOS; intento += 1) {
    try {
      const descriptor = fs.openSync(ARCHIVO_BLOQUEO, "wx")
      fs.writeSync(descriptor, String(process.pid))
      fs.closeSync(descriptor)
      return true
    } catch {
      try {
        const edad = Date.now() - fs.statSync(ARCHIVO_BLOQUEO).mtimeMs
        if (edad > BLOQUEO_CADUCO_MS) fs.rmSync(ARCHIVO_BLOQUEO, { force: true })
      } catch {}
      dormir(BLOQUEO_ESPERA_MS)
    }
  }
  return false
}

function liberarBloqueo() {
  try {
    fs.rmSync(ARCHIVO_BLOQUEO, { force: true })
  } catch {}
}

// Conserva lo que otro proceso escribió y aplica solo las secciones que este
// proceso modificó (comparadas contra lo último que leyó/escribió).
function fusionarConDisco() {
  const contenido = JSON.stringify(db, null, 2)
  if (!baseGuardada || !fs.existsSync(ARCHIVO_DB)) return contenido
  let enDisco = ""
  try {
    enDisco = fs.readFileSync(ARCHIVO_DB, "utf8").trim()
  } catch {
    return contenido
  }
  if (!enDisco || enDisco === baseGuardada) return contenido
  let otro
  let base
  try {
    otro = normalizar(JSON.parse(enDisco))
    base = JSON.parse(baseGuardada)
  } catch {
    return contenido
  }
  const fusion = { ...otro }
  for (const clave of Object.keys(db)) {
    if (clave === "settings") {
      const ajustes = { ...objeto(otro.settings) }
      const previos = objeto(base.settings)
      for (const sub of Object.keys(db.settings || {})) {
        if (JSON.stringify(db.settings[sub]) !== JSON.stringify(previos[sub])) ajustes[sub] = db.settings[sub]
      }
      fusion.settings = ajustes
      continue
    }
    if (JSON.stringify(db[clave]) !== JSON.stringify(base[clave])) fusion[clave] = db[clave]
  }
  return JSON.stringify(normalizar(fusion), null, 2)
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
  const bloqueado = tomarBloqueo()
  try {
    const contenido = fusionarConDisco()
    escribirAtomico(contenido)
    baseGuardada = contenido
    // Se adopta lo fusionado sin cambiar la identidad del objeto db: los
    // comandos que ya guardaron una referencia siguen viendo datos válidos.
    const fusionado = normalizar(JSON.parse(contenido))
    for (const clave of Object.keys(fusionado)) db[clave] = fusionado[clave]
    return true
  } catch (error) {
    try {
      const contenido = JSON.stringify(db, null, 2)
      fs.writeFileSync(ARCHIVO_DB, contenido, "utf8")
      baseGuardada = contenido
      return true
    } catch {
      return false
    }
  } finally {
    if (bloqueado) liberarBloqueo()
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
  if (typeof grupo.welcome !== "boolean") grupo.welcome = false
  if (typeof grupo.goodbye !== "boolean") grupo.goodbye = false
  if (typeof grupo.welcomeMsg !== "string") grupo.welcomeMsg = ""
  if (typeof grupo.goodbyeMsg !== "string") grupo.goodbyeMsg = ""
  if (!Array.isArray(grupo.comandosOff)) grupo.comandosOff = []
  return grupo
}

// Modo .subbots de un grupo leído SIEMPRE del archivo: el bot oficial y cada
// sub-bot corren en procesos distintos y cachean su propia copia de la db, así
// que si el oficial guardaba "on" el sub-bot seguía creyendo "auto" y no
// contestaba (y el oficial ya estaba callado): el grupo quedaba sin respuestas.
let cacheModoSubbots = { mtime: 0, datos: null }

export function modoSubbotsDeGrupo(groupId) {
  if (!groupId) return "auto"
  try {
    const mtime = fs.statSync(ARCHIVO_DB).mtimeMs
    if (!cacheModoSubbots.datos || mtime !== cacheModoSubbots.mtime) {
      cacheModoSubbots = { mtime, datos: JSON.parse(fs.readFileSync(ARCHIVO_DB, "utf8")) }
    }
    const valor = cacheModoSubbots.datos?.groups?.[groupId]?.subbots
    return valor === "on" || valor === "off" ? valor : "auto"
  } catch {
    return "auto"
  }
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

// Dueño de un sub-bot: el número que lo vinculó (se guarda al crearlo).
// Sirve para que esa persona pueda usar los comandos de dueño en su sub-bot
// sin darle permisos sobre el bot principal ni tocar la sesión.
export function duenoDeSubbot(numero) {
  const clave = limpiarNumero(numero)
  if (!clave) return ""
  const actual = obtenerDB()
  const sub = actual.subbots?.[clave]
  return limpiarNumero(sub?.dueno || "")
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

// ---------- RECLAMO DE REELS (compartido entre procesos) ----------
// El bot principal y cada sub-bot corren en procesos separados y reciben el
// MISMO mensaje. Para que el auto-reel no lo descargue dos veces (una responde
// el principal y otra el sub-bot), el primero que toma el reclamo gana: el
// claim se guarda en un archivo compartido bajo lock, igual que database.json.
const ARCHIVO_REELS = path.join(RAIZ, "reels-procesados.json")
const ARCHIVO_REELS_LOCK = ARCHIVO_REELS + ".lock"
const REELS_TTL_MS = 60 * 60 * 1000 // 1 hora
const REELS_MAX = 1000

export function reclamarReel(clave) {
  const claveNueva = String(clave || "")
  if (!claveNueva) return true
  for (let intento = 0; intento < 10; intento += 1) {
    try {
      const descriptor = fs.openSync(ARCHIVO_REELS_LOCK, "wx")
      fs.writeSync(descriptor, String(process.pid))
      fs.closeSync(descriptor)
    } catch {
      try {
        if (Date.now() - fs.statSync(ARCHIVO_REELS_LOCK).mtimeMs > 5000) {
          fs.rmSync(ARCHIVO_REELS_LOCK, { force: true })
        }
      } catch {}
      dormir(20)
      continue
    }
    try {
      let datos = {}
      try {
        datos = JSON.parse(fs.readFileSync(ARCHIVO_REELS, "utf8"))
      } catch {}
      const ahora = Date.now()
      const salida = {}
      for (const [k, v] of Object.entries(datos)) {
        if (ahora - Number(v) < REELS_TTL_MS) salida[k] = v
      }
      // otro proceso ya reclamó este reel: el principal (o el sub-bot que llegó
      // primero) se encarga de descargarlo y mandarlo
      if (salida[claveNueva]) return false
      salida[claveNueva] = ahora
      const claves = Object.keys(salida)
      if (claves.length > REELS_MAX) {
        for (const k of claves.slice(0, claves.length - REELS_MAX)) delete salida[k]
      }
      const tmp = ARCHIVO_REELS + ".tmp"
      fs.writeFileSync(tmp, JSON.stringify(salida))
      fs.renameSync(tmp, ARCHIVO_REELS)
      return true
    } catch {
      // si falla el disco, mejor intentar descargar (igual hay cooldown local)
      return true
    } finally {
      try {
        fs.rmSync(ARCHIVO_REELS_LOCK, { force: true })
      } catch {}
    }
  }
  return true
}
