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
  for (let intento = 1; intento <= 2; intento++) {
    try {
      await sock.sendMessage(
        m.chat,
        { video: media, mimetype: "video/mp4" },
        { quoted: m.mensaje || undefined }
      )
      return null
    } catch (e) {
      if (intento === 2) return e
      await new Promise((r) => setTimeout(r, 4000 * intento))
    }
  }
  return null
}

// Ultimo recurso: manda el video como documento para que igual llegue.
async function mandarDocumento(sock, m, media, nombreArchivo, existeArchivo) {
  for (let intento = 1; intento <= 3; intento++) {
    try {
      await sock.sendMessage(
        m.chat,
        { document: media, mimetype: "video/mp4", fileName: nombreArchivo },
        { quoted: m.mensaje || undefined }
      )
      return null
    } catch (e) {
      if (intento === 3 || (existeArchivo && !existeArchivo())) return e
      await new Promise((r) => setTimeout(r, 6000 * intento))
    }
  }
  return null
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
async function comprimirVideo(archivo, altura, videoKbps, audioKbps) {
  const salida = `${archivo}.comp.mp4`
  try { if (fs.existsSync(salida)) fs.rmSync(salida, { force: true }) } catch {}
  const extra = []
  if (altura && altura < 360) extra.push("-vf", `scale=-2:${altura}`)
  extra.push(
    "-c:v", "libx264", "-preset", "fast",
    "-b:v", `${videoKbps}k`, "-maxrate", `${Math.round(videoKbps * 1.2)}k`, "-bufsize", `${videoKbps * 2}k`,
    "-c:a", "aac", "-b:a", `${audioKbps}k`,
    "-movflags", "+faststart"
  )
  const r = await correrFfmpeg(archivo, salida, extra)
  if (!r.ok || !fs.existsSync(salida) || fs.statSync(salida).size === 0) {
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

// Info y descarga solo con ZETA-CORE. No hay respaldos ni scraping.
async function bajarConZetaCore(consulta, alTenerInfo) {
  const { verificarVideo } = await import("../../lib/media-valida.js")
  const { xcasperMeta, xcasperDescargar } = await import("../../lib/xcasper.js")
  const { descargarVideoLocal, metaVistaYoutube } = await import("../../youtube.js")

  const m = String(consulta).match(/(?:v=|youtu\.be\/|shorts\/|embed\/|live\/)([A-Za-z0-9_-]{11})/)
  const videoIdLink = m ? m[1] : /^[A-Za-z0-9_-]{11}$/.test(String(consulta).trim()) ? String(consulta).trim() : ""

  const hora = () => new Date().toLocaleTimeString("es-AR", { hour12: false })
  console.log(`[PLAY2] ${hora()} buscando en YouTube: ${String(consulta).slice(0, 80)}`)

  const calidadPedida = parsearCalidadPedida(consulta)

  // 1) Info: xcasper (busqueda). ZETA-CORE ya no existe.
  let meta = null
  try {
    const mx = await xcasperMeta(consulta)
    console.log(`[PLAY2] ${hora()} busqueda xcasper keys: ${Object.keys(mx || {}).join(", ")}`)
    console.log(`[PLAY2] ${hora()} busqueda xcasper completa: ${JSON.stringify(mx)}`)
    if (mx?.videoId) {
      meta = {
        videoId: mx.videoId,
        titulo: mx.titulo || consulta,
        link: mx.link || `https://www.youtube.com/watch?v=${mx.videoId}`,
        miniatura: mx.miniatura || `https://i.ytimg.com/vi/${mx.videoId}/hqdefault.jpg`,
        canal: mx.canal || "",
        duracion: mx.duracion || 0,
        visitas: mx.visitas ? String(mx.visitas) : ""
      }
    }
  } catch (e) {
    console.log(`[PLAY2] ${hora()} xcasper meta fallo: ${String(e?.message || e).slice(0, 120)}`)
  }
  if (!meta?.videoId && videoIdLink) {
    meta = {
      videoId: videoIdLink,
      titulo: consulta,
      link: `https://www.youtube.com/watch?v=${videoIdLink}`,
      miniatura: `https://i.ytimg.com/vi/${videoIdLink}/hqdefault.jpg`,
      canal: "",
      duracion: 0,
      visitas: ""
    }
  }
  if (!meta?.videoId) throw new Error("no encontré ese video")

  // Completar datos que falten (duracion, visitas, canal) consultando YouTube
  // directo, igual que cuando se busca por texto. Loguea lo que faltó.
  if (meta.videoId && (!meta.duracion || !meta.visitas || !meta.canal)) {
    const faltaron = []
    if (!meta.duracion) faltaron.push("duración")
    if (!meta.visitas) faltaron.push("visitas")
    if (!meta.canal) faltaron.push("canal")
    if (faltaron.length) console.log(`[PLAY2] ${hora()} faltó: ${faltaron.join(", ")}`)
    try {
      const extra = await metaVistaYoutube(meta.videoId)
      if (extra) {
        meta.titulo = meta.titulo || extra.titulo
        meta.canal = meta.canal || extra.canal
        meta.visitas = meta.visitas || extra.visitas
        meta.duracion = meta.duracion || extra.duracion
        meta.miniatura = meta.miniatura || extra.miniatura
      }
    } catch (e) {
      console.log(`[PLAY2] ${hora()} metaVistaYoutube fallo: ${String(e?.message || e).slice(0, 120)}`)
    }
  }

  // Chequeo previo: si el video tiene DRM/privado/etc, falla en segundos.
  // Se hace antes de enviar la portada para tener la duracion real (yt-dlp)
  // y poder avisar si es video largo.
  const chequeo = await chequeoPrevio(consulta, meta.videoId || videoIdLink)
  if (chequeo?.duracion) meta.duracion = Number(meta.duracion) || chequeo.duracion
  if (chequeo?.json) {
    const j = chequeo.json
    console.log(`[PLAY2] ${hora()} chequeo json keys: ${Object.keys(j).join(", ")}`)
    if (!meta.titulo || /^https?:\/\//i.test(String(meta.titulo))) meta.titulo = String(j.title || meta.titulo || "")
    meta.canal = meta.canal || String(j.channel || j.uploader || "")
    meta.duracion = Number(meta.duracion) || Number(j.duration) || 0
    meta.visitas = meta.visitas || Number(j.view_count) || 0
    meta.miniatura = meta.miniatura || String(j.thumbnail || "")
  }
  await completarConYtDlp(meta)

  if (alTenerInfo) await alTenerInfo(meta)

  console.log(`[PLAY2] ${hora()} video elegido: ${meta.titulo || consulta} (${duracionTexto(meta.duracion) || "duración desconocida"})`)

  const videoId = meta.videoId || videoIdLink
  const esLargo = (Number(meta?.duracion) || 0) >= 15 * 60

  // Calidad por defecto: 360p para peliculas, mayor para cortos. Tope duro
  // de 360p para peliculas, salvo calidad pedida explicitamente menor.
  let calidad = calidadPorDuracion(meta.duracion, calidadPedida)
  calidad = capearCalidadParaLargo(calidad, esLargo)

  // Estimacion de tamaño: si pasa de 350 MB, se baja un escalon antes de
  // empezar (no despues de bajar 1 GB).
  let infoC = INFO_CALIDAD[calidad] || INFO_CALIDAD["360p"]
  let estimado = estimarTamanoMB(infoC.bitrate, meta.duracion)
  while (estimado > 50 && calidad !== "360p") {
    const nueva = bajarEscalon(calidad)
    if (nueva === calidad) break
    calidad = capearCalidadParaLargo(nueva, esLargo)
    infoC = INFO_CALIDAD[calidad] || INFO_CALIDAD["360p"]
    estimado = estimarTamanoMB(infoC.bitrate, meta.duracion)
  }

  // Re-pedir info no aplica sin ZETA-CORE; se mantiene la meta actual.

  infoC = INFO_CALIDAD[calidad] || INFO_CALIDAD["360p"]
  estimado = estimarTamanoMB(infoC.bitrate, meta.duracion)
  console.log(`[PLAY2] ${hora()} formato elegido: ${calidad}, ${infoC.resolucion}, h264+aac, bitrate aprox ${infoC.bitrate} kbps, tamaño estimado ${estimado || "?"} MB`)

  // 2) Descarga. Para peliculas largas se intenta primero yt-dlp local (baja
  // directo de YouTube, sin esperar a que Render prepare el archivo entero).
  // Para videos cortos se usa xcasper (mas rapido) y zeta-core como respaldo.
  let archivo = null
  let calidadFinal = calidad
  let ultimoError = null
  const esPeliculaLarga = (Number(meta?.duracion) || 0) >= 15 * 60

  // Plan principal: yt-dlp local primero (directo, stream a disco), para cortos y largos.
  if (!archivo) {
    try {
      console.log(`[PLAY2] ${hora()} intentando descarga local (yt-dlp, directo)...`)
      let ultimoPctL = -1
      let ultimoLogL = 0
      const r = await descargarVideoLocal(consulta, {
        videoId,
        maxHeight: Number(String(calidad).replace(/p$/i, "")) || 360,
        onProgreso: (pct) => {
          const ahora = Date.now()
          const p = Number(pct) || 0
          if (p === ultimoPctL) return
          if (p < ultimoPctL + 10 && ahora - ultimoLogL < 10000) return
          ultimoPctL = p
          ultimoLogL = ahora
          console.log(`[PLAY2] ${hora()} descargando local: ${Math.round(p)}%`)
        }
      })
      archivo = r.archivo
      calidadFinal = "local"
    } catch (e) {
      ultimoError = e
      console.log(`[PLAY2] ${hora()} yt-dlp local fallo: ${String(e?.message || e).slice(0, 140)}`)
      if (esErrorPermanente(e?.message)) throw e
    }
  }

  // Plan A: xcasper (mas rapido, entrega H.264/AAC). Solo para videos cortos:
  // para peliculas largas la API devuelve HTML en vez del archivo.
  if (!archivo && !esPeliculaLarga && videoId) {
    try {
      console.log(`[PLAY2] ${hora()} pidiendo link a la API xcasper...`)
      const t0 = Date.now()
      let ultimoPct = -1
      let ultimoLog = 0
      const r = await xcasperDescargar(videoId, "video", {
        duracion: meta.duracion,
        onProgreso: (rec, tot) => {
          if (tot <= 0) return
          const pct = Math.round((rec / tot) * 100)
          const ahora = Date.now()
          if (pct === ultimoPct) return
          if (pct < ultimoPct + 10 && ahora - ultimoLog < 30000) return
          ultimoPct = pct
          ultimoLog = ahora
          const vel = Math.max(1, Math.round((ahora - t0) / 1000))
          const mbps = (rec / 1024 / 1024 / vel).toFixed(1)
          const faltan = rec > 0 ? Math.round((tot - rec) / (rec / vel)) : 0
          console.log(`[PLAY2] ${hora()} descargando: ${Math.round(rec / 1024 / 1024)} MB de ${Math.round(tot / 1024 / 1024)} MB (${pct}%) - ${mbps} MB/s - faltan ${faltan}s`)
        }
      })
      archivo = r.archivo
      calidadFinal = r.calidad ? `${r.calidad}p` : calidadFinal
      const tam = Math.round((fs.statSync(archivo).size || 0) / 1024 / 1024)
      console.log(`[PLAY2] ${hora()} API respondió: ${calidadFinal}, ${tam} MB`)
    } catch (e) {
      ultimoError = e
      console.log(`[PLAY2] ${hora()} xcasper fallo: ${String(e?.message || e).slice(0, 400)}`)
      if (esErrorPermanente(e?.message)) throw e
    }
  }

  // ZETA-CORE ya no existe: se salta ese plan.

  // Fallback: Nexury (solo .play2), si yt-dlp local y xcasper fallan.
  if (!archivo) {
    try {
      const { nexuryListo, nexuryYoutubeInfo, nexuryYoutubeBajar } = await import("../../lib/nexury.js")
      if (nexuryListo()) {
        console.log(`[PLAY2] ${hora()} intentando Nexury (respaldo)...`)
        const { data: dataNx } = await nexuryYoutubeInfo(consulta, "video", { calidad: calidadPedida || "720p" })
        const r = await nexuryYoutubeBajar(dataNx, "video")
        archivo = await verificarVideo(r.archivo)
        calidadFinal = "nexury"
      }
    } catch (e) {
      ultimoError = e
      console.log(`[PLAY2] ${hora()} Nexury fallo: ${String(e?.message || e).slice(0, 140)}`)
      if (esErrorPermanente(e?.message)) throw e
    }
  }

  if (!archivo) throw ultimoError || new Error("no se pudo descargar el video")

  return { archivo: await verificarVideo(archivo), meta, calidad: calidadFinal }
}

// Descarga y envia el video. Corre sola: si tarda mas que el corte del
// manejador, sigue igual y avisa al chat cuando termina (bien o mal).
async function bajarYEnviar(sock, m, consulta) {
  let archivoLocal = null
  let portadaEnviada = null
  let ultimaMeta = null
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
  const seg = (ms) => Math.round(ms / 1000)
  const tInicio = Date.now()
  let tInfo = 0
  try {
    let r = null
    const botId = process.env.SUBBOT_NUM ? `subbot ${process.env.SUBBOT_NUM}` : "principal"
    const vidMatch = String(consulta).match(/(?:v=|youtu\.be\/|shorts\/|embed\/|live\/)([A-Za-z0-9_-]{11})/)
    const cacheId = vidMatch ? vidMatch[1] : (/^[A-Za-z0-9_-]{11}$/.test(String(consulta).trim()) ? String(consulta).trim() : "")
    const { obtenerCache, guardarCache } = await import("../../lib/cache-descargas.js")
    const { adquirirSlot } = await import("../../lib/cola-descargas.js")
    const cacheHit = cacheId ? obtenerCache(cacheId, "video") : null

    if (cacheHit) {
      await completarConYtDlp(cacheHit.meta)
      ultimaMeta = cacheHit.meta
      const ficha = fichaVideo(cacheHit.meta)
      if (!portadaEnviada && (cacheHit.meta?.videoId || cacheHit.meta?.miniatura)) {
        portadaEnviada = await enviarPortadaCompuesta(sock, m.chat, m.mensaje, cacheHit.meta, "video", ficha)
      }
      if (!portadaEnviada && ficha) { try { await m.reply(ficha); portadaEnviada = true } catch (e) { console.log(`[PLAY2] m.reply fallo: ${String(e?.message || e).slice(0, 120)}`) } }
      const tmp = path.join(process.cwd(), `zenith_video_cache_${Date.now()}.mp4`)
      fs.copyFileSync(cacheHit.archivo, tmp)
      r = { archivo: tmp, meta: cacheHit.meta, calidad: "cache" }
      const hora = new Date().toLocaleTimeString("es-AR", { hour12: false })
      console.log(`[PLAY2] ${hora} ${botId} salió de caché, tardó 0s`)
    } else {
      const slot = await adquirirSlot(botId)
      let ultimoErr = null
      try {
        for (let intento = 1; intento <= 3; intento++) {
          try {
            const t0 = Date.now()
            r = await bajarConZetaCore(consulta, async (meta) => {
              if (!portadaEnviada) ultimaMeta = meta
              const ficha = fichaVideo(meta)
              if (!portadaEnviada && (meta.videoId || meta.miniatura)) {
                portadaEnviada = await enviarPortadaCompuesta(sock, m.chat, m.mensaje, meta, "video", ficha)
              }
              if (!portadaEnviada && ficha) { try { await m.reply(ficha); portadaEnviada = true } catch (e) { console.log(`[PLAY2] m.reply fallo: ${String(e?.message || e).slice(0, 120)}`) } }
              tInfo = Date.now()
              const hora = new Date().toLocaleTimeString("es-AR", { hour12: false })
              console.log(`[PLAY2] ${hora} búsqueda: ${seg(tInfo - tInicio)}s`)
            })
            const vid = r.meta?.videoId || cacheId
            if (vid) guardarCache(vid, "video", r.archivo, r.meta)
            const hora = new Date().toLocaleTimeString("es-AR", { hour12: false })
            console.log(`[PLAY2] ${hora} ${botId} intento ${intento} ok, tardó ${Math.round((Date.now() - t0) / 1000)}s`)
            ultimoErr = null
            break
          } catch (e) {
            ultimoErr = e
            const hora = new Date().toLocaleTimeString("es-AR", { hour12: false })
            console.log(`[PLAY2] ${hora} ${botId} intento ${intento} falló: ${String(e?.message || e).slice(0, 120)}`)
            if (intento < 3) await new Promise((res) => setTimeout(res, 2000 * intento))
          }
        }
        if (ultimoErr) throw ultimoErr
      } finally {
        slot()
      }
    }
    const meta = r.meta || {}
    if (!tInfo) tInfo = Date.now()
    const tDescarga = Date.now()
    const bajadoMB = Math.round((fs.statSync(r.archivo).size || 0) / 1024 / 1024)
    const hora = new Date().toLocaleTimeString("es-AR", { hour12: false })
    console.log(`[PLAY2] ${hora} descarga: ${seg(tDescarga - tInfo)}s (${bajadoMB} MB, ${r.calidad || "?"})`)
    console.log(`[PLAY2] ${hora} descarga lista, revisando formato con ffprobe...`)
    archivoLocal = await verificarVideo(r.archivo)
    const listo = await dejarListoParaWhatsApp(archivoLocal, meta)
    archivoLocal = listo.archivo
    const tConversion = Date.now()
    console.log(`[PLAY2] ${hora} remux/conversión: ${seg(tConversion - tDescarga)}s (${listo.accion || "sin convertir"})`)
    const infoFinal = listo.info || {}
    const tamanoListoMB = Math.round((fs.statSync(archivoLocal).size || 0) / 1024 / 1024)
    console.log(
      `[PLAY2] ${hora} formato final: ${infoFinal.contenedor || "?"}${infoFinal.fragmentado ? " fragmentado" : ""}, ` +
      `${infoFinal.video || "?"} ${infoFinal.ancho || 0}x${infoFinal.alto || 0}, ` +
      `${infoFinal.audio || "sin audio"}, ${tamanoListoMB} MB`
    )
    if (!listo.ok) {
      console.log(`[PLAY2] ${hora} no se envia: formato incompatible con WhatsApp (${infoFinal.contenedor} ${infoFinal.video}/${infoFinal.audio || "sin audio"})`)
      await sock.sendMessage(m.chat, { text: panelNoCompatible(meta, tamanoListoMB) }, { quoted: m.mensaje || undefined }).catch(() => {})
      m.reaccionar(["📥"]).catch(() => {})
      try { fs.rmSync(archivoLocal, { force: true }) } catch {}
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
    let archivoEnviar = archivoLocal
    let tamanoMB = Math.round((fs.statSync(archivoLocal).size || 0) / 1024 / 1024)

    const duracionSeg = Number(meta?.duracion) || (await analizarVideo(archivoLocal)).duracion || 0

    const TOPE_VIDEO_MB = 55
    const TOPE_DOC_MB = 95
    const UMBRAL_360P_KBPS = 250
    let modo = tamanoMB <= TOPE_VIDEO_MB ? "video" : (tamanoMB <= TOPE_DOC_MB ? "documento" : null)

    // Si pesa mas de 95 MB, comprimir con ffmpeg a un bitrate calculado segun
    // la duracion, para que entre de una sola vez (sin partir el video).
    if (modo === null && duracionSeg > 0) {
      const bwA = Math.round((TOPE_VIDEO_MB * 1024 * 1024 * 8) / duracionSeg / 1000) - 64
      let elegido = null
      if (bwA >= UMBRAL_360P_KBPS) {
        elegido = { altura: 360, tope: TOPE_VIDEO_MB, videoKbps: bwA, modo: "video" }
      } else {
        const bwB = Math.round((TOPE_DOC_MB * 1024 * 1024 * 8) / duracionSeg / 1000) - 64
        if (bwB >= UMBRAL_360P_KBPS) {
          elegido = { altura: 360, tope: TOPE_DOC_MB, videoKbps: bwB, modo: "documento" }
        } else {
          elegido = { altura: 240, tope: TOPE_DOC_MB, videoKbps: bwB, modo: "documento" }
        }
      }
      console.log(`[PLAY2] comprimiendo a ${elegido.tope} MB... ${elegido.altura}p, ~${elegido.videoKbps} kbps video + 64 kbps audio`)
      try {
        const comp = await comprimirVideo(archivoLocal, elegido.altura, elegido.videoKbps, 64)
        try { fs.rmSync(archivoLocal, { force: true }) } catch {}
        archivoLocal = comp
        archivoEnviar = comp
        tamanoMB = Math.round((fs.statSync(archivoEnviar).size || 0) / 1024 / 1024)
        modo = elegido.modo
        console.log(`[PLAY2] comprimiendo a ${elegido.tope} MB... quedó en ${tamanoMB} MB`)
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
      console.log(`[PLAY2] ${hora} subiendo a WhatsApp: ${archivoEnviar}`)
      console.log(`[PLAY2] ${hora} subiendo a WhatsApp...`)
      if (modo === "video") {
        errorSubida = await mandarVideo(sock, m, media)
        if (errorSubida) {
          console.log(`[VIDEO] video rechazado (${tamanoMB} MB), se manda como documento: ${String(errorSubida?.message || errorSubida).slice(0, 140)}`)
          errorSubida = await mandarDocumento(sock, m, media, nombreArchivo, () => fs.existsSync(archivoEnviar))
        }
      } else {
        console.log(`[VIDEO] documento (${tamanoMB} MB)`)
        errorSubida = await mandarDocumento(sock, m, media, nombreArchivo, () => fs.existsSync(archivoEnviar))
      }
    } finally {
      console.log(`[PLAY2] ${hora} envío a WhatsApp: ${seg(Date.now() - tEnvio)}s (${modo})`)
      if (archivoLocal) {
        try { fs.rmSync(archivoLocal, { force: true }) } catch {}
      }
      if (archivoEnviar && archivoEnviar !== archivoLocal) {
        try { fs.rmSync(archivoEnviar, { force: true }) } catch {}
      }
    }
    if (errorSubida) {
      const e = new Error(`la subida a WhatsApp fallo (${tamanoMB} MB): ${errorSubida?.message || errorSubida}`)
      e.subidaFallida = true
      throw e
    }
    const tFin = Date.now()
    const hora2 = new Date().toLocaleTimeString("es-AR", { hour12: false })
    console.log(`[PLAY2] ${hora2} tiempos: búsqueda ${seg(tInfo - tInicio)}s, descarga ${seg(tDescarga - tInfo)}s, remux ${seg(tConversion - tDescarga)}s, subida a WhatsApp ${seg(tFin - tEnvio)}s, total ${seg(tFin - tInicio)}s`)
    console.log(`[PLAY2] subiendo de una sola vez... ok`)
    console.log(`[PLAY2] ${hora2} enviado ok`)
    m.reaccionar(["✅"]).catch(() => {})
  } catch (error) {
    const hora = new Date().toLocaleTimeString("es-AR", { hour12: false })
    console.log(`[PLAY2] ${hora} fallo: ${String(error?.message || error).slice(0, 400)}`)
    if (ultimaMeta && /pesa mas de 2 GB/i.test(String(error?.message || error))) {
      await sock.sendMessage(m.chat, { text: panelPesado(ultimaMeta) }, { quoted: m.mensaje || undefined }).catch(() => {})
      m.reaccionar(["📥"]).catch(() => {})
      return
    }
    const msgErr = "❌ No se pudo descargar ese video. Probá de nuevo en unos minutos"
    try { await sock.sendMessage(m.chat, { text: msgErr }, { quoted: m.mensaje || undefined }) } catch (e) { console.log(`[PLAY2] entrega de error fallo: ${String(e?.message || e).slice(0, 120)}`) }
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
