// Proveedor flvto.world por scraping con navegador.
//
// La pagina de flvto es solo un marco: el convertidor real vive en
// embed.dlsrv.online/v1/full?videoId=... y exige un captcha de Cloudflare
// Turnstile, que solo se resuelve con un navegador de verdad. Por eso este
// modulo abre Chrome, espera la lista de calidades, toca "Download" y se queda
// con el enlace firmado que devuelve la API. Ese enlace (tunnel) se puede bajar
// desde el servidor y no necesita cookies.
//
// Si el servidor no tiene Chrome/puppeteer, tira un error claro y los comandos
// de descarga caen al plan de siempre (yt-dlp).

import fs from "fs"
import path from "path"
import { Readable } from "stream"
import { pipeline } from "stream/promises"
import { fileURLToPath } from "url"
import { abrirNavegador } from "./navegador.js"

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const TMP_DIR = path.join(root, "yt-tmp")
const BASE = "https://embed.dlsrv.online"
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
const TIMEOUT_FORMATOS = 90 * 1000
const TIMEOUT_DESCARGA = 30 * 60 * 1000
const TAMANO_MINIMO = 10 * 1024
// Publicidad del sitio: si se deja pasar, un clic abre avisos y puede sacar la
// pagina del convertidor.
const ANUNCIOS = /hai8g|vidsnapper|googlesyndication|doubleclick|adservice|popads|propeller|onclickads|adnxs|taboola|outbrain|googleadservices|adform|criteo/i

function log(mensaje) {
  console.log(`[FLVTO] ${mensaje}`)
}

// Cloudflare desconfia si el User-Agent no coincide con la version real del
// navegador: se arma con la version que informa Chrome.
function agenteDe(version) {
  const limpio = String(version || "").replace("Headless", "").trim()
  if (!limpio) return UA
  return UA.replace(/Chrome\/[\d.]+/, `Chrome/${limpio}`)
}

function removeFile(archivo) {
  try {
    if (archivo && fs.existsSync(archivo)) fs.unlinkSync(archivo)
  } catch {}
}

// Lista de calidades a probar, de mejor a peor. En video se baja la calidad
// cuando el video es largo: WhatsApp no acepta documentos de mas de 2 GB.
function calidadesDe(tipo, duracionSeg) {
  if (tipo !== "video") return ["320kbps", "128kbps"]
  const minutos = Math.max(0, Number(duracionSeg) || 0) / 60
  if (minutos > 60) return ["480p", "360p", "240p"]
  if (minutos > 20) return ["720p", "480p", "360p"]
  return ["1080p", "720p", "480p", "360p"]
}

function nombreDeCabecera(cabecera) {
  const texto = String(cabecera || "")
  const conComillas = texto.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i)
  if (!conComillas) return ""
  try {
    return decodeURIComponent(conComillas[1].trim())
  } catch {
    return conComillas[1].trim()
  }
}

function extensionDe(tipo, tipoContenido, nombre) {
  const porNombre = path.extname(String(nombre || "")).toLowerCase()
  if (/^\.(mp3|mp4|m4a|webm)$/.test(porNombre)) return porNombre
  const ct = String(tipoContenido || "").toLowerCase()
  if (/mpeg|mp3/.test(ct)) return ".mp3"
  if (/m4a|mp4|video/.test(ct)) return ".mp4"
  if (/webm/.test(ct)) return ".webm"
  return tipo === "video" ? ".mp4" : ".mp3"
}

async function esperarBotonera(page) {
  await page.waitForFunction(
    () => [...document.querySelectorAll("button")].some((b) => /download/i.test(b.innerText || "")),
    { timeout: TIMEOUT_FORMATOS }
  )
}

// La pagina arranca en la pestaña de audio: hay que tocar "Video" para que
// aparezcan las calidades de video.
async function cambiarAPestana(page, tipo) {
  if (tipo !== "video") return
  await page
    .evaluate(() => {
      const boton = [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Video")
      if (boton) boton.click()
    })
    .catch(() => {})
}

async function esperarCalidades(page, etiquetas) {
  await page.waitForFunction(
    (lista) =>
      [...document.querySelectorAll("tr")].some((fila) =>
        lista.some((etiqueta) => String(fila.innerText || "").includes(etiqueta))
      ),
    { timeout: TIMEOUT_FORMATOS },
    etiquetas
  )
}

// Toca el boton Download de la mejor calidad disponible y devuelve lo que
// responde la API (status tunnel + url, o un job de la v3).
async function pedirEnlace(page, etiquetas) {
  let resolverRespuesta = null
  const respuesta = new Promise((resolver) => {
    resolverRespuesta = resolver
  })
  const alRecibir = async (res) => {
    const url = res.url()
    if (!/\/api\/(download\/mp[34]|v3\/download)/.test(url)) return
    let datos = null
    try {
      datos = await res.json()
    } catch {}
    if (resolverRespuesta) {
      const terminar = resolverRespuesta
      resolverRespuesta = null
      terminar({ status: res.status(), datos })
    }
  }
  page.on("response", alRecibir)

  const tocada = await page.evaluate((lista) => {
    const filas = [...document.querySelectorAll("tr")]
    for (const etiqueta of lista) {
      const fila = filas.find((f) => String(f.innerText || "").includes(etiqueta))
      if (!fila) continue
      const boton = [...fila.querySelectorAll("button")].find(
        (b) => !/install/i.test(b.innerText || "") && /download/i.test(b.innerText || "")
      )
      if (!boton) continue
      boton.click()
      return etiqueta
    }
    return ""
  }, etiquetas)

  if (!tocada) {
    page.off("response", alRecibir)
    throw new Error("no encontre el boton de descarga en flvto")
  }

  const resultado = await Promise.race([
    respuesta,
    new Promise((resolver) => setTimeout(() => resolver(null), 90 * 1000))
  ])
  page.off("response", alRecibir)
  if (!resultado) throw new Error("flvto no contesto a la descarga")
  return { calidad: tocada, ...resultado }
}

// La v3 entrega un job: hay que preguntar el progreso hasta que termina.
async function esperarJob(page, job) {
  if (!job) return ""
  const fin = Date.now() + 5 * 60 * 1000
  while (Date.now() < fin) {
    await new Promise((r) => setTimeout(r, 2000))
    const datos = await page
      .evaluate(async (id) => {
        try {
          const res = await fetch(`/api/v3/progress?job=${encodeURIComponent(id)}`, { cache: "no-store" })
          return await res.json()
        } catch {
          return null
        }
      }, job)
      .catch(() => null)
    if (datos?.done) return String(datos.url || "")
  }
  return ""
}

// Baja el enlace firmado a un archivo en yt-tmp.
async function bajarEnlace(url, { tipo, nombre }) {
  const respuesta = await fetch(url, {
    redirect: "follow",
    headers: { "User-Agent": UA, Accept: "*/*" },
    signal: AbortSignal.timeout(TIMEOUT_DESCARGA)
  })
  if (!respuesta.ok || !respuesta.body) {
    throw new Error(`flvto respondio HTTP ${respuesta.status} al bajar el archivo`)
  }
  const rotulo = nombreDeCabecera(respuesta.headers.get("content-disposition")) || nombre
  fs.mkdirSync(TMP_DIR, { recursive: true })
  const ext = extensionDe(tipo, respuesta.headers.get("content-type"), rotulo)
  const archivo = path.join(TMP_DIR, `juvia_flvto_${Date.now().toString(36)}${ext}`)
  try {
    await pipeline(Readable.fromWeb(respuesta.body), fs.createWriteStream(archivo))
  } catch (e) {
    removeFile(archivo)
    throw e
  }
  const tamano = fs.existsSync(archivo) ? fs.statSync(archivo).size : 0
  if (tamano < TAMANO_MINIMO) {
    removeFile(archivo)
    throw new Error("el archivo bajado es demasiado chico para ser valido")
  }
  const titulo = String(rotulo || "").replace(/\.[a-z0-9]{2,4}$/i, "").trim()
  return { archivo, tamano, titulo }
}

// Un solo navegador por vez: dos Chrome a la vez se comen la memoria del server.
let enCurso = false

// Descarga audio o video de YouTube usando flvto.
// opciones: { videoId, tipo: "audio"|"video", duracion }
// Devuelve { archivo, tamano, titulo }.
export async function descargarConFlvto(opciones = {}) {
  const videoId = String(opciones.videoId || "").trim()
  if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) {
    throw new Error("flvto necesita el ID del video de YouTube")
  }
  if (enCurso) throw new Error("el navegador de flvto ya esta ocupado con otra descarga")
  enCurso = true
  const tipo = opciones.tipo === "video" ? "video" : "audio"
  const etiquetas = calidadesDe(tipo, opciones.duracion)
  let navegador = null
  try {
    navegador = await abrirNavegador()
    const page = await navegador.newPage()
    const este = page
    // Cualquier pestaña que abra la publicidad se cierra sola.
    navegador.on("targetcreated", async (target) => {
      try {
        if (target.type() !== "page") return
        const otra = await target.page()
        if (otra && otra !== este) await otra.close()
      } catch {}
    })
    await page.setUserAgent(agenteDe(await navegador.version().catch(() => "")))
    await page.setViewport({ width: 1280, height: 900 })
    await page.evaluateOnNewDocument(() => {
      try {
        Object.defineProperty(navigator, "webdriver", { get: () => undefined })
        Object.defineProperty(navigator, "languages", { get: () => ["es-ES", "es"] })
      } catch {}
    })
    await page.setRequestInterception(true)
    page.on("request", (req) => {
      try {
        if (ANUNCIOS.test(req.url())) return req.abort()
      } catch {}
      req.continue().catch(() => {})
    })

    log(`abriendo ${tipo} ${videoId}`)
    await page.goto(`${BASE}/v1/full?videoId=${encodeURIComponent(videoId)}`, {
      waitUntil: "domcontentloaded",
      timeout: TIMEOUT_FORMATOS
    })
    await esperarBotonera(page)
    await cambiarAPestana(page, tipo)
    await esperarCalidades(page, etiquetas)

    const respuesta = await pedirEnlace(page, etiquetas)
    let enlace = String(respuesta?.datos?.url || "").trim()
    if (!enlace && respuesta?.datos?.job) enlace = await esperarJob(page, respuesta.datos.job)
    if (!enlace) {
      const detalle = respuesta?.datos?.error || respuesta?.datos?.message || respuesta?.status || "sin respuesta"
      throw new Error(`flvto no devolvio el enlace (${String(detalle).slice(0, 120)})`)
    }
    log(`enlace listo (${respuesta.calidad})`)
    return await bajarEnlace(enlace, { tipo, nombre: respuesta?.datos?.filename })
  } finally {
    if (navegador) {
      try {
        await navegador.close()
      } catch {}
    }
    enCurso = false
  }
}
