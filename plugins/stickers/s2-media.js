// .s2: pasar el video a WebP animado (visual) + OGG Opus (audio a 10s max).

import fs from "fs"
import os from "os"
import path from "path"
import { execFile } from "child_process"
import ffmpegBin from "ffmpeg-static"

const MAX_VIDEO_SEG = 8        // segundos del lado visual (sticker animado clasico)
const MAX_AUDIO_SEG = 10       // limite de audio de los sound stickers (10s oficial)
const MAX_WEBP_BYTES = 500 * 1024

// logger no-op compartido (Baileys llama logger.debug/info/warn sin verificar)
const noop = () => {}
const LOGGER_SILENT = { level: "silent", trace: noop, debug: noop, info: noop, warn: noop, error: noop, fatal: noop, child() { return this } }
export { LOGGER_SILENT }

function tempFileS2(ext) {
  return path.join(os.tmpdir(), `tmp_s2_${Date.now()}_${Math.floor(Math.random() * 1000000)}.${ext}`)
}

function borrarS2(f) {
  try {
    if (fs.existsSync(f)) fs.unlinkSync(f)
  } catch {}
}

function ffmpegExe() {
  try {
    if (ffmpegBin && fs.existsSync(ffmpegBin)) return ffmpegBin
  } catch {}
  return "ffmpeg"
}

function runFfmpeg(args) {
  return new Promise((resolve, reject) => {
    execFile(
      ffmpegExe(),
      ["-y", "-loglevel", "error", ...args],
      { windowsHide: true, timeout: 120000, maxBuffer: 4 * 1024 * 1024 },
      (err, stdout, stderr) => {
        if (!err) return resolve()
        // el error tiene que decir POR QUE fallo (sino en el host no se puede
        // diagnosticar: "Command failed" asecas). Incluimos la cola del stderr
        const cola = String(stderr || "").slice(-160).replace(/\s+/g, " ").trim()
        const motivo = err.killed ? "llego al timeout de 120s" : err.code !== undefined ? `salio con codigo ${err.code}` : "no se pudo ejecutar"
        reject(new Error(`ffmpeg ${motivo}${cola ? `: ${cola}` : ""}`))
      }
    )
  })
}

// ============================================================
// ffmpeg: video -> webp animado (visual) + ogg opus (audio a 10s max)
// ============================================================
// mismo filtro que usa .s (index.js); algunos builds de ffmpeg estaticos no
// reconocen "transparent" como color, por eso hay una variante hex-alfa
const BASE_WEBP = "scale=512:512:force_original_aspect_ratio=decrease"
const variantesWebp = (fps) => [
  `scale=512:512:force_original_aspect_ratio=decrease,fps=${fps},pad=512:512:(ow-iw)/2:(oh-ih)/2:color=transparent`,
  `scale=512:512:force_original_aspect_ratio=decrease,fps=${fps},pad=512:512:(ow-iw)/2:(oh-ih)/2:0x00000000,format=rgba`,
  `${BASE_WEBP},fps=${fps},pad=512:512:(ow-iw)/2:(oh-ih)/2:0x00000000,format=rgba`,
  // ultimo recurso: 256x256 a 10fps mas liviano (host con CPU debil)
  "scale=256:256:force_original_aspect_ratio=decrease,fps=10,pad=256:256:(ow-iw)/2:(oh-ih)/2:0x00000000,format=rgba"
]

async function crearWebp(inF, webpF, fps, calidad) {
  let ultimoError = null
  for (const filtro of variantesWebp(fps)) {
    try {
      await runFfmpeg([
        "-i", inF,
        "-t", String(MAX_VIDEO_SEG),
        "-vf", filtro,
        "-loop", "0",
        "-an",
        "-c:v", "libwebp",
        "-quality", String(calidad),
        "-compression_level", "4",
        webpF
      ])
      const webp = fs.readFileSync(webpF)
      if (webp.length) return webp
    } catch (e) {
      ultimoError = e
    }
  }
  throw ultimoError || new Error("ffmpeg no pudo crear el webp")
}

async function videoAStickerSonido(bufferVideo) {
  const inF = tempFileS2("s2in")
  const webpF = tempFileS2("s2.webp")
  const oggF = tempFileS2("s2.ogg")
  fs.writeFileSync(inF, bufferVideo)
  try {
    // 1) lado visual: WebP animado 512x512, 15fps, loop infinito, sin audio propio
    let webp = await crearWebp(inF, webpF, 15, 85)
    // si queda muy pesado (limite oficial ~500KB), segunda pasada mas comprimida
    if (webp.length > MAX_WEBP_BYTES) {
      webp = await crearWebp(inF, webpF, 10, 50)
    }
    // 2) lado sonoro: OGG Opus (mono 48k), primeros 10 segundos como WhatsApp.
    //    Si el video no tiene pista de audio, sigue sin sonido (sticker mudo)
    let ogg = Buffer.alloc(0)
    try {
      await runFfmpeg([
        "-i", inF,
        "-t", String(MAX_AUDIO_SEG),
        "-vn",
        "-ac", "1",
        "-ar", "48000",
        "-c:a", "libopus",
        "-b:a", "48k",
        oggF
      ])
      if (fs.existsSync(oggF)) ogg = fs.readFileSync(oggF)
    } catch {}
    return { webp, ogg }
  } finally {
    borrarS2(inF)
    borrarS2(webpF)
    borrarS2(oggF)
  }
}

export { videoAStickerSonido }
