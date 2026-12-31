// Prepara el audio descargado para WhatsApp sin perder calidad.
// - Si la mejor pista ya es compatible (m4a/aac, mp3, ogg/opus) no se toca.
// - Si es opus en webm/mkv, se cambia solo el contenedor a ogg (copia, sin recodificar).
// - Si hay que convertir, se hace en una sola pasada a AAC con el bitrate
//   segun la duracion: 256k (<6 min), 192k (6-10 min), 160k (>10 min).

import fs from "fs"
import path from "path"
import { execFile } from "child_process"
import { promisify } from "util"
import { BINARIO_FFMPEG, tempFile, removeFile } from "./media-tools.js"
import { bitrateAudioObjetivo } from "./calidad-adaptativa.js"

const ejecutar = promisify(execFile)

async function leerInfo(archivo) {
  let texto = ""
  try {
    const r = await ejecutar(BINARIO_FFMPEG, ["-hide_banner", "-i", archivo], {
      timeout: 60000,
      windowsHide: true,
      maxBuffer: 2 * 1024 * 1024
    })
    texto = String(r?.stderr || "")
  } catch (e) {
    texto = String(e?.stderr || "")
  }
  const input = (texto.match(/Input #0,\s*([^\n]+)/i) || [])[1] || ""
  let contenedor = "desconocido"
  if (/mp4|mov,|m4a|3gp/i.test(input)) contenedor = "mp4"
  else if (/matroska|webm/i.test(input)) contenedor = "webm"
  else if (/mp3/i.test(input)) contenedor = "mp3"
  else if (/ogg/i.test(input)) contenedor = "ogg"
  else if (/wav/i.test(input)) contenedor = "wav"
  const a = texto.match(/Stream #[^\n]*:\s*Audio:\s*([a-z0-9_]+)/i)
  const dur = texto.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/)
  const duracion = dur ? Number(dur[1]) * 3600 + Number(dur[2]) * 60 + Math.round(Number(dur[3])) : 0
  return {
    contenedor,
    codec: a ? String(a[1]).toLowerCase() : "",
    duracion,
    tieneVideo: /Stream #[^\n]*:\s*Video:/.test(texto)
  }
}

async function correr(entrada, salida, extra) {
  try {
    await ejecutar(BINARIO_FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", "-i", entrada, ...extra, salida], {
      timeout: 15 * 60 * 1000,
      windowsHide: true,
      maxBuffer: 4 * 1024 * 1024
    })
  } catch (e) {
    removeFile(salida)
    throw new Error(`ffmpeg audio fallo: ${String(e?.stderr || e?.message || e).slice(-300)}`)
  }
  if (!fs.existsSync(salida) || fs.statSync(salida).size < 10 * 1024) {
    removeFile(salida)
    throw new Error("ffmpeg devolvio un audio vacio")
  }
  return salida
}

// Devuelve { archivo, accion, bitrate } con un audio listo para WhatsApp.
export async function prepararAudio(archivo, duracionSeg = 0) {
  const info = await leerInfo(archivo)
  const dur = Number(duracionSeg) || info.duracion || 0
  const ext = path.extname(archivo).toLowerCase()

  if (info.codec === "aac" && /\.(m4a|mp4|aac)$/i.test(ext)) {
    return { archivo, accion: "sin convertir (aac)", bitrate: 0 }
  }
  if (info.codec === "mp3" && ext === ".mp3") {
    return { archivo, accion: "sin convertir (mp3)", bitrate: 0 }
  }
  if (info.codec === "opus" && ext === ".ogg") {
    return { archivo, accion: "sin convertir (opus)", bitrate: 0 }
  }
  if (info.codec === "opus") {
    const salida = tempFile("ogg")
    await correr(archivo, salida, ["-vn", "-c:a", "copy", "-f", "ogg"])
    removeFile(archivo)
    return { archivo: salida, accion: "opus remux a ogg (copia)", bitrate: 0 }
  }

  const bitrate = bitrateAudioObjetivo(dur)
  const salida = tempFile("m4a")
  await correr(archivo, salida, ["-vn", "-c:a", "aac", "-b:a", `${bitrate}k`, "-movflags", "+faststart"])
  removeFile(archivo)
  return { archivo: salida, accion: `convertido a aac ${bitrate}k`, bitrate }
}

export default { prepararAudio }
