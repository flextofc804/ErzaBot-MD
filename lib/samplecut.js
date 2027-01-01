// Proveedor gratuito de SOLO AUDIO (https://api.samplecut.app).
//
// No pide key ni cuenta. Se manda el link de YouTube y el servidor de la API
// devuelve un MP3 320 kbps desde su propio CDN, asi que funciona aunque
// YouTube bloquee la IP del hosting.
//
// Se usa como respaldo del audio en .play (desde lib/xcasper.js).

import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"
import { Readable } from "stream"
import { pipeline } from "stream/promises"

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const TMP_DIR = path.join(root, "yt-tmp")
const BASE = "https://api.samplecut.app"
const LIMITE_BYTES = 1900 * 1024 * 1024
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

function borrar(archivo) {
  try {
    if (archivo && fs.existsSync(archivo)) fs.unlinkSync(archivo)
  } catch {}
}

function extensionDe(url) {
  try {
    const ext = path.extname(new URL(url).pathname).toLowerCase()
    if (/^\.(mp3|m4a|ogg|opus)$/.test(ext)) return ext
  } catch {}
  return ".mp3"
}

// Pide la conversion y devuelve { download_url, titulo, filename }.
// Key opcional (variable SAMPLECUT_API_KEY o primera linea de samplecut.txt).
// Si no hay key, se corta al instante: la API pide key y no vale la pena
// gastar un pedido que siempre va a fallar.
function claveSamplecut() {
  const env = String(process.env.SAMPLECUT_API_KEY || "").trim()
  if (env) return env
  try {
    const archivo = path.join(root, "samplecut.txt")
    if (!fs.existsSync(archivo)) return ""
    return (
      fs
        .readFileSync(archivo, "utf8")
        .split(/\r?\n/)
        .map((l) => l.trim())
        .find((l) => l && !/^https?:\/\//i.test(l)) || ""
    )
  } catch {
    return ""
  }
}

async function pedir(link) {
  const clave = claveSamplecut()
  if (!clave) throw new Error("samplecut no tiene key: se salta")
  const respuesta = await fetch(`${BASE}/v1/downloads`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      "User-Agent": UA,
      Authorization: `Bearer ${clave}`
    },
    body: JSON.stringify({ url: link, format: "mp3" }),
    signal: AbortSignal.timeout(120000)
  })
  const texto = await respuesta.text()
  let data = null
  try {
    data = JSON.parse(texto)
  } catch {}
  if (!respuesta.ok || !data) {
    throw new Error(`samplecut respondio HTTP ${respuesta.status}: ${String(texto).slice(0, 120)}`)
  }
  if (!data.download_url) throw new Error("samplecut no devolvio el enlace del audio")
  return {
    url: String(data.download_url),
    titulo: String(data.title || "").trim(),
    filename: String(data.filename || "").trim()
  }
}

// Baja el MP3 ya convertido y lo deja en yt-tmp.
async function bajar(url, destino) {
  const respuesta = await fetch(url, {
    headers: { "User-Agent": UA, Accept: "*/*" },
    signal: AbortSignal.timeout(20 * 60 * 1000)
  })
  const tipoContenido = String(respuesta.headers.get("content-type") || "")
  if (!respuesta.ok || !respuesta.body) throw new Error(`samplecut respondio HTTP ${respuesta.status} al bajar el audio`)
  if (/json|html/i.test(tipoContenido)) throw new Error(`samplecut no devolvio el archivo (${tipoContenido})`)
  await pipeline(Readable.fromWeb(respuesta.body), fs.createWriteStream(destino))
  const tamano = fs.existsSync(destino) ? fs.statSync(destino).size : 0
  if (tamano < 10 * 1024) {
    borrar(destino)
    throw new Error(`samplecut devolvio un archivo vacio (${tamano} bytes)`)
  }
  if (tamano > LIMITE_BYTES) {
    borrar(destino)
    throw new Error("el audio pesa mas de 2 GB y WhatsApp no acepta documentos tan grandes")
  }
  return tamano
}

// Descarga el audio de un link de YouTube. Devuelve { archivo, tipo, bytes, titulo }.
export async function samplecutAudio(link) {
  const texto = String(link || "").trim()
  if (!/^https?:\/\//i.test(texto)) throw new Error("samplecut necesita el link de YouTube")
  const datos = await pedir(texto)
  fs.mkdirSync(TMP_DIR, { recursive: true })
  const archivo = path.join(TMP_DIR, `juvia_samplecut_${Date.now().toString(36)}${extensionDe(datos.url)}`)
  try {
    const bytes = await bajar(datos.url, archivo)
    return { archivo, tipo: "audio", bytes, titulo: datos.titulo || datos.filename.replace(/\.mp3$/i, "") }
  } catch (e) {
    borrar(archivo)
    throw e
  }
}
