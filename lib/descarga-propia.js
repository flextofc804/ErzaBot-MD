// Descarga directa de YouTube desde el propio bot, sin navegador, sin yt-dlp
// y sin la API de zeta-core: pide el player de YouTube (InnerTube) y baja el
// audio o el video por https.
//
// Se usa cuando la API responde 402 / esta caida o cuando yt-dlp pide
// verificacion. Algunos videos igual quedan bloqueados por YouTube; ahi se
// avisa y los comandos prueban el siguiente plan.

import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"
import { Readable } from "stream"
import { pipeline } from "stream/promises"
import { execFile } from "child_process"
import { promisify } from "util"
import { BINARIO_FFMPEG } from "./media-tools.js"

const ejecutar = promisify(execFile)
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const TMP_DIR = path.join(root, "yt-tmp")
const API_KEY = "AIzaSyAO_FJ2SlqU8Q4STEHLGCilw_Y9_11qcW8"
const YT_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
const LIMITE_BYTES = 1900 * 1024 * 1024
const TIMEOUT_MS = 20 * 60 * 1000

// Clientes de YouTube que devuelven enlaces usables sin PO Token.
const CLIENTES = [
  {
    nombre: "ANDROID",
    version: "20.10.38",
    id: 3,
    ua: "com.google.android.youtube/20.10.38 (Linux; U; Android 14) gzip",
    extra: { androidSdkVersion: 34 }
  },
  {
    nombre: "IOS",
    version: "20.10.4",
    id: 5,
    ua: "com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_1_0 like Mac OS X;)",
    extra: { deviceModel: "iPhone16,2" }
  },
  {
    nombre: "TVHTML5_SIMPLY_EMBEDDED_PLAYER",
    version: "2.0",
    id: 85,
    ua: YT_UA,
    extra: { clientScreen: "EMBED" },
    thirdParty: { embedUrl: "https://www.youtube.com/" }
  },
  {
    nombre: "WEB_EMBEDDED_PLAYER",
    version: "1.20250310.01.00",
    id: 56,
    ua: YT_UA,
    extra: { clientScreen: "EMBED" },
    thirdParty: { embedUrl: "https://www.youtube.com/" }
  }
]

function removeFile(archivo) {
  try {
    if (archivo && fs.existsSync(archivo)) fs.unlinkSync(archivo)
  } catch {}
}

function playable(formato) {
  return typeof formato?.url === "string" && formato.url.length > 0
}

function formatosDe(player) {
  const streaming = player?.streamingData || {}
  return [...(streaming.formats || []), ...(streaming.adaptiveFormats || [])].filter(playable)
}

// Pide el player a cada cliente hasta que uno devuelva enlaces.
async function pedirPlayer(videoId) {
  const fallos = []
  for (const cliente of CLIENTES) {
    try {
      const respuesta = await fetch(`https://www.youtube.com/youtubei/v1/player?key=${API_KEY}&prettyPrint=false`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "User-Agent": cliente.ua,
          "X-YouTube-Client-Name": String(cliente.id),
          "X-YouTube-Client-Version": cliente.version,
          Origin: "https://www.youtube.com",
          Referer: `https://www.youtube.com/watch?v=${videoId}`
        },
        body: JSON.stringify({
          context: {
            client: {
              clientName: cliente.nombre,
              clientVersion: cliente.version,
              hl: "es",
              gl: "ES",
              ...(cliente.extra || {})
            },
            ...(cliente.thirdParty ? { thirdParty: cliente.thirdParty } : {})
          },
          videoId,
          contentCheckOk: true,
          racyCheckOk: true
        }),
        signal: AbortSignal.timeout(30000)
      })
      if (!respuesta.ok) {
        fallos.push(`${cliente.nombre}: HTTP ${respuesta.status}`)
        continue
      }
      const json = await respuesta.json()
      if (formatosDe(json).length) return { player: json, ua: cliente.ua }
      const estado = json?.playabilityStatus?.status || "sin formatos"
      fallos.push(`${cliente.nombre}: ${estado}`)
    } catch (e) {
      fallos.push(`${cliente.nombre}: ${String(e?.message || e).slice(0, 60)}`)
    }
  }
  throw new Error(`YouTube no dejo bajar ese video (${fallos.slice(0, 3).join(" | ")})`)
}

function elegirAudio(formatos) {
  const audio = formatos.filter((f) => String(f.mimeType || "").startsWith("audio/"))
  const m4a = audio.filter((f) => /mp4a/i.test(String(f.mimeType || "")))
  const orden = [...audio.filter((f) => f.itag === 140), ...m4a, ...audio]
  const tamano = (f) => Number(f.contentLength) || 0
  const entra = orden.filter((f) => !tamano(f) || tamano(f) <= LIMITE_BYTES)
  return (entra.length ? entra : orden)[0] || null
}

function elegirVideo(formatos) {
  const videos = formatos.filter((f) => String(f.mimeType || "").startsWith("video/"))
  const tamano = (f) => Number(f.contentLength) || 0
  const entra = videos.filter((f) => (Number(f.height) || 0) <= 1080 && (!tamano(f) || tamano(f) <= LIMITE_BYTES))
  const lista = entra.length ? entra : videos.filter((f) => (Number(f.height) || 0) <= 480)
  // Primero los que ya traen audio (no hace falta unir nada).
  const progresivo = lista
    .filter((f) => f.audioQuality && /mp4/i.test(String(f.mimeType || "")))
    .sort((a, b) => (Number(b.height) || 0) - (Number(a.height) || 0))
  if (progresivo.length) return { formato: progresivo[0], conAudio: true }
  // Si no, el mejor video suelto en mp4: despues se une con el audio.
  const suelto = lista
    .filter((f) => /mp4/i.test(String(f.mimeType || "")))
    .sort((a, b) => (Number(b.height) || 0) - (Number(a.height) || 0))
  return { formato: suelto[0] || lista[0] || null, conAudio: false }
}

function extensionDe(formato, tipo) {
  const mime = String(formato?.mimeType || "")
  if (tipo === "audio") return /webm/i.test(mime) ? ".webm" : ".m4a"
  return /webm/i.test(mime) ? ".webm" : ".mp4"
}

// Baja un enlace firmado a un archivo del disco, por partes.
async function bajar(url, destino, ua) {
  const respuesta = await fetch(url, {
    headers: {
      "User-Agent": ua || YT_UA,
      Accept: "*/*",
      "Accept-Language": "es-ES,es;q=0.9",
      Referer: "https://www.youtube.com/",
      Range: "bytes=0-"
    },
    signal: AbortSignal.timeout(TIMEOUT_MS)
  })
  if (!respuesta.ok || !respuesta.body) throw new Error(`descarga HTTP ${respuesta.status}`)
  await pipeline(Readable.fromWeb(respuesta.body), fs.createWriteStream(destino))
  const tamano = fs.existsSync(destino) ? fs.statSync(destino).size : 0
  if (tamano < 20 * 1024) {
    removeFile(destino)
    throw new Error(`archivo invalido (${tamano} bytes)`)
  }
  if (tamano > LIMITE_BYTES) {
    removeFile(destino)
    throw new Error("el video pesa mas de 2 GB y WhatsApp no acepta documentos tan grandes")
  }
  const fd = fs.openSync(destino, "r")
  const cabeza = Buffer.alloc(1)
  try {
    fs.readSync(fd, cabeza, 0, 1, 0)
  } finally {
    fs.closeSync(fd)
  }
  if (cabeza.toString("utf8") === "<") {
    removeFile(destino)
    throw new Error("la respuesta no es un archivo de media")
  }
  return tamano
}

async function unir(video, audio, salida) {
  await ejecutar(
    BINARIO_FFMPEG,
    ["-y", "-i", video, "-i", audio, "-c", "copy", "-movflags", "+faststart", salida],
    { timeout: 5 * 60 * 1000, windowsHide: true, maxBuffer: 8 * 1024 * 1024 }
  )
  removeFile(video)
  removeFile(audio)
  return salida
}

async function sacarAudio(video, salida) {
  await ejecutar(BINARIO_FFMPEG, ["-y", "-i", video, "-vn", "-c:a", "aac", "-b:a", "192k", salida], {
    timeout: 5 * 60 * 1000,
    windowsHide: true,
    maxBuffer: 8 * 1024 * 1024
  })
  removeFile(video)
  return salida
}

let ocupado = false

// Descarga audio o video de YouTube. tipo: "audio" | "video".
// Devuelve { archivo, tipo, titulo, ua }.
export async function descargarPropio(videoId, tipo = "audio") {
  const id = String(videoId || "").trim()
  if (!/^[A-Za-z0-9_-]{11}$/.test(id)) throw new Error("necesito el ID del video de YouTube")
  if (ocupado) throw new Error("ya hay una descarga propia en curso, espera que termine")
  ocupado = true
  fs.mkdirSync(TMP_DIR, { recursive: true })
  const prefijo = path.join(TMP_DIR, `juvia_propio_${Date.now().toString(36)}`)
  try {
    const { player, ua } = await pedirPlayer(id)
    const formatos = formatosDe(player)
    const titulo = String(player?.videoDetails?.title || "")

    if (tipo === "audio") {
      const audio = elegirAudio(formatos)
      if (audio) {
        const archivo = `${prefijo}${extensionDe(audio, "audio")}`
        try {
          await bajar(audio.url, archivo, ua)
          return { archivo, tipo: "audio", titulo, ua }
        } catch (e) {
          removeFile(archivo)
          console.log(`[PROPIO] audio directo fallo: ${String(e?.message || e).slice(0, 120)}`)
        }
      }
      // Sin audio suelto: se baja el video y se saca el audio.
      const { formato } = elegirVideo(formatos)
      if (!formato) throw new Error("el video no tiene audio descargable")
      const fuente = `${prefijo}_src${extensionDe(formato, "video")}`
      await bajar(formato.url, fuente, ua)
      const archivo = `${prefijo}.m4a`
      return { archivo: await sacarAudio(fuente, archivo), tipo: "audio", titulo, ua }
    }

    const { formato, conAudio } = elegirVideo(formatos)
    if (!formato) throw new Error("el video no tiene formatos descargables")
    if (conAudio) {
      const archivo = `${prefijo}${extensionDe(formato, "video")}`
      await bajar(formato.url, archivo, ua)
      return { archivo, tipo: "video", titulo, ua }
    }
    const audio = elegirAudio(formatos)
    if (!audio) throw new Error("el video no tiene audio descargable")
    const videoTmp = `${prefijo}_v${extensionDe(formato, "video")}`
    const audioTmp = `${prefijo}_a${extensionDe(audio, "audio")}`
    await bajar(formato.url, videoTmp, ua)
    try {
      await bajar(audio.url, audioTmp, ua)
      const salida = `${prefijo}.mp4`
      return { archivo: await unir(videoTmp, audioTmp, salida), tipo: "video", titulo, ua }
    } catch (e) {
      removeFile(audioTmp)
      // Sin audio no sirve como video: se borra y que siga el otro plan.
      removeFile(videoTmp)
      throw e
    }
  } finally {
    ocupado = false
  }
}
