import fs from "fs"
import path from "path"
import { exec } from "child_process"
import { promisify } from "util"
import { fileURLToPath } from "url"
import { Readable } from "stream"
import axios from "axios"
import { pipeline } from "stream/promises"

const execAsync = promisify(exec)
const root = path.dirname(fileURLToPath(import.meta.url))

function customApiInfo() {
  try {
    const file = path.join(root, "api-propia.txt")
    if (!fs.existsSync(file)) return null
    const lines = fs
      .readFileSync(file, "utf8")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
    if (!lines[0] || !/^https?:\/\//.test(lines[0])) return null
    return { base: lines[0].replace(/\/+$/, ""), key: lines[1] || null }
  } catch {
    return null
  }
}

function log(message) {
  console.log(`[YT] ${message}`)
}

function removeFile(file) {
  try {
    if (file && fs.existsSync(file)) fs.unlinkSync(file)
  } catch (e) {}
}

async function commandExists(binary) {
  try {
    await execAsync(`command -v ${binary}`, { timeout: 15000 })
    return true
  } catch (e) {
    return false
  }
}

function addToPath(directory) {
  if (!directory) return
  const current = process.env.PATH || ""
  const parts = current.split(path.delimiter).filter(Boolean)
  if (!parts.includes(directory)) {
    process.env.PATH = [directory, ...parts].join(path.delimiter)
  }
}


let ffmpegPromise
function ensureFfmpeg() {
  if (ffmpegPromise) return ffmpegPromise
  ffmpegPromise = (async () => {
    try {
      const mod = await import("ffmpeg-static")
      const candidate = mod.default || mod
      if (candidate && fs.existsSync(candidate)) {
        await execAsync(`"${candidate}" -version`, { timeout: 30000 })
        addToPath(path.dirname(candidate))
        log("ffmpeg OK (ffmpeg-static)")
        return candidate
      }
    } catch (e) {}
    if (await commandExists("ffmpeg")) {
      log("ffmpeg del sistema OK")
      return "ffmpeg"
    }
    log("ffmpeg no disponible")
    return null
  })()
  return ffmpegPromise
}

function extractVideoId(value) {
  const text = String(value || "")
  const match =
    text.match(/(?:v=|youtu\.be\/|shorts\/|embed\/|live\/)([A-Za-z0-9_-]{11})/) ||
    text.match(/^([A-Za-z0-9_-]{11})$/)
  return match ? match[1] : null
}


function sleepMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}


function cleanPrefix(prefix) {
  for (const name of fs.readdirSync(root)) {
    if (name.startsWith(prefix)) removeFile(path.join(root, name))
  }
}

function extensionFromType(type, kind) {
  if (/mpeg/.test(type)) return ".mp3"
  if (/audio\/mp4/.test(type)) return ".m4a"
  if (/video\/mp4/.test(type)) return ".mp4"
  if (/webm/.test(type)) return ".webm"
  if (/ogg/.test(type)) return ".opus"
  return kind === "audio" ? ".m4a" : ".mp4"
}

async function mensajeDeErrorApi(response, fallback) {
  try {
    const data = await response.json()
    const code = typeof data?.code === "string" ? data.code : typeof data?.error?.code === "string" ? data.error.code : ""
    const texto =
      data?.message ||
      (typeof data?.error === "string" ? data.error : null) ||
      data?.error?.message ||
      code
    if (code && texto && !texto.includes(code)) return `${code}: ${texto}`
    if (texto) return texto
  } catch {}
  return fallback
}

// valida que el archivo bajado de la API sea media REAL y no una pagina
// (Facebook redirige los links lookaside/shares a HTML de login o error: si
// lo mandamos asi tal cual, WhatsApp responde "something is wrong with the
// video file" y el usuario ve el video roto)
function esMediaReal(file, kind) {
  try {
    const fd = fs.openSync(file, "r")
    const buf = Buffer.alloc(512)
    let leidos = 0
    try {
      leidos = fs.readSync(fd, buf, 0, 512, 0)
    } finally {
      fs.closeSync(fd)
    }
    const head = buf.subarray(0, leidos)
    const texto = head.toString("latin1").toLowerCase()
    // paginas HTML/XML/JSON de error o login
    if (texto.includes("<!doctype html") || texto.includes("<html") || texto.includes("<?xml") || texto.startsWith("{") || texto.includes("loginform") || texto.includes("encapsulated_error")) return false
    // video: mp4/mov = "ftyp" en el offset 4; mkv/webm = EBML 0x1A45DFA3; flv = "FLV"
    if (kind === "video") {
      if (head.length > 8 && head.subarray(4, 8).toString("latin1") === "ftyp") return true
      if (head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) return true
      if (head.length > 3 && head.subarray(0, 3).toString("latin1") === "FLV") return true
      return false
    }
    // imagen: jpeg (FFD8FF), png (89 50 4E 47), webp (RIFF..WEBP), gif (GIF8), heic/avif (ftyp)
    if (kind === "imagen") {
      if (head.length > 3 && head[0] === 0xff && head[1] === 0xd8) return true
      if (head.length > 4 && head[0] === 0x89 && head.subarray(1, 4).toString("latin1") === "PNG") return true
      if (head.length > 12 && head.subarray(0, 4).toString("latin1") === "RIFF" && head.subarray(8, 12).toString("latin1") === "WEBP") return true
      if (head.length > 4 && head.subarray(0, 3).toString("latin1") === "GIF") return true
      // heic/avif: comparten ftyp con mp4, hay que mirar la marca (offset 8..12)
      if (head.length > 12 && head.subarray(4, 8).toString("latin1") === "ftyp") {
        const marca = head.subarray(8, 12).toString("latin1")
        if (/^(hei|mif|msf|avif|heix|hevc)/.test(marca)) return true
      }
      return false
    }
    // audio: mp3(ID3 o 0xFFEx), ogg (OggS), flac (fLaC), wav (RIFF..WAVE), m4a (ftyp)
    if (kind === "audio") {
      if (head.length > 3 && head.subarray(0, 3).toString("latin1") === "ID3") return true
      if (head[0] === 0xff && (head[1] & 0xe0) === 0xe0) return true
      if (head.length > 4 && head.subarray(0, 4).toString("latin1") === "OggS") return true
      if (head.length > 4 && head.subarray(0, 4).toString("latin1") === "fLaC") return true
      if (head.length > 4 && head.subarray(0, 4).toString("latin1") === "RIFF") return true
      if (head.length > 8 && head.subarray(4, 8).toString("latin1") === "ftyp") return true
      return false
    }
    // los kinds basados en /dl (facebook, instagram, tiktok, x) SON videos:
    // hay que validarlos igual que "video" (devuelven HTML de login/error)
    if (["video", "facebook", "instagram", "tiktok", "x"].includes(kind)) {
      if (head.length > 8 && head.subarray(4, 8).toString("latin1") === "ftyp") return true
      if (head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) return true
      if (head.length > 3 && head.subarray(0, 3).toString("latin1") === "FLV") return true
      return false
    }
    // otros kinds (documentos, yt bajados por ext): no invalidar
    return true
  } catch {
    return false
  }
}

async function downloadApiFile(url, destination, kind, extraHeaders = {}) {
  const response = await fetch(url, {
    headers: { "User-Agent": "zenith-bot/1.0", "bypass-tunnel-reminder": "true", ...extraHeaders },
    signal: AbortSignal.timeout(900000)
  })
  if (!response.ok) {
    throw new Error(await mensajeDeErrorApi(response, `HTTP ${response.status}`))
  }
  if (/json/i.test(response.headers.get("content-type") || "")) {
    throw new Error(await mensajeDeErrorApi(response, "error de la API propia"))
  }
  const disposition = response.headers.get("content-disposition") || ""
  const nameMatch = disposition.match(/filename="?([^";]+)"?/i)
  const extension =
    nameMatch && /\.[a-z0-9]{2,4}$/i.test(nameMatch[1])
      ? path.extname(nameMatch[1]).toLowerCase()
      : extensionFromType(response.headers.get("content-type") || "", kind)
  const finalPath = destination.replace(/\.part$/, extension)
  await pipeline(Readable.fromWeb(response.body), fs.createWriteStream(finalPath))
  if (!esMediaReal(finalPath, kind)) {
    try { fs.unlinkSync(finalPath) } catch {}
    throw new Error("lo que devolvi\u00f3 el enlace no es un video/audio/imagen v\u00e1lido (p\u00e1gina de error o login)")
  }
  return finalPath
}

async function customApiDownloadUrl(targetUrl, kind, prefix) {
  const api = customApiInfo()
  if (!api) throw new Error("no configurada")
  const params = new URLSearchParams({
    url: targetUrl,
    mode: kind === "audio" ? "audio" : "video"
  })
  if (api.key) params.set("key", api.key)
  const output = path.join(root, `${prefix}.part`)
  const file = await downloadApiFile(`${api.base}/download?${params.toString()}`, output, kind)
  if (fs.existsSync(file) && fs.statSync(file).size > 10240) {
    log(`descarga OK vía tu API propia (${api.base})`)
    return file
  }
  removeFile(file)
  throw new Error("archivo vacío")
}


function esErrorReintentable(msg) {
  const texto = String(msg || "")
  // Restriccion de edad / video inexistente: PERMANENTES, reintentar no cambia nada
  if (/restriccion de edad|AGE_CHECK|VIDEO_UNAVAILABLE|no esta disponible/i.test(texto)) return false
  return texto.includes("IP_BLOQUEADA") || /anti-bot/i.test(texto)
}

async function zetaCoreDlRetry(query, kind, prefix, quality) {
  let lastError = null
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      return await zetaCoreDl(query, kind, prefix, quality)
    } catch (e) {
      lastError = e
      const msg = String(e?.message || e)
      if (msg.includes("falta la clave")) throw e
      // IP_BLOQUEADA: la API ahora falla rapido (<10s) y pide reintentar
      // porque Vercel rota la IP de salida en cada pedido nuevo.
      if (esErrorReintentable(msg)) {
        if (attempt < 3) await sleepMs(attempt === 1 ? 2000 : 4000)
        continue
      }
      // Otros fallos (sin media, login requerido, etc.): un solo reintento corto.
      if (attempt === 1) {
        await sleepMs(1500)
        continue
      }
      throw e
    }
  }
  throw lastError
}

const ZETA_CORE_DEFAULT = "https://zeta-core-api.vercel.app"

function zetaCoreConfig() {
  try {
    const file = path.join(root, "zeta-core.txt")
    if (fs.existsSync(file)) {
      const lines = fs
        .readFileSync(file, "utf8")
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
      const base = lines[0] && /^https?:\/\//.test(lines[0]) ? lines[0].replace(/\/+$/, "") : ZETA_CORE_DEFAULT
      const segunda = lines[1] || ""
      const tercera = lines[2] || ""
      const pareceBypass = /^[a-zA-Z0-9]{25,}$/.test(segunda)
      return {
        base,
        bypass: pareceBypass ? segunda : null,
        dlKey: tercera || (!pareceBypass && segunda ? segunda : null)
      }
    }
  } catch {}
  return { base: ZETA_CORE_DEFAULT, bypass: null, dlKey: null }
}

function zetaCoreBase() {
  return zetaCoreConfig().base
}

async function zetaCoreJson(route, params, timeoutMs = 60000) {
  const config = zetaCoreConfig()
  const url = `${config.base}${route}?${params.toString()}`
  const headers = { "User-Agent": "zenith-bot/1.0", Accept: "application/json" }
  if (config.bypass) headers["x-vercel-protection-bypass"] = config.bypass
  const response = await fetch(url, {
    headers,
    signal: AbortSignal.timeout(timeoutMs)
  })
  const contentType = response.headers.get("content-type") || ""
  if (!/json/i.test(contentType)) {
    throw new Error(`la API respondió HTML (HTTP ${response.status}); en Vercel: Settings → Deployment Protection → poner Disabled y redeploy`)
  }
  if (response.status === 401) {
    throw new Error(`Vercel bloqueó el pedido (401); en Vercel: Settings → Deployment Protection → poner Disabled y redeploy`)
  }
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
    throw err
  }
  return data
}

async function zetaCoreSaveFile(directUrl, prefix, kind) {
  if (!directUrl || typeof directUrl !== "string") throw new Error("la API no devolvió enlace de descarga")
  const output = path.join(root, `${prefix}.part`)
  const file = await downloadApiFile(directUrl, output, kind)
  if (fs.existsSync(file) && fs.statSync(file).size > 10240) {
    log(`descarga OK vía ZETA-CORE`)
    return file
  }
  removeFile(file)
  throw new Error("archivo vacío de ZETA-CORE")
}

async function zetaCoreDl(query, kind, prefix, quality) {
  const config = zetaCoreConfig()
  if (!config.dlKey) throw new Error("falta la clave /dl en la línea 3 de zeta-core.txt")
  const params = new URLSearchParams({
    query: String(query),
    kind: ["audio", "video", "tiktok", "x", "instagram", "facebook"].includes(kind) ? kind : "video",
    key: config.dlKey
  })
  if (quality && (kind === "audio" || kind === "video")) params.set("quality", String(quality))
  const url = `${config.base}/dl?${params.toString()}`
  const output = path.join(root, `${prefix}.part`)
  const file = await downloadApiFile(
    url,
    output,
    kind,
    config.bypass ? { "x-vercel-protection-bypass": config.bypass } : {}
  )
  if (fs.existsSync(file) && fs.statSync(file).size > 10240) {
    log(`descarga OK vía ZETA-CORE /dl`)
    return file
  }
  removeFile(file)
  throw new Error("archivo vacío de ZETA-CORE /dl")
}

async function zetaCoreYt(query, kind, prefix) {
  const config = zetaCoreConfig()
  const params = new URLSearchParams({ query })
  if (config.dlKey) params.set("key", config.dlKey)
  if (kind !== "audio") params.set("quality", "720p")
  const data = await zetaCoreJsonReintentado(kind === "audio" ? "/ytmp3" : "/ytmp4", params)
  const duracion = Number(data?.duracion_segundos) || 0
  const dlQuality =
    kind === "video" ? (duracion > 1200 ? "360p" : duracion > 600 ? "480p" : "720p") : null
  try {
    return await zetaCoreDlRetry(data.videoId || query, kind, prefix, dlQuality)
  } catch (dlError) {
    const dlMsg = String(dlError?.message || dlError)
    log(`ZETA-CORE /dl falló (${dlMsg.slice(0, 80)}); probando enlace directo...`)
    const directo = String(data.descarga_directa || data.link || "")
    if (directo.includes("/dl?") && !config.dlKey && !/[?&]key=[^&\s]/.test(directo)) {
      // la API devuelve el /dl con key vacia: sin la clave guardada en zeta-core.txt no hay forma de descargar
      throw new Error("falta la clave /dl en la línea 3 de zeta-core.txt")
    }
    try {
      return await zetaCoreSaveFile(directo, prefix, kind)
    } catch (directError) {
      if (dlMsg.includes("falta la clave")) throw dlError
      throw directError
    }
  }
}

async function zetaCoreJsonReintentado(route, params) {
  let data = null
  let metaError = null
  for (let intentoMeta = 1; intentoMeta <= 3; intentoMeta++) {
    try {
      data = await zetaCoreJson(route, params)
      break
    } catch (e) {
      metaError = e
      const status = Number(e?.status) || 0
      if (e?.reintentar !== true && !esErrorReintentable(e?.message || e)) throw e
      const maxIntentos = status === 404 ? 2 : 3
      if (intentoMeta >= maxIntentos) throw e
      await sleepMs(status === 502 ? (intentoMeta === 1 ? 3000 : 8000) : 3000)
    }
  }
  if (!data) throw metaError
  return data
}

async function zetaCoreMeta(query, kind) {
  const params = new URLSearchParams({ query: String(query) })
  if (kind !== "audio") params.set("quality", "720p")
  const data = await zetaCoreJsonReintentado(kind === "audio" ? "/ytmp3" : "/ytmp4", params)
  return {
    titulo: data?.titulo || data?.title || "",
    canal: data?.canal || data?.autor || data?.channel || "",
    visitas: data?.visitas ?? data?.views ?? null,
    duracion: Number(data?.duracion_segundos) || 0,
    videoId: data?.videoId || query,
    miniatura: data?.miniatura || data?.thumbnail || ""
  }
}

async function zetaCoreTiktok(url, prefix) {
  const data = await zetaCoreJson("/tiktok", new URLSearchParams({ query: url }))
  const links = data?.data?.links || {}
  const direct = links.hd || links.sd || links.wm || data?.data?.url || null
  if (!direct) throw new Error("el video no tiene fuente descargable")
  try {
    return await zetaCoreSaveFile(direct, prefix, "video")
  } catch (cdnError) {
    if (String(cdnError?.message || cdnError).includes("falta la clave")) throw cdnError
    return zetaCoreDlRetry(url, "tiktok", prefix)
  }
}

async function zetaCoreX(url, prefix) {
  const data = await zetaCoreJson("/xvideo", new URLSearchParams({ query: url }))
  const mp4s = (Array.isArray(data.videos) ? data.videos : [])
    .map((v) => String(v?.url || ""))
    .filter((u) => u && !/\.m3u8/i.test(u))
  const bestSinM3u8 = data.best && !/\.m3u8/i.test(String(data.best)) ? String(data.best) : null
  const direct = mp4s[mp4s.length - 1] || bestSinM3u8
  if (!direct) throw new Error("el tweet no tiene video descargable")
  return zetaCoreSaveFile(direct, prefix, "video")
}

function zetaCorePickMedia(data) {
  const links = Array.isArray(data?.links) ? data.links : []
  const fromLinks = links.map((l) => (typeof l === "string" ? l : l?.url)).filter((u) => /^https?:\/\//.test(String(u || "")))
  return data?.descarga_directa || data?.link || data?.url || fromLinks[0] || null
}

function zetaCoreCandidatosMedia(data) {
  const vistos = new Set()
  const salida = []
  const empujar = (u) => {
    const cand = String(u || "")
    if (/^https?:\/\//.test(cand) && !vistos.has(cand)) { vistos.add(cand); salida.push(cand) }
  }
  empujar(data?.descarga_directa); empujar(data?.link); empujar(data?.url); empujar(data?.imagen); empujar(data?.image)
  for (const lista of [data?.links, data?.media, data?.images, data?.imagenes, data?.files]) {
    if (Array.isArray(lista)) for (const item of lista) empujar(typeof item === "string" ? item : item?.url || item?.imagen || item?.image)
  }
  if (!salida.length && (data?.result || data?.data)) return zetaCoreCandidatosMedia(data?.result || data?.data)
  return salida
}

const ES_URL_IMAGEN = /\.(jpe?g|png|webp|gif|heic)(\?|#|$)/i

// IG: los reels/imagenes se resuelven distinto. Devuelve { file, tipo: "video" },
// { files: [...], tipo: "imagen" } (posts con 1 o mas fotos, sin recomprimir = calidad maxima)
// o { tipo: "album", items: [{ file, tipo }] } (carrusel con VARIOS videos/fotos tipo "1/8")
async function zetaCoreInstagram(url, prefix) {
  let dlError = null
  let errorMeta = null
  let tipoPost = ""
  // 1) metadata del post por /instagram (SIN clave): candidatos = links CDN directos
  let candidatos = []
  try {
    const data = await zetaCoreJson("/instagram", new URLSearchParams({ query: url }))
    tipoPost = String(data?.tipo || data?.type || "").toLowerCase()
    candidatos = zetaCoreCandidatosMedia(data)
  } catch (e) {
    errorMeta = e
  }
  // 2) ALBUM: el JSON de /instagram lista todo el carrusel; si hay 2+ media se baja TODO
  if (candidatos.length >= 2) {
    const delAlbum = []
    for (const directo of candidatos) {
      if (delAlbum.length >= 10) break
      const tipoCand = ES_URL_IMAGEN.test(directo) ? "imagen" : "video"
      try {
        const file = await zetaCoreSaveFile(directo, `${prefix}_alb${delAlbum.length}`, tipoCand)
        delAlbum.push({ file, tipo: tipoCand })
      } catch {
        // si lo intentamos como video pero era una foto (o al reves), probamos el otro tipo
        try {
          const file = await zetaCoreSaveFile(directo, `${prefix}_alb${delAlbum.length}`, tipoCand === "video" ? "imagen" : "video")
          delAlbum.push({ file, tipo: tipoCand === "video" ? "imagen" : "video" })
        } catch {}
      }
    }
    if (delAlbum.length >= 2) return { tipo: "album", items: delAlbum }
    // quedo 1 solo (o ninguno): sigo con el flujo de video unico (/dl da mejor calidad)
    for (const b of delAlbum) removeFile(b.file)
  }
  // 3) DIRECTO PRIMERO: los links CDN de Instagram NO necesitan la clave de /dl
  // Se separan videos de imagenes: si el post es un reel/video y Instagram solo
  // expuso la MINIATURA (jpg), NO se manda la miniatura haciendose pasar por el
  // video (eso era el "reel que llega como imagen con logo de pausa").
  const esVideoElPost = /video|reel/.test(tipoPost)
  const bajados = []
  for (const directo of candidatos) {
    if (bajados.length >= 5) break
    const esImagenUrl = ES_URL_IMAGEN.test(directo)
    if (esVideoElPost && esImagenUrl && bajados.length === 0 && !candidatos.some((c) => !ES_URL_IMAGEN.test(c))) {
      // solo hay miniatura y el post es video: no sirve, probamos /dl y si no, error claro
      break
    }
    const tipoCand = esImagenUrl ? "imagen" : "video"
    try {
      const file = await zetaCoreSaveFile(directo, `${prefix}_${bajados.length}`, tipoCand)
      bajados.push({ file, tipo: tipoCand })
    } catch {
      // si lo intentamos como video pero era una foto (o al reves), probamos el otro tipo
      try {
        const file = await zetaCoreSaveFile(directo, `${prefix}_${bajados.length}`, tipoCand === "video" ? "imagen" : "video")
        bajados.push({ file, tipo: tipoCand === "video" ? "imagen" : "video" })
      } catch {}
    }
  }
  const video = bajados.find((b) => b.tipo === "video")
  if (video) {
    for (const b of bajados) if (b !== video) removeFile(b.file)
    return { file: video.file, tipo: "video" }
  }
  if (bajados.length && !esVideoElPost) {
    return { tipo: "imagen", files: bajados.filter((b) => b.tipo === "imagen").map((b) => b.file) }
  }
  for (const b of bajados) removeFile(b.file)
  // 4) /dl como respaldo (necesita la clave de la linea 3 de zeta-core.txt)
  try {
    const file = await zetaCoreDlRetry(url, "instagram", prefix)
    return { file, tipo: "video" }
  } catch (e) {
    dlError = e
  }
  // 5) nada funciono: mensaje claro segun la causa
  const msgMeta = String(errorMeta?.message || errorMeta || "")
  if (/no expone|sin sesion|sin sesi[o]n|no existe o es privado/i.test(msgMeta)) {
    throw new Error("Instagram no deja ver ese post sin sesion iniciada (la API necesita cookies de Instagram del lado de Vercel)")
  }
  throw dlError || errorMeta || new Error("el post no tiene media descargable")
}

async function zetaCoreFacebook(url, prefix) {
  try {
    return await zetaCoreDlRetry(url, "facebook", prefix)
  } catch (dlError) {
    const dlMsg = String(dlError?.message || dlError)
    const data = await zetaCoreJson("/facebook", new URLSearchParams({ query: url }))
    const direct = zetaCorePickMedia(data)
    if (!direct) throw new Error("el video no tiene fuente descargable")
    // el enlace de /facebook suele ser lookaside.fbsbx.com que responde HTML de
    // redireccion, no el video: en ese caso no se descarga, se reintenta /dl
    const esLookaside = /lookaside\.fbsbx\.com/i.test(String(direct))
    if (!esLookaside) {
      try {
        return await zetaCoreSaveFile(String(direct), prefix, "video")
      } catch {
        if (dlMsg.includes("falta la clave")) throw dlError
      }
    }
    try {
      return await zetaCoreDlRetry(url, "facebook", prefix)
    } catch {
      if (dlMsg.includes("falta la clave")) throw dlError
      throw dlError
    }
  }
}

async function zetaCorePin(query, limit = 5) {
  const data = await zetaCoreJson("/pin", new URLSearchParams({ query, limit: String(limit) }), 20000)
  const results = (Array.isArray(data.results) ? data.results : [])
    .map((r) => ({
      titulo: String(r?.titulo || r?.title || r?.description || ""),
      imagen: String(r?.imagen || r?.image || r?.url || "")
    }))
    .filter((r) => /^https:\/\/i\.pinimg\.com\//.test(r.imagen))
    .slice(0, limit)
  if (!results.length) throw new Error("sin resultados")
  return results
}

async function zetaCoreTtSearch(query, limit = 5) {
  let lastError = null
  for (let intento = 1; intento <= 2; intento++) {
    try {
      return await zetaCoreTtSearchOnce(query, limit)
    } catch (e) {
      lastError = e
      const msg = String(e?.message || e)
      // BUSQUEDA_INESTABLE: la API avisa que es intermitente y pide reintentar.
      if (!(msg.includes("BUSQUEDA_INESTABLE") || msg.includes("fuentes de busqueda")) || intento >= 2) throw e
      await sleepMs(2500)
    }
  }
  throw lastError
}

async function zetaCoreTtSearchOnce(query, limit = 5) {
  const data = await zetaCoreJson("/ttsearch", new URLSearchParams({ query, limit: String(limit) }), 15000)
  const results = (Array.isArray(data.results) ? data.results : [])
    .filter((r) => r && /^\d{10,25}$/.test(String(r.videoId || "")) && /^https?:\/\//.test(String(r.url || "")))
    .slice(0, limit)
    .map((r) => ({
      title: String(r.title || ""),
      url: String(r.url),
      author: r.author?.username ? `@${r.author.username}` : String(r.author?.nickname || "")
    }))
  if (!results.length) throw new Error("sin resultados")
  return results
}

async function mediaFile(videoId, kind) {
  const prefix = `zenith_${kind}_${Date.now()}_${Math.floor(Math.random() * 100000)}`
  // YouTube se descarga EXCLUSIVAMENTE via ZETA-CORE (la web API propia del dueno).
  // Sin scraping local, sin yt-dlp, sin otras APIs ni fuentes: si ZETA-CORE no
  // puede, se informa rapido con el motivo real (IP_BLOQUEADA reintentable ya se
  // reintenta dentro de zetaCoreDlRetry aprovechando la rotacion de IP de Vercel).
  try {
    const file = await zetaCoreYt(videoId, kind, prefix)
    if (kind === "audio") {
      const extension = path.extname(file).toLowerCase()
      if (extension === ".webm" || extension === ".opus") {
        const converted = await convertAudioToMp3(file)
        if (converted) return converted
      }
    }
    return file
  } catch (e) {
    cleanPrefix(prefix)
    throw new Error(String(e?.message || e))
  }
}

async function convertAudioToMp3(input) {
  const ffmpeg = await ensureFfmpeg()
  if (!ffmpeg) return null
  const output = path.join(root, `zenith_audio_${Date.now()}_${Math.floor(Math.random() * 100000)}.mp3`)
  const binary = ffmpeg === "ffmpeg" ? "ffmpeg" : `"${ffmpeg}"`
  try {
    await execAsync(`${binary} -y -i "${input}" -vn -ar 44100 -ac 2 -b:a 128k "${output}"`, {
      timeout: 180000,
      maxBuffer: 1024 * 1024 * 8
    })
    if (fs.existsSync(output) && fs.statSync(output).size > 2048) {
      removeFile(input)
      log("audio webm convertido a mp3")
      return output
    }
  } catch (e) {}
  removeFile(output)
  return null
}


async function searchVideos(query, limit = 5) {
  try {
    const data = await zetaCoreJsonReintentado("/ytsearch", new URLSearchParams({ query: String(query), limit: String(limit) }))
    const resultados = Array.isArray(data?.resultados) ? data.resultados : []
    return resultados
      .map((item) => {
        const url = String(item?.url || "")
        const id = extractVideoId(url) || String(item?.videoId || "")
        if (!id && !url) return null
        return { id: id || url, title: String(item?.title || "sin titulo"), url: url || `https://www.youtube.com/watch?v=${id}` }
      })
      .filter(Boolean)
      .slice(0, limit)
  } catch (e) {
    return []
  }
}

async function resolveVideo(input) {
  const raw = String(input || "").trim()
  if (!raw) return null
  const direct = extractVideoId(raw)
  if (direct && /youtu/.test(raw)) return direct
  if (/^[A-Za-z0-9_-]{11}$/.test(raw)) return raw

  const coreBusqueda = await zetaCoreJsonReintentado("/ytsearch", new URLSearchParams({ query: raw, limit: "5" })).catch(() => null)
  const resultados = Array.isArray(coreBusqueda?.resultados) ? coreBusqueda.resultados : []
  for (const item of resultados) {
    const coreUrl = String(item?.url || "")
    const coreId = coreUrl ? extractVideoId(coreUrl) : null
    if (coreId) return coreId
  }
  return null
}

let playDlModule
async function loadPlayDl() {
  if (playDlModule !== undefined) return playDlModule
  try {
    const mod = await import("play-dl")
    playDlModule = mod.default || mod
  } catch (e) {
    playDlModule = null
  }
  return playDlModule
}

async function patchedSearch(query, options = {}) {
  const limit = Number(options.limit) > 0 ? Number(options.limit) : 1
  const id = await resolveVideo(query)
  if (!id) return []
  return [
    {
      url: `https://www.youtube.com/watch?v=${id}`,
      title: String(query),
      id,
      durationInSec: 0,
      thumbnails: []
    }
  ].slice(0, limit)
}

async function patchedStream(url, options = {}) {
  const videoId = extractVideoId(url) || (await resolveVideo(url))
  if (!videoId) throw new Error("video no encontrado")
  const kind = Number(options.quality) === 2 ? "audio" : "video"
  const file = await mediaFile(videoId, kind)
  const extension = path.extname(file).replace(".", "") || (kind === "audio" ? "m4a" : "mp4")
  const stream = fs.createReadStream(file)
  const cleanup = () => removeFile(file)
  stream.on("close", cleanup)
  stream.on("error", cleanup)
  return { stream, type: extension }
}

async function patchPlayDl() {
  const play = await loadPlayDl()
  if (!play || typeof play !== "object") {
    log("play-dl no está instalado; el parche queda inactivo")
    return false
  }
  try {
    if (typeof play.search === "function") play.search = patchedSearch
    if (typeof play.stream === "function") play.stream = patchedStream
    log("play-dl parcheado con scraping")
    return true
  } catch (e) {
    log(`no se pudo parchear play-dl: ${e?.message || e}`)
    return false
  }
}


export async function diagnose() {
  const lines = []
  lines.push(`Node: ${process.version}`)
  const config = zetaCoreConfig()
  lines.push(`ZETA-CORE: ${config.base} (unica via de descarga de YouTube)`)
  lines.push(`clave /dl: ${config.dlKey ? "configurada" : "FALTA (linea 3 de zeta-core.txt)"}`)
  lines.push(`bypass Vercel: ${config.bypass ? "configurado" : "no configurado (linea 2 de zeta-core.txt)"}`)
  const customApi = customApiInfo()
  if (!customApi) {
    lines.push("API propia: no configurada (opcional; mirá la carpeta zenith-api)")
  } else {
    try {
      const healthResponse = await fetch(`${customApi.base}/health`, {
        headers: { Accept: "application/json", "bypass-tunnel-reminder": "true" },
        signal: AbortSignal.timeout(15000)
      })
      const healthData = await healthResponse.json().catch(() => null)
      lines.push(
        healthData?.ok
          ? `API propia: OK (${customApi.base})`
          : `API propia: respondió raro (HTTP ${healthResponse.status})`
      )
    } catch (e) {
      lines.push(`API propia: configurada pero NO responde (${String(e?.message || e).slice(0, 60)})`)
    }
  }
  try {
    const started = Date.now()
    const file = await mediaFile("jNQXAC9IVRw", "audio")
    const size = fs.existsSync(file) ? fs.statSync(file).size : 0
    lines.push(`descarga de prueba via ZETA-CORE: OK (${Math.round(size / 1024)} KB en ${Math.round((Date.now() - started) / 1000)}s)`)
    removeFile(file)
  } catch (e) {
    lines.push(`descarga de prueba via ZETA-CORE: FALLO -> ${String(e?.message || e).slice(0, 350)}`)
  }
  return lines.join("\n")
}

function enlaceDeYouTube(query) {
  const texto = String(query || "").trim()
  const id = extractVideoId(texto)
  if (id) return `https://www.youtube.com/watch?v=${id}`
  if (/^https?:\/\//.test(texto)) return texto
  return ""
}

function numeroDe(v) {
  const n = Number(String(v ?? "").toString().replace(/\D/g, ""))
  return Number.isFinite(n) && n > 0 ? n : null
}

// Datos publicos del video (titulo, canal, visitas, likes y duracion) sacados de
// la propia pagina de YouTube: la API de descargas no siempre los manda y la
// ficha de #play2 se quedaba sin esos campos.

export async function zetaCorePlayMeta(query, kind) {
  const texto = String(query || "").trim()
  const params = new URLSearchParams(/^https?:\/\//i.test(texto) ? { url: texto } : { query: texto })
  if (kind !== "audio") params.set("quality", "720p")
  const data = await zetaCoreJsonReintentado(kind === "audio" ? "/ytmp3" : "/ytmp4", params)
  if (data?.aviso) log(`ZETA-CORE aviso: ${String(data.aviso).slice(0, 120)}`)
  const videoId = extractVideoId(String(data?.videoId || "")) || extractVideoId(String(data?.link || "")) || extractVideoId(texto) || null
  return {
    videoId,
    titulo: data?.titulo || data?.title || "",
    canal: data?.canal || data?.autor || data?.channel || "",
    visitas: numeroDe(data?.visitas ?? data?.views),
    likes: numeroDe(data?.likes),
    duracion: Number(data?.duracion_segundos) || 0,
    link: String(data?.link || enlaceDeYouTube(texto)),
    miniatura: data?.miniatura || data?.thumbnail || "",
    descargaDirecta: String(data?.descarga_directa || "").trim(),
    consulta: texto
  }
}

function zetaCoreDlClaves() {
  try {
    const file = path.join(root, "zeta-core.txt")
    if (!fs.existsSync(file)) return []
    const lines = fs
      .readFileSync(file, "utf8")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
    const candidatas = [lines[2], lines[1]].filter((c) => c && !/^https?:\/\//i.test(c))
    return [...new Set(candidatas)]
  } catch {}
  return []
}

function urlConClaveDl(urlTexto, clave) {
  let url
  try {
    url = new URL(String(urlTexto))
  } catch {
    return String(urlTexto)
  }
  if (!/\/dl\/?$/.test(url.pathname)) return String(urlTexto)
  if (url.searchParams.get("key")) return String(urlTexto)
  if (!clave) throw new Error("la API devolvio un enlace /dl que exige clave pero falta la clave en la linea 3 de zeta-core.txt")
  url.searchParams.set("key", clave)
  return url.toString()
}

function mensajeDeCuerpoJson(data, fallback) {
  const d = data && typeof data === "object" ? data : {}
  const code = typeof d.code === "string" ? d.code : ""
  const texto = d.message || (typeof d.error === "string" ? d.error : "") || d.error?.message || ""
  const combinado = `${code} ${texto}`
  if (/AGE_CHECK|AGE_RESTRICTED|restricci[oó]n de edad|restriccion de edad/i.test(combinado)) return "restriccion de edad"
  return code && texto && !texto.includes(code) ? `${code}: ${texto}` : texto || fallback || "error de ZETA-CORE"
}

async function descargarZetaDirecto(directo, config, claves) {
  const headers = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
    Accept: "*/*"
  }
  let usada = ""
  let esWrapperDl = false
  try {
    esWrapperDl = /\/dl\/?$/.test(new URL(directo).pathname)
  } catch {}
  if (esWrapperDl) {
    const existente = (() => {
      try {
        const v = new URL(directo).searchParams.get("key")
        return v ? v : ""
      } catch {
        return ""
      }
    })()
    if (existente) {
      usada = existente
      directo = String(directo)
    } else {
      if (!claves || !claves.length) throw new Error("la API devolvio un enlace /dl que exige clave pero falta la clave en la linea 3 de zeta-core.txt")
      directo = urlConClaveDl(directo, claves[0])
      try {
        usada = new URL(directo).searchParams.get("key") || ""
      } catch {}
    }
    if (usada) headers["x-api-key"] = usada
  }
  if (config.bypass) headers["x-vercel-protection-bypass"] = config.bypass
  for (let intento = 1; intento <= 3; intento++) {
    try {
      const respuesta = await axios.get(directo, { responseType: "arraybuffer", timeout: 60000, headers, maxRedirects: 5 })
      const buffer = Buffer.from(respuesta?.data || [])
      const ct = String(respuesta?.headers?.["content-type"] || respuesta?.headers?.["Content-Type"] || "")
      const pareceJson = buffer.length && (buffer[0] === 0x7b || buffer[0] === 0x5b)
      const pareceHtml = buffer.length && buffer[0] === 0x3c
      if (pareceJson || /json/i.test(ct)) {
        let data = null
        try {
          data = JSON.parse(buffer.toString("utf8"))
        } catch {}
        if (data && (data.ok === false || data.error || data.message)) {
          const e = new Error(mensajeDeCuerpoJson(data, "la API no devolvio el archivo"))
          e.status = Number(respuesta?.status) === 200 ? 502 : Number(respuesta?.status) || 0
          e.reintentar = data?.reintentar === true
          throw e
        }
      } else if (/html/i.test(ct) || pareceHtml) {
        throw new Error("el enlace de descarga devolvio HTML en lugar del archivo (token del CDN vencido)")
      }
      if (!buffer.length) throw new Error("archivo vacío de ZETA-CORE")
      if (buffer.length < 1024) throw new Error("el archivo recibido es demasiado chico para ser un media valido")
      return buffer
    } catch (e) {
      const status = Number(e?.response?.status || e?.status) || 0
      let reintentar = e?.reintentar === true
      let mensaje = String(e?.message || e)
      if (status && e?.response?.data) {
        try {
          const data = JSON.parse(Buffer.from(e.response.data).toString("utf8"))
          reintentar = data?.reintentar === true
          mensaje = mensajeDeCuerpoJson(data, `HTTP ${status}`)
        } catch {}
      }
      if (/^Request failed with status code/i.test(mensaje) && status && mensaje.endsWith(String(status))) mensaje = `HTTP ${status}`
      if (status === 401) {
        const restante = (claves || []).find((c) => c !== usada) || null
        const err = new Error(restante ? "clave /dl rechazada (401)" : "clave /dl rechazada (401): la DL_KEY del entorno de Vercel esta desactualizada")
        err.esClaveRechazada = true
        err.claveRechazada = usada
        err.siguienteClave = restante
        throw err
      }
      if (status === 400 || status === 404) throw new Error(mensaje)
      if (status === 502 && reintentar && intento < 3) {
        await sleepMs(intento === 1 ? 3000 : 8000)
        continue
      }
      throw new Error(mensaje)
    }
  }
  throw new Error("fallo la descarga de ZETA-CORE")
}

export async function zetaCorePlayDl(meta, kind) {
  if (!meta || typeof meta !== "object") meta = { descargaDirecta: meta, videoId: meta }
  const config = zetaCoreConfig()
  const claves = zetaCoreDlClaves()
  const wrapperDe = (id) =>
    `${config.base}/dl?${new URLSearchParams({ query: String(id), kind: kind === "audio" ? "audio" : "video" }).toString()}`
  let directo = String(meta.descargaDirecta || "").trim() || (meta.videoId ? wrapperDe(meta.videoId) : "")
  if (!/^https?:\/\//i.test(directo)) throw new Error("la API no devolvio enlace de descarga")
  let wrapperProbado = Boolean(meta.videoId) && directo === wrapperDe(meta.videoId)
  let ultimoError = null
  const clavesProbadas = new Set()
  for (let ciclo = 1; ciclo <= 4; ciclo++) {
    try {
      return await descargarZetaDirecto(directo, config, claves)
    } catch (e) {
      if (e?.esClaveRechazada) {
        if (e?.claveRechazada) clavesProbadas.add(String(e.claveRechazada))
        if (e?.siguienteClave && !clavesProbadas.has(String(e.siguienteClave))) {
          clavesProbadas.add(String(e.siguienteClave))
          try {
            const u = new URL(directo)
            if (/\/dl\/?$/.test(u.pathname)) {
              u.searchParams.set("key", e.siguienteClave)
              directo = u.toString()
              continue
            }
          } catch {}
        }
        throw new Error("clave /dl rechazada (401): la DL_KEY del entorno de Vercel esta desactualizada")
      }
      ultimoError = e
      const msg = String(e?.message || e)
      if (/401|falta la clave|restriccion de edad|no esta disponible|VIDEO_UNAVAILABLE|VIDEO_ID_INVALID|HTTP 400|HTTP 404/.test(msg)) throw e
      if (ciclo >= 4) throw e
      await sleepMs(ciclo === 1 ? 3000 : 8000)
      let nuevo = ""
      if (!wrapperProbado && meta.videoId) {
        nuevo = wrapperDe(meta.videoId)
        wrapperProbado = true
      } else if (meta.consulta) {
        try {
          const fresco = await zetaCorePlayMeta(meta.consulta, kind)
          nuevo = String(fresco?.descargaDirecta || "").trim()
        } catch {}
      }
      if (!/^https?:\/\//i.test(nuevo) || nuevo === directo) throw ultimoError
      directo = nuevo
    }
  }
  throw ultimoError || new Error("fallo la descarga de ZETA-CORE")
}

export {
  ensureFfmpeg,
  resolveVideo,
  searchVideos,
  mediaFile,
  patchPlayDl,
  patchedSearch,
  patchedStream,
  customApiInfo,
  customApiDownloadUrl,
  zetaCoreBase,
  zetaCoreYt,
  zetaCoreMeta,
  zetaCoreDl,
  zetaCoreTiktok,
  zetaCoreX,
  zetaCoreInstagram,
  zetaCoreFacebook,
  zetaCoreTtSearch,
  zetaCorePin
}


const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (invokedDirectly) {
  const query = process.argv.slice(2).join(" ").trim() || "hola remix"
  const id = await resolveVideo(query)
  if (!id) {
    console.log("No se encontró el video")
    process.exit(1)
  }
  const file = await mediaFile(id, "audio")
  console.log(`OK ${file}`)
}
