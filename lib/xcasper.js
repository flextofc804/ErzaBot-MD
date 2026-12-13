// Proveedor gratuito de YouTube (https://ytv.xcasper.space).
//
// No pide key ni cuenta. El servidor de la API hace la conversion y entrega el
// mp3 o el mp4 ya listo, asi que funciona aunque YouTube bloquee la IP del
// hosting (que es lo que rompe la descarga propia y yt-dlp en muchos servers).
//
// Se usa como plan de respaldo en .play, .play2 y .s2.

import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"
import { Readable } from "stream"
import { pipeline } from "stream/promises"

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const TMP_DIR = path.join(root, "yt-tmp")
const BASE = "https://ytv.xcasper.space"
const LIMITE_BYTES = 1900 * 1024 * 1024
const TIMEOUT_MS = 20 * 60 * 1000
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

// Calidades de mas a menos: si una no esta, se prueba la siguiente.
const CALIDADES_AUDIO = ["320", "128"]
const CALIDADES_VIDEO = ["720", "360", "240"]

export function videoIdDe(texto) {
  const valor = String(texto || "").trim()
  const m = valor.match(/(?:youtu\.be\/|v=|shorts\/|embed\/|live\/)([A-Za-z0-9_-]{11})/)
  if (m) return m[1]
  if (/^[A-Za-z0-9_-]{11}$/.test(valor)) return valor
  return ""
}

function borrar(archivo) {
  try {
    if (archivo && fs.existsSync(archivo)) fs.unlinkSync(archivo)
  } catch {}
}

function paramsDe(tipo, calidad) {
  return tipo === "audio" ? `format=mp3&bitrate=${calidad}` : `format=mp4&quality=${calidad}`
}

function headers(extra = {}) {
  return { "User-Agent": UA, Accept: "*/*", Referer: "https://y2mate.com/", ...extra }
}

// Ficha del video (titulo y nombre de archivo). Si falla, se sigue igual.
async function ficha(id, tipo, calidad) {
  try {
    const respuesta = await fetch(`${BASE}/api/download/${id}?${paramsDe(tipo, calidad)}&info=1`, {
      headers: headers({ Accept: "application/json" }),
      redirect: "follow",
      signal: AbortSignal.timeout(60000)
    })
    if (!respuesta.ok) return null
    const data = await respuesta.json()
    if (!data || data.success === false || !data.url) return null
    return { titulo: String(data.filename || "").replace(/\.(mp3|mp4)$/i, "").trim() }
  } catch {
    return null
  }
}

// Baja el archivo del servidor de la API (viene streameado, sin link aparte).
async function bajar(id, tipo, calidad, destino) {
  const respuesta = await fetch(`${BASE}/api/download/${id}?${paramsDe(tipo, calidad)}`, {
    headers: headers(),
    redirect: "follow",
    signal: AbortSignal.timeout(TIMEOUT_MS)
  })
  const tipoContenido = String(respuesta.headers.get("content-type") || "")
  if (!respuesta.ok || !respuesta.body) {
    throw new Error(`xcasper respondio HTTP ${respuesta.status}`)
  }
  if (/json|html/i.test(tipoContenido)) {
    let detalle = ""
    try {
      detalle = String(await respuesta.text()).slice(0, 160)
    } catch {}
    throw new Error(`xcasper no devolvio el archivo (${tipoContenido}) ${detalle}`)
  }
  await pipeline(Readable.fromWeb(respuesta.body), fs.createWriteStream(destino))
  const tamano = fs.existsSync(destino) ? fs.statSync(destino).size : 0
  if (tamano < 10 * 1024) {
    borrar(destino)
    throw new Error(`xcasper devolvio un archivo vacio (${tamano} bytes)`)
  }
  if (tamano > LIMITE_BYTES) {
    borrar(destino)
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
    borrar(destino)
    throw new Error("xcasper devolvio una pagina web en lugar del archivo")
  }
  return tamano
}

// Busca en YouTube con la API gratuita (no pide key). Devuelve la lista cruda.
async function buscar(consulta, limite = 10) {
  const texto = String(consulta || "").trim()
  if (!texto) return []
  const respuesta = await fetch(`${BASE}/api/search?q=${encodeURIComponent(texto)}`, {
    headers: headers({ Accept: "application/json" }),
    redirect: "follow",
    signal: AbortSignal.timeout(45000)
  })
  if (!respuesta.ok) throw new Error(`xcasper search respondio HTTP ${respuesta.status}`)
  const data = await respuesta.json()
  const lista = Array.isArray(data?.results) ? data.results : []
  return lista.filter((r) => videoIdDe(r?.id)).slice(0, limite)
}

function numeroDe(texto) {
  const digitos = String(texto || "").replace(/[^0-9]/g, "")
  return digitos ? Number(digitos) : 0
}

// Ficha del video (la misma forma que devuelve zetaCorePlayMeta) para que
// .play y .play2 puedan mostrar la portada aunque la API de siempre este
// caida. Devuelve null si no encuentra nada.
export async function xcasperMeta(consulta) {
  const texto = String(consulta || "").trim()
  const idDirecto = videoIdDe(texto)
  if (idDirecto) {
    return {
      videoId: idDirecto,
      titulo: "",
      canal: "",
      visitas: 0,
      likes: 0,
      duracion: 0,
      link: `https://www.youtube.com/watch?v=${idDirecto}`,
      miniatura: `https://i.ytimg.com/vi/${idDirecto}/hqdefault.jpg`,
      descargaDirecta: "",
      consulta: texto
    }
  }
  const lista = await buscar(texto, 1)
  const primero = lista[0]
  if (!primero) return null
  return {
    videoId: videoIdDe(primero.id),
    titulo: String(primero.title || ""),
    canal: String(primero.channel || ""),
    visitas: numeroDe(primero.views),
    likes: 0,
    duracion: Number(primero.duration_seconds) || 0,
    link: `https://www.youtube.com/watch?v=${videoIdDe(primero.id)}`,
    miniatura: String(primero.thumbnail || ""),
    descargaDirecta: "",
    consulta: texto
  }
}

// Descarga audio o video de YouTube con la API gratuita.
// Devuelve { archivo, tipo, bytes, titulo }. Tipo: "audio" | "video".
export async function xcasperDescargar(videoId, tipo = "audio") {
  const id = videoIdDe(videoId)
  if (!id) throw new Error("necesito el ID del video de YouTube")
  const calidades = tipo === "audio" ? CALIDADES_AUDIO : CALIDADES_VIDEO
  fs.mkdirSync(TMP_DIR, { recursive: true })

  const datos = await ficha(id, tipo, calidades[0])
  let ultimoError = null
  for (const calidad of calidades) {
    const ext = tipo === "audio" ? ".mp3" : ".mp4"
    const archivo = path.join(TMP_DIR, `erza_xcasper_${Date.now().toString(36)}_${calidad}${ext}`)
    try {
      const bytes = await bajar(id, tipo, calidad, archivo)
      return { archivo, tipo, bytes, titulo: datos?.titulo || "" }
    } catch (e) {
      ultimoError = e
      borrar(archivo)
      console.log(`[XCASPER] ${tipo} ${calidad} fallo: ${String(e?.message || e).slice(0, 140)}`)
    }
  }
  throw ultimoError || new Error("xcasper no pudo bajar el archivo")
}
