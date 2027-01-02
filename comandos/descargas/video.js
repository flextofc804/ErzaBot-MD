import fs from "fs"
import path from "path"
import { spawn, execFile } from "child_process"
import { promisify } from "util"
import ffmpegPath from "ffmpeg-static"
import { panel } from "../../lib/handler.js"
import { verificarVideo } from "../../lib/media-valida.js"
import { fmtMinutos, fmtVisitas, searchHistory } from "../../lib/legacy-bridge.js"
import { enviarPortadaCompuesta } from "../../lib/portada-play.js"
import { seguirHasta } from "../../lib/tarea-larga.js"

// Comando unico para bajar videos de YouTube. Aliases: .play2, .playvideo,
// .video, .mp4, .ytmp4. Usa solo la API ZETA-CORE: sin respaldos, sin
// scraping y sin otras APIs.

// Nombre del documento con el titulo real del video (en vez de "juviabot_video.mp4").
// Se sacan los caracteres que Windows/WhatsApp no aceptan en nombres de archivo.
function nombreDeArchivo(meta, porDefecto) {
  const crudo = String(meta?.titulo || meta?.title || "").replace(/\s+/g, " ").trim()
  if (!crudo || /^https?:\/\//i.test(crudo)) return porDefecto
  const limpio = crudo
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "")
    .replace(/^[.\s]+|[.\s]+$/g, "")
    .slice(0, 80)
    .trim()
  if (!limpio) return porDefecto
  return (/\.mp4$/i.test(limpio) ? limpio : `${limpio}.mp4`)
}

function explicarError(mensaje) {
  const texto = String(mensaje || "")
  const clavePermanente = Object.keys(MENSAJE_PERMANENTE).find((clave) => texto.includes(clave))
  if (clavePermanente) return MENSAJE_PERMANENTE[clavePermanente]
  if (/DRM protected/i.test(texto)) return MENSAJE_PERMANENTE.DRM_PROTECTED
  if (/Private video/i.test(texto)) return MENSAJE_PERMANENTE.PRIVATE_VIDEO
  if (/members.only|Members only/i.test(texto)) return MENSAJE_PERMANENTE.MEMBERS_ONLY
  if (/Sign in to confirm your age|restricci[oó]n de edad/i.test(texto)) return MENSAJE_PERMANENTE.AGE_RESTRICTED
  if (/copyright/i.test(texto)) return MENSAJE_PERMANENTE.COPYRIGHT
  if (/Video unavailable/i.test(texto)) return MENSAJE_PERMANENTE.VIDEO_UNAVAILABLE
  if (/VIDEO_INCOMPLETO|no se pudo obtener un video/i.test(texto)) {
    return "⚠️ el servidor no pudo entregar el video completo.\n> Probá de nuevo en 1 o 2 minutos"
  }
  if (/IP_BLOQUEADA/i.test(texto)) {
    return "⚠️ YouTube bloqueó la IP del servidor un momento.\n> Probá de nuevo en 1 o 2 minutos"
  }
  if (/anti-bot|verificaci[oó]n|no se pudo obtener|bloque|403|inicia sesi[oó]n/i.test(texto)) {
    return "⚠️ YouTube bloqueó la descarga en este momento.\n> Probá de nuevo en unos minutos"
  }
  if (/no encontré|no encontre|sin resultados/i.test(texto)) {
    return "🔎 No encontré ese video. Probá con otro nombre"
  }
  if (/no es un video valido|no es un video válido|es demasiado chico|no tiene video|vino en formato webm/i.test(texto)) {
    return "⚠️ La API devolvió un archivo que no es un video.\n> Probá de nuevo o con otro video"
  }
  if (/enotfound|econnrefused|network|fetch failed|timeout|aborted/i.test(texto)) {
    return "🌐 La API no respondió. Probá de nuevo en unos minutos"
  }
  if (/pesa mas de 2 GB|2 GB/i.test(texto)) {
    return "📦 WhatsApp no acepta un archivo tan grande (2 GB). Probá con un video más corto"
  }
  if (/subida a WhatsApp fallo/i.test(texto)) {
    return "✅ El video se descargó bien, pero WhatsApp cortó la subida.\n> Probá de nuevo: si sigue, revisá la conexión del servidor"
  }
  if (/no hay espacio|ENOSPC|no space left/i.test(texto)) {
    return "💾 El servidor se quedó sin espacio libre para bajar y enviar ese video.\n> Probá de nuevo en un minuto"
  }
  const detalle = String(mensaje || "").trim().slice(0, 100)
  return detalle ? `❌ No se pudo descargar ese video.\n> ${detalle}` : "❌ No se pudo descargar ese video. Probá de nuevo en unos minutos"
}

// Manda el video como video normal (se ve y suena en el chat). Si WhatsApp
// rechaza la subida, reintenta una vez y devuelve el error.
async function mandarVideo(sock, m, media) {
  try {
    await sock.sendMessage(
      m.chat,
      { video: media, mimetype: "video/mp4" },
      { quoted: m.mensaje || undefined }
    )
    return null
  } catch (e) {
    return e
  }
}

// Ultimo recurso: manda el video como documento para que igual llegue.
async function mandarDocumento(sock, m, media, nombreArchivo, existeArchivo) {
  try {
    await sock.sendMessage(
      m.chat,
      { document: media, mimetype: "video/mp4", fileName: nombreArchivo },
      { quoted: m.mensaje || undefined }
    )
    return null
  } catch (e) {
    return e
  }
}

function ffmpegBinario() {
  return ffmpegPath && fs.existsSync(ffmpegPath) ? ffmpegPath : "ffmpeg"
}

function correrFfmpeg(entrada, salida, extra) {
  return new Promise((resolve) => {
    let terminado = false
    let stderr = ""
    try {
      const proc = spawn(ffmpegBinario(), ["-y", "-i", entrada, ...extra, salida], { stdio: ["ignore", "pipe", "pipe"] })
      proc.stderr.on("data", (d) => {
        stderr += d.toString()
        if (stderr.length > 8000) stderr = stderr.slice(-8000)
      })
      proc.on("error", (e) => {
        if (terminado) return
        terminado = true
        resolve({ ok: false, code: -1, stderr: stderr || String(e?.message || e) })
      })
      proc.on("close", (code) => {
        if (terminado) return
        terminado = true
        const ok = code === 0 && fs.existsSync(salida) && fs.statSync(salida).size > 0
        if (!ok) { try { fs.rmSync(salida, { force: true }) } catch {} }
        resolve({ ok, code: code ?? -1, stderr })
      })
    } catch (e) {
      resolve({ ok: false, code: -1, stderr: String(e?.message || e) })
    }
  })
}

const ejecutar = promisify(execFile)

// Lee la info real del archivo con ffmpeg (contenedor, codecs, resolucion y
// duracion). ffmpeg no tiene salida "normal": siempre deja la info en stderr.
async function leerInfoFfmpeg(archivo) {
  try {
    const r = await ejecutar(ffmpegBinario(), ["-hide_banner", "-i", archivo], {
      timeout: 60000,
      windowsHide: true,
      maxBuffer: 4 * 1024 * 1024
    })
    return String(r?.stderr || "")
  } catch (e) {
    return String(e?.stderr || "")
  }
}

// Revisa si el mp4 es "fragmentado" (trae cajas moof/mvex, tipico de los
// streams de YouTube). WhatsApp no lo abre bien y lo marca como formato inusual.
function esMp4Fragmentado(archivo) {
  let fd = null
  try {
    fd = fs.openSync(archivo, "r")
    const tam = Math.min(fs.statSync(archivo).size, 4 * 1024 * 1024)
    const buf = Buffer.alloc(tam)
    fs.readSync(fd, buf, 0, tam, 0)
    const texto = buf.toString("latin1")
    return texto.includes("mvex") || texto.includes("moof")
  } catch {
    return false
  } finally {
    if (fd !== null) { try { fs.closeSync(fd) } catch {} }
  }
}

// Devuelve { contenedor, video, audio, ancho, alto, duracion, fragmentado }
// segun lo que ve ffmpeg en el archivo real.
async function analizarVideo(archivo) {
  const texto = await leerInfoFfmpeg(archivo)
  const input = (texto.match(/Input #0,\s*([^\n]+)/i) || [])[1] || ""
  let contenedor = "desconocido"
  if (/mp4|mov,|m4a|3gp/i.test(input)) contenedor = "mp4"
  else if (/matroska|webm/i.test(input)) contenedor = "webm"
  else if (/mpegts/i.test(input)) contenedor = "ts"
  else if (/flv/i.test(input)) contenedor = "flv"
  const v = texto.match(/Stream #[^\n]*:\s*Video:\s*([a-z0-9_]+)/i)
  const a = texto.match(/Stream #[^\n]*:\s*Audio:\s*([a-z0-9_]+)/i)
  const res = texto.match(/Stream #[^\n]*:\s*Video:[^\n]*?(\d{2,5})x(\d{2,5})/i)
  const dur = texto.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/)
  return {
    contenedor,
    video: v ? String(v[1]).toLowerCase() : "",
    audio: a ? String(a[1]).toLowerCase() : "",
    ancho: res ? Number(res[1]) : 0,
    alto: res ? Number(res[2]) : 0,
    duracion: dur ? Number(dur[1]) * 3600 + Number(dur[2]) * 60 + Math.round(Number(dur[3])) : 0,
    fragmentado: contenedor === "mp4" && esMp4Fragmentado(archivo)
  }
}

// Lo que WhatsApp reproduce sin problemas: MP4 normal (no fragmentado),
// video h264 y audio aac (o sin audio).
function esCompatibleWhatsApp(info) {
  if (!info) return false
  return (
    info.contenedor === "mp4" &&
    !info.fragmentado &&
    info.video === "h264" &&
    (!info.audio || info.audio === "aac")
  )
}

// Deja el archivo listo para WhatsApp sin recodificar:
// 1) Si ya es MP4 normal h264/aac, no toca nada.
// 2) Si es MP4 fragmentado o falta el indice al principio, hace remux
//    (ffmpeg -c copy +faststart): solo copia, no recodifica, es rapido.
// 3) Si el codec no es h264/aac, prueba otras calidades de la API.
async function dejarListoParaWhatsApp(archivo, meta) {
  const tamInicial = fs.existsSync(archivo) ? fs.statSync(archivo).size : 0
  console.log(`[PLAY2] descarga lista: ${archivo}, ${Math.round(tamInicial / 1024 / 1024)} MB, existe: ${fs.existsSync(archivo) ? "sí" : "no"}`)
  let info = await analizarVideo(archivo)
  if (esCompatibleWhatsApp(info)) return { ok: true, archivo, info, accion: "sin convertir" }

  const remux = async (entrada) => {
    const salida = `${entrada}.compat.mp4`
    console.log(`[PLAY2] remux: entrada ${entrada} -> salida ${salida}`)
    const r = await correrFfmpeg(entrada, salida, [
      "-c", "copy", "-movflags", "+faststart", "-map", "0:v:0", "-map", "0:a:0?"
    ])
    if (!r.ok) {
      const tail = String(r.stderr || "").split("\n").filter((l) => l.trim() && !/^warning/i.test(l.trim())).slice(-8).join(" | ").slice(0, 500)
      console.log(`[PLAY2] remux fallo (codigo ${r.code}): ${tail || "sin detalle"}`)
      try { fs.rmSync(salida, { force: true }) } catch {}
      return null
    }
    const info2 = await analizarVideo(salida)
    const tamSalida = fs.existsSync(salida) ? fs.statSync(salida).size : 0
    console.log(`[PLAY2] remux listo: ${salida}, ${Math.round(tamSalida / 1024 / 1024)} MB, existe: ${fs.existsSync(salida) ? "sí" : "no"}`)
    if (esCompatibleWhatsApp(info2)) return { archivo: salida, info: info2 }
    try { fs.rmSync(salida, { force: true }) } catch {}
    return null
  }

  // MP4 (aunque sea fragmentado o sin faststart) con codecs correctos: remux.
  if (info.video === "h264" && (!info.audio || info.audio === "aac")) {
    const r = await remux(archivo)
    if (r) {
      try { fs.rmSync(archivo, { force: true }) } catch {}
      return { ok: true, archivo: r.archivo, info: r.info, accion: "remux (copy)" }
    }
    // Plan B: si el remux fallo, se intenta enviar el archivo original tal cual
    // (ZETA-CORE/yt-dlp ya entregan MP4 H.264 + AAC). Mejor enviarlo sin
    // faststart que no enviar nada.
    console.log(`[PLAY2] remux no disponible, se intenta enviar el archivo original`)
    return { ok: true, archivo, info, accion: "original (remux fallo)" }
  }

  // Codec incompatible (VP9, AV1, Opus...): buscar otra calidad en la API
  // antes de pensar en recodificar una pelicula entera.
  // ZETA-CORE ya no existe: no se prueban otras calidades por esa via.

  return { ok: false, archivo, info, accion: "sin convertir" }
}

// Comprime un video con ffmpeg a la resolucion y bitrate indicados, para que
// entre de una sola vez en WhatsApp (sin partirlo). Devuelve el archivo nuevo.
async function comprimirVideo(archivo, altura, topeMB, duracionSeg) {
  const dir = path.join(process.cwd(), "yt-tmp")
  try { fs.mkdirSync(dir, { recursive: true }) } catch {}
  const salida = path.join(dir, `juvia_comp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}.mp4`)
  const extra = []
  if (altura) extra.push("-vf", `scale=-2:${altura}:flags=lanczos`)
  const kbps = duracionSeg > 0
    ? Math.max(180, Math.round(((Number(topeMB) || 55) * 1024 * 1024 * 8) / duracionSeg / 1000 * 0.92) - 128)
    : 900
  extra.push(
    "-c:v", "libx264", "-preset", "fast", "-crf", "22", "-maxrate", `${kbps}k`, "-bufsize", `${kbps * 2}k`, "-pix_fmt", "yuv420p",
    "-c:a", "aac", "-b:a", "128k",
    "-movflags", "+faststart"
  )
  const r = await correrFfmpeg(archivo, salida, extra)
  if (!r.ok || !fs.existsSync(salida) || fs.statSync(salida).size === 0) {
    try { fs.rmSync(salida, { force: true }) } catch {}
    throw new Error("compresión fallo")
  }
  return salida
}

// Limites de WhatsApp: como mensaje de video se corta cerca de 64 MB; como
// documento aguanta hasta 2 GB. Todo lo que pase de 60 MB va como documento.
const LIMITE_VIDEO_MB = 60
// Duracion: hasta 45 minutos (ej. 40 min) va como video normal; de ahi en
// adelante (ej. 50 min) va como documento.
const LIMITE_VIDEO_SEG = 45 * 60

// Mapa de cada calidad a su resolucion y bitrate aproximado (kbps). Sirve para
// estimar el tamaño del archivo antes de empezar a bajar.
const INFO_CALIDAD = {
  "1080p": { resolucion: "1920x1080", bitrate: 2500 },
  "720p": { resolucion: "1280x720", bitrate: 1200 },
  "480p": { resolucion: "854x480", bitrate: 700 },
  "360p": { resolucion: "640x360", bitrate: 450 },
  "240p": { resolucion: "426x240", bitrate: 250 },
  "144p": { resolucion: "256x144", bitrate: 120 }
}
const ESCALONES = ["1080p", "720p", "480p", "360p", "240p", "144p"]

function calidadPorDuracion(duracionSeg, calidadPedida) {
  const pedida = String(calidadPedida || "").trim().toLowerCase()
  if (pedida && INFO_CALIDAD[pedida]) return pedida
  const d = Number(duracionSeg) || 0
  const esLargo = d >= 15 * 60
  if (esLargo) return "360p"
  if (!d) return "720p"
  if (d <= 10 * 60) return "1080p"
  return "720p"
}

function parsearCalidadPedida(texto) {
  const m = String(texto || "").match(/\b(1080p|720p|480p|360p|240p|144p)\b/i)
  return m ? m[1].toLowerCase() : ""
}

function estimarTamanoMB(bitrateKbps, duracionSeg) {
  const d = Number(duracionSeg) || 0
  if (!d || !bitrateKbps) return 0
  return Math.round((bitrateKbps * d) / 8 / 1024)
}

function capearCalidadParaLargo(calidad, esLargo) {
  if (!esLargo) return calidad
  const idxTope = ESCALONES.indexOf("360p")
  const idx = ESCALONES.indexOf(String(calidad || "").toLowerCase())
  if (idx === -1) return "360p"
  if (idx < idxTope) return "360p"
  return calidad
}

function bajarEscalon(calidad) {
  const idx = ESCALONES.indexOf(String(calidad || "").toLowerCase())
  if (idx === -1 || idx >= ESCALONES.length - 1) return calidad
  return ESCALONES[idx + 1]
}

const UMBRAL_LARGO_SEG = 15 * 60

function duracionTexto(seg) {
  const total = Math.max(0, Math.round(Number(seg) || 0))
  if (!total) return ""
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  if (h > 0) return `${h}h ${m}m`
  return `${Math.max(1, m)}m`
}

// Mensaje de progreso para peliculas (video largo), estilo JuviaBot-MD azul.
function panelProgreso() {
  return [
    "┌─💙 𝗝𝗨𝗩𝗜𝗔𝗕𝗢𝗧-𝗠𝗗",
    "├ 🫧 Descargando película...",
    "├ ⏳ Esto puede tardar unos minutos 💙",
    "└─🎬 𝗝𝗨𝗩𝗜𝗔𝗕𝗢𝗧-𝗠𝗗"
  ].join("\n")
}

// Panel azul para cuando el video no se puede dejar en un formato que
// WhatsApp acepte (asi no se manda un archivo que va a bloquear).
function panelNoCompatible(meta, tamanoMB) {
  const dur = duracionTexto(meta?.duracion)
  const link = meta?.link || (meta?.videoId ? `https://www.youtube.com/watch?v=${meta.videoId}` : "")
  return [
    "┌─💙 𝗝𝗨𝗩𝗜𝗔𝗕𝗢𝗧-𝗠𝗗",
    "├ 🎬 𝗩𝗜𝗗𝗘𝗢 𝗡𝗢 𝗘𝗡𝗩𝗜𝗔𝗕𝗟𝗘",
    `├ ✦ Título: ${meta?.titulo || "video de YouTube"}`,
    `├ ✦ Duración: ${dur || "desconocida"}`,
    `├ ✦ Tamaño: ${tamanoMB || 0} MB`,
    "├",
    "├ ⚠️ Este video no se pudo enviar: su formato",
    "├ no es compatible con WhatsApp",
    "├ ✦ Míralo desde aquí:",
    `├ ${link}`,
    "└─⬇️ 𝗝𝗨𝗩𝗜𝗔𝗕𝗢𝗧-𝗠𝗗"
  ].join("\n")
}

// Plan B cuando el archivo final pesa mas de lo que WhatsApp acepta.
function panelPesado(meta) {
  const dur = duracionTexto(meta?.duracion)
  const link = meta?.link || (meta?.videoId ? `https://www.youtube.com/watch?v=${meta.videoId}` : "")
  return [
    "┌─💙 𝗝𝗨𝗩𝗜𝗔𝗕𝗢𝗧-𝗠𝗗",
    "├ 🎬 𝗩𝗜𝗗𝗘𝗢 𝗠𝗨𝗬 𝗣𝗘𝗦𝗔𝗗𝗢",
    `├ ✦ Título: ${meta?.titulo || "video de YouTube"}`,
    `├ ✦ Duración: ${dur || "desconocida"}`,
    "├ ✦ Tamaño: más de 2 GB",
    "├",
    "├ ⚠️ Es muy grande para enviarlo por WhatsApp",
    "├ ✦ Míralo desde aquí:",
    `├ ${link}`,
    "└─⬇️ 𝗝𝗨𝗩𝗜𝗔𝗕𝗢𝗧-𝗠𝗗"
  ].join("\n")
}

function metaDeZeta(data, videoIdRespaldo) {
  const id = String(data?.videoId || videoIdRespaldo || "").trim()
  const tituloCrudo = String(data?.titulo || data?.title || "").trim()
  const titulo = tituloCrudo && !/^https?:\/\//i.test(tituloCrudo) ? tituloCrudo : ""
  return {
    videoId: id,
    titulo,
    link: id ? `https://www.youtube.com/watch?v=${id}` : "",
    miniatura: data?.miniatura || data?.thumbnail || (id ? `https://i.ytimg.com/vi/${id}/maxresdefault.jpg` : ""),
    canal: data?.canal || data?.autor || data?.channel || "",
    likes: Number(data?.likes) || "",
    duracion: Number(data?.duracion_segundos) || 0,
    visitas: Number(data?.visitas || data?.views) || "",
    publicacion: String(data?.publicacion || data?.publishDate || data?.fecha || "").trim(),
    descripcion: data?.descripcion || ""
  }
}

// Errores que NO se arreglan reintentando ni cambiando de metodo: el video
// en si no se puede bajar (proteccion anticopia, privado, borrado, etc.).
function esErrorPermanente(mensaje) {
  const t = String(mensaje || "")
  return /DRM_PROTECTED|PRIVATE_VIDEO|VIDEO_UNAVAILABLE|MEMBERS_ONLY|AGE_RESTRICTED|LIVE_VIDEO|COPYRIGHT|DRM protected|Private video|Video unavailable|members.only|Members only|Sign in to confirm your age|restricci[oó]n de edad|copyright/i.test(
    t
  )
}

// Texto que ve el usuario cuando el video no se puede bajar por un motivo
// permanente. Cada motivo tiene su salida clara.
const MENSAJE_PERMANENTE = {
  DRM_PROTECTED:
    "❌ Ese video tiene protección anticopia (DRM) y no se puede descargar.\n> Probá con otro número de la lista, por ejemplo .play2 2",
  PRIVATE_VIDEO: "❌ Ese video es privado y no se puede descargar.\n> Probá con otro número de la lista, por ejemplo .play2 2",
  VIDEO_UNAVAILABLE:
    "❌ Ese video no está disponible (borrado o bloqueado).\n> Probá con otro número de la lista, por ejemplo .play2 2",
  MEMBERS_ONLY:
    "❌ Ese video es solo para miembros del canal y no se puede descargar.\n> Probá con otro número de la lista, por ejemplo .play2 2",
  AGE_RESTRICTED:
    "❌ Ese video tiene restricción de edad y no se puede descargar.\n> Probá con otro número de la lista, por ejemplo .play2 2",
  LIVE_VIDEO: "❌ Ese video es una transmisión en vivo y no se puede descargar.\n> Probá con otro número de la lista, por ejemplo .play2 2",
  COPYRIGHT: "❌ Ese video fue bloqueado por derechos de autor (copyright).\n> Probá con otro número de la lista, por ejemplo .play2 2",
  TIMEOUT_90S: "⏳ No se pudo empezar a descargar en 90 segundos.\n> Probá de nuevo en unos minutos o con otro video",
  PRIMER_BYTE_TIMEOUT:
    "⏳ el servidor no empezó a mandar el video a tiempo.\n> Probá de nuevo en unos minutos o con otro video",
  INACTIVIDAD_60S:
    "⏳ Se cortó la descarga: 60 segundos sin datos.\n> Probá de nuevo en unos minutos",
  TIMEOUT_INFO_30S: "⏳ ZETA-CORE no respondió la info en 30 segundos.\n> Probá de nuevo en unos minutos"
}

// Chequeo previo: pide la info del video a yt-dlp sin bajarlo. Si es DRM,
// privado, borrado, solo para miembros, con edad o en vivo, falla en segundos
// sin probar xcasper, ZETA-CORE ni la descarga local.
async function chequeoPrevio(consulta, videoId) {
  const hora = () => new Date().toLocaleTimeString("es-AR", { hour12: false })
  const url = videoId ? `https://www.youtube.com/watch?v=${videoId}` : String(consulta || "").trim()
  let salida = ""
  let textoError = ""
  try {
    const { ensureYtDlp } = await import("../../youtube.js")
    const binary = await ensureYtDlp()
    if (!binary) {
      console.log(`[PLAY2] ${hora()} chequeo previo: yt-dlp no disponible, se salta el chequeo`)
      return { duracion: 0 }
    }
    try {
      const r = await ejecutar(binary, ["--dump-json", "--no-download", "--no-playlist", "--no-warnings", url], {
        timeout: 30000,
        maxBuffer: 12 * 1024 * 1024,
        windowsHide: true
      })
      salida = String(r?.stdout || "")
      textoError = String(r?.stderr || "")
    } catch (e) {
      salida = String(e?.stdout || "")
      textoError = String(e?.stderr || e?.message || e)
    }

    let motivo = ""
    if (/DRM protected/i.test(textoError)) motivo = "DRM_PROTECTED"
    else if (/Private video/i.test(textoError)) motivo = "PRIVATE_VIDEO"
    else if (/members.only|Members only/i.test(textoError)) motivo = "MEMBERS_ONLY"
    else if (/Sign in to confirm your age|age.restricted|AGE_RESTRICTED/i.test(textoError)) motivo = "AGE_RESTRICTED"
    else if (/copyright/i.test(textoError)) motivo = "COPYRIGHT"
    else if (/Video unavailable|not a valid URL|Unable to extract/i.test(textoError)) motivo = "VIDEO_UNAVAILABLE"

    let json = null
    try {
      const linea = salida.split("\n").map((l) => l.trim()).find((l) => l.startsWith("{"))
      if (linea) json = JSON.parse(linea)
    } catch {}
    if (json) {
      if (json.is_live) motivo = "LIVE_VIDEO"
      const avail = String(json.availability || "")
      if (/private/i.test(avail)) motivo = "PRIVATE_VIDEO"
      else if (/subscriber_only|premium_only/i.test(avail)) motivo = "MEMBERS_ONLY"
    }

    if (motivo) {
      const legible = motivo === "DRM_PROTECTED" ? "DRM detectado" : `${motivo.toLowerCase().replace(/_/g, " ")} detectado`
      console.log(`[PLAY2] ${hora()} chequeo previo: ${legible}, no se intenta descargar`)
      throw new Error(motivo)
    }

    const duracion = Number(json?.duration) || 0
    const durTxt = duracion ? duracionTexto(duracion) : "duración desconocida"
    const estimado = estimarTamanoMB(INFO_CALIDAD["360p"].bitrate, duracion)
    console.log(`[PLAY2] ${hora()} chequeo previo ok: ${durTxt}, 360p disponible, tamaño estimado ${estimado || "?"} MB`)
    return { duracion, json }
  } catch (e) {
    if (esErrorPermanente(e?.message)) throw e
    // Si el chequeo falla por red o por yt-dlp, no se bloquea la descarga.
    console.log(`[PLAY2] ${hora()} chequeo previo no concluyente: ${String(e?.message || e).slice(0, 120)}`)
    return { duracion: 0 }
  }
}

// Espera una promesa con tiempo maximo para no quedarse colgado en una fuente.
function conTimeout(promesa, ms, etiqueta = "fuente") {
  let reloj
  const corte = new Promise((_, rechazar) => {
    reloj = setTimeout(() => rechazar(new Error(`timeout de ${etiqueta} (${Math.round(ms / 1000)}s)`)), ms)
    if (typeof reloj.unref === "function") reloj.unref()
  })
  return Promise.race([promesa, corte]).finally(() => clearTimeout(reloj))
}

function idDeConsulta(consulta) {
  const texto = String(consulta || "").trim()
  const m = texto.match(/(?:v=|youtu\.be\/|shorts\/|embed\/|live\/)([A-Za-z0-9_-]{11})/)
  if (m) return m[1]
  return /^[A-Za-z0-9_-]{11}$/.test(texto) ? texto : ""
}

function metaDeInfo(info, consulta, respaldo) {
  const id = info?.videoId || respaldo?.videoId || ""
  return {
    videoId: id,
    titulo: info?.titulo || respaldo?.titulo || consulta,
    link: id ? `https://www.youtube.com/watch?v=${id}` : String(consulta || ""),
    miniatura: info?.miniatura || respaldo?.miniatura || (id ? `https://i.ytimg.com/vi/${id}/maxresdefault.jpg` : ""),
    canal: info?.canal || respaldo?.canal || "",
    likes: info?.likes || "",
    duracion: Number(info?.duracion) || Number(respaldo?.duracion) || 0,
    visitas: info?.visitas || respaldo?.visitas || "",
    publicacion: info?.publicacion || "",
    descripcion: info?.descripcion || ""
  }
}

// Deja el video listo para WhatsApp revisando una sola vez con ffmpeg.
// - Si ya es mp4 normal h264 + aac: no se toca (no se reconvierte).
// - Si es mp4 fragmentado o sin indice al principio: remux con copia (+faststart).
// - Si el codec no es compatible: UNA sola pasada a h264/aac con CRF 22.
async function prepararVideoParaWhatsApp(archivo) {
  if (!archivo || !fs.existsSync(archivo)) throw new Error("el archivo del video no existe")
  const tam = fs.statSync(archivo).size
  if (tam > 1900 * 1024 * 1024) {
    try { fs.rmSync(archivo, { force: true }) } catch {}
    throw new Error("el video pesa mas de 2 GB y WhatsApp no acepta documentos tan grandes")
  }
  if (tam < 100 * 1024) {
    try { fs.rmSync(archivo, { force: true }) } catch {}
    throw new Error("el archivo bajado es demasiado chico para ser un video (no es un video valido)")
  }
  const tipo = tipoDeArchivoPorFirma(archivo)
  if (tipo !== "mp4" && tipo !== "webm") {
    try { fs.rmSync(archivo, { force: true }) } catch {}
    throw new Error("el archivo bajado no es un video valido (el proveedor devolvio un error o un archivo cortado)")
  }
  let info = await analizarVideo(archivo)
  if (!info.alto) {
    try { fs.rmSync(archivo, { force: true }) } catch {}
    throw new Error("el archivo bajado no tiene video, solo audio: proba con otro video")
  }
  if (esCompatibleWhatsApp(info)) return { ok: true, archivo, info, accion: "sin convertir" }

  if (info.video === "h264" && (!info.audio || info.audio === "aac")) {
    const salida = `${archivo}.compat.mp4`
    const r = await correrFfmpeg(archivo, salida, ["-c", "copy", "-movflags", "+faststart", "-map", "0:v:0", "-map", "0:a:0?"])
    if (r.ok) {
      const info2 = await analizarVideo(salida)
      if (esCompatibleWhatsApp(info2)) {
        try { fs.rmSync(archivo, { force: true }) } catch {}
        return { ok: true, archivo: salida, info: info2, accion: "remux (copia)" }
      }
    }
    try { fs.rmSync(salida, { force: true }) } catch {}
  }

  // Codec incompatible (vp9, av1, opus, etc.): una sola pasada con buena calidad.
  const salida = `${archivo}.conv.mp4`
  const r = await correrFfmpeg(archivo, salida, [
    "-c:v", "libx264", "-preset", "fast", "-crf", "22", "-pix_fmt", "yuv420p",
    "-c:a", "aac", "-b:a", "192k",
    "-movflags", "+faststart", "-map", "0:v:0", "-map", "0:a:0?"
  ])
  if (r.ok) {
    const info2 = await analizarVideo(salida)
    if (esCompatibleWhatsApp(info2)) {
      try { fs.rmSync(archivo, { force: true }) } catch {}
      return { ok: true, archivo: salida, info: info2, accion: "convertido (h264 crf22 + aac 192k)" }
    }
  }
  try { fs.rmSync(salida, { force: true }) } catch {}
  return { ok: false, archivo, info, accion: "sin convertir" }
}

function tipoDeArchivoPorFirma(archivo) {
  try {
    const fd = fs.openSync(archivo, "r")
    const buf = Buffer.alloc(16)
    const leidos = fs.readSync(fd, buf, 0, 16, 0)
    fs.closeSync(fd)
    if (leidos < 8) return "desconocido"
    if (buf.toString("latin1", 4, 8) === "ftyp") return "mp4"
    if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return "webm"
    const primero = buf.toString("latin1", 0, 1)
    if (primero === "{" || primero === "[" || primero === "<") return "texto"
    return "desconocido"
  } catch {
    return "desconocido"
  }
}

// Completa canal/duracion/visitas con la info del mismo yt-dlp que ya usa la
// descarga, solo si la busqueda no los trajo. No usa APIs externas nuevas.
async function completarConYtDlp(meta, prefijo = "PLAY2") {
  try {
    if (!meta || !meta.videoId) return meta
    if (meta.canal && Number(meta.duracion) && meta.visitas) return meta
    const { ensureYtDlp } = await import("../../youtube.js")
    const bin = await ensureYtDlp()
    if (!bin) return meta
    const url = `https://www.youtube.com/watch?v=${meta.videoId}`
    const cookiesPath = path.join(process.cwd(), "cookies.txt")
    const base = path.basename(String(process.execPath || "")).toLowerCase()
    const comunes = ["--dump-json", "--no-download", "--no-playlist", "--no-warnings", "--geo-bypass", "--skip-download", "--no-check-formats", "--socket-timeout", "15"]
    if (base.includes("node")) comunes.push("--js-runtimes", `node:${process.execPath}`)
    if (fs.existsSync(cookiesPath)) comunes.push("--cookies", cookiesPath)
    // Mismos clientes/impersonacion que usa la descarga (youtube.js) para que
    // no lo bloquee YouTube por "confirm you're not a bot".
    const intentos = [
      { cliente: "tv_embedded", impersonar: true },
      { cliente: null, impersonar: true },
      { cliente: "android_vr", impersonar: true },
      { cliente: "ios", impersonar: true },
      { cliente: "mweb", impersonar: true },
      { cliente: "web_safari", impersonar: true },
      { cliente: "tv_embedded", impersonar: false }
    ]
    for (const it of intentos) {
      const args = [...comunes]
      if (it.impersonar) args.push("--impersonate", "chrome")
      if (it.cliente) args.push("--extractor-args", `youtube:player_client=${it.cliente}`)
      args.push(url)
      try {
        const { stdout } = await ejecutar(bin, args, { timeout: 20000, maxBuffer: 16 * 1024 * 1024, windowsHide: true })
        const linea = String(stdout || "").split(/\r?\n/).map((l) => l.trim()).find((l) => l.startsWith("{"))
        if (!linea) continue
        const j = JSON.parse(linea)
        console.log(`[${prefijo}] yt-dlp keys (${it.cliente || "default"}): ${Object.keys(j).join(", ")}`)
        if (!meta.titulo || /^https?:\/\//i.test(String(meta.titulo))) meta.titulo = String(j.title || meta.titulo || "")
        meta.canal = meta.canal || String(j.channel || j.uploader || "")
        meta.duracion = Number(meta.duracion) || Number(j.duration) || 0
        meta.visitas = meta.visitas || Number(j.view_count) || 0
        meta.miniatura = meta.miniatura || String(j.thumbnail || "")
        return meta
      } catch (e) {
        console.log(`[${prefijo}] yt-dlp meta (${it.cliente || "default"}, imp=${it.impersonar}) fallo: ${String(e?.stderr || e?.message || e).slice(0, 200)}`)
      }
    }
    return meta
  } catch (e) {
    console.log(`[${prefijo}] yt-dlp meta fallo: ${String(e?.message || e).slice(0, 140)}`)
    return meta
  }
}

// Info (1 llamada a yt-dlp) + eleccion adaptativa + descarga directa en la
// calidad elegida + preparacion para WhatsApp. Sin reintentos con esperas.
async function descargarVideoAdaptativo(consulta, alTenerInfo) {
  const { descargarVideoLocal } = await import("../../youtube.js")
  const { obtenerCache } = await import("../../lib/cache-descargas.js")
  const { resolveVideo } = await import("../../youtube.js")
  const hora = () => new Date().toLocaleTimeString("es-AR", { hour12: false })

  const videoIdLink = idDeConsulta(consulta)
  console.log(`[PLAY2] ${hora()} buscando en YouTube: ${String(consulta).slice(0, 80)}`)
  const tInfo0 = Date.now()

  // 1) Solo el ID (busqueda liviana, sin extraer formatos).
  let videoId = videoIdLink
  let mxBusqueda = null
  if (!videoId) {
    try {
      const { xcasperMeta } = await import("../../lib/xcasper.js")
      mxBusqueda = await conTimeout(xcasperMeta(consulta), 12000, "xcasper meta")
      console.log(`[PLAY2] ${hora()} busqueda xcasper keys: ${Object.keys(mxBusqueda || {}).join(", ")}`)
      console.log(`[PLAY2] ${hora()} busqueda xcasper completa: ${JSON.stringify(mxBusqueda)}`)
      if (mxBusqueda?.videoId) videoId = mxBusqueda.videoId
    } catch (e) {
      console.log(`[PLAY2] ${hora()} xcasperMeta fallo: ${String(e?.message || e).slice(0, 120)}`)
    }
  }
  if (!videoId) {
    try {
      videoId = await conTimeout(resolveVideo(consulta), 8000, "resolve video")
    } catch (e) {
      console.log(`[PLAY2] ${hora()} resolveVideo fallo: ${String(e?.message || e).slice(0, 120)}`)
    }
  }
  if (!videoId) throw new Error("no encontré ese video")

  let meta = {
    videoId,
    titulo: mxBusqueda?.titulo || consulta,
    link: `https://www.youtube.com/watch?v=${videoId}`,
    miniatura: mxBusqueda?.miniatura || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    canal: mxBusqueda?.canal || "",
    likes: "",
    duracion: mxBusqueda?.duracion || 0,
    visitas: mxBusqueda?.visitas ? String(mxBusqueda.visitas) : "",
    publicacion: "",
    descripcion: ""
  }
  try {
    const r = await fetch(`https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoId}&format=json`, { signal: AbortSignal.timeout(2000) })
    if (r.ok) {
      const j = await r.json()
      if (j?.title) meta.titulo = j.title
      if (j?.thumbnail_url) meta.miniatura = j.thumbnail_url
    }
  } catch {}
  try {
    const { metaVistaYoutube } = await import("../../youtube.js")
    const extra = await conTimeout(metaVistaYoutube(videoId), 4000, "meta")
    if (extra) {
      meta.titulo = extra.titulo || meta.titulo
      meta.canal = extra.canal || meta.canal
      meta.visitas = extra.visitas || meta.visitas
      meta.duracion = extra.duracion || meta.duracion
      meta.miniatura = extra.miniatura || meta.miniatura
    }
  } catch {}
  await completarConYtDlp(meta)
  const infoMs = Date.now() - tInfo0

  // Cache por ID.
  const cacheHit = obtenerCache(videoId, "video")
  if (cacheHit?.extra?.listo) {
    const metaCache = cacheHit.meta || meta
    await completarConYtDlp(metaCache)
    try { if (alTenerInfo) alTenerInfo(metaCache) } catch {}
    console.log(`[PLAY2] ${hora()} salió de caché por ID ${videoId}`)
    return {
      ok: true,
      archivo: cacheHit.archivo,
      meta: metaCache,
      calidad: cacheHit.extra?.calidad || "cache",
      accion: "cache",
      info: cacheHit.extra?.info || null,
      desdeCache: true,
      tiempos: { infoMs, descargaMs: 0, conversionMs: 0 }
    }
  }

  // Tarjeta en paralelo desde el principio.
  if (alTenerInfo) {
    try { alTenerInfo(meta) } catch {}
  }

  // Selector adaptativo por peso (720 si entra en 60 MB, si no 480, si no 360).
  const selector =
    "bv*[height<=720][filesize_approx<?55M][vcodec^=avc1][ext=mp4]+ba[ext=m4a]/" +
    "bv*[height<=720][filesize_approx<?55M][vcodec^=avc1]+ba[ext=m4a]/" +
    "bv*[height<=480][filesize_approx<?55M][vcodec^=avc1][ext=mp4]+ba[ext=m4a]/" +
    "bv*[height<=360][vcodec^=avc1][ext=mp4]+ba[ext=m4a]/" +
    "b[height<=720]/b"

  let archivo = null
  let calidadFinal = "adaptativo"
  let ultimoError = null
  const tDesc0 = Date.now()
  try {
    console.log(`[PLAY2] ${hora()} descarga local (yt-dlp, directo) adaptativa por peso...`)
    let ultimoPctL = -1
    let ultimoLogL = 0
    const r = await conTimeout(
      descargarVideoLocal(consulta, {
        videoId,
        formato: selector,
        onProgreso: (pct) => {
          const ahora = Date.now()
          const p = Number(pct) || 0
          if (p === ultimoPctL) return
          if (p < ultimoPctL + 10 && ahora - ultimoLogL < 10000) return
          ultimoPctL = p
          ultimoLogL = ahora
          console.log(`[PLAY2] ${hora()} descargando local: ${Math.round(p)}%`)
        }
      }),
      15 * 60 * 1000,
      "descarga local"
    )
    archivo = r.archivo
    if (!meta.duracion && r.duracion) meta.duracion = Number(r.duracion) || 0
    if (r.titulo && (!meta.titulo || /^https?:\/\//i.test(meta.titulo))) meta.titulo = r.titulo
  } catch (e) {
    ultimoError = e
    console.log(`[PLAY2] ${hora()} yt-dlp local fallo: ${String(e?.message || e).slice(0, 140)}`)
    if (esErrorPermanente(e?.message)) throw e
  }

  if (!archivo) throw ultimoError || new Error("no se pudo descargar el video")
  const descargaMs = Date.now() - tDesc0

  // Preparacion para WhatsApp.
  const tConv0 = Date.now()
  const listo = await prepararVideoParaWhatsApp(archivo)
  const conversionMs = Date.now() - tConv0
  console.log(`[PLAY2] ${hora()} preparación: ${listo.accion} (${conversionMs} ms)`)
  return {
    ok: listo.ok,
    archivo: listo.archivo,
    meta,
    calidad: calidadFinal,
    accion: listo.accion,
    info: listo.info,
    desdeCache: false,
    tiempos: { infoMs, descargaMs, conversionMs }
  }
}

// Descarga y envia el video. Corre sola: si tarda mas que el corte del
// manejador, sigue igual y avisa al chat cuando termina (bien o mal).
async function bajarYEnviar(sock, m, consulta) {
  let archivoLocal = null
  let archivoComprimido = null
  let portadaEnviada = null
  let ultimaMeta = null
  let promesaTarjeta = null
  const tInicio = Date.now()
  let tTarjeta = 0
  function fichaVideo(meta) {
    try {
      const d = meta || {}
      const id =
        String(d.videoId || "").trim() ||
        (String(d.link || d.url || "").match(/(?:v=|youtu\.be\/|shorts\/|embed\/|live\/)([A-Za-z0-9_-]{11})/) || [])[1] ||
        ""
      const lineas = []
      const agregar = (emoji, etiqueta, valor) => {
        const texto = String(valor ?? "").replace(/\s+/g, " ").trim()
        if (!texto || /^(undefined|null|NaN|0)$/i.test(texto)) return
        lineas.push(`*꒰ ${emoji} ꒱ ${etiqueta}:* ${texto}`)
      }
      console.log(`[PLAY2] meta keys: ${Object.keys(d).join(", ")}`)
      console.log(`[PLAY2] meta completo: ${JSON.stringify(d)}`)
      const canal = d.canal || d.channel || d.creador || d.author?.name || d.author || d.uploader || d.channelName || d.autor || ""
      const durRaw = d.duracion ?? d.duration_seconds ?? d.duration ?? d.seconds ?? d.timestamp ?? ""
      const durSeg = (() => {
        if (durRaw === "" || durRaw === null || durRaw === undefined) return 0
        if (typeof durRaw === "number") return durRaw
        const txt = String(durRaw).trim()
        if (/^\d+(\.\d+)?$/.test(txt)) return Number(txt)
        const partes = txt.split(":").map(Number)
        if (partes.every((n) => Number.isFinite(n))) return partes.reduce((a, n) => a * 60 + n, 0)
        return 0
      })()
      const visRaw = d.visitas ?? d.views ?? d.viewCount ?? d.view_count ?? d.views_count ?? ""
      const visNum = (() => {
        if (visRaw === "" || visRaw === null || visRaw === undefined) return 0
        if (typeof visRaw === "number") return visRaw
        const n = Number(String(visRaw).replace(/[^\d]/g, ""))
        return Number.isFinite(n) ? n : 0
      })()
      agregar("💧", "𝐓𝐢𝐭𝐮𝐥𝐨", d.titulo || d.title || d.name)
      agregar("🦢", "𝐂𝐚𝐧𝐚𝐥", canal)
      if (durSeg) agregar("⏳", "𝐃𝐮𝐫𝐚𝐜𝐢𝐨𝐧", fmtMinutos(durSeg))
      if (visNum) agregar("🌊", "𝐕𝐢𝐬𝐢𝐭𝐚𝐬", fmtVisitas(visNum))
      agregar("🔗", "𝐋𝐢𝐧𝐤", id ? `https://www.youtube.com/watch?v=${id}` : (d.link || d.url))
      if (!lineas.length) return ""
      return [`🫧 *𝐌𝐏𝟒 𝐃𝐨𝐰𝐧𝐥𝐨𝐚𝐝* 🫧`, "", ...lineas, "", "*— ⋆｡°✩ 𝐉𝐮𝐯𝐢𝐚𝐁𝐨𝐭-𝐌𝐃 💙*"].join("\n")
    } catch {
      return ""
    }
  }
  const horaActual = () => new Date().toLocaleTimeString("es-AR", { hour12: false })
  const lanzarTarjeta = (meta) => {
    if (promesaTarjeta || !meta) return promesaTarjeta
    const ficha = fichaVideo(meta)
    promesaTarjeta = (async () => {
      if (meta.videoId || meta.miniatura) {
        const r = await enviarPortadaCompuesta(sock, m.chat, m.mensaje, meta, "video", ficha)
        if (r) { tTarjeta = Date.now() - tInicio; return r }
      }
      if (ficha) {
        try {
          await m.reply(ficha)
          tTarjeta = Date.now() - tInicio
          return true
        } catch (e) {
          console.log(`[PLAY2] m.reply fallo: ${String(e?.message || e).slice(0, 120)}`)
        }
      }
      return null
    })()
    return promesaTarjeta
  }
  try {
    const botId = process.env.SUBBOT_NUM ? `subbot ${process.env.SUBBOT_NUM}` : "principal"
    const cacheId = idDeConsulta(consulta)
    const { obtenerCache, guardarCache, unaSolaVez } = await import("../../lib/cache-descargas.js")
    const { adquirirSlot } = await import("../../lib/cola-descargas.js")
    const cacheHit = cacheId ? obtenerCache(cacheId, "video") : null

    let r = null
    if (cacheHit?.extra?.listo) {
      r = {
        ok: true,
        archivo: cacheHit.archivo,
        meta: cacheHit.meta || {},
        calidad: cacheHit.extra?.calidad || "cache",
        accion: "cache (sin convertir)",
        info: cacheHit.extra?.info || null,
        desdeCache: true,
        tiempos: { infoMs: 0, descargaMs: 0, conversionMs: 0 }
      }
      ultimaMeta = r.meta
      await completarConYtDlp(r.meta)
      lanzarTarjeta(r.meta)
      console.log(`[PLAY2] ${horaActual()} ${botId} salió de caché, tardó 0s`)
    } else {
      const clave = `${m.sender || m.chat}|${cacheId || consulta}`
      r = await unaSolaVez(clave, async () => {
        const slot = await adquirirSlot(botId)
        try {
          return await descargarVideoAdaptativo(consulta, (meta) => {
            ultimaMeta = meta
            lanzarTarjeta(meta)
          })
        } finally {
          slot()
        }
      })
      ultimaMeta = r.meta || ultimaMeta
      if (!r.desdeCache) {
        if (r.ok) {
          const vid = r.meta?.videoId || cacheId
          const enCache = vid
            ? guardarCache(vid, "video", r.archivo, r.meta, { listo: true, calidad: r.calidad, info: r.info, accion: r.accion })
            : null
          if (enCache) {
            if (path.resolve(r.archivo) !== path.resolve(enCache)) { try { fs.rmSync(r.archivo, { force: true }) } catch {} }
            r.archivo = enCache
          } else {
            archivoLocal = r.archivo
          }
        } else {
          archivoLocal = r.archivo
        }
      }
      if (!promesaTarjeta) lanzarTarjeta(r.meta)
    }

    const meta = r.meta || {}
    if (!meta.duracion) {
      const infoTmp = await analizarVideo(r.archivo)
      if (infoTmp?.duracion) meta.duracion = infoTmp.duracion
    }
    const infoFinal = r.info || (await analizarVideo(r.archivo))
    const tamanoListoMB = Math.round((fs.statSync(r.archivo).size || 0) / 1024 / 1024)
    console.log(
      `[PLAY2] ${horaActual()} formato final: ${infoFinal.contenedor || "?"}${infoFinal.fragmentado ? " fragmentado" : ""}, ` +
      `${infoFinal.video || "?"} ${infoFinal.ancho || 0}x${infoFinal.alto || 0}, ${infoFinal.audio || "sin audio"}, ${tamanoListoMB} MB`
    )

    // Esperar la tarjeta (ya se mando en paralelo) antes de mandar el archivo.
    if (promesaTarjeta) {
      try { portadaEnviada = await promesaTarjeta } catch (e) { console.log(`[PLAY2] tarjeta fallo: ${String(e?.message || e).slice(0, 120)}`) }
    }

    if (!r.ok) {
      console.log(`[PLAY2] ${horaActual()} no se envia: formato incompatible con WhatsApp (${infoFinal.contenedor} ${infoFinal.video}/${infoFinal.audio || "sin audio"})`)
      await sock.sendMessage(m.chat, { text: panelNoCompatible(meta, tamanoListoMB) }, { quoted: m.mensaje || undefined }).catch(() => {})
      m.reaccionar(["📥"]).catch(() => {})
      if (archivoLocal) { try { fs.rmSync(archivoLocal, { force: true }) } catch {} }
      return
    }

    if (!portadaEnviada) {
      await completarConYtDlp(meta)
      const ficha = fichaVideo(meta)
      if (meta.videoId || meta.miniatura) {
        portadaEnviada = await enviarPortadaCompuesta(sock, m.chat, m.mensaje, meta, "video", ficha)
      }
      if (!portadaEnviada && ficha) { try { await m.reply(ficha); portadaEnviada = true } catch (e) { console.log(`[PLAY2] m.reply fallo: ${String(e?.message || e).slice(0, 120)}`) } }
    }

    const nombreArchivo = nombreDeArchivo(meta, "juviabot_video.mp4")
    let archivoEnviar = r.archivo
    let tamanoMB = tamanoListoMB
    const duracionSeg = Number(meta?.duracion) || infoFinal.duracion || 0

    const TOPE_VIDEO_MB = 55
    const TOPE_DOC_MB = 95
    let modo = tamanoMB <= TOPE_VIDEO_MB ? "video" : tamanoMB <= TOPE_DOC_MB ? "documento" : null

    // Respaldo si igual quedo muy pesado: comprimir en una pasada (CRF 22).
    if (modo === null && duracionSeg > 0) {
      const altura = (infoFinal.alto || 0) > 360 ? 360 : 0
      console.log(`[PLAY2] comprimiendo respaldo a ${altura || infoFinal.alto || "?"}p CRF 22 para entrar en 95 MB...`)
      try {
        const comp = await comprimirVideo(r.archivo, altura, TOPE_DOC_MB, duracionSeg)
        archivoComprimido = comp
        archivoEnviar = comp
        tamanoMB = Math.round((fs.statSync(archivoEnviar).size || 0) / 1024 / 1024)
        modo = tamanoMB <= TOPE_VIDEO_MB ? "video" : "documento"
        console.log(`[PLAY2] respaldo comprimido: ${tamanoMB} MB`)
      } catch (e) {
        console.log(`[VIDEO] compresión fallo: ${String(e?.message || e).slice(0, 140)}`)
        modo = "documento"
      }
    }
    if (modo === null) modo = "documento"

    const media = { url: archivoEnviar }
    let errorSubida = null
    const tEnvio = Date.now()
    try {
      if (modo === "video") {
        errorSubida = await mandarVideo(sock, m, media)
        if (errorSubida) {
          console.log(`[VIDEO] video rechazado (${tamanoMB} MB), se manda como documento: ${String(errorSubida?.message || errorSubida).slice(0, 140)}`)
          errorSubida = await mandarDocumento(sock, m, media, nombreArchivo, () => fs.existsSync(archivoEnviar))
        }
      } else {
        errorSubida = await mandarDocumento(sock, m, media, nombreArchivo, () => fs.existsSync(archivoEnviar))
      }
    } finally {
      const tFinEnvio = Date.now()
      if (errorSubida) {
        const e = new Error(`la subida a WhatsApp fallo (${tamanoMB} MB): ${errorSubida?.message || errorSubida}`)
        e.subidaFallida = true
        throw e
      }
      const tFin = Date.now()
      console.log(
        `[PLAY2] ${horaActual()} tiempos(ms): busqueda ${r.tiempos?.infoMs || 0}, tarjeta ${tTarjeta || 0}, descarga ${r.tiempos?.descargaMs || 0}, conversion ${r.tiempos?.conversionMs || 0} (${r.accion || "?"}), envio ${tFinEnvio - tEnvio}, total ${tFin - tInicio}${r.desdeCache ? " (cache)" : ""}`
      )
      m.reaccionar(["✅"]).catch(() => {})
      // El archivo en cache se conserva; solo se borran temporales.
      if (archivoComprimido) { try { fs.rmSync(archivoComprimido, { force: true }) } catch {} }
      if (archivoLocal) { try { fs.rmSync(archivoLocal, { force: true }) } catch {} }
    }
  } catch (error) {
    const hora = horaActual()
    console.log(`[PLAY2] ${hora} fallo: ${String(error?.message || error).slice(0, 400)}`)
    if (ultimaMeta && /pesa mas de 2 GB/i.test(String(error?.message || error))) {
      await sock.sendMessage(m.chat, { text: panelPesado(ultimaMeta) }, { quoted: m.mensaje || undefined }).catch(() => {})
      m.reaccionar(["📥"]).catch(() => {})
      return
    }
    const msgErr = "❌ No se pudo descargar ese video. Probá de nuevo en unos minutos"
    try { await sock.sendMessage(m.chat, { text: msgErr }, { quoted: m.mensaje || undefined }) } catch (e) { console.log(`[PLAY2] entrega de error fallo: ${String(e?.message || e).slice(0, 120)}`) }
  } finally {
    if (archivoComprimido) { try { fs.rmSync(archivoComprimido, { force: true }) } catch {} }
    if (archivoLocal) { try { fs.rmSync(archivoLocal, { force: true }) } catch {} }
  }
}

export default {
  command: ["play2", "playvideo", "video", "mp4", "ytmp4"],
  category: "descargas",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Descarga el video de YouTube con portada",
  async execute(sock, m, args, ctx) {
    let texto = String((args || []).join(" ") || "").trim()
    if (!texto && m?.texto) {
      texto = String(m.texto).replace(/^\S+\s*/, "").trim()
    }
    if (!texto) {
      await sock.sendMessage(m.chat, { text: "Escribí un nombre o un link: .play2 nombre del video" }, { quoted: m.mensaje || undefined })
      return
    }


    m.reaccionar(["⏳"]).catch(() => {})

    try {
      let consulta = texto
      if (/^\d+$/.test(texto) && searchHistory.has(m.chat)) {
        const elegido = searchHistory.get(m.chat)[Number(texto) - 1]
        if (elegido) consulta = `https://www.youtube.com/watch?v=${elegido.id}`
      }

      await seguirHasta(bajarYEnviar(sock, m, consulta))
    } catch (error) {
      const msgErr2 = "❌ No se pudo descargar ese video. Probá de nuevo en unos minutos"
      try { await sock.sendMessage(m.chat, { text: msgErr2 }, { quoted: m.mensaje || undefined }) } catch (e) { console.log(`[PLAY2] entrega de error fallo: ${String(e?.message || e).slice(0, 120)}`) }
    }
  }
}
