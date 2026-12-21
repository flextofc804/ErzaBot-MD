// Cliente de la API NEXURY (https://api.nexurywa.xyz).
//
// La key NO va en el codigo: se lee de la variable NEXURY_API_KEY o de la
// primera linea de nexury.txt (en la raiz del bot). Si no hay key, el modulo
// avisa con nexuryListo() = false y los comandos siguen con los otros planes.
//
// Rutas usadas: /api/youtube (audio y video), /api/search/youtube,
// /api/tiktok, /api/ig, /api/facebook, /api/twitter.

import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"
import { Readable } from "stream"
import { pipeline } from "stream/promises"

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const BASE = "https://api.nexurywa.xyz"
const TMP_DIR = path.join(root, "yt-tmp")
const LIMITE_BYTES = 1900 * 1024 * 1024
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

// Key de la API: variable de entorno primero, despues nexury.txt.
export function claveNexury() {
  const env = String(process.env.NEXURY_API_KEY || "").trim()
  if (env) return env
  try {
    const archivo = path.join(root, "nexury.txt")
    if (!fs.existsSync(archivo)) return ""
    const lineas = fs
      .readFileSync(archivo, "utf8")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
    // la key es la primera linea que no sea una URL
    return lineas.find((l) => !/^https?:\/\//i.test(l)) || ""
  } catch {
    return ""
  }
}

// Si la key existe pero la API contesto que falta el plan Premium, no vale la
// pena pedir las descargas otra vez: se salta Nexury por un rato.
let sinPlanHasta = 0
const ESPERA_SIN_PLAN = 30 * 60 * 1000
// Ya no se pausa Nexury cuando YouTube lo bloquea un momento: la API se
// recupera enseguida y la pausa hacia fallar los comandos siguientes.
const AVISO_SIN_PLAN =
  "tu key es del plan Free y las descargas piden Premium (pidelo al creador en la comunidad de Nexury)"

export function nexuryListo() {
  return Boolean(claveNexury()) && Date.now() >= sinPlanHasta
}

function borrar(archivo) {
  try {
    if (archivo && fs.existsSync(archivo)) fs.unlinkSync(archivo)
  } catch {}
}

// Junta todas las URLs http(s) que vengan en la respuesta (en cualquier nivel).
function enlacesDe(valor, salida = [], profundidad = 0) {
  if (profundidad > 8 || valor === null || valor === undefined) return salida
  if (typeof valor === "string") {
    const texto = valor.trim()
    if (/^https?:\/\//i.test(texto)) salida.push(texto)
    return salida
  }
  if (Array.isArray(valor)) {
    for (const item of valor) enlacesDe(item, salida, profundidad + 1)
    return salida
  }
  if (typeof valor === "object") {
    for (const item of Object.values(valor)) enlacesDe(item, salida, profundidad + 1)
  }
  return salida
}

function camposDe(valor, claves, profundidad = 0) {
  if (profundidad > 6 || valor === null || valor === undefined) return ""
  if (typeof valor !== "object") return ""
  for (const clave of claves) {
    const dato = valor[clave]
    if (typeof dato === "string" && dato.trim()) return dato.trim()
    if (typeof dato === "number" && Number.isFinite(dato)) return String(dato)
  }
  for (const item of Object.values(valor)) {
    const dato = camposDe(item, claves, profundidad + 1)
    if (dato) return dato
  }
  return ""
}

function tituloDe(data) {
  return camposDe(data, ["titulo", "title", "nombre", "name", "descripcion", "description"])
}

// "451.464.410 visualizaciones" -> 451464410
function numeroDeVisitas(valor) {
  if (typeof valor === "number" && Number.isFinite(valor)) return valor
  const texto = String(valor ?? "").trim()
  if (!texto) return 0
  const m = texto.match(/^([\d.,]+)\s*([kmb])?/i)
  if (!m) return 0
  const sufijo = (m[2] || "").toLowerCase()
  const base = Number(m[1].replace(/[.,]/g, ""))
  if (!Number.isFinite(base)) return 0
  if (sufijo === "k") return Math.round(base * 1000)
  if (sufijo === "m") return Math.round(base * 1000000)
  if (sufijo === "b") return Math.round(base * 1000000000)
  return base
}

// "1:02:03" o "0:19" o 19 -> segundos
function segundosDeDuracion(valor) {
  if (typeof valor === "number" && Number.isFinite(valor)) return Math.max(0, Math.round(valor))
  const texto = String(valor ?? "").trim()
  if (!texto) return 0
  const partes = texto.split(":").map((p) => Number(p.replace(/[^\d]/g, "")))
  if (partes.some((n) => !Number.isFinite(n))) return 0
  if (partes.length === 1) return partes[0]
  if (partes.length === 2) return partes[0] * 60 + partes[1]
  if (partes.length === 3) return partes[0] * 3600 + partes[1] * 60 + partes[2]
  return 0
}

// Datos internos de la respuesta de /api/youtube (la API envuelve todo en data).
function datosInternos(data) {
  const interno = data?.data
  return interno && typeof interno === "object" && !Array.isArray(interno) ? interno : data || {}
}

// Ficha (titulo, canal, link, visitas, duracion, miniatura) armada solo con
// lo que devuelve Nexury.
export function metaNexuryYoutube(data) {
  const d = datosInternos(data)
  const videoId = String(d.videoId || d.video_id || d.id || "").trim()
  const link = String(d.url || d.link || (videoId ? `https://www.youtube.com/watch?v=${videoId}` : "")).trim()
  return {
    titulo: String(d.title || d.titulo || "").trim(),
    canal: String(d.author || d.canal || d.channel || "").trim(),
    link,
    videoId,
    miniatura: String(d.thumbnail || d.miniatura || d.thumb || "").trim(),
    visitas: numeroDeVisitas(d.views) || "",
    duracion: segundosDeDuracion(d.duration),
    likes: numeroDeVisitas(d.likes) || ""
  }
}

// Completa la ficha con /api/search/youtube (misma API Nexury): ahi vienen el
// titulo real, las visitas, la fecha, la descripcion y si es 4K o en vivo.
// /api/youtube muchas veces devuelve titulo "YouTube" y views null.
export async function nexuryDetalleYoutube(meta) {
  const id = String(meta?.videoId || "").trim()
  if (!id) return meta
  try {
    const data = await nexuryJson("/api/search/youtube", { query: id, limit: "1" }, 8000)
    const lista = Array.isArray(data?.data) ? data.data : []
    const item = lista.find((v) => String(v?.id || "") === id || String(v?.url || "").includes(id)) || lista[0]
    if (!item) return meta
    const titulo = String(item.title || "").trim()
    const canal = String(item.author?.name || "").trim()
    const visitas = numeroDeVisitas(item.views) || meta.visitas || ""
    return {
      ...meta,
      titulo: titulo && titulo !== "YouTube" ? titulo : meta.titulo,
      canal: canal || meta.canal,
      link: meta.link || String(item.url || "").trim(),
      miniatura: meta.miniatura || String(item.thumb || "").trim(),
      visitas,
      duracion: Number(item.duration?.seconds) || meta.duracion,
      likes: numeroDeVisitas(item.likes) || "",
      publicacion: String(item.publishDate || "").trim(),
      descripcion: String(item.description || "").replace(/\s+/g, " ").trim().slice(0, 140),
      calidad: item.is4K ? "4K" : "",
      enVivo: item.isLive ? "Sí" : ""
    }
  } catch (e) {
    console.log(`[NEXURY] no se pudo completar la ficha: ${String(e?.message || e).slice(0, 120)}`)
    return meta
  }
}

// Elige el enlace de media segun lo pedido (audio o video).
// La API entrega el archivo en data.download.url (su propio CDN, /api/cdn/...),
// asi que ese enlace va primero: antes se descartaba por tener el dominio de
// la API y el comando fallaba aunque la key estuviera bien.
function elegirEnlace(data, tipo) {
  const directo = data?.download?.url || data?.download?.link || (typeof data?.download === "string" ? data.download : "")
  if (directo && /^https?:\/\//i.test(String(directo))) return String(directo).trim()
  const todos = [...new Set(enlacesDe(data))]
  const urls = todos.filter(
    (u) =>
      !/paypal\.me|whatsapp\.com|t\.me\//i.test(u) &&
      !/\.(jpg|jpeg|png|webp|gif|vtt|srt)(\?|$)/i.test(u) &&
      !/youtube\.com\/watch|youtu\.be\//i.test(u)
  )
  if (!urls.length) return ""
  // El CDN de la API (/api/cdn/xxxx) no lleva extension en la URL, asi que se
  // elige primero antes de buscar por extension.
  const cdn = urls.find((u) => /\/api\/cdn\//i.test(u) || !/\.(mp3|m4a|mp4|webm|mkv)(\?|$)/i.test(u))
  if (cdn) return cdn
  const esAudio = (u) => /\.(mp3|m4a|opus|ogg|oga|aac)(\?|$)/i.test(u) || /(mp3|audio)/i.test(u)
  const esVideo = (u) => /\.(mp4|mkv|webm|mov|m4v)(\?|$)/i.test(u) || /(mp4|video|hd)/i.test(u)
  if (tipo === "audio") return urls.find(esAudio) || ""
  return urls.find((u) => esVideo(u) && !esAudio(u)) || urls.find(esVideo) || ""
}

function extensionDe(url, tipo) {
  try {
    const ext = path.extname(new URL(url).pathname).toLowerCase()
    if (/^\.(mp3|m4a|opus|ogg|webm|mp4|mkv|mov)$/.test(ext)) return ext
  } catch {}
  return tipo === "audio" ? ".mp3" : ".mp4"
}

async function nexuryJson(ruta, params, timeoutMs = 90000) {
  const clave = claveNexury()
  if (!clave) throw new Error("falta la key de Nexury (nexury.txt o NEXURY_API_KEY)")
  if (Date.now() < sinPlanHasta) throw new Error(`Nexury: ${AVISO_SIN_PLAN}`)
  const busca = new URLSearchParams()
  for (const [k, v] of Object.entries(params || {})) if (v !== undefined && v !== null && v !== "") busca.set(k, String(v))
  busca.set("key", clave)
  const respuesta = await fetch(`${BASE}${ruta}?${busca.toString()}`, {
    headers: { "X-API-Key": clave, Accept: "application/json", "User-Agent": "ErzaBot/1.0" },
    signal: AbortSignal.timeout(timeoutMs)
  })
  const texto = await respuesta.text()
  let data = null
  try {
    data = JSON.parse(texto)
  } catch {}
  if (!data) throw new Error(`Nexury respondio algo que no es JSON (HTTP ${respuesta.status})`)
  if (data.status === false || data.ok === false) {
    const codigo = String(data.code || "")
    if (codigo === "PLAN_REQUERIDO" || respuesta.status === 403) {
      sinPlanHasta = Date.now() + ESPERA_SIN_PLAN
      throw new Error(`Nexury: ${AVISO_SIN_PLAN}`)
    }
    const motivo = data.message || data.error?.message || (typeof data.error === "string" ? data.error : "") || codigo || `HTTP ${respuesta.status}`
    throw new Error(`Nexury: ${String(motivo).slice(0, 160)}`)
  }
  return data
}

// Baja el archivo del CDN de la API a disco (por partes, sin cargarlo en RAM).
async function bajarEnlace(url, destino) {
  const clave = claveNexury()
  const respuesta = await fetch(url, {
    // El CDN de la API pide la misma key.
    headers: { "User-Agent": UA, Accept: "*/*", "Accept-Language": "es-ES,es;q=0.9", Referer: `${BASE}/`, ...(clave ? { "X-API-Key": clave } : {}) },
    signal: AbortSignal.timeout(20 * 60 * 1000)
  })
  if (!respuesta.ok || !respuesta.body) throw new Error(`Nexury: la descarga respondio HTTP ${respuesta.status}`)
  await pipeline(Readable.fromWeb(respuesta.body), fs.createWriteStream(destino))
  const tamano = fs.existsSync(destino) ? fs.statSync(destino).size : 0
  if (tamano < 10 * 1024) {
    borrar(destino)
    throw new Error(`Nexury: el archivo vino vacio (${tamano} bytes)`)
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
    throw new Error("Nexury: el enlace devolvio una pagina web en lugar del archivo")
  }
  return tamano
}

async function bajarDe(data, tipo, etiqueta) {
  const info = datosInternos(data)
  const url = elegirEnlace(info, tipo)
  if (!url) throw new Error(`Nexury no devolvio el enlace del ${tipo === "audio" ? "audio" : "video"}`)
  fs.mkdirSync(TMP_DIR, { recursive: true })
  const archivo = path.join(TMP_DIR, `erza_nexury_${etiqueta}_${Date.now().toString(36)}${extensionDe(url, tipo)}`)
  try {
    const bytes = await bajarEnlace(url, archivo)
    return { archivo, tipo, bytes, titulo: tituloDe(info) }
  } catch (e) {
    borrar(archivo)
    throw e
  }
}

function paramsYoutube(consulta, tipo, calidad) {
  const params = { query: String(consulta || "").trim() }
  if (tipo === "audio") {
    params.type = "audio"
    params.format = "mp3"
  } else {
    params.type = "video"
    params.format = "mp4"
    params.quality = calidad || "1080p"
  }
  return params
}

// Pide los datos a Nexury. La ruta principal /api/youtube responde rapido
// (1-2 s) y casi siempre sirve. Se hacen dos pedidos a la vez: si uno cae por
// un bloqueo pasajero de YouTube, el otro suele responder bien y el comando
// no espera de mas. Si ambos fallan, se prueba una vez la V2.
async function pedirYoutube(consulta, tipo, calidad) {
  if (!claveNexury()) throw new Error("falta la key de Nexury (nexury.txt o NEXURY_API_KEY)")
  if (Date.now() < sinPlanHasta) throw new Error(`Nexury: ${AVISO_SIN_PLAN}`)
  const params = paramsYoutube(consulta, tipo, calidad)
  const pedir = (ruta, timeout) => nexuryJson(ruta, params, timeout)
  const resultados = await Promise.allSettled([
    pedir("/api/youtube", 30000),
    new Promise((r) => setTimeout(r, 400)).then(() => pedir("/api/youtube", 30000))
  ])
  let primerError = null
  for (const r of resultados) {
    if (r.status === "fulfilled") return r.value
    primerError = primerError || r.reason
    console.log(`[NEXURY] /api/youtube fallo: ${String(r.reason?.message || r.reason).slice(0, 140)}`)
  }
  if (nexuryListo()) {
    try {
      return await pedir("/api/youtube/v2", 20000)
    } catch (e) {
      primerError = primerError || e
      console.log(`[NEXURY] /api/youtube/v2 fallo: ${String(e?.message || e).slice(0, 140)}`)
    }
  }
  throw primerError || new Error("Nexury no respondio")
}

// Ficha + respuesta cruda de Nexury, para mostrar la portada antes de bajar.
// opciones.calidad: "1080p" (por defecto) | "720p" | "480p" | "360p".
export async function nexuryYoutubeInfo(consulta, tipo = "audio", opciones = {}) {
  const data = await pedirYoutube(consulta, tipo, opciones?.calidad)
  const meta = await nexuryDetalleYoutube(metaNexuryYoutube(data))
  return { data, meta }
}

// Baja el archivo del CDN de Nexury con la respuesta de nexuryYoutubeInfo.
export async function nexuryYoutubeBajar(data, tipo = "audio") {
  return await bajarDe(data, tipo, "yt")
}

// Consulta el peso del archivo sin descargarlo (Content-Length del CDN).
// Devuelve 0 si el CDN no lo informa.
export async function nexuryPesoEnlace(data) {
  const info = datosInternos(data)
  const url = elegirEnlace(info, "video")
  if (!url) return 0
  const clave = claveNexury()
  try {
    const respuesta = await fetch(url, {
      method: "HEAD",
      headers: { "User-Agent": UA, ...(clave ? { "X-API-Key": clave } : {}) },
      signal: AbortSignal.timeout(25000)
    })
    const largo = Number(respuesta.headers.get("content-length") || 0)
    return Number.isFinite(largo) && largo > 0 ? largo : 0
  } catch {
    return 0
  }
}

// Audio o video de YouTube por la API. Acepta link o texto de busqueda.
export async function nexuryYoutube(consulta, tipo = "audio", opciones = {}) {
  const { data } = await nexuryYoutubeInfo(consulta, tipo, opciones)
  return await nexuryYoutubeBajar(data, tipo)
}

function rutaSocial(url) {
  const texto = String(url || "")
  if (/tiktok\.com/i.test(texto)) return "/api/tiktok"
  if (/instagram\.com/i.test(texto)) return "/api/ig"
  if (/facebook\.com|fb\.watch/i.test(texto)) return "/api/facebook"
  if (/twitter\.com|x\.com/i.test(texto)) return "/api/twitter"
  return ""
}

// Ficha (titulo, creador, duracion, vistas, fecha...) de un video social.
// Si la API no da algun dato, ese campo queda vacio.
export async function nexuryInfoSocial(url) {
  const ruta = rutaSocial(url)
  if (!ruta) return null
  try {
    const data = await nexuryJson(ruta, { url: String(url).trim() }, 12000)
    const d = datosInternos(data)
    return {
      titulo: String(d.title || d.titulo || "").trim(),
      creador: String(d.author || d.creator || d.creador || data?.creator || "").trim(),
      duracion: segundosDeDuracion(d.duration),
      visitas: numeroDeVisitas(d.views) || "",
      likes: numeroDeVisitas(d.likes) || "",
      publicacion: String(d.uploadDate || d.publishDate || d.date || "").trim(),
      descripcion: String(d.description || d.descripcion || "").replace(/\s+/g, " ").trim().slice(0, 180)
    }
  } catch {
    return null
  }
}

// Baja el video de un link de TikTok, Instagram, Facebook o X.
export async function nexuryVideoSocial(url) {
  const ruta = rutaSocial(url)
  if (!ruta) throw new Error("Nexury no tiene endpoint para ese link")
  const data = await nexuryJson(ruta, { url: String(url).trim() })
  const resultado = await bajarDe(data, "video", "social")
  return resultado.archivo
}
