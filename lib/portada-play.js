import fs from "fs"
import path from "path"
import crypto from "crypto"
import { fileURLToPath } from "url"
import { loadSharp } from "./media-tools.js"

const PLANTILLA = path.join(process.cwd(), "media", "portada-plantilla.png")
let plantillaBuffer = null
function plantillaEnMemoria() {
  if (!plantillaBuffer) plantillaBuffer = fs.readFileSync(PLANTILLA)
  return plantillaBuffer
}
let plantilla1024Buffer = null
async function plantilla1024EnMemoria(sharp) {
  if (!plantilla1024Buffer) {
    plantilla1024Buffer = await sharp(plantillaEnMemoria()).resize(JPEG_LADO, JPEG_LADO).toBuffer()
  }
  return plantilla1024Buffer
}
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const CACHE_DIR = path.join(ROOT, "yt-cache", "portadas")
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000
const CACHE_MAX_BYTES = 80 * 1024 * 1024
const JPEG_CALIDAD = 82
const JPEG_LADO = 1024

function clavePortada(meta) {
  const id = String(meta?.videoId || "").trim()
  if (id) return id.replace(/[^A-Za-z0-9_-]/g, "")
  const base = String(meta?.miniatura || meta?.thumbnail || meta?.titulo || "sin-dato")
  return "h_" + crypto.createHash("md5").update(base).digest("hex").slice(0, 16)
}

function rutaPortada(meta) {
  const id = clavePortada(meta)
  return id ? path.join(CACHE_DIR, `${id}.jpg`) : null
}

function limpiarPortadasViejas() {
  try {
    if (!fs.existsSync(CACHE_DIR)) return
    const corte = Date.now() - CACHE_TTL_MS
    const archivos = []
    for (const n of fs.readdirSync(CACHE_DIR)) {
      const full = path.join(CACHE_DIR, n)
      try {
        const st = fs.statSync(full)
        if (st.mtimeMs < corte) fs.unlinkSync(full)
        else archivos.push({ full, mtime: st.mtimeMs, size: st.size })
      } catch {}
    }
    let total = archivos.reduce((s, f) => s + (f.size || 0), 0)
    if (total <= CACHE_MAX_BYTES) return
    archivos.sort((a, b) => a.mtime - b.mtime)
    for (const f of archivos) {
      if (total <= CACHE_MAX_BYTES) break
      try { fs.unlinkSync(f.full); total -= f.size || 0 } catch {}
    }
  } catch {}
}

function leerPortadaCache(meta) {
  const ruta = rutaPortada(meta)
  if (!ruta) return null
  try {
    if (!fs.existsSync(ruta)) return null
    if (Date.now() - fs.statSync(ruta).mtimeMs > CACHE_TTL_MS) { try { fs.unlinkSync(ruta) } catch {}; return null }
    return fs.readFileSync(ruta)
  } catch {
    return null
  }
}

function guardarPortadaCache(meta, buf) {
  const ruta = rutaPortada(meta)
  if (!ruta) return
  try {
    fs.mkdirSync(CACHE_DIR, { recursive: true })
    fs.writeFileSync(ruta, buf)
    limpiarPortadasViejas()
  } catch {}
}

// Hueco de la portada en la plantilla 1600x1600 (coordenadas del usuario).
const HUECO = { left: 418, top: 364, width: 764, height: 651 }
const ESCALA = JPEG_LADO / 1600

async function descargarBuffer(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(8000) })
  if (!r.ok) throw new Error(`HTTP ${r.status}`)
  return Buffer.from(await r.arrayBuffer())
}

// Recorta bordes negros (letterboxing) de un buffer de imagen.
async function recortarBordesNegros(sharp, buffer) {
  const { data, info } = await sharp(buffer).raw().toBuffer({ resolveWithObject: true })
  const w = info.width, h = info.height, c = info.channels
  const esNegro = (x, y) => {
    const i = (y * w + x) * c
    return data[i] < 25 && data[i + 1] < 25 && data[i + 2] < 25
  }
  // Top
  let top = 0
  outerTop: for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) if (!esNegro(x, y)) { top = y; break outerTop }
  }
  // Bottom
  let bottom = h
  outerBottom: for (let y = h - 1; y >= 0; y--) {
    for (let x = 0; x < w; x++) if (!esNegro(x, y)) { bottom = y + 1; break outerBottom }
  }
  // Left
  let left = 0
  outerLeft: for (let x = 0; x < w; x++) {
    for (let y = top; y < bottom; y++) if (!esNegro(x, y)) { left = x; break outerLeft }
  }
  // Right
  let right = w
  outerRight: for (let x = w - 1; x >= 0; x--) {
    for (let y = top; y < bottom; y++) if (!esNegro(x, y)) { right = x + 1; break outerRight }
  }
  if (right - left < 10 || bottom - top < 10) return buffer
  return await sharp(buffer).extract({ left, top, width: right - left, height: bottom - top }).toBuffer()
}

// Compone la portada final: miniatura de YouTube (sin bordes negros) debajo +
// plantilla con hueco transparente encima. Devuelve un Buffer PNG.
export async function componerPortada(meta, tipo) {
  const cacheada = leerPortadaCache(meta)
  if (cacheada) return cacheada
  const sharp = await loadSharp()
  if (!sharp) throw new Error("sharp no disponible")
  if (!fs.existsSync(PLANTILLA)) throw new Error("plantilla no encontrada")
  const plantilla = plantillaEnMemoria()

  // Miniatura: probar la mejor disponible sin traer archivos gigantes.
  let urlMini = meta?.miniatura || meta?.thumbnail || ""
  const candidatosMini = []
  if (meta?.videoId) {
    candidatosMini.push(
      `https://i.ytimg.com/vi/${meta.videoId}/maxresdefault.jpg`,
      `https://i.ytimg.com/vi/${meta.videoId}/sddefault.jpg`,
      `https://i.ytimg.com/vi/${meta.videoId}/hq720.jpg`,
      `https://i.ytimg.com/vi/${meta.videoId}/hqdefault.jpg`
    )
  }
  if (urlMini) candidatosMini.push(urlMini)
  if (!candidatosMini.length) throw new Error("sin miniatura")

  let bufMini = null
  for (const u of candidatosMini) {
    try {
      bufMini = await descargarBuffer(u)
      break
    } catch {}
  }
  if (!bufMini) throw new Error("sin miniatura")
  // Recortar bordes negros si los hay
  const bufRecortado = await recortarBordesNegros(sharp, bufMini)
  // Una sola pasada a 1024: se escalan el hueco y la plantilla.
  const hueco = {
    left: Math.round(HUECO.left * ESCALA),
    top: Math.round(HUECO.top * ESCALA),
    width: Math.round(HUECO.width * ESCALA),
    height: Math.round(HUECO.height * ESCALA)
  }
  const portada = await sharp(bufRecortado)
    .resize(hueco.width, hueco.height, { fit: "cover", position: "center" })
    .toBuffer()
  const plantilla1024 = await plantilla1024EnMemoria(sharp)
  const imagenFinal = await sharp({
    create: { width: JPEG_LADO, height: JPEG_LADO, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } }
  })
    .composite([
      { input: portada, left: hueco.left, top: hueco.top },
      { input: plantilla1024, left: 0, top: 0 }
    ])
    .jpeg({ quality: JPEG_CALIDAD })
    .toBuffer()

  guardarPortadaCache(meta, imagenFinal)
  return imagenFinal
}

export async function enviarPortadaCompuesta(sock, from, msg, meta, tipo, leyenda) {
  try {
    const buf = await componerPortada(meta, tipo)
    console.log(`[PORTADA] compuesta OK: ${buf.length} bytes, enviando a ${from}...`)
    // Intentar enviar como buffer primero; si falla, guardar en archivo temporal y enviar como url.
    try {
      const r = await sock.sendMessage(from, { image: buf, caption: leyenda || "", mimetype: "image/jpeg" }, { quoted: msg })
      console.log(`[PORTADA] enviada OK (buffer): ${r?.key?.id || "sin id"}`)
      return r
    } catch (e1) {
      console.log(`[PORTADA] buffer fallo: ${String(e1?.message || e1).slice(0, 200)}, intentando como archivo...`)
      const fs = await import("fs")
      const path = await import("path")
      const os = await import("os")
      const tmpPath = path.join(os.tmpdir(), `portada_${Date.now()}.jpg`)
      fs.writeFileSync(tmpPath, buf)
      try {
        const r = await sock.sendMessage(from, { image: { url: tmpPath }, caption: leyenda || "", mimetype: "image/jpeg" }, { quoted: msg })
        console.log(`[PORTADA] enviada OK (archivo): ${r?.key?.id || "sin id"}`)
        try { fs.unlinkSync(tmpPath) } catch {}
        return r
      } catch (e2) {
        console.log(`[PORTADA] archivo fallo: ${String(e2?.message || e2).slice(0, 200)}`)
        try { fs.unlinkSync(tmpPath) } catch {}
        throw e2
      }
    }
  } catch (e) {
    console.log(`[PORTADA] fallo total: ${String(e?.message || e).slice(0, 200)}`)
    return null
  }
}