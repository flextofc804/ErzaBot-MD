import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"
import { CARPETA_TMP, asegurarCarpeta } from "./tmp-dir.js"
import { pedirJson, descargarArchivo } from "./zeta-download.js"

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))

function baseUrl() {
  const env = String(process.env.ZETA_CORE_URL || "").trim()
  const valida = /^https?:\/\//i.test(env) && !/zeta-core-api\.vercel\.app/i.test(env)
  return (valida ? env : "https://zeta-core-api-vercel-app.onrender.com").replace(/\/+$/, "")
}

function headers() {
  return { Accept: "application/json", "User-Agent": "ErzaBot-MD" }
}

function esTimeout(e) {
  const t = String(e?.name || e?.message || e || "").toLowerCase()
  return /timeout|aborted|abort/i.test(t)
}

// Acepta el formato plano de ZETA-CORE y el formato de NEXURY
// ({status, data:{...download:{url}}}) para no romper si la API cambia.
function normalizarInfo(data) {
  if (!data || typeof data !== "object") return data
  if (!data.ok && data.status === true) {
    const d = data.data && typeof data.data === "object" ? data.data : {}
    return {
      ...data,
      ok: true,
      titulo: data.titulo || d.title || "",
      canal: data.canal || d.author || "",
      visitas: data.visitas || d.views || 0,
      duracion_segundos: data.duracion_segundos || Number(d.duration?.seconds || d.duration || 0) || 0,
      videoId: data.videoId || d.videoId || d.id || "",
      descarga_directa: data.descarga_directa || d.download?.url || "",
      miniatura: data.miniatura || d.thumbnail || d.thumb || ""
    }
  }
  return data
}

export async function zetaCoreInfo(consulta, tipo = "audio", calidad = "") {
  const ruta = tipo === "audio" ? "/ytmp3" : "/ytmp4"
  const params = new URLSearchParams({ query: String(consulta || "").trim() })
  if (calidad && tipo !== "audio") params.set("quality", String(calidad))
  const url = `${baseUrl()}${ruta}?${params.toString()}`
  const intentar = async (ms = 25000) => {
    const { status, data } = await pedirJson(url, { headers: headers(), timeout: ms })
    if (status < 200 || status >= 300 || !data?.ok) throw new Error((data && (data.message || data.error)) || `ZETA-CORE HTTP ${status}`)
    return normalizarInfo(data)
  }
  // Igual que el cliente de NEXURY: si el primer pedido no contesta en 2,5 s
  // se lanza un segundo en paralelo y gana el que responda primero.
  const primera = intentar(25000)
  let timer = null
  const segunda = new Promise((resolve, reject) => {
    timer = setTimeout(() => intentar(25000).then(resolve, reject), 2500)
  })
  primera.then(
    () => clearTimeout(timer),
    () => clearTimeout(timer)
  )
  try {
    return await Promise.any([primera, segunda])
  } catch (agg) {
    const error = agg?.errors?.[0] || agg
    try {
      return await intentar(25000)
    } catch {
      throw error
    }
  }
}

export async function zetaCoreBajar(data, tipo = "audio", calidad = "") {
  const videoId = data?.videoId || data?.data?.videoId || data?.data?.id || ""
  const params = new URLSearchParams({ query: videoId, kind: tipo === "audio" ? "audio" : "video" })
  if (calidad && tipo !== "audio") params.set("quality", String(calidad))
  let url = `${baseUrl()}/dl?${params.toString()}`
  // Si la API ya devolvio un enlace /dl (formato NEXURY: data.download.url), se
  // usa ese y solo se completa la calidad si falta.
  const directa = String(data?.descarga_directa || data?.data?.download?.url || "").trim()
  if (/\/dl\?/i.test(directa)) {
    try {
      const u = new URL(directa)
      if (calidad && tipo !== "audio") u.searchParams.set("quality", String(calidad))
      url = u.toString()
    } catch {}
  }
  asegurarCarpeta(CARPETA_TMP)
  // 3 intentos para audio y video: si la API contesta con un error pasajero
  // (Vercel cambia la IP de salida en cada pedido y pide reintentar), un
  // pedido nuevo suele salir bien.
  const maxIntentos = 3
  const esPasajero = (texto) =>
    /ningun cliente pudo descargar|reintentar|rota la ip|ip de salida|rate.?limit|demasiad|timeout|temporal|ocupad|sin conexion|econn|socket|fetch failed|http 5\d\d/i.test(
      String(texto || "")
    )
  let ultimo = null
  for (let i = 1; i <= maxIntentos; i++) {
    const archivo = path.join(CARPETA_TMP, `erza_zeta_${Date.now().toString(36)}${tipo === "audio" ? ".mp3" : ".mp4"}`)
    try {
      await descargarArchivo(url, archivo, { headers: headers(), timeout: 180000, minimo: 10 * 1024 })
      // Si la API devolvio JSON o HTML en lugar del archivo, se detecta aca.
      const fd = fs.openSync(archivo, "r")
      const buf = Buffer.alloc(64)
      const leidos = fs.readSync(fd, buf, 0, 64, 0)
      fs.closeSync(fd)
      const head = buf.subarray(0, leidos).toString("latin1").trim()
      if (head.startsWith("{") || head.startsWith("[") || head.startsWith("<")) {
        let detalle = ""
        try {
          const cuerpo = JSON.parse(fs.readFileSync(archivo, "utf8"))
          detalle = cuerpo?.error || cuerpo?.message || ""
        } catch {}
        fs.rmSync(archivo, { force: true })
        // Si el error es pasajero (la API pide reintentar), se reintenta:
        // cada intento es un pedido nuevo. Si es definitivo (video no
        // disponible, calidad invalida), se corta y pasa al respaldo.
        const error = new Error(`ZETA-CORE devolvio un error en lugar del archivo: ${String(detalle).slice(0, 120)}`)
        error.noReintentar = !esPasajero(detalle) && !esPasajero(error.message)
        throw error
      }
      const tamano = fs.existsSync(archivo) ? fs.statSync(archivo).size : 0
      if (tamano < 10 * 1024) { fs.rmSync(archivo, { force: true }); throw new Error("ZETA-CORE archivo vacio") }
      return { archivo, titulo: data?.titulo || "", videoId }
    } catch (e) {
      ultimo = e
      try { fs.rmSync(archivo, { force: true }) } catch {}
      console.log(`[ZETA-CORE] descarga intento ${i}/${maxIntentos} fallo: ${String(e?.message || e).slice(0, 120)}`)
      if (e?.noReintentar) break
      if (i < maxIntentos) await new Promise((r) => setTimeout(r, i <= 2 ? 4000 : 9000))
    }
  }
    throw ultimo || new Error("ZETA-CORE descarga fallo")
}

// Resolver MediaFire con navegador real: MediaFire queda detras de Cloudflare
// y los scrapers HTTP fallan con 403; el navegador resuelve el challenge y
// permite leer el href del boton de descarga.
async function mediafireConNavegador(url) {
  const { abrirNavegador } = await import("./navegador.js")
  const browser = await abrirNavegador()
  try {
    const page = await browser.newPage()
    await page.setUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36")
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 })
    await page.waitForFunction(() => {
      const a = document.querySelector("#downloadButton")
      return !!(a && a.getAttribute("href"))
    }, { timeout: 30000 }).catch(() => {})
    const href = await page.evaluate(() => {
      const a = document.querySelector("#downloadButton")
      if (a && a.getAttribute("href")) return a.getAttribute("href")
      const cand = [...document.querySelectorAll("a")].find((x) => /mediafire\.com/.test(x.href || "") && /download/i.test(x.textContent || ""))
      return cand ? cand.href : ""
    })
    if (!href) throw new Error("no se encontro el boton de descarga en MediaFire")
    return href
  } finally {
    try { await browser.close() } catch {}
  }
}

// MediaFire por ZETA-CORE: la API scrapea la pagina (sin key, sin cookies) y
// devuelve nombre + enlace directo. Se reintenta todo el flujo hasta 3 veces.
export async function zetaCoreMediafire(consulta) {
  const limpio = String(consulta || "").trim()
  if (!limpio) throw new Error("Link de MediaFire invalido")
  const url = `${baseUrl()}/mediafire?url=${encodeURIComponent(limpio)}`
  asegurarCarpeta(CARPETA_TMP)
  let ultimo = null
  for (let ronda = 1; ronda <= 3; ronda++) {
    try {
      let info = null
      let errorInfo = null
      for (let intento = 1; intento <= 3; intento++) {
        try {
          const { status, data } = await pedirJson(url, { headers: headers(), timeout: 25000 })
          if (status < 200 || status >= 300 || !data?.ok) {
            throw new Error(data?.message || data?.error || `ZETA-CORE HTTP ${status}`)
          }
          if (!data.descarga_directa) throw new Error("MediaFire no devolvio enlace de descarga")
          info = data
          break
        } catch (e) {
          errorInfo = e
          if (intento < 3) await new Promise((r) => setTimeout(r, 1000 * intento))
        }
      }
      if (!info) throw errorInfo || new Error("ZETA-CORE MediaFire fallo")
      const nombre = String(info.nombre || "archivo_mediafire").replace(/[\\/:*?"<>|]/g, "_")
      const alta = path.extname(nombre) || ".bin"
      const archivo = path.join(CARPETA_TMP, `erza_mf_${Date.now().toString(36)}${alta}`)
      const candidatos = [
        { url: info.descarga_directa, headers: { ...headers(), Referer: info.link || limpio, "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36" } },
        { url: `${baseUrl()}/dl?kind=mediafire&query=${encodeURIComponent(info.link || limpio)}`, headers: headers() }
      ]
      let errorBajada = null
      for (const candidato of candidatos) {
        try {
          await descargarArchivo(candidato.url, archivo, { headers: candidato.headers, timeout: 300000, minimo: 1 })
          const tamano = fs.existsSync(archivo) ? fs.statSync(archivo).size : 0
          if (tamano < 1) throw new Error("archivo vacio")
          return { archivo, nombre, tamano, tamano_texto: info.tamano_texto || "", link: info.link || limpio }
        } catch (e) {
          errorBajada = e
          try { fs.rmSync(archivo, { force: true }) } catch {}
        }
      }
      throw errorBajada || new Error("No se pudo bajar el archivo de MediaFire")
    } catch (e) {
      ultimo = e
      console.log(`[ZETA-CORE] mediafire ronda ${ronda}/3 fallo: ${String(e?.message || e).slice(0, 140)}`)
      if (ronda < 3) await new Promise((r) => setTimeout(r, 1500 * ronda))
    }
  }
  // Plan B: navegador real para saltar Cloudflare (MediaFire bloquea HTTP).
  try {
    const enlace = await mediafireConNavegador(limpio)
    const nombreCrudo = decodeURIComponent(String(enlace.split("?")[0].split("/").pop() || "archivo_mediafire"))
    const nombre = (nombreCrudo.replace(/[\\/:*?"<>|]/g, "_")) || "archivo_mediafire"
    const alta = path.extname(nombre) || ".bin"
    const archivo = path.join(CARPETA_TMP, `erza_mf_${Date.now().toString(36)}${alta}`)
    await descargarArchivo(enlace, archivo, { headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36", Referer: limpio }, timeout: 300000, minimo: 1 })
    const tamano = fs.existsSync(archivo) ? fs.statSync(archivo).size : 0
    if (tamano < 1) throw new Error("archivo vacio")
    return { archivo, nombre, tamano, tamano_texto: "", link: limpio }
  } catch (e) {
    console.log(`[ZETA-CORE] mediafire navegador fallo: ${String(e?.message || e).slice(0, 140)}`)
  }
  throw ultimo || new Error("No se pudo descargar de MediaFire")
}
