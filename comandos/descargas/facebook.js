import fs from "fs"
import path from "path"
import sharp from "sharp"
import { execFile } from "child_process"
import { promisify } from "util"

const execFileAsync = promisify(execFile)
const TIEMPO_PROVEEDOR_MS = 60000
const TIEMPO_INFO_MS = 8000
const LIMITE_VIDEO = 20 * 1024 * 1024
const UA_NAVEGADOR = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
const UA_FB = "facebookexternalhit/1.1"
const UA_GBOT = "Googlebot/2.1 (+http://www.google.com/bot.html)"

// Circuito por proveedor: si falla 3 veces en 10 min, se salta 10 min.
const circuito = new Map()
function circuitoAbierto(nombre) {
  const c = circuito.get(nombre)
  return !!c && c.hasta > Date.now()
}
function falloCircuito(nombre) {
  const c = circuito.get(nombre) || { fallos: 0, hasta: 0 }
  c.fallos += 1
  if (c.fallos >= 3) c.hasta = Date.now() + 10 * 60 * 1000
  circuito.set(nombre, c)
}
function exitoCircuito(nombre) {
  circuito.delete(nombre)
}

function fmtDuracion(segundos) {
  const total = Math.max(0, Math.floor(Number(segundos) || 0))
  if (!total) return ""
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const p = (n) => String(n).padStart(2, "0")
  return h > 0 ? `${h}:${p(m)}:${p(s)}` : `${m}:${p(s)}`
}
function fmtNumero(valor) {
  const n = Number(valor) || 0
  if (n >= 1e9) return `${(n / 1e9).toFixed(1).replace(/\.0$/, "")}B`
  if (n >= 1e6) return `${(n / 1e6).toFixed(1).replace(/\.0$/, "")}M`
  if (n >= 1e3) return `${(n / 1e3).toFixed(1).replace(/\.0$/, "")}K`
  return String(Math.round(n))
}
function fmtPeso(bytes) {
  const n = Number(bytes) || 0
  if (n <= 0) return ""
  if (n >= 1024 * 1024 * 1024) return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} MB`
  if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${n} B`
}
function decodificarEntidades(texto) {
  return String(texto || "")
    .replace(/&#xa0;|&nbsp;/gi, " ")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => { try { return String.fromCodePoint(parseInt(h, 16)) } catch { return _ } })
    .replace(/&#(\d+);/g, (_, d) => { try { return String.fromCodePoint(parseInt(d, 10)) } catch { return _ } })
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#039;|&#39;/gi, "'")
    .replace(/&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
}
function limpiarEntidades(texto) {
  return decodificarEntidades(texto).replace(/\s+/g, " ").trim()
}
function metaContenido(html, propiedad) {
  const re = new RegExp(`<meta[^>]+(?:property|name)=["']${propiedad}["'][^>]+content=["']([^"']*)["']`, "i")
  let m = String(html || "").match(re)
  if (!m) {
    const re2 = new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+(?:property|name)=["']${propiedad}["']`, "i")
    m = String(html || "").match(re2)
  }
  return m ? limpiarEntidades(m[1]) : ""
}
function metaContenidoRaw(html, propiedad) {
  const re = new RegExp(`<meta[^>]+(?:property|name)=["']${propiedad}["'][^>]+content=["']([^"']*)["']`, "i")
  let m = String(html || "").match(re)
  if (!m) {
    const re2 = new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+(?:property|name)=["']${propiedad}["']`, "i")
    m = String(html || "").match(re2)
  }
  return m ? decodificarEntidades(m[1]) : ""
}
function parsearTituloFb(titulo) {
  const datos = {}
  const partes = String(titulo || "").split("|")
  const autor = partes.length > 1 ? partes[partes.length - 1].trim() : ""
  if (autor) datos.autor = autor.replace(/\s+on\s+Reels$/i, "").replace(/\s+en\s+Reels$/i, "").trim()
  const resto = partes[0] || ""
  const num = (texto, patron) => {
    const m = texto.match(new RegExp(`([\\d.,]+)\\s*(mil|k|m|b)?\\s*${patron}`, "i"))
    if (!m) return 0
    const base = Number(m[1].replace(/\.(?=\d{3}\b)/g, "").replace(",", ".")) || 0
    const suf = String(m[2] || "").toLowerCase()
    if (suf === "mil" || suf === "k") return Math.round(base * 1000)
    if (suf === "m") return Math.round(base * 1000000)
    if (suf === "b") return Math.round(base * 1000000000)
    return Math.round(base)
  }
  const vistas = num(resto, "(?:reproducciones|visualizaciones|views)")
  const reacciones = num(resto, "(?:reacciones|reactions)")
  if (vistas > 0) datos.vistas = vistas
  if (reacciones > 0) datos.reacciones = reacciones
  return datos
}
function extraerUrlFacebook(texto) {
  const coincidencias = String(texto || "").match(/https?:\/\/[^\s"'<>()]+/gi) || []
  for (const cruda of coincidencias) {
    const limpia = cruda.replace(/[.,;:)\]}'"]+$/, "")
    if (/facebook\.com|fb\.watch|fb\.com/i.test(limpia)) return limpia
  }
  return ""
}
async function resolverFacebook(url) {
  let finalUrl = url
  try {
    const r = await fetch(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(10000),
      headers: { "User-Agent": UA_NAVEGADOR, "Accept-Language": "es-ES,es;q=0.9,en;q=0.8" }
    })
    if (r?.url) finalUrl = r.url
  } catch (e) {
    console.log(`[FB] redirect fallo: ${String(e?.message || e).slice(0, 120)}`)
  }
  let id = null
  let tipo = null
  let m = finalUrl.match(/facebook\.com\/reel\/(\d+)/i)
  if (m) { id = m[1]; tipo = "reel" }
  else if ((m = finalUrl.match(/[?&]v=(\d+)/i))) { id = m[1]; tipo = "watch" }
  else if ((m = finalUrl.match(/facebook\.com\/(?:videos|watch)\/(\d+)/i))) { id = m[1]; tipo = "video" }
  else if ((m = finalUrl.match(/facebook\.com\/[^/]+\/videos\/(\d+)/i))) { id = m[1]; tipo = "video" }
  else if ((m = finalUrl.match(/fb\.watch\/([A-Za-z0-9_-]+)/i))) { id = m[1]; tipo = "fbwatch" }
  let clean = finalUrl
  try {
    const u = new URL(finalUrl)
    for (const k of [...u.searchParams.keys()]) {
      if (/^(rdid|share_url|ref|refsrc|__cft__|__tn__|mibextid|tracking|source)$/i.test(k)) u.searchParams.delete(k)
    }
    if (tipo === "reel" && id) clean = `https://www.facebook.com/reel/${id}`
    else if (tipo === "watch" && id) clean = `https://www.facebook.com/watch/?v=${id}`
    else if (tipo === "video" && id) clean = `https://www.facebook.com/videos/${id}`
    else clean = u.toString()
  } catch {}
  return { original: url, final: clean, id, tipo }
}

async function metaPaginaFb(link) {
  try {
    const r = await fetch(link, {
      redirect: "follow",
      signal: AbortSignal.timeout(TIEMPO_INFO_MS),
      headers: { "User-Agent": UA_FB, "Accept-Language": "es-ES,es;q=0.9,en;q=0.8" }
    })
    if (!r.ok) return null
    const html = await r.text()
    const tituloOg = metaContenido(html, "og:title")
    const datos = parsearTituloFb(tituloOg)
    return {
      ...datos,
      enlace: metaContenido(html, "og:url") || link,
      miniatura: metaContenido(html, "og:image"),
      descripcion: metaContenido(html, "og:description"),
      descripcionRaw: metaContenidoRaw(html, "og:description")
    }
  } catch {
    return null
  }
}
async function fechaPaginaFb(link) {
  try {
    const r = await fetch(link, {
      redirect: "follow",
      signal: AbortSignal.timeout(TIEMPO_INFO_MS),
      headers: { "User-Agent": UA_NAVEGADOR, "Accept-Language": "es-ES,es;q=0.9,en;q=0.8" }
    })
    if (!r.ok) return null
    const html = await r.text()
    const m = html.match(/"publish_time":(\d{9,12})/)
    return {
      publicacion: m ? Number(m[1]) : 0,
      visitasExactas: Number((html.match(/"play_count":(\d+)/) || [])[1]) || 0,
      reaccionesExactas: Number((html.match(/"reaction_count":(\d+)/) || [])[1]) || 0
    }
  } catch {
    return null
  }
}

function captionFacebook({ titulo, pagina, duracion, likes, peso, link, firma }) {
  const lineas = []
  lineas.push("✨ *𝐅𝐚𝐜𝐞𝐛𝐨𝐨𝐤 𝐃𝐨𝐰𝐧𝐥𝐨𝐚𝐝* ✨")
  lineas.push("")
  if (titulo) lineas.push(`🎬 *Título:* ${titulo}`)
  if (pagina) lineas.push(`👤 *Página:* ${pagina}`)
  if (duracion) lineas.push(`⏱️ *Duración:* ${duracion}`)
  if (likes) lineas.push(`❤️ *Likes:* ${likes}`)
  if (peso) lineas.push(`📦 *Peso:* ${peso}`)
  if (link) lineas.push(`🔗 *Link:* ${link}`)
  lineas.push("")
  lineas.push(`💙 *${firma}* 💙`)
  return lineas.join("\n")
}


async function buscarAudioUrlFacebook(url) {
  try {
    const r = await fetch(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(TIEMPO_INFO_MS),
      headers: { "User-Agent": UA_GBOT, "Accept-Language": "es-ES,es;q=0.9,en;q=0.8" }
    })
    if (!r.ok) return null
    const html = await r.text()
    const m = html.match(/"dash_manifest"\s*:\s*"([^"]+)"/i)
    if (m) {
      const manifest = m[1].replace(/\u0026/g, "&").replace(/\\//g, "/").replace(/\\"/g, '"')
      let am = manifest.match(/<Representation[^>]*mimeType="audio\/mp4"[^>]*>[\s\S]*?<BaseURL>([^<]+)<\/BaseURL>/i)
      if (!am) am = manifest.match(/<Representation[^>]*>[\s\S]*?mimeType="audio\/mp4"[\s\S]*?<BaseURL>([^<]+)<\/BaseURL>/i)
      if (am) return am[1].trim()
      const anyAudio = manifest.match(/https?:\/\/[^"'\s<>]+\.m4a[^"'\s<>]*/i)
      if (anyAudio) return anyAudio[0]
    }
    const m4a = html.match(/https?:\/\/[^"'\s<>]+\.m4a[^"'\s<>]*/i)
    if (m4a) return m4a[0].replace(/\u0026/g, "&").replace(/\\//g, "/")
    const pa = html.match(/"playable_url_audio"\s*:\s*"([^"]+)"/i)
    if (pa) return pa[1].replace(/\u0026/g, "&").replace(/\\//g, "/")
    const aac = html.match(/"audio_url"\s*:\s*"([^"]+)"/i)
    if (aac) return aac[1].replace(/\u0026/g, "&").replace(/\\//g, "/")
  } catch (e) {
    console.log(`[FB] buscar audio fallo: ${String(e?.message || e).slice(0, 120)}`)
  }
  return null
}

async function convertirAMp3(inputPath) {
  const salida = path.join(process.cwd(), `juviabot_fb_audio_${Date.now()}.mp3`)
  try {
    await execFileAsync("ffmpeg", ["-y", "-i", inputPath, "-vn", "-c:a", "libmp3lame", "-b:a", "128k", salida], { timeout: TIEMPO_PROVEEDOR_MS, maxBuffer: 10 * 1024 * 1024 })
    if (fs.existsSync(salida) && fs.statSync(salida).size > 1000) return salida
  } catch (e) {
    console.log(`[FB] convertir mp3 fallo: ${String(e?.message || e).slice(0, 120)}`)
  }
  try { if (fs.existsSync(salida)) fs.rmSync(salida, { force: true }) } catch {}
  return null
}

async function extraerAudioDeVideo(videoPath) {
  const salida = path.join(process.cwd(), `juviabot_fb_audio_${Date.now()}.mp3`)
  try {
    await execFileAsync("ffmpeg", ["-y", "-i", videoPath, "-vn", "-c:a", "libmp3lame", "-b:a", "128k", salida], { timeout: TIEMPO_PROVEEDOR_MS, maxBuffer: 10 * 1024 * 1024 })
    if (fs.existsSync(salida) && fs.statSync(salida).size > 1000) return salida
  } catch (e) {
    console.log(`[FB] extraer audio fallo: ${String(e?.message || e).slice(0, 120)}`)
  }
  try { if (fs.existsSync(salida)) fs.rmSync(salida, { force: true }) } catch {}
  return null
}

async function obtenerAudioFacebook(urlFinal, archivoVideo) {
  let audioUrl = null
  try { audioUrl = await buscarAudioUrlFacebook(urlFinal) } catch {}
  let audioFile = null
  if (audioUrl) {
    try {
      const tmpIn = path.join(process.cwd(), `juviabot_fb_audio_${Date.now()}.m4a`)
      const r = await fetch(audioUrl, { redirect: "follow", signal: AbortSignal.timeout(TIEMPO_PROVEEDOR_MS), headers: { "User-Agent": UA_NAVEGADOR, "Referer": "https://www.facebook.com/" } })
      if (r.ok) {
        const buf = Buffer.from(await r.arrayBuffer())
        if (buf.length > 1000) { fs.writeFileSync(tmpIn, buf); audioFile = tmpIn }
      }
    } catch (e) { console.log(`[FB] audio url fallo: ${String(e?.message || e).slice(0, 120)}`) }
  }
  if (audioFile && !/\.mp3$/i.test(audioFile)) {
    const mp3 = await convertirAMp3(audioFile)
    try { fs.rmSync(audioFile, { force: true }) } catch {}
    audioFile = mp3
  }
  if (!audioFile) {
    audioFile = await extraerAudioDeVideo(archivoVideo)
  }
  return audioFile
}

async function duracionArchivo(archivo) {
  try {
    const { stdout } = await execFileAsync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", archivo], { timeout: 10000, maxBuffer: 1024 * 1024 })
    const d = parseFloat(String(stdout || "").trim())
    if (Number.isFinite(d) && d > 0) return d
  } catch {}
  return null
}

async function descargarConYtDlp(url) {
  const { ensureYtDlp } = await import("../../youtube.js")
  const binary = await ensureYtDlp()
  if (!binary) throw new Error("yt-dlp no disponible")
  const salida = path.join(process.cwd(), `juviabot_fb_${Date.now()}.mp4`)
  const argsBase = ["--no-playlist", "-o", salida, url]
  for (const extra of [["--js-runtimes", "deno"], []]) {
    try {
      await execFileAsync(binary, [...extra, ...argsBase], { timeout: TIEMPO_PROVEEDOR_MS, maxBuffer: 10 * 1024 * 1024 })
      if (fs.existsSync(salida) && fs.statSync(salida).size > 10000) return salida
    } catch (e) {
      try { if (fs.existsSync(salida)) fs.rmSync(salida, { force: true }) } catch {}
      if (extra.length) continue
      throw new Error(`yt-dlp: ${String(e?.message || e).slice(0, 140)}`)
    }
  }
  throw new Error("yt-dlp no generó archivo")
}

async function scrapingFacebook(url) {
  const fetchHtml = async (targetUrl, ua) => {
    const r = await fetch(targetUrl, {
      redirect: "follow",
      signal: AbortSignal.timeout(15000),
      headers: { "User-Agent": ua, "Accept-Language": "es-ES,es;q=0.9,en;q=0.8" }
    })
    if (!r.ok) throw new Error(`HTTP ${r.status}`)
    return await r.text()
  }
  let html = ""
  try {
    html = await fetchHtml(url, UA_GBOT)
  } catch (e) {
    throw new Error(`scraping bloqueado: ${String(e?.message || e).slice(0, 120)}`)
  }
  const lower = html.toLowerCase()
  if (/this content isn.t available|contenido no está disponible|page not found|no longer available/i.test(html)) {
    throw new Error("VIDEO_BORRADO")
  }
  if (/login|log in|inicia sesión|create new account/i.test(html) && !/og:video/i.test(html)) {
    throw new Error("VIDEO_PRIVADO_O_LOGIN")
  }
  let videoUrl = metaContenido(html, "og:video") || metaContenido(html, "og:video:url") || metaContenido(html, "og:video:secure_url")
  if (!videoUrl) {
    const mHd = html.match(/"browser_native_hd_url":"([^"]+)"/i)
    const mSd = html.match(/"browser_native_sd_url":"([^"]+)"/i)
    const mPlayableHd = html.match(/"playable_url_quality_hd":"([^"]+)"/i)
    const mPlayable = html.match(/"playable_url":"([^"]+)"/i)
    const raw = mHd?.[1] || mSd?.[1] || mPlayableHd?.[1] || mPlayable?.[1]
    if (raw) videoUrl = raw.replace(/\\u0025/g, "%").replace(/\\\//g, "/").replace(/\\/g, "")
  }
  if (!videoUrl) {
    try {
      const mbasicUrl = url.replace("www.facebook.com", "mbasic.facebook.com").replace("m.facebook.com", "mbasic.facebook.com")
      const html2 = await fetchHtml(mbasicUrl, UA_NAVEGADOR)
      const m = html2.match(/href="([^"]+\.mp4[^"]*)"/i)
      if (m) videoUrl = m[1].replace(/&amp;/g, "&")
    } catch {}
  }
  if (!videoUrl) throw new Error("SCRAPING_SIN_VIDEO")
  const r = await fetch(videoUrl, {
    redirect: "follow",
    signal: AbortSignal.timeout(TIEMPO_PROVEEDOR_MS),
    headers: { "User-Agent": UA_NAVEGADOR, "Referer": "https://www.facebook.com/" }
  })
  if (!r.ok) throw new Error(`scraping HTTP ${r.status}`)
  const ct = String(r.headers.get("content-type") || "")
  if (/html|json/i.test(ct)) throw new Error("scraping devolvió HTML/JSON")
  const buf = Buffer.from(await r.arrayBuffer())
  if (buf.length < 10000) throw new Error("scraping archivo vacío")
  const salida = path.join(process.cwd(), `juviabot_fb_scrap_${Date.now()}.mp4`)
  fs.writeFileSync(salida, buf)
  return salida
}

const PLANTILLA_FB = path.join(process.cwd(), "media", "fb-plantilla.png")
const FRAME_CX = 1052
const FRAME_CY = 618
const FRAME_W = 435
const FRAME_H = 605
const FRAME_ANGLE = 7
const FRAME_RADIUS = 24
const TEXT_X = Math.round(1296 * 0.18)
const TEXT_MAX_X = 810
const MAX_TEXT_W = TEXT_MAX_X - TEXT_X
const CIRCLE_X = Math.round(1296 * 0.12)
const BOXES_Y = [0.31, 0.41, 0.50, 0.59, 0.68, 0.77].map((p) => Math.round(1616 * p))
const GIRL_X = 1100
const GIRL_Y = 660
const GIRL_W = 1296 - 1100
const GIRL_H = 920 - 660

function wrapText(text, maxChars, maxLines) {
  const words = String(text || "").split(/\s+/).filter(Boolean)
  const lines = []
  let cur = ""
  let i = 0
  for (; i < words.length; i++) {
    const w = words[i]
    if (!cur) cur = w
    else if (cur.length + 1 + w.length <= maxChars) cur += " " + w
    else {
      lines.push(cur)
      cur = w
      if (lines.length === maxLines) break
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur)
  if (i < words.length && lines.length) {
    const lastIdx = lines.length - 1
    if (lines[lastIdx].length + 3 <= maxChars) lines[lastIdx] += "..."
    else lines[lastIdx] = lines[lastIdx].slice(0, Math.max(1, maxChars - 3)) + "..."
  }
  if (lines.length > maxLines) lines.splice(maxLines)
  return lines.length ? lines : [""]
}
function escXml(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}
function quitarEmojis(s) {
  return String(s || "").replace(/[\p{Emoji_Presentation}\p{Extended_Pictographic}]/gu, "").replace(/\s+/g, " ").trim()
}

async function generarImagenFb({ titulo, pagina, duracion, likes, peso, link, firma, miniatura }) {
  const tituloLimpio = quitarEmojis(titulo)
  const paginaLimpia = quitarEmojis(pagina)
  const datos = [
    { icon: "", label: "Título:", value: tituloLimpio, twoLines: true, size: 40, shrink: false },
    { icon: "", label: "Página:", value: paginaLimpia, twoLines: true, size: 38, shrink: false },
    { icon: "", label: "Duración:", value: duracion, twoLines: false, size: 38, shrink: false },
    { icon: "", label: "Likes:", value: likes, twoLines: false, size: 38, shrink: false },
    { icon: "", label: "Peso:", value: peso, twoLines: false, size: 38, shrink: false },
    { icon: "", label: "Link:", value: link, twoLines: false, size: 34, shrink: true }
  ]
  let svg = `<svg width="1296" height="1616" xmlns="http://www.w3.org/2000/svg">`
  svg += `<text x="648" y="${Math.round(1616 * 0.13)}" text-anchor="middle" font-family="Times New Roman, serif" font-size="62" font-weight="bold" fill="white" stroke="#1e40af" stroke-width="2" paint-order="stroke fill">${escXml("Facebook Download")}</text>`
  datos.forEach((d, idx) => {
    const y = BOXES_Y[idx]
    svg += `<circle cx="${CIRCLE_X}" cy="${y}" r="18" fill="none" stroke="rgba(255,255,255,0.55)" stroke-width="2"/>`
    const value = d.value ? `${d.label} ${d.value}` : `${d.label} -`
    const sizes = d.shrink ? [28, 24, 20, 16, 14, 12] : [d.size, d.size - 4, d.size - 8, d.size - 12]
    const maxLines = d.twoLines ? 2 : 1
    let fontSize = d.size
    let lines = [value]
    for (const fs of sizes) {
      const maxChars = Math.max(8, Math.floor(MAX_TEXT_W / (fs * 0.55)))
      lines = wrapText(value, maxChars, maxLines)
      const maxLineLen = lines.reduce((a, b) => Math.max(a, b.length), 0)
      const estWidth = maxLineLen * fs * 0.55
      const fitsWithoutTruncate = value.length <= maxChars * maxLines
      if ((fitsWithoutTruncate && estWidth <= MAX_TEXT_W) || fs === sizes[sizes.length - 1]) {
        fontSize = fs
        break
      }
    }
    const lineHeight = Math.round(fontSize * 1.25)
    const startY = y - Math.round(((lines.length - 1) * lineHeight) / 2) + 10
    lines.forEach((line, i) => {
      svg += `<text x="${TEXT_X}" y="${startY + i * lineHeight}" font-family="Times New Roman, serif" font-size="${fontSize}" fill="white">${escXml(line)}</text>`
    })
  })
  const firmaY = Math.round(1616 * 0.89)
  svg += `<text x="648" y="${firmaY}" text-anchor="middle" font-family="Times New Roman, serif" font-size="46" font-weight="bold" fill="white" stroke="#1e40af" stroke-width="2" paint-order="stroke fill">${escXml(firma)}</text>`
  svg += `</svg>`

  let thumbBuf = null
  if (miniatura) {
    try {
      const r = await fetch(miniatura, { signal: AbortSignal.timeout(10000) })
      if (r.ok) {
        const buf = Buffer.from(await r.arrayBuffer())
        const resized = await sharp(buf).resize(FRAME_W, FRAME_H, { fit: "cover" }).png().toBuffer()
        const mask = Buffer.from(`<svg width="${FRAME_W}" height="${FRAME_H}"><rect x="0" y="0" width="${FRAME_W}" height="${FRAME_H}" rx="${FRAME_RADIUS}" ry="${FRAME_RADIUS}" fill="white"/></svg>`)
        const rounded = await sharp(resized).composite([{ input: mask, blend: "dest-in" }]).png().toBuffer()
        thumbBuf = await sharp(rounded).rotate(FRAME_ANGLE, { background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer()
      }
    } catch (e) {
      console.log(`[FB] portada fallo: ${String(e?.message || e).slice(0, 120)}`)
    }
  }
  const composites = []
  if (thumbBuf) {
    const meta = await sharp(thumbBuf).metadata()
    const left = Math.round(FRAME_CX - (meta.width || FRAME_W) / 2)
    const top = Math.round(FRAME_CY - (meta.height || FRAME_H) / 2)
    composites.push({ input: thumbBuf, left, top })
  }
  try {
    const girlCrop = await sharp(PLANTILLA_FB).extract({ left: GIRL_X, top: GIRL_Y, width: GIRL_W, height: GIRL_H }).toBuffer()
    composites.push({ input: girlCrop, left: GIRL_X, top: GIRL_Y })
  } catch (e) {
    console.log(`[FB] girl crop fallo: ${String(e?.message || e).slice(0, 120)}`)
  }
  composites.push({ input: Buffer.from(svg), left: 0, top: 0 })
  const out = await sharp(PLANTILLA_FB).composite(composites).png().toBuffer()
  return out
}

export { generarImagenFb }
export default {
  command: ["facebook", "fb"],
  category: "descargas",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Descarga un video de Facebook",
  async execute(sock, m, args, ctx) {
    const texto = String(args.join(" ") || "").trim()
    if (!texto) {
      await sock.sendMessage(m.chat, { text: `⋆｡°✩ 𝐉𝐮𝐯𝐢𝐚𝐁𝐨𝐭-𝐌𝐃 ✩°｡⋆\nʚ ¿QUÉ VIDEO BAJAMOS? ɞ\n> Uso de comando: \`${ctx.prefix}fb\` + link de Facebook\n> Ejemplo: *${ctx.prefix}fb* https://www.facebook.com/share/r/1TLefsJLfO/` }, { quoted: m.mensaje || undefined })
      return
    }
    const urlOriginal = extraerUrlFacebook(texto)
    if (!urlOriginal) {
      await sock.sendMessage(m.chat, { text: `⋆｡°✩ 𝐉𝐮𝐯𝐢𝐚𝐁𝐨𝐭-𝐌𝐃 ✩°｡⋆\nʚ ¿QUÉ VIDEO BAJAMOS? ɞ\n> Uso de comando: \`${ctx.prefix}fb\` + link de Facebook\n> Ejemplo: *${ctx.prefix}fb* https://www.facebook.com/share/r/1TLefsJLfO/` }, { quoted: m.mensaje || undefined })
      return
    }
    m.reaccionar(["⏳", "📥"]).catch(() => {})
    const tInicio = Date.now()
    let archivo = null
    let archivoAudio = null
    let proveedor = ""
    let resuelto = null
    let motivo = ""
    let pagina = null
    let fecha = null
    try {
      resuelto = await resolverFacebook(urlOriginal)
      console.log(`[FB] original=${urlOriginal} final=${resuelto.final} id=${resuelto.id || "?"} tipo=${resuelto.tipo || "?"}`)
      const infoPromesa = Promise.all([metaPaginaFb(resuelto.final), fechaPaginaFb(resuelto.final)])
        .then(([p, f]) => ({ pagina: p, fecha: f }))
        .catch(() => ({ pagina: null, fecha: null }))
      const vacio = new Promise((r) => setTimeout(() => r({ pagina: null, fecha: null }), TIEMPO_INFO_MS))
      const info = await Promise.race([infoPromesa, vacio])
      pagina = info.pagina
      fecha = info.fecha

      const urlFinal = resuelto.final
      const proveedores = [
        { nombre: "yt-dlp local", fn: () => descargarConYtDlp(urlFinal) },
        { nombre: "scraping directo", fn: () => scrapingFacebook(urlFinal) }
      ]
      try {
        const { nexuryVideoSocial } = await import("../../lib/nexury.js")
        proveedores.push({ nombre: "Nexury", fn: () => nexuryVideoSocial(urlFinal) })
      } catch {}
      try {
        const { customApiInfo, customApiDownloadUrl } = await import("../../youtube.js")
        if (customApiInfo()) proveedores.push({ nombre: "API propia", fn: () => customApiDownloadUrl(urlFinal, "video", `zenith_facebook_${Date.now()}`) })
      } catch {}

      for (const p of proveedores) {
        if (circuitoAbierto(p.nombre)) {
          console.log(`[FB] ${p.nombre} en circuito abierto, se salta`)
          continue
        }
        const t0 = Date.now()
        try {
          console.log(`[FB] intentando ${p.nombre}...`)
          archivo = await p.fn()
          if (!archivo) throw new Error("sin archivo")
          proveedor = p.nombre
          exitoCircuito(p.nombre)
          console.log(`[FB] ${p.nombre} OK en ${Date.now() - t0}ms`)
          break
        } catch (e) {
          const msg = String(e?.message || e)
          console.log(`[FB] ${p.nombre} fallo en ${Date.now() - t0}ms: ${msg.slice(0, 200)}`)
          falloCircuito(p.nombre)
          if (!motivo) motivo = msg
          if (/VIDEO_PRIVADO_O_LOGIN|VIDEO_BORRADO|ENLACE/i.test(msg)) {
            motivo = msg
            break
          }
        }
      }

      if (!archivo) {
        if (/VIDEO_PRIVADO_O_LOGIN/i.test(motivo)) throw new Error("VIDEO_PRIVADO_O_LOGIN")
        if (/VIDEO_BORRADO/i.test(motivo)) throw new Error("VIDEO_BORRADO")
        if (/scraping bloqueado|bloque/i.test(motivo)) throw new Error("SCRAPING_BLOQUEADO")
        throw new Error(motivo || "sin video descargable")
      }

      let peso = 0
      try { peso = fs.statSync(archivo).size } catch {}

      // Título: primera línea de la descripción, sin hashtags.
      let titulo = ""
      const rawDesc = pagina?.descripcionRaw || pagina?.descripcion || ""
      titulo = String(rawDesc).split(/\n/)[0].trim()
      titulo = titulo.replace(/#\S+/g, "").replace(/\s+/g, " ").trim()
      if (titulo.length > 80) titulo = titulo.slice(0, 77).trim() + "..."

      const paginaNombre = pagina?.autor ? String(pagina.autor).trim() : ""
      const likesNum = pagina?.reaccionesExactas || pagina?.reacciones
      const likesStr = likesNum ? fmtNumero(likesNum) : ""

      const dur = await duracionArchivo(archivo)
      const duracionStr = dur ? fmtDuracion(dur) : ""

      const esSubBot = /^SUB-BOT/i.test(String(ctx?.instancia || ""))
      const firma = esSubBot
        ? (String(sock.user?.name || "").trim() || String(ctx?.instancia || "").trim() || "Sub-Bot")
        : "JuviaBot-MD"

      const caption = captionFacebook({
        titulo,
        pagina: paginaNombre,
        duracion: duracionStr,
        likes: likesStr,
        peso: fmtPeso(peso),
        link: resuelto.final || urlOriginal,
        firma
      })

      if (peso > LIMITE_VIDEO) {
        await sock.sendMessage(m.chat, { document: { url: archivo }, mimetype: "video/mp4", fileName: "juviabot_facebook.mp4", caption }, { quoted: m.mensaje || undefined })
      } else {
        await sock.sendMessage(m.chat, { video: fs.readFileSync(archivo), mimetype: "video/mp4", caption }, { quoted: m.mensaje || undefined })
      }

      // Audio separado del video
      try {
        archivoAudio = await obtenerAudioFacebook(resuelto.final || urlOriginal, archivo)
      } catch (e) {
        console.log(`[FB] audio fallo: ${String(e?.message || e).slice(0, 120)}`)
      }
      if (archivoAudio) {
        try {
          await sock.sendMessage(m.chat, { audio: fs.readFileSync(archivoAudio), mimetype: "audio/mpeg", ptt: false }, { quoted: m.mensaje || undefined })
        } catch (e) {
          console.log(`[FB] envio audio fallo: ${String(e?.message || e).slice(0, 120)}`)
        }
      } else {
        console.log(`[FB] video mudo o sin audio extraible`)
      }

      m.reaccionar(["✅"]).catch(() => {})
      console.log(`[FB] OK proveedor=${proveedor} calidad=HD peso=${peso} tiempo=${Date.now() - tInicio}ms`)
    } catch (error) {
      const msg = String(error?.message || error)
      console.log(`[FB] fallo final: ${msg.slice(0, 200)} (original=${urlOriginal} final=${resuelto?.final || "?"})`)
      let textoError = "❌ No se pudo descargar ese video."
      if (/ENLACE/i.test(msg)) textoError = "❌ No reconocí ese link de Facebook. Acepto facebook.com, fb.watch y fb.com."
      else if (/VIDEO_PRIVADO_O_LOGIN/i.test(msg)) textoError = "🔒 Ese video es privado o pide iniciar sesión."
      else if (/VIDEO_BORRADO/i.test(msg)) textoError = "🗑️ Ese video fue borrado o ya no existe."
      else if (/SCRAPING_BLOQUEADO|bloque/i.test(msg)) textoError = "🌐 Facebook bloqueó la descarga en este momento. Probá de nuevo en unos minutos."
      else if (/no se pudo descargar|sin video/i.test(msg)) textoError = "❌ No se pudo descargar ese video. Probá con otro link."
      await sock.sendMessage(m.chat, { text: textoError }, { quoted: m.mensaje || undefined })
      m.reaccionar(["❌"]).catch(() => {})
    } finally {
      if (archivo) {
        try { fs.rmSync(archivo, { force: true }) } catch {}
      }
      if (archivoAudio) {
        try { fs.rmSync(archivoAudio, { force: true }) } catch {}
      }
    }
  }
}
