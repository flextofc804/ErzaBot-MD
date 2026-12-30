import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"

// Búsqueda de TikTok para el comando #ttsearch.
// Vive acá (y no en youtube.js) porque el comando necesita la url real de cada
// video para poder descargarlo: la búsqueda vieja devolvía solo título y autor.

const RAIZ = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const ZETA_CORE_DEFAULT = "https://zeta-core-api-vercel-app.onrender.com"
const VERCEL_MUERTO = /zeta-core-api\.vercel\.app/i
const INTENTOS = 6

function sleepMs(ms) {
  return new Promise((resolver) => setTimeout(resolver, ms))
}

function zetaCoreConfig() {
  const envBase = String(process.env.ZETA_CORE_URL || "").trim().replace(/\/+$/, "")
  const envValida = /^https?:\/\//i.test(envBase) && !VERCEL_MUERTO.test(envBase)
  let base = envValida ? envBase : ZETA_CORE_DEFAULT
  let bypass = null
  try {
    const file = path.join(RAIZ, "zeta-core.txt")
    if (fs.existsSync(file)) {
      const lines = fs
        .readFileSync(file, "utf8")
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
      const baseArchivo = lines[0] && /^https?:\/\//.test(lines[0]) ? lines[0].replace(/\/+$/, "") : ""
      if (!envValida && baseArchivo && !VERCEL_MUERTO.test(baseArchivo)) base = baseArchivo
      const segunda = lines[1] || ""
      bypass = /^[a-zA-Z0-9]{25,}$/.test(segunda) ? segunda : null
    }
  } catch {}
  return { base, bypass }
}

// Primero la base configurada (entorno o zeta-core.txt) y siempre onrender
// como respaldo, por si la configurada es otra API sin /ttsearch.
function zetaCoreBases() {
  const { base } = zetaCoreConfig()
  const lista = []
  if (base) lista.push(base)
  if (!lista.includes(ZETA_CORE_DEFAULT)) lista.push(ZETA_CORE_DEFAULT)
  return lista
}

async function zetaCoreJson(route, params, timeoutMs = 45000) {
  const config = zetaCoreConfig()
  const headers = { "User-Agent": "juviabot-md/1.0", Accept: "application/json" }
  if (config.bypass) headers["x-vercel-protection-bypass"] = config.bypass
  const bases = zetaCoreBases()
  let ultimoError = null
  for (let i = 0; i < bases.length; i++) {
    const base = bases[i]
    try {
      const url = `${base}${route}?${params.toString()}`
      const response = await fetch(url, { headers, signal: AbortSignal.timeout(timeoutMs) })
      const contentType = response.headers.get("content-type") || ""
      if (!/json/i.test(contentType)) throw new Error(`la API respondió HTML (HTTP ${response.status})`)
      if (response.status === 401) throw new Error(`la API bloqueó el pedido (401)`)
      const data = await response.json()
      if (!data || data.ok !== true) {
        const msg =
          data?.error?.message ||
          (typeof data?.error === "string" ? data.error : null) ||
          data?.message ||
          `HTTP ${response.status}`
        const err = new Error(msg)
        err.status = response.status
        err.reintentar = data?.reintentar === true
        if ((response.status === 404 || /ruta no encontrada/i.test(msg)) && i < bases.length - 1) {
          ultimoError = err
          continue
        }
        throw err
      }
      return data
    } catch (e) {
      ultimoError = e
      if (i >= bases.length - 1) throw ultimoError
    }
  }
  throw ultimoError || new Error("sin base de ZETA-CORE")
}

async function buscarTtUnaVez(query, limit) {
  const data = await zetaCoreJson("/ttsearch", new URLSearchParams({ query, limit: String(limit) }), 45000)
  const results = (Array.isArray(data.results) ? data.results : [])
    .filter((r) => r && /^\d{10,25}$/.test(String(r.videoId || "")) && /^https?:\/\//.test(String(r.url || "")))
    .slice(0, limit)
    .map((r) => ({
      title: String(r.title || ""),
      author: r.author?.username ? `@${r.author.username}` : String(r.author?.nickname || ""),
      url: String(r.url || ""),
      videoId: String(r.videoId || ""),
      thumbnail: String(r.thumbnail || ""),
      duration: Number(r.duration) || 0,
      type: String(r.type || "video")
    }))
  if (!results.length) throw new Error("sin resultados")
  return results
}

// La búsqueda de la API es intermitente (BUSQUEDA_INESTABLE): se insiste varias
// veces antes de darla por fallida, así el comando no queda vacío.
export async function buscarTt(query, limit = 5) {
  let ultimoError = null
  for (let intento = 1; intento <= INTENTOS; intento++) {
    try {
      return await buscarTtUnaVez(query, limit)
    } catch (e) {
      ultimoError = e
      // Se reintenta cualquier fallo (timeout, arranque en frio de Render,
      // BUSQUEDA_INESTABLE): la API tarda hasta ~50 s en despertar.
      if (intento >= INTENTOS) throw e
      await sleepMs(1500 + intento * 700)
    }
  }
  throw ultimoError
}

export default { buscarTt }
