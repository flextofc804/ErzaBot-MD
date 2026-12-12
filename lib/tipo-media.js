// Tipo real de un archivo bajado: algunos proveedores (flvto, yt-dlp) entregan
// un MP4 con video cuando se pidio audio, o un archivo sin video cuando se
// pidio un video. Esto se revisa con ffmpeg antes de mandar el archivo a
// WhatsApp, asi el comando entrega siempre el tipo que corresponde.

import fs from "fs"
import { execFile } from "child_process"
import { promisify } from "util"
import { BINARIO_FFMPEG, tempFile, removeFile } from "./media-tools.js"

const ejecutar = promisify(execFile)

// ffmpeg sin salida siempre termina con error, pero deja la info en stderr.
async function leerCabecera(archivo) {
  try {
    const resultado = await ejecutar(BINARIO_FFMPEG, ["-hide_banner", "-i", archivo], {
      timeout: 60000,
      windowsHide: true,
      maxBuffer: 2 * 1024 * 1024
    })
    return String(resultado?.stderr || "")
  } catch (e) {
    return String(e?.stderr || "")
  }
}

function segundosDe(texto) {
  const partes = String(texto).match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/)
  if (!partes) return 0
  return Number(partes[1]) * 3600 + Number(partes[2]) * 60 + Math.floor(Number(partes[3]))
}

// Devuelve { tieneVideo, tieneAudio, duracion }. Si no hay ffmpeg o el archivo
// no se puede leer, devuelve null para que el que llama siga como antes.
export async function infoMedia(archivo) {
  if (!archivo || !fs.existsSync(archivo)) return null
  const texto = await leerCabecera(archivo)
  if (!texto) return null
  const tieneVideo = /Stream #[^\n]*:\s*Video:/.test(texto)
  const tieneAudio = /Stream #[^\n]*:\s*Audio:/.test(texto)
  if (!tieneVideo && !tieneAudio) return null
  return { tieneVideo, tieneAudio, duracion: segundosDe(texto) }
}

// Saca el audio de un archivo que trae video. Devuelve la ruta del nuevo
// archivo (.m4a) o null si ffmpeg no pudo.
export async function sacarAudioDeVideo(archivo) {
  const salida = tempFile("m4a")
  const intentos = [
    ["-vn", "-c:a", "aac", "-b:a", "192k"],
    ["-vn", "-c:a", "copy"]
  ]
  for (const extra of intentos) {
    try {
      await ejecutar(BINARIO_FFMPEG, ["-hide_banner", "-y", "-i", archivo, ...extra, salida], {
        timeout: 10 * 60 * 1000,
        windowsHide: true,
        maxBuffer: 2 * 1024 * 1024
      })
    } catch {}
    if (fs.existsSync(salida) && fs.statSync(salida).size > 10 * 1024) return salida
    removeFile(salida)
  }
  return null
}

// Deja siempre un archivo de audio: si el archivo trae video, lo convierte.
// Si no se puede, devuelve el archivo original.
export async function dejarSoloAudio(archivo) {
  const info = await infoMedia(archivo).catch(() => null)
  if (!info || !info.tieneVideo) return archivo
  const soloAudio = await sacarAudioDeVideo(archivo).catch(() => null)
  if (!soloAudio) return archivo
  removeFile(archivo)
  return soloAudio
}

// Tira un error claro si el archivo bajado no trae video (solo audio).
export async function exigirVideo(archivo) {
  const info = await infoMedia(archivo).catch(() => null)
  if (!info) return
  if (!info.tieneVideo && info.tieneAudio) {
    throw new Error("el archivo bajado no tiene video, solo audio: probá con otro video")
  }
}
