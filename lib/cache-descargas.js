import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
export const CACHE_DIR = path.join(ROOT, "yt-cache")
export const CACHE_TTL_MS = 6 * 60 * 60 * 1000
// Tope total del caché para no repetir el problema de los 15 GB de disco.
// Si se supera, se borran los archivos más viejos hasta quedar debajo.
export const CACHE_MAX_BYTES = 1536 * 1024 * 1024

function ensureDir() { try { fs.mkdirSync(CACHE_DIR, { recursive: true }) } catch {} }

function cacheBase(videoId, tipo) {
  return path.join(CACHE_DIR, `${String(videoId)}_${tipo}`)
}

export function obtenerCache(videoId, tipo) {
  if (!videoId) return null
  limpiarCacheViejo()
  ensureDir()
  const base = cacheBase(videoId, tipo)
  let metaPath = base + ".json"
  let archivo = null
  try {
    const candidatos = fs.readdirSync(CACHE_DIR).filter((n) => n.startsWith(`${videoId}_${tipo}.`) || n.startsWith(`${videoId}_${tipo}`))
    for (const n of candidatos) {
      if (n.endsWith(".json")) continue
      const full = path.join(CACHE_DIR, n)
      if (fs.statSync(full).isFile()) { archivo = full; break }
    }
  } catch {}
  if (!archivo || !fs.existsSync(archivo)) return null
  metaPath = archivo + ".json"
  try {
    if (Date.now() - fs.statSync(archivo).mtimeMs > CACHE_TTL_MS) {
      try { fs.unlinkSync(archivo) } catch {}
      try { fs.unlinkSync(metaPath) } catch {}
      try { fs.unlinkSync(base + ".json") } catch {}
      return null
    }
  } catch {}
  let meta = null
  let extra = {}
  for (const rutaJson of [metaPath, base + ".json"]) {
    try {
      const guardado = JSON.parse(fs.readFileSync(rutaJson, "utf8"))
      meta = guardado?.meta || null
      extra = guardado?.extra || {}
      break
    } catch {}
  }
  return { archivo, meta, extra, mtime: fs.statSync(archivo).mtimeMs }
}

function tamanoCache() {
  ensureDir()
  let total = 0
  try {
    for (const n of fs.readdirSync(CACHE_DIR)) {
      try { total += fs.statSync(path.join(CACHE_DIR, n)).size || 0 } catch {}
    }
  } catch {}
  return total
}

function limpiarCachePorTamano() {
  ensureDir()
  try {
    const archivos = fs.readdirSync(CACHE_DIR)
      .map((n) => {
        const full = path.join(CACHE_DIR, n)
        try { return { full, mtime: fs.statSync(full).mtimeMs, size: fs.statSync(full).size } } catch { return null }
      })
      .filter(Boolean)
      .sort((a, b) => a.mtime - b.mtime)
    let total = archivos.reduce((s, f) => s + (f.size || 0), 0)
    for (const f of archivos) {
      if (total <= CACHE_MAX_BYTES) break
      try { fs.unlinkSync(f.full); total -= f.size || 0 } catch {}
    }
  } catch {}
}

export function guardarCache(videoId, tipo, archivo, meta, extra = {}) {
  if (!videoId || !archivo || !fs.existsSync(archivo)) return null
  limpiarCacheViejo()
  limpiarCachePorTamano()
  ensureDir()
  const ext = path.extname(archivo) || (tipo === "audio" ? ".m4a" : ".mp4")
  const base = cacheBase(videoId, tipo)
  const dest = base + ext
  try {
    for (const n of fs.readdirSync(CACHE_DIR)) {
      if (!n.startsWith(`${videoId}_${tipo}`)) continue
      const full = path.join(CACHE_DIR, n)
      if (path.resolve(full) === path.resolve(dest) || path.resolve(full) === path.resolve(dest + ".json")) continue
      if (path.resolve(full) === path.resolve(archivo)) continue
      try { fs.unlinkSync(full) } catch {}
    }
  } catch {}
  try {
    if (path.resolve(archivo) !== path.resolve(dest)) fs.copyFileSync(archivo, dest)
  } catch {
    return null
  }
  try {
    fs.writeFileSync(dest + ".json", JSON.stringify({ meta: meta || null, extra: extra || {}, t: Date.now() }))
  } catch {}
  return dest
}

// Evita dos descargas iguales del mismo usuario al mismo tiempo: la segunda
// espera la misma promesa y reusa el archivo que queda en cache.
const enVuelo = new Map()
export function unaSolaVez(clave, tarea) {
  const k = String(clave || "")
  if (k && enVuelo.has(k)) return enVuelo.get(k)
  const p = Promise.resolve().then(tarea)
  if (k) {
    enVuelo.set(k, p)
    p.finally(() => { if (enVuelo.get(k) === p) enVuelo.delete(k) }).catch(() => {})
  }
  return p
}

export function limpiarCacheViejo() {
  ensureDir()
  try {
    const corte = Date.now() - CACHE_TTL_MS
    for (const n of fs.readdirSync(CACHE_DIR)) {
      const full = path.join(CACHE_DIR, n)
      try {
        if (fs.statSync(full).mtimeMs < corte) fs.unlinkSync(full)
      } catch {}
    }
  } catch {}
}

export default { obtenerCache, guardarCache, unaSolaVez, limpiarCacheViejo, CACHE_DIR, CACHE_TTL_MS }
