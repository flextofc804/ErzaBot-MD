import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"
import { Readable, Transform } from "stream"
import { pipeline } from "stream/promises"
import { execFile } from "child_process"
import { promisify } from "util"
import { BINARIO_FFMPEG } from "./media-tools.js"

const ejecutar = promisify(execFile)

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const TMP_DIR = path.join(root, "yt-tmp")
const LIMITE_BYTES = 1900 * 1024 * 1024
const TIMEOUT_MS = 60 * 1000
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

const BASES = ["https://ytv.xspace-tech.eu.cc"]

let baseOk = 0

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

async function conBases(tarea) {
  const orden = [baseOk, ...BASES.map((_, i) => i)].filter((v, i, a) => a.indexOf(v) === i)
  let ultimo = null
  for (const i of orden) {
    try {
      const resultado = await tarea(BASES[i])
      baseOk = i
      return resultado
    } catch (e) {
      ultimo = e
    }
  }
  throw ultimo || new Error("xcasper no respondio")
}

function paramsDe(tipo, calidad) {
  return tipo === "audio" ? `format=mp3&bitrate=${calidad}` : `format=mp4&quality=${calidad}`
}

function headers(extra = {}) {
  return { "User-Agent": UA, Accept: "*/*", Referer: "https://y2mate.com/", ...extra }
}

function ficha(id, tipo, calidad) {
  return conBases(async (base) => {
    try {
      const respuesta = await fetch(`${base}/api/download/${id}?${paramsDe(tipo, calidad)}&info=1`, {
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
  }).catch(() => null)
}

async function bajar(id, tipo, calidad, destino) {
  return await conBases(async (base) => {
    const respuesta = await fetch(`${base}/api/download/${id}?${paramsDe(tipo, calidad)}`, {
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
    borrar(destino)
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
  })
}

async function convertirVideo(id, calidad, destino) {
  return await conBases(async (base) => {
    const url = `${base}/api/download/${id}?${paramsDe("video", calidad)}`
    try {
      await ejecutar(
        BINARIO_FFMPEG,
        [
          "-hide_banner", "-loglevel", "error", "-nostats", "-y",
          "-user_agent", UA,
          "-referer", "https://y2mate.com/",
          "-i", url,
          "-c:v", "libx264", "-preset", "fast", "-crf", "22", "-pix_fmt", "yuv420p", "-threads", "0",
          "-c:a", "aac", "-b:a", "192k",
          "-movflags", "+faststart",
          destino
        ],
        { timeout: TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024, windowsHide: true }
      )
    } catch (e) {
      borrar(destino)
      throw new Error(`ffmpeg fallo: ${String(e?.stderr || e?.message || e).slice(-500)}`)
    }
    const tamano = fs.existsSync(destino) ? fs.statSync(destino).size : 0
    if (tamano < 10 * 1024) {
      borrar(destino)
      throw new Error(`ffmpeg devolvio un archivo vacio (${tamano} bytes)`)
    }
    return tamano
  })
}

async function buscar(consulta, limite = 10) {
  const texto = String(consulta || "").trim()
  if (!texto) return []
  return await conBases(async (base) => {
    const respuesta = await fetch(`${base}/api/search?q=${encodeURIComponent(texto)}`, {
      headers: headers({ Accept: "application/json" }),
      redirect: "follow",
      signal: AbortSignal.timeout(15000)
    })
    if (!respuesta.ok) throw new Error(`xcasper search respondio HTTP ${respuesta.status}`)
    const data = await respuesta.json()
    const lista = Array.isArray(data?.results) ? data.results : []
    const limpia = lista.filter((r) => videoIdDe(r?.id)).slice(0, limite)
    if (!limpia.length) throw new Error("xcasper search no devolvio resultados")
    return limpia
  })
}

function numeroDe(texto) {
  const digitos = String(texto || "").replace(/[^0-9]/g, "")
  return digitos ? Number(digitos) : 0
}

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

function calidadesDeVideo(alturaMaxima = 0) {
  const max = Number(alturaMaxima) || 0
  const lista = max > 0 ? CALIDADES_VIDEO.filter((c) => Number(c) <= max) : CALIDADES_VIDEO
  return lista.length ? lista : [String(max || CALIDADES_VIDEO[CALIDADES_VIDEO.length - 1])]
}

export async function xcasperDescargar(videoId, tipo = "audio", opciones = {}) {
  const id = videoIdDe(videoId)
  if (!id) throw new Error("necesito el ID del video de YouTube")
  const calidades = tipo === "audio" ? CALIDADES_AUDIO : calidadesDeVideo(opciones?.alturaMaxima)
  fs.mkdirSync(TMP_DIR, { recursive: true })

  const datos = null
  let ultimoError = null
  for (const calidad of calidades) {
    const ext = tipo === "audio" ? ".mp3" : ".mp4"
    const archivo = path.join(TMP_DIR, `juvia_xcasper_${Date.now().toString(36)}_${calidad}${ext}`)

    if (tipo === "video") {
      try {
        const bytes = await convertirVideo(id, calidad, archivo)
        return { archivo, tipo, bytes, titulo: datos?.titulo || "" }
      } catch (e) {
        ultimoError = e
        borrar(archivo)
        console.log(`[XCASPER] video directo ${calidad} fallo: ${String(e?.message || e).slice(0, 140)}`)
      }
    }
    try {
      const bytes = await bajar(id, tipo, calidad, archivo)
      return { archivo, tipo, bytes, titulo: datos?.titulo || "" }
    } catch (e) {
      ultimoError = e
      borrar(archivo)
      console.log(`[XCASPER] ${tipo} ${calidad} fallo: ${String(e?.message || e).slice(0, 140)}`)
    }
  }

  if (tipo === "audio") {
    try {
      const { samplecutAudio } = await import("./samplecut.js")
      const respaldo = await samplecutAudio(`https://www.youtube.com/watch?v=${id}`)
      return { ...respaldo, titulo: datos?.titulo || respaldo.titulo || "" }
    } catch (e) {
      ultimoError = e
      console.log(`[XCASPER] respaldo samplecut fallo: ${String(e?.message || e).slice(0, 140)}`)
    }
  }
  throw ultimoError || new Error("xcasper no pudo bajar el archivo")
}
