// Revisa que el archivo bajado sea de verdad un video (o un audio) antes de
// mandarlo a WhatsApp.
//
// Por que existe: cuando un proveedor devuelve un JSON/HTML de error, o corta
// la descarga a la mitad, el archivo igual llegaba al chat y WhatsApp mostraba
// "Este video no esta disponible porque hay un problema con el archivo de
// video". Con esto el comando descarta ese archivo y prueba el siguiente plan.
//
// No necesita ffmpeg: primero mira la firma del archivo (bytes). Si hay ffmpeg
// ademas revisa que exista una pista de video real.

import fs from "fs"
import path from "path"
import { execFile } from "child_process"
import { promisify } from "util"
import { fileURLToPath } from "url"
import { BINARIO_FFMPEG, removeFile } from "./media-tools.js"
import { infoMedia } from "./tipo-media.js"

const ejecutar = promisify(execFile)
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const TMP_DIR = path.join(root, "yt-tmp")

// Un video real de WhatsApp no baja de esto; menos que 100 kB es un error
// del proveedor (pagina web, JSON, archivo cortado).
const MIN_VIDEO_BYTES = 100 * 1024
const MIN_AUDIO_BYTES = 10 * 1024
const LIMITE_BYTES = 1900 * 1024 * 1024

function borrar(archivo) {
  try {
    if (archivo && fs.existsSync(archivo)) removeFile(archivo)
  } catch {}
}

// Tipo real por los primeros bytes del archivo.
// "mp4" incluye m4a (misma caja ftyp), "webm" incluye mkv.
export function tipoDeArchivo(archivo) {
  let fd = null
  try {
    fd = fs.openSync(archivo, "r")
    const cabeza = Buffer.alloc(16)
    const leidos = fs.readSync(fd, cabeza, 0, 16, 0)
    if (leidos < 8) return "desconocido"
    if (cabeza.toString("latin1", 4, 8) === "ftyp") return "mp4"
    if (cabeza[0] === 0x1a && cabeza[1] === 0x45 && cabeza[2] === 0xdf && cabeza[3] === 0xa3) return "webm"
    if (cabeza.toString("latin1", 0, 3) === "ID3") return "mp3"
    if (cabeza[0] === 0xff && (cabeza[1] & 0xe0) === 0xe0) return "mp3"
    if (cabeza.toString("latin1", 0, 4) === "OggS") return "ogg"
    if (cabeza.toString("latin1", 0, 4) === "RIFF") return "wav"
    const texto = cabeza.toString("latin1", 0, 1)
    if (texto === "{" || texto === "[" || texto === "<") return "texto"
    if (cabeza.toString("latin1", 0, 4) === "%PDF") return "texto"
    return "desconocido"
  } catch {
    return "desconocido"
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd)
      } catch {}
    }
  }
}

// Pasa un Buffer (lo que devuelve zeta-core) a un archivo temporal.
export async function bufferAArchivo(buffer, ext = ".mp4") {
  fs.mkdirSync(TMP_DIR, { recursive: true })
  const archivo = path.join(TMP_DIR, `juvia_valida_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}${ext}`)
  fs.writeFileSync(archivo, buffer)
  return archivo
}

// Lee los codecs del archivo con ffmpeg. Devuelve null si no se puede.
async function codecsDe(archivo) {
  let texto = ""
  try {
    const r = await ejecutar(BINARIO_FFMPEG, ["-hide_banner", "-i", archivo], {
      timeout: 60000,
      windowsHide: true,
      maxBuffer: 4 * 1024 * 1024
    })
    texto = String(r?.stderr || "")
  } catch (e) {
    texto = String(e?.stderr || "")
  }
  if (!texto) return null
  const v = texto.match(/Stream #[^\n]*:\s*Video:\s*([a-z0-9_]+)/i)
  const a = texto.match(/Stream #[^\n]*:\s*Audio:\s*([a-z0-9_]+)/i)
  if (!v) return null
  return { video: String(v[1] || "").toLowerCase(), audio: a ? String(a[1] || "").toLowerCase() : "" }
}

// WhatsApp solo reproduce mp4 con video h264 y audio aac. Si el proveedor
// entrega otra cosa (por ejemplo vp9, que es lo que manda xcasper), el chat
// dice "Este video no esta disponible porque hay un problema con el archivo
// de video". Aca se convierte antes de mandarlo.
async function convertirAMp4(archivo, codecs) {
  const salida = path.join(TMP_DIR, `juvia_conv_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}.mp4`)
  const videoOk = codecs?.video === "h264"
  const audioOk = !codecs?.audio || codecs.audio === "aac"
  const intentos = []
  if (videoOk && audioOk) {
    // Solo hace falta mover el indice al principio (faststart).
    intentos.push(["-c", "copy", "-movflags", "+faststart"])
  }
  intentos.push([
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "26", "-pix_fmt", "yuv420p",
    "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart"
  ])
  fs.mkdirSync(TMP_DIR, { recursive: true })
  for (const extra of intentos) {
    try {
      await ejecutar(BINARIO_FFMPEG, ["-hide_banner", "-y", "-i", archivo, ...extra, salida], {
        timeout: 30 * 60 * 1000,
        maxBuffer: 4 * 1024 * 1024,
        windowsHide: true
      })
    } catch {}
    if (fs.existsSync(salida) && fs.statSync(salida).size > MIN_VIDEO_BYTES) {
      borrar(archivo)
      return salida
    }
    borrar(salida)
  }
  return null
}

// Devuelve la ruta de un mp4 que WhatsApp puede reproducir, o tira un error
// claro. Si el archivo era webm, devuelve la ruta del mp4 convertido.
export async function verificarVideo(archivo) {
  if (!archivo || !fs.existsSync(archivo)) throw new Error("el archivo del video no existe")
  const tamano = fs.statSync(archivo).size
  if (tamano > LIMITE_BYTES) {
    borrar(archivo)
    throw new Error("el video pesa mas de 2 GB y WhatsApp no acepta documentos tan grandes")
  }
  if (tamano < MIN_VIDEO_BYTES) {
    borrar(archivo)
    throw new Error(`el archivo bajado es demasiado chico para ser un video (${Math.max(1, Math.round(tamano / 1024))} kB): no es un video valido`)
  }
  const tipo = tipoDeArchivo(archivo)
  if (tipo === "texto" || tipo === "desconocido" || tipo === "mp3" || tipo === "ogg" || tipo === "wav") {
    borrar(archivo)
    throw new Error("el archivo bajado no es un video valido (el proveedor devolvio un error o un archivo cortado)")
  }
  // Si hay ffmpeg se revisa que exista una pista de video de verdad.
  const info = await infoMedia(archivo).catch(() => null)
  if (info && !info.tieneVideo) {
    borrar(archivo)
    throw new Error("el archivo bajado no tiene video, solo audio: proba con otro video")
  }
  // Revisar codecs: WhatsApp exige h264 + aac (o sin audio). Si no, convertir.
  const codecs = await codecsDe(archivo).catch(() => null)
  const videoOk = !codecs || codecs.video === "h264"
  const audioOk = !codecs || !codecs.audio || codecs.audio === "aac"
  if (tipo === "webm" || !videoOk || !audioOk) {
    const mp4 = await convertirAMp4(archivo, codecs)
    if (!mp4) throw new Error("el video vino en formato webm y no se pudo convertir a mp4")
    return mp4
  }
  return archivo
}

// Lo mismo que verificarVideo pero para un Buffer (zeta-core). Devuelve la
// ruta del archivo validado en disco.
export async function verificarVideoBuffer(buffer) {
  if (!buffer?.length) throw new Error("la API no devolvio el archivo del video")
  const archivo = await bufferAArchivo(buffer)
  try {
    return await verificarVideo(archivo)
  } catch (e) {
    borrar(archivo)
    throw e
  }
}

// Revisa un audio antes de mandarlo: evita el JSON/HTML de error y el archivo
// cortado. Devuelve la misma ruta si esta bien.
export async function verificarAudio(archivo) {
  if (!archivo || !fs.existsSync(archivo)) throw new Error("el archivo del audio no existe")
  const tamano = fs.statSync(archivo).size
  if (tamano < MIN_AUDIO_BYTES) {
    borrar(archivo)
    throw new Error(`el audio vino vacio (${tamano} bytes), no es un archivo valido`)
  }
  if (tamano > LIMITE_BYTES) {
    borrar(archivo)
    throw new Error("el audio pesa mas de 2 GB y WhatsApp no acepta archivos tan grandes")
  }
  const tipo = tipoDeArchivo(archivo)
  if (tipo === "texto" || tipo === "desconocido") {
    borrar(archivo)
    throw new Error("el audio bajado no es valido (el proveedor devolvio un error o un archivo cortado)")
  }
  return archivo
}

// Igual que verificarAudio pero sobre el Buffer que devuelve zeta-core.
export function revisarAudioBuffer(buffer) {
  if (!buffer?.length) throw new Error("la API no devolvio el archivo del audio")
  if (buffer.length < MIN_AUDIO_BYTES) throw new Error(`el audio vino vacio (${buffer.length} bytes), no es un archivo valido`)
  const cabeza = buffer.subarray(0, 16)
  const primero = cabeza.toString("latin1", 0, 1)
  if (primero === "{" || primero === "[" || primero === "<") {
    throw new Error("la API devolvio un texto en lugar del audio")
  }
  if (cabeza.toString("latin1", 4, 8) === "ftyp") return buffer
  if (cabeza.toString("latin1", 0, 3) === "ID3") return buffer
  if (cabeza[0] === 0xff && (cabeza[1] & 0xe0) === 0xe0) return buffer
  if (cabeza.toString("latin1", 0, 4) === "OggS") return buffer
  if (cabeza[0] === 0x1a && cabeza[1] === 0x45 && cabeza[2] === 0xdf && cabeza[3] === 0xa3) return buffer
  throw new Error("la API devolvio un archivo que no es audio")
}

export { LIMITE_BYTES, MIN_VIDEO_BYTES, MIN_AUDIO_BYTES }
