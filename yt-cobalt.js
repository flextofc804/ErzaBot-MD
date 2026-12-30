import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"
import { Readable } from "stream"
import { pipeline } from "stream/promises"

const root = path.dirname(fileURLToPath(import.meta.url))
// Las descargas van a yt-tmp (igual que las de yt-dlp) y no a la raiz del bot:
// Baileys necesita espacio extra para cifrar antes de subir, y un archivo
// pesado suelto en la raiz termina llenando el disco del host.
const TMP_DIR = path.join(root, "yt-tmp")
const ESPACIO_MINIMO = 300 * 1024 * 1024
const EDAD_RESTOS_MS = 30 * 60 * 1000
const EDAD_MEDIA_MS = 2 * 60 * 60 * 1000

const TIEMPO_DESCARGA_MS = 30 * 60 * 1000

// Render es la API principal y Vercel el respaldo (Vercel responde 402
// DEPLOYMENT_DISABLED). Si una falla se prueba la otra.
export const API_BASE_URL = "https://zeta-core-api-vercel-app.onrender.com"
const API_BASES = [API_BASE_URL, "https://zeta-core-api.vercel.app"]

const INTENTOS = 3
const ESPERA_MS = 2000

function log(mensaje) {
  console.log(`[YT-COBALT] ${mensaje}`)
}

function borrarArchivo(ruta) {
  try {
    if (ruta && fs.existsSync(ruta)) fs.unlinkSync(ruta)
  } catch {}
}

function gigabytes(bytes) {
  return `${(Number(bytes) / 1024 / 1024 / 1024).toFixed(1)} GB`
}

function espacioLibreEn(dir) {
  try {
    if (typeof fs.statfsSync !== "function") return null
    const st = fs.statfsSync(dir)
    return Number(st.bavail) * Number(st.bsize)
  } catch {
    return null
  }
}

// Convierte el error crudo del sistema en algo que el comando pueda explicar.
function errorDeDisco(e) {
  const texto = String(e?.message || e)
  if (!/ENOSPC|no space left|EFBIG|EDQUOT/i.test(texto)) return e
  const libre = espacioLibreEn(TMP_DIR)
  const detalle = libre !== null ? ` (quedan ${gigabytes(libre)} libres)` : ""
  const err = new Error(`no hay espacio en disco para bajar y enviar este video${detalle}`)
  err.sinEspacio = true
  return err
}

// Restos de descargas cortadas: .part huerfanos y videos completos que quedaron
// sin enviarse (crashes, reinicios, cortes de WhatsApp). Son los que llenan el
// disco del host. Nunca se toca nada reciente para no romper una descarga viva.
function limpiarDescargasViejas() {
  const ahora = Date.now()
  const revisar = (dir, decidir) => {
    let nombres = []
    try {
      nombres = fs.readdirSync(dir)
    } catch {
      return
    }
    for (const nombre of nombres) {
      const ruta = path.join(dir, nombre)
      try {
        const info = fs.statSync(ruta)
        if (!info.isFile()) continue
        if (decidir(nombre, info)) borrarArchivo(ruta)
      } catch {}
    }
  }
  // yt-tmp: .part/.ytdl de intentos fallidos y media que quedo abandonada.
  revisar(TMP_DIR, (nombre, info) =>
    /\.(part|ytdl)$/i.test(nombre)
      ? ahora - info.mtimeMs > EDAD_RESTOS_MS
      : ahora - info.mtimeMs > EDAD_MEDIA_MS
  )
  // Raiz del bot: versiones anteriores dejaban aca los .part y los mp4 de
  // comandos que se cortaron, y nunca los borraban.
  revisar(root, (nombre, info) => {
    if (!/^zenith_/i.test(nombre)) return false
    if (/\.(part|ytdl)$/i.test(nombre)) return ahora - info.mtimeMs > EDAD_RESTOS_MS
    return /\.(mp4|webm|mkv|mov|m4a|mp3|opus)$/i.test(nombre) && ahora - info.mtimeMs > EDAD_MEDIA_MS
  })
}

export function videoIdDe(input) {
  const texto = String(input || "").trim()
  const m = texto.match(/(?:youtu\.be\/|v=|shorts\/|embed\/|live\/)([A-Za-z0-9_-]{11})/)
  if (m) return m[1]
  if (/^[A-Za-z0-9_-]{11}$/.test(texto)) return texto
  return null
}

export function esErrorEdad(msg) {
  return /AGE_RESTRICTED|AGE_CHECK|restricci[oó]n de edad|restriccion de edad/i.test(String(msg || ""))
}

function mensajeDeErrorApi(data, status) {
  const code = typeof data?.code === "string" ? data.code : typeof data?.error?.code === "string" ? data.error.code : ""
  const texto =
    data?.message ||
    (typeof data?.error === "string" ? data.error : null) ||
    data?.error?.message ||
    code ||
    `HTTP ${status}`
  if (esErrorEdad(code) || esErrorEdad(texto)) return "AGE_RESTRICTED"
  return texto
}

function errorDesdeData(data, status) {
  const e = new Error(mensajeDeErrorApi(data, status))
  e.esDeLaApi = true
  if (data?.reintentar === false) e.reintentar = false
  return e
}

function zetaCoreDlKey() {
  try {
    const file = path.join(root, "zeta-core.txt")
    if (!fs.existsSync(file)) return null
    const lines = fs
      .readFileSync(file, "utf8")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
    const pareceBypass = /^[a-zA-Z0-9]{25,}$/.test(lines[1] || "")
    return lines[2] || (!pareceBypass && lines[1] ? lines[1] : null)
  } catch {
    return null
  }
}

export function urlConClave(downloadUrl) {
  const dlKey = zetaCoreDlKey()
  if (!dlKey) return downloadUrl
  try {
    const u = new URL(downloadUrl)
    if (u.searchParams.has("key") && !u.searchParams.get("key")) {
      u.searchParams.set("key", dlKey)
      return u.toString()
    }
  } catch {}
  return downloadUrl
}

export async function pedirDescarga(kind, input) {
  let ultimoError = null
  for (const base of API_BASES) {
    try {
      return await pedirDescargaBase(base, kind, input)
    } catch (e) {
      ultimoError = e
      if (e?.message === "AGE_RESTRICTED" || e?.reintentar === false) throw e
      log(`API ${base} fallo: ${String(e?.message || e).slice(0, 100)}; probando la otra`)
    }
  }
  throw ultimoError || new Error("la API no devolvio downloadUrl valido")
}

async function pedirDescargaBase(baseUrl, kind, input) {
  const id = videoIdDe(input)
  const texto = String(input || "").trim()
  const esLink = id && /youtu\.?be|youtube\.com/i.test(texto)
  const valorBuscado = esLink || id ? `https://www.youtube.com/watch?v=${id}` : texto
  const ruta = kind === "audio" ? "/ytmp3" : "/ytmp4"

  let ultimoError = null
  for (const modo of ["post", "get"]) {
    try {
      let data = null
      if (modo === "post") {
        const response = await fetch(`${baseUrl}${ruta}`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json", "User-Agent": "juviabot-md/1.0" },
          body: JSON.stringify(esLink || id ? { url: valorBuscado } : { query: texto }),
          signal: AbortSignal.timeout(90000)
        })
        data = await response.json().catch(() => null)
        if (!response.ok) {
          if (response.status === 404 || response.status === 405) {
            const pareceErrorDeApi = data && (data.ok === false || data.code || data.message || data.error)
            if (pareceErrorDeApi) throw errorDesdeData(data, response.status)
            throw new Error("ruta POST no disponible")
          }
          throw errorDesdeData(data, response.status)
        }
      } else {
        const params = new URLSearchParams({ query: valorBuscado })
        const dlKey = zetaCoreDlKey()
        if (dlKey) params.set("key", dlKey)
        const response = await fetch(`${baseUrl}${ruta}?${params.toString()}`, {
          headers: { Accept: "application/json", "User-Agent": "juviabot-md/1.0" },
          signal: AbortSignal.timeout(90000)
        })
        data = await response.json().catch(() => null)
        if (!response.ok) throw errorDesdeData(data, response.status)
      }
      const downloadUrl = urlConClave(String(data?.downloadUrl || data?.descarga_directa || ""))
      const title = String(data?.title || data?.titulo || "")
      if (!/^https?:\/\//.test(downloadUrl)) throw new Error("la API no devolvio downloadUrl valido")
      return { downloadUrl, title, videoId: id }
    } catch (e) {
      if (e?.message === "AGE_RESTRICTED" || e?.reintentar === false) throw e
      if (modo === "get") throw e
      ultimoError = e
    }
  }
  throw ultimoError || new Error("la API no devolvio downloadUrl valido")
}

function mimetypeDesdeTipo(contentType, extension, kind) {
  if (/mpeg|mp3/i.test(contentType) || extension === ".mp3") return "audio/mpeg"
  if (/audio\/mp4|mp4a|aac/i.test(contentType) || extension === ".m4a") return "audio/mp4"
  if (/webm/i.test(contentType) || extension === ".webm") return kind === "audio" ? "audio/webm" : "video/webm"
  if (/ogg|opus/i.test(contentType) || extension === ".opus") return "audio/ogg"
  if (/video\/mp4/i.test(contentType) || extension === ".mp4") return "video/mp4"
  if (/video\/quicktime/i.test(contentType) || extension === ".mov") return "video/quicktime"
  if (/matroska/i.test(contentType) || extension === ".mkv") return "video/x-matroska"
  return kind === "audio" ? "audio/mpeg" : "video/mp4"
}

export function mimetypeDe(contentType, file, kind) {
  const extension = String(path.extname(file || "") || "").toLowerCase()
  return mimetypeDesdeTipo(String(contentType || ""), extension, kind)
}

async function bajarArchivo(downloadUrl, destino, kind) {
  const response = await fetch(downloadUrl, {
    headers: {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      Accept: "*/*"
    },
    redirect: "follow",
    signal: AbortSignal.timeout(TIEMPO_DESCARGA_MS)
  })
  if (!response.ok) {
    let data = null
    try {
      data = await response.json()
    } catch {}
    throw new Error(mensajeDeErrorApi(data, response.status))
  }
  const contentType = response.headers.get("content-type") || ""
  if (/json/i.test(contentType)) {
    let data = null
    try {
      data = await response.json()
    } catch {}
    throw new Error(mensajeDeErrorApi(data, response.status))
  }

  // Baileys cifra el archivo en la carpeta temporal antes de subirlo: ademas
  // del video hacen falta ~1 tamano mas libre para que el envio no falle.
  const esperado = Number(response.headers.get("content-length")) || 0
  const libre = espacioLibreEn(TMP_DIR)
  if (libre !== null) {
    const necesario = esperado > 0 ? Math.round(esperado * 1.1) * 2 + 100 * 1024 * 1024 : ESPACIO_MINIMO
    if (libre < necesario) {
      try { response.body?.cancel?.() } catch {}
      const err = new Error(
        `no hay espacio en disco para bajar y enviar este video (necesito ${gigabytes(necesario)} libres y hay ${gigabytes(libre)})`
      )
      err.sinEspacio = true
      throw err
    }
  }

  try {
    await pipeline(Readable.fromWeb(response.body), fs.createWriteStream(destino))
  } catch (e) {
    borrarArchivo(destino)
    throw errorDeDisco(e)
  }
  if (fs.existsSync(destino) && fs.statSync(destino).size > 10240) {
    return { file: destino, contentType }
  }
  borrarArchivo(destino)
  throw new Error("archivo vacio de la API")
}

export async function descargarYtCobalt(kind, input, prefix) {
  fs.mkdirSync(TMP_DIR, { recursive: true })
  limpiarDescargasViejas()
  const libreAlEmpezar = espacioLibreEn(TMP_DIR)
  if (libreAlEmpezar !== null && libreAlEmpezar < ESPACIO_MINIMO) {
    const err = new Error(`no hay espacio en disco para descargar (quedan ${gigabytes(libreAlEmpezar)} libres)`)
    err.sinEspacio = true
    throw err
  }
  const nombre = String(prefix || `zenith_mp4_${Date.now()}`).replace(/[^\w.-]/g, "_")
  const destino = path.join(TMP_DIR, `${nombre}.part`)
  let ultimoError = null
  for (let intento = 1; intento <= INTENTOS; intento++) {
    try {
      const { downloadUrl, title, videoId } = await pedirDescarga(kind, input)
      log(`descarga ${intento}/${INTENTOS} (${kind})`)
      const { file, contentType } = await bajarArchivo(downloadUrl, destino, kind)
      return { file, title, videoId, mimeType: mimetypeDe(contentType, file, kind) }
    } catch (e) {
      borrarArchivo(destino)
      ultimoError = e
      if (String(e?.message || e) === "AGE_RESTRICTED" || e?.reintentar === false) throw e
      // Sin espacio no se reintenta: cada intento vuelve a llenar el disco.
      if (e?.sinEspacio || /no hay espacio/i.test(String(e?.message || e))) throw e
      if (intento < INTENTOS) await new Promise((r) => setTimeout(r, ESPERA_MS))
    }
  }
  throw ultimoError || new Error("ERROR_DESCARGA")
}
