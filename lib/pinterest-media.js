// Busca y baja media de Pinterest (imagenes y videos) sin dependencias nuevas.
//
// Como funciona: Pinterest manda los resultados dentro de la pagina, en el JSON
// embebido <script id="__PWS_INITIAL_PROPS__">. De ahi salen las imagenes
// (i.pinimg.com) y los videos (v1.pinimg.com/videos/...mp4). Si el JSON no se
// puede leer, se buscan los enlaces con una expresion regular en el HTML.
//
// Los enlaces .m3u8 (HLS) se descartan: WhatsApp no los reproduce y necesitan
// ffmpeg para bajarlos por partes.

import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const TMP_DIR = path.join(root, "yt-tmp")
const UA =
  "Mozilla/5.0 (Linux; Android 10; SM-G975F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36"
const MARCA = '<script id="__PWS_INITIAL_PROPS__" type="application/json">'

// Archivo temporal propio (el proyecto guarda las descargas en yt-tmp).
function tempFile(ext) {
  fs.mkdirSync(TMP_DIR, { recursive: true })
  return path.join(
    TMP_DIR,
    `juvia_pin_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}.${ext}`
  )
}

async function traerHtml(url, timeoutMs = 20000) {
  const respuesta = await fetch(url, {
    headers: { "User-Agent": UA, "Accept-Language": "es-ES,es;q=0.9,en;q=0.8" },
    signal: AbortSignal.timeout(timeoutMs)
  })
  if (!respuesta.ok) throw new Error(`Pinterest respondio HTTP ${respuesta.status}`)
  return await respuesta.text()
}

// Devuelve el JSON embebido (o null) y el HTML completo.
function leerJson(html) {
  const inicio = html.indexOf(MARCA)
  if (inicio < 0) return null
  const desde = inicio + MARCA.length
  const fin = html.indexOf("</script>", desde)
  if (fin < 0) return null
  try {
    return JSON.parse(html.slice(desde, fin))
  } catch {
    return null
  }
}

const esMp4 = (url) => /^https:\/\/v1\.pinimg\.com\/videos\/.+\.mp4(\?|$)/i.test(url)
const esImagen = (url) => /^https:\/\/i\.pinimg\.com\//i.test(url)

// Elige el mejor mp4 del video_list (deja afuera los .m3u8).
function mp4DeVideo(video) {
  const lista = video?.video_list || {}
  const orden = ["V_720P", "V_480P", "V_540P", "V_360P"]
  for (const clave of orden) {
    const url = String(lista?.[clave]?.url || "")
    if (esMp4(url)) return url
  }
  for (const dato of Object.values(lista)) {
    const url = String(dato?.url || "")
    if (esMp4(url)) return url
  }
  return ""
}

function imagenDePin(pin) {
  const imagenes = pin?.images || {}
  for (const tamano of ["736x", "564x", "474x", "orig"]) {
    const url = String(imagenes?.[tamano]?.url || "")
    if (esImagen(url)) return url
  }
  for (const dato of Object.values(imagenes)) {
    const url = String(dato?.url || "")
    if (esImagen(url)) return url
  }
  return ""
}

const tituloDePin = (pin) =>
  String(pin?.description || pin?.gridTitle || pin?.title || pin?.altText || "").slice(0, 200)

// Junta imagenes y videos de los pins encontrados en una pagina de Pinterest.
function itemsDeJson(datos) {
  const pins = datos?.initialReduxState?.pins || {}
  const items = []
  for (const [id, pin] of Object.entries(pins)) {
    if (!pin || typeof pin !== "object") continue
    const titulo = tituloDePin(pin)
    const video = mp4DeVideo(pin.videos)
    if (video) {
      items.push({ tipo: "video", url: video, titulo, id: String(pin.id || id) })
      continue
    }
    const imagen = imagenDePin(pin)
    if (imagen) items.push({ tipo: "imagen", url: imagen, titulo, id: String(pin.id || id) })
  }
  return items
}

// Plan B: si el JSON no se puede leer, se sacan los enlaces del texto.
function itemsDeTexto(html) {
  const items = []
  const vistos = new Set()
  for (const encontrado of html.match(/https:\/\/v1\.pinimg\.com\/videos\/[^"'\\\s]+\.mp4[^"'\\\s]*/g) || []) {
    const url = encontrado.split("\\")[0]
    if (!esMp4(url) || vistos.has(url)) continue
    vistos.add(url)
    items.push({ tipo: "video", url, titulo: "", id: url.split("/").pop() })
  }
  for (const encontrado of html.match(/https:\/\/i\.pinimg\.com\/(?:originals|736x|564x|474x)\/[0-9a-f/]+\.(?:jpg|jpeg|png|webp)/g) || []) {
    const url = encontrado
    if (vistos.has(url)) continue
    vistos.add(url)
    items.push({ tipo: "imagen", url, titulo: "", id: url.split("/").pop() })
    if (items.length >= 40) break
  }
  return items
}

// Deja un item por pin, sin repetir y con los videos primero.
function ordenar(items, limite) {
  const vistos = new Set()
  const salida = []
  for (const item of items) {
    if (!item?.url) continue
    const clave = item.tipo === "video" ? item.id || item.url : String(item.id || item.url).split(".")[0]
    if (vistos.has(clave)) continue
    vistos.add(clave)
    salida.push(item)
  }
  const videos = salida.filter((i) => i.tipo === "video")
  const imagenes = salida.filter((i) => i.tipo === "imagen")
  return [...videos, ...imagenes].slice(0, limite)
}

export function esLinkPinterest(texto) {
  return /pinterest\.[a-z.]+\/(?:pin\/)?\d+|pin\.it\//i.test(String(texto || ""))
}

// Busca en Pinterest y devuelve hasta `limite` items (videos primero).
export async function buscarPinterest(consulta, limite = 5) {
  const url = `https://www.pinterest.com/search/pins/?q=${encodeURIComponent(consulta)}`
  const html = await traerHtml(url)
  const datos = leerJson(html)
  let items = datos ? itemsDeJson(datos) : []
  if (!items.length) items = itemsDeTexto(html)
  return ordenar(items, limite)
}

// Busca solo en la pestaña de videos de Pinterest. Ese JSON trae los pines con
// su video_list, asi que salen casi todos con mp4 (mejor que la busqueda normal).
export async function buscarVideosPinterest(consulta, limite = 8) {
  const url = `https://www.pinterest.com/search/videos/?q=${encodeURIComponent(consulta)}`
  const html = await traerHtml(url)
  const datos = leerJson(html)
  let items = datos ? itemsDeJson(datos) : []
  if (!items.length) items = itemsDeTexto(html)
  return ordenar(
    items.filter((item) => item.tipo === "video"),
    limite
  )
}

// Saca un pin puntual a partir de su link.
export async function mediaDeLinkPinterest(link, limite = 5) {
  const texto = String(link || "").trim()
  let url = texto
  if (/pin\.it\//i.test(texto)) url = texto // el acortador redirige solo
  else if (!/^https?:\/\//i.test(texto)) url = `https://www.pinterest.com/pin/${texto.replace(/\D/g, "")}/`
  const html = await traerHtml(url)
  const datos = leerJson(html)
  let items = datos ? itemsDeJson(datos) : []
  if (!items.length) items = itemsDeTexto(html)
  return ordenar(items, limite)
}

// Baja un item a un archivo temporal y devuelve { kind, file }.
export async function bajarItemPinterest(item, timeoutMs = 60000) {
  const respuesta = await fetch(item.url, {
    headers: { "User-Agent": UA, Referer: "https://www.pinterest.com/", Accept: "*/*" },
    signal: AbortSignal.timeout(timeoutMs)
  })
  if (!respuesta.ok) throw new Error(`la descarga respondio HTTP ${respuesta.status}`)
  const tipo = respuesta.headers.get("content-type") || ""
  const buf = Buffer.from(await respuesta.arrayBuffer())
  if (item.tipo === "video") {
    if (buf.length < 100 * 1024) throw new Error(`el video vino vacio (${buf.length} bytes)`)
    const archivo = tempFile("mp4")
    fs.writeFileSync(archivo, buf)
    return { kind: "video", file: archivo }
  }
  if (!tipo.startsWith("image/") || buf.length < 5120) throw new Error(`la imagen vino vacia (${tipo})`)
  const ext = tipo.includes("webp") ? "webp" : tipo.includes("png") ? "png" : "jpg"
  const archivo = tempFile(ext)
  fs.writeFileSync(archivo, buf)
  return { kind: "image", file: archivo }
}

export { TMP_DIR }
