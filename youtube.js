import fs from "fs"
import { pedirJson, descargarArchivo, abrirRespuesta } from "./lib/zeta-download.js"
import os from "os"
import path from "path"
import https from "https"
import { exec, execFile, spawn } from "child_process"
import { conFfmpeg } from "./lib/semaforo-pesado.js"
import { promisify } from "util"
import { fileURLToPath } from "url"
import { Readable } from "stream"
import axios from "axios"
import { pipeline } from "stream/promises"

const execAsync = promisify(exec)
const ejecutar = promisify(execFile)
const root = path.dirname(fileURLToPath(import.meta.url))
const binDir = path.join(root, "bin")
const realBinaryName = process.platform === "win32" ? "yt-dlp-bin.exe" : "yt-dlp-bin"
const realBinaryPath = path.join(binDir, realBinaryName)

const YT_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
const MOBILE_UA =
  "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36"

let ytDlpBlockedUntil = 0

const YT_BLOCK_STATE_FILE = path.join(root, "yt-block-state.json")

// Contadores de fallo por capa: si una capa falla 5 veces seguidas,
// se saltea por 1 hora para no perder tiempo.
const estadoCapa = {}
function capaSaltada(nombre) {
  if (nombre === "capa1" || nombre === "capa2" || nombre === "capa3") {
    if (ytDlpBlockedUntil && ytDlpBlockedUntil > Date.now()) return true
  }
  const e = estadoCapa[nombre]
  return !!(e && e.skipUntil && e.skipUntil > Date.now())
}
function guardarEstadoBloqueo() {
  try {
    fs.writeFileSync(YT_BLOCK_STATE_FILE, JSON.stringify({ ytDlpBlockedUntil, estadoCapa }, null, 2))
  } catch (e) {}
}
function cargarEstadoBloqueo() {
  try {
    if (!fs.existsSync(YT_BLOCK_STATE_FILE)) return
    const data = JSON.parse(fs.readFileSync(YT_BLOCK_STATE_FILE, "utf8"))
    if (data?.ytDlpBlockedUntil) ytDlpBlockedUntil = Number(data.ytDlpBlockedUntil) || 0
    if (data?.estadoCapa && typeof data.estadoCapa === "object") {
      for (const k of Object.keys(data.estadoCapa)) estadoCapa[k] = data.estadoCapa[k]
    }
  } catch (e) {}
}
function marcarYtDlpBloqueado() {
  const until = Date.now() + 6 * 60 * 60 * 1000
  ytDlpBlockedUntil = until
  for (const c of ["capa1", "capa2", "capa3"]) {
    estadoCapa[c] = { fallos: 0, skipUntil: until }
  }
  guardarEstadoBloqueo()
  logDetalle(`[CAPAS] yt-dlp bloqueado por IP: capas 1-3 muertas hasta ${new Date(until).toISOString()}`)
}
function registrarFalloCapa(nombre) {
  const e = estadoCapa[nombre] || { fallos: 0, skipUntil: 0 }
  e.fallos = (e.fallos || 0) + 1
  if (e.fallos >= 5) {
    e.skipUntil = Date.now() + 60 * 60 * 1000
    e.fallos = 0
    logDetalle(`[CAPAS] capa ${nombre} saltada por 1 hora tras 5 fallos seguidos`)
  }
  estadoCapa[nombre] = e
  guardarEstadoBloqueo()
}
function registrarExitoCapa(nombre) {
  if (estadoCapa[nombre]) estadoCapa[nombre].fallos = 0
  guardarEstadoBloqueo()
}

cargarEstadoBloqueo()

// Actualizacion automatica de yt-dlp una vez por dia, sin reiniciar el bot.
let ultimaActualizacionYtDlp = 0
async function actualizarYtDlpDiario() {
  const ahora = Date.now()
  if (ahora - ultimaActualizacionYtDlp < 24 * 60 * 60 * 1000) return
  ultimaActualizacionYtDlp = ahora
  const binary = await ensureYtDlp()
  if (!binary) return
  try {
    await execAsync(`"${binary}" -U`, { timeout: 120000, maxBuffer: 1024 * 1024 * 4 })
    logDetalle("[YT] yt-dlp actualizado (self-update)")
  } catch (e) {
    try {
      await execAsync("pip install -U yt-dlp", { timeout: 300000, maxBuffer: 1024 * 1024 * 8 })
      logDetalle("[YT] yt-dlp actualizado (pip)")
    } catch (e2) {}
  }
}
setInterval(() => { actualizarYtDlpDiario().catch(() => {}) }, 60 * 60 * 1000)
setTimeout(() => { actualizarYtDlpDiario().catch(() => {}) }, 5 * 60 * 1000)
// Levantar el servidor PO token automaticamente si el build esta disponible.
setTimeout(() => { setupPotProvider().catch(() => {}) }, 3000)


const NEXURY_API_BASE = "https://api.nexurywa.xyz"
function nexuryKey() {
  return process.env.NEXURY_API_KEY || process.env.NEXURY_KEY || ""
}
async function nexuryGet(endpoint) {
  const key = nexuryKey()
  if (!key) throw new Error("Falta NEXURY_API_KEY")
  const res = await fetch(`${NEXURY_API_BASE}${endpoint}`, { headers: { "X-API-Key": key } })
  if (!res.ok) throw new Error(`NEXURY HTTP ${res.status}`)
  const json = await res.json()
  if (!json?.status) throw new Error(json?.message || "NEXURY devolvio error")
  return json.data
}
function nexuryDuracionSegundos(texto) {
  const partes = String(texto || "").trim().split(":").map((n) => Number(n))
  if (partes.some((n) => Number.isNaN(n)) || !partes.length) return 0
  if (partes.length === 3) return partes[0] * 3600 + partes[1] * 60 + partes[2]
  if (partes.length === 2) return partes[0] * 60 + partes[1]
  return partes[0] || 0
}

function customApiInfo() {
  try {
    const file = path.join(root, "api-propia.txt")
    if (!fs.existsSync(file)) return null
    const lines = fs
      .readFileSync(file, "utf8")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
    if (!lines[0] || !/^https?:\/\//.test(lines[0])) return null
    return { base: lines[0].replace(/\/+$/, ""), key: lines[1] || null }
  } catch {
    return null
  }
}

function logDetalle(...args) {
  const nivel = String(process.env.LOG_LEVEL || "").trim().toLowerCase()
  const activo = nivel === "debug" || nivel === "verbose" || /^(1|true|on|si|sí)$/i.test(String(process.env.DEBUG_BOT || "").trim())
  if (!activo) return
  console.log(...args)
}

function log(message) {
  logDetalle(`[YT] ${message}`)
}

function removeFile(file) {
  try {
    if (file && fs.existsSync(file)) fs.unlinkSync(file)
  } catch (e) {}
}

async function commandExists(binary) {
  try {
    await execAsync(`command -v ${binary}`, { timeout: 15000 })
    return true
  } catch (e) {
    return false
  }
}

function addToPath(directory) {
  if (!directory) return
  const current = process.env.PATH || ""
  const parts = current.split(path.delimiter).filter(Boolean)
  if (!parts.includes(directory)) {
    process.env.PATH = [directory, ...parts].join(path.delimiter)
  }
}

function pickAsset() {
  if (process.platform === "win32") return "yt-dlp.exe"
  if (process.platform === "darwin") return "yt-dlp_macos"
  if (process.arch === "arm64") return "yt-dlp_linux_aarch64"
  if (process.arch === "arm") return "yt-dlp_linux_armv7l"
  return "yt-dlp_linux"
}

function writeWrapper() {
  if (process.platform === "win32") return
  const wrapper = `#!/bin/sh\nBIN="$(dirname "$0")/${realBinaryName}"\nif [ ! -x "$BIN" ]; then echo "yt-dlp no disponible" >&2; exit 127; fi\n"$BIN" "$@"\n`
  const wrapperPath = path.join(binDir, "yt-dlp")
  fs.writeFileSync(wrapperPath, wrapper)
  try {
    fs.chmodSync(wrapperPath, 0o755)
  } catch (e) {}
}

function downloadFile(url, destination, redirects = 0) {
  return new Promise((resolve, reject) => {
    if (redirects > 6) {
      reject(new Error("demasiadas redirecciones"))
      return
    }
    https
      .get(url, { headers: { "User-Agent": "zenith-bot/1.0" } }, (response) => {
        const status = response.statusCode || 0
        if (status >= 300 && status < 400 && response.headers.location) {
          response.resume()
          resolve(downloadFile(new URL(response.headers.location, url).toString(), destination, redirects + 1))
          return
        }
        if (status !== 200) {
          response.resume()
          reject(new Error(`HTTP ${status}`))
          return
        }
        const writer = fs.createWriteStream(destination)
        response.pipe(writer)
        writer.on("finish", () => resolve(destination))
        writer.on("error", reject)
        response.on("error", reject)
      })
      .on("error", reject)
  })
}

async function downloadYtDlp() {
  fs.mkdirSync(binDir, { recursive: true })
  const asset = pickAsset()
  const url = `https://github.com/yt-dlp/yt-dlp/releases/latest/download/${asset}`
  log(`descargando ${asset}...`)
  await downloadFile(url, realBinaryPath)
  try {
    fs.chmodSync(realBinaryPath, 0o755)
  } catch (e) {}
  await execAsync(`"${realBinaryPath}" --version`, { timeout: 60000 })
  log("yt-dlp descargado")
  return realBinaryPath
}

let ytDlpPromise
function ensureYtDlp() {
  if (ytDlpPromise) return ytDlpPromise
  ytDlpPromise = (async () => {
    try {
      fs.mkdirSync(binDir, { recursive: true })
      const rootBinaryName = process.platform === "win32" ? "yt-dlp.exe" : "yt-dlp"
      const rootBinaryPath = path.join(root, rootBinaryName)
      const candidates = [realBinaryPath, rootBinaryPath]
      for (const candidate of candidates) {
        if (!fs.existsSync(candidate)) continue
        try {
          await execAsync(`"${candidate}" --version`, { timeout: 60000 })
          if (candidate === realBinaryPath) {
            writeWrapper()
            addToPath(binDir)
          }
          log(`yt-dlp OK (${candidate})`)
          return candidate
        } catch (e) {
          if (candidate === realBinaryPath) removeFile(realBinaryPath)
        }
      }
      const systemHasIt = await commandExists("yt-dlp")
      if (!systemHasIt) {
        try {
          await downloadYtDlp()
          writeWrapper()
          addToPath(binDir)
          return realBinaryPath
        } catch (e) {
          log(`no se pudo descargar yt-dlp (${e?.message || e})`)
        }
      }
      if (systemHasIt) {
        log("yt-dlp del sistema OK")
        return "yt-dlp"
      }
      return null
    } catch (e) {
      log(`error preparando yt-dlp: ${e?.message || e}`)
      return null
    }
  })()
  return ytDlpPromise
}

let ffmpegPromise
function ensureFfmpeg() {
  if (ffmpegPromise) return ffmpegPromise
  ffmpegPromise = (async () => {
    try {
      const mod = await import("ffmpeg-static")
      const candidate = mod.default || mod
      if (candidate && fs.existsSync(candidate)) {
        await execAsync(`"${candidate}" -version`, { timeout: 60000 })
        addToPath(path.dirname(candidate))
        log("ffmpeg OK (ffmpeg-static)")
        return candidate
      }
    } catch (e) {}
    if (await commandExists("ffmpeg")) {
      log("ffmpeg del sistema OK")
      return "ffmpeg"
    }
    log("ffmpeg no disponible")
    return null
  })()
  return ffmpegPromise
}

function extractVideoId(value) {
  const text = String(value || "")
  const match =
    text.match(/(?:v=|youtu\.be\/|shorts\/|embed\/|live\/)([A-Za-z0-9_-]{11})/) ||
    text.match(/^([A-Za-z0-9_-]{11})$/)
  return match ? match[1] : null
}

function readCookiesHeader() {
  const txtPath = path.join(root, "cookies.txt")
  const jsonPath = path.join(root, "cookies.json")
  try {
    if (fs.existsSync(txtPath)) {
      const lines = fs.readFileSync(txtPath, "utf8").split("\n")
      const pairs = []
      for (const line of lines) {
        if (!line || line.startsWith("#")) continue
        const parts = line.split("\t")
        if (parts.length >= 7) pairs.push(`${parts[5]}=${parts[6]}`)
      }
      if (pairs.length > 0) return pairs.join("; ")
    }
    if (fs.existsSync(jsonPath)) {
      const data = JSON.parse(fs.readFileSync(jsonPath, "utf8"))
      const list = Array.isArray(data) ? data : Array.isArray(data?.cookies) ? data.cookies : []
      const pairs = list.filter((item) => item && item.name && item.value).map((item) => `${item.name}=${item.value}`)
      return pairs.join("; ")
    }
  } catch (e) {}
  return ""
}

function cookiesHeader() {
  const cookies = readCookiesHeader()
  return cookies ? `${cookies}; CONSENT=YES+cb; SOCS=CAI` : "CONSENT=YES+cb; SOCS=CAI"
}

function browserHeaders(extra = {}) {
  return {
    "User-Agent": YT_UA,
    "Accept-Language": "es-ES,es;q=0.9,en;q=0.8",
    Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    Cookie: cookiesHeader(),
    ...extra
  }
}

function request(url, { method = "GET", headers = {}, body = null, redirects = 0 } = {}) {
  return new Promise((resolve, reject) => {
    if (redirects > 6) {
      reject(new Error("demasiadas redirecciones"))
      return
    }
    const target = new URL(url)
    const payload = body == null ? null : typeof body === "string" ? body : JSON.stringify(body)
    const req = https.request(
      {
        hostname: target.hostname,
        path: `${target.pathname}${target.search}`,
        method,
        headers: {
          ...headers,
          ...(payload ? { "Content-Length": Buffer.byteLength(payload) } : {})
        },
        timeout: 60000
      },
      (res) => {
        const status = res.statusCode || 0
        if (status >= 300 && status < 400 && res.headers.location) {
          res.resume()
          resolve(
            request(new URL(res.headers.location, url).toString(), { method, headers, body, redirects: redirects + 1 })
          )
          return
        }
        const chunks = []
        res.on("data", (chunk) => chunks.push(chunk))
        res.on("end", () =>
          resolve({ status, headers: res.headers, body: Buffer.concat(chunks).toString("utf8") })
        )
      }
    )
    req.on("timeout", () => req.destroy(new Error("timeout")))
    req.on("error", reject)
    if (payload) req.write(payload)
    req.end()
  })
}

function extractJsonAfter(source, marker) {
  const markerIndex = source.indexOf(marker)
  if (markerIndex === -1) return null
  const start = source.indexOf("{", markerIndex)
  if (start === -1) return null
  let depth = 0
  let inString = false
  let escaped = false
  for (let i = start; i < source.length; i++) {
    const char = source[i]
    if (inString) {
      if (escaped) escaped = false
      else if (char === "\\") escaped = true
      else if (char === '"') inString = false
      continue
    }
    if (char === '"') {
      inString = true
      continue
    }
    if (char === "{") depth++
    else if (char === "}") {
      depth--
      if (depth === 0) {
        try {
          return JSON.parse(source.slice(start, i + 1))
        } catch (e) {
          return null
        }
      }
    }
  }
  return null
}

const PLAYER_CLIENTS = [
  {
    name: "WEB_EMBEDDED_PLAYER",
    version: "1.20250310.01.00",
    id: 56,
    ua: YT_UA,
    extra: { clientScreen: "EMBED" },
    thirdParty: { embedUrl: "https://www.youtube.com/" }
  },
  {
    name: "TVHTML5_SIMPLY_EMBEDDED_PLAYER",
    version: "2.0",
    id: 85,
    ua: YT_UA,
    extra: { clientScreen: "EMBED" },
    thirdParty: { embedUrl: "https://www.youtube.com/" }
  },
  {
    name: "ANDROID",
    version: "20.10.38",
    id: 3,
    ua: "com.google.android.youtube/20.10.38 (Linux; U; Android 14) gzip",
    extra: { androidSdkVersion: 34 }
  },
  {
    name: "IOS",
    version: "20.10.4",
    id: 5,
    ua: "com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_1_0 like Mac OS X;)",
    extra: { deviceModel: "iPhone16,2" }
  },
  { name: "MWEB", version: "2.20250310.01.00", id: 2, ua: MOBILE_UA },
  {
    name: "ANDROID_VR",
    version: "1.60.19",
    id: 28,
    ua: "com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12; es_ES) gzip",
    extra: { androidSdkVersion: 32, deviceMake: "Oculus", deviceModel: "Quest 3" }
  }
]

function hasPlayableFormats(player) {
  const streaming = player?.streamingData
  if (!streaming) return false
  const formats = [...(streaming.formats || []), ...(streaming.adaptiveFormats || [])]
  return formats.some((format) => typeof format?.url === "string" && format.url.length > 0)
}

const DEFAULT_API_KEY = "AIzaSyAO_FJ2SlqU8Q4STEHLGCilw_Y9_11qcW8"
let cachedApiKey = null
let cachedVisitorData = null

async function getClientConfig() {
  if (cachedApiKey && cachedVisitorData) return { apiKey: cachedApiKey, visitorData: cachedVisitorData }
  const urls = ["https://www.youtube.com/?hl=es&gl=ES", "https://m.youtube.com/?hl=es&gl=ES"]
  for (const url of urls) {
    try {
      const response = await request(url, { headers: browserHeaders() })
      if (response.status !== 200) continue
      const keyMatch = response.body.match(/"INNERTUBE_API_KEY":"([^"]+)"/)
      const visitorMatch = response.body.match(/"visitorData":"([^"]+)"/)
      if (keyMatch) cachedApiKey = keyMatch[1]
      if (visitorMatch) cachedVisitorData = visitorMatch[1]
      if (cachedApiKey && cachedVisitorData) break
    } catch (e) {}
  }
  if (!cachedApiKey) cachedApiKey = DEFAULT_API_KEY
  return { apiKey: cachedApiKey, visitorData: cachedVisitorData }
}

async function getApiKey() {
  const { apiKey } = await getClientConfig()
  return apiKey
}

async function playerFromEmbedPage(videoId) {
  const urls = [
    `https://www.youtube.com/embed/${videoId}?hl=es&gl=ES`,
    `https://www.youtube-nocookie.com/embed/${videoId}?hl=es&gl=ES`
  ]
  for (const url of urls) {
    try {
      const response = await request(url, { headers: browserHeaders() })
      if (response.status !== 200) continue
      let player = extractJsonAfter(response.body, "ytInitialPlayerResponse")
      if (hasPlayableFormats(player)) return player
      const match = response.body.match(/ytInitialPlayerResponse\s*=\s*(\{.+?\});/s)
      if (match) {
        try {
          const parsed = JSON.parse(match[1])
          if (hasPlayableFormats(parsed)) return parsed
        } catch (e) {}
      }
      if (player) return player
    } catch (e) {}
  }
  return null
}

async function playerFromWatchPage(videoId) {
  const urls = [
    `https://www.youtube.com/watch?v=${videoId}&bpctr=9999999999&has_verified=1&hl=es&gl=ES`,
    `https://m.youtube.com/watch?v=${videoId}&hl=es&gl=ES`
  ]
  let apiKey = null
  for (const url of urls) {
    const response = await request(url, { headers: browserHeaders() })
    if (response.status !== 200) continue
    const player = extractJsonAfter(response.body, "ytInitialPlayerResponse")
    if (!apiKey) {
      const keyMatch = response.body.match(/"INNERTUBE_API_KEY":"([^"]+)"/)
      apiKey = keyMatch ? keyMatch[1] : null
    }
    if (hasPlayableFormats(player)) return { player, apiKey }
    if (player) return { player, apiKey }
  }
  return { player: null, apiKey }
}

async function playerFromInnerTube(videoId, apiKey, client, visitorData) {
  if (!apiKey) throw new Error("sin innertube key")
  const body = {
    context: {
      client: {
        clientName: client.name,
        clientVersion: client.version,
        hl: "es",
        gl: "ES",
        ...(visitorData ? { visitorData } : {}),
        ...(client.extra || {})
      },
      ...(client.thirdParty ? { thirdParty: client.thirdParty } : {})
    },
    videoId,
    contentCheckOk: true,
    racyCheckOk: true
  }
  const response = await request(`https://www.youtube.com/youtubei/v1/player?key=${apiKey}&prettyPrint=false`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "User-Agent": client.ua,
      "X-YouTube-Client-Name": String(client.id),
      "X-YouTube-Client-Version": client.version,
      Origin: "https://www.youtube.com",
      Referer: `https://www.youtube.com/watch?v=${videoId}`,
      ...(visitorData ? { "X-Goog-Visitor-Id": visitorData } : {}),
      Cookie: cookiesHeader()
    },
    body
  })
  if (response.status !== 200) throw new Error(`innertube HTTP ${response.status}`)
  const json = JSON.parse(response.body)
  return json
}

let activeClientUa = YT_UA

async function fetchPlayerData(videoId) {
  try {
    const embedPlayer = await playerFromEmbedPage(videoId)
    if (hasPlayableFormats(embedPlayer)) {
      activeClientUa = YT_UA
      log("formatos vía página de Embed")
      return embedPlayer
    }
  } catch (e) {}

  const { apiKey, visitorData } = await getClientConfig()
  const attempts = []

  for (const client of PLAYER_CLIENTS) {
    try {
      const json = await playerFromInnerTube(videoId, apiKey, client, visitorData)
      if (hasPlayableFormats(json)) {
        activeClientUa = client.ua || YT_UA
        log(`formatos vía cliente ${client.name}`)
        return json
      }
      const status = json?.playabilityStatus?.status || "sin datos"
      const reason = json?.playabilityStatus?.reason || ""
      attempts.push(`${client.name}: ${status}${reason ? ` (${reason.slice(0, 40)})` : ""}`)
    } catch (e) {
      attempts.push(`${client.name}: ${e?.message || e}`)
    }
  }

  const { player } = await playerFromWatchPage(videoId)
  if (hasPlayableFormats(player)) {
    activeClientUa = YT_UA
    log("formatos vía página de YouTube Watch")
    return player
  }
  attempts.push(player ? "página: formatos firmados" : "página: sin player")

  const cookies = readCookiesHeader() ? "" : " · subí cookies.txt para saltar el bloqueo por IP"
  throw new Error(`YouTube bloqueó la descarga (${attempts.slice(0, 4).join(" | ")})${cookies}`)
}

function pickFormats(player, kind) {
  const streaming = player?.streamingData || {}
  const all = [...(streaming.formats || []), ...(streaming.adaptiveFormats || [])]
  const playable = all.filter((format) => typeof format?.url === "string" && format.url.length > 0)

  if (kind === "audio") {
    const audio = playable.filter((format) => String(format.mimeType || "").startsWith("audio/"))
    return [
      ...audio.filter((format) => format.itag === 140),
      ...audio.filter((format) => String(format.mimeType || "").includes("mp4a") && format.itag !== 140),
      ...audio.filter((format) => !String(format.mimeType || "").includes("mp4a"))
    ]
  }

  const videos = playable.filter((format) => String(format.mimeType || "").startsWith("video/"))
  const progressive = videos.filter((format) => format.audioQuality)
  const lowest = videos
    .filter((format) => (format.height || 999) <= 480)
    .sort((a, b) => (a.height || 0) - (b.height || 0))
  return [
    ...videos.filter((format) => format.itag === 18),
    ...progressive.filter((format) => (format.height || 999) <= 480),
    ...lowest,
    ...progressive,
    ...videos
  ]
}

function extensionFor(format, kind) {
  const mime = String(format?.mimeType || "")
  if (kind === "audio") return mime.includes("webm") ? "webm" : "m4a"
  return mime.includes("webm") ? "webm" : "mp4"
}

function downloadStream(url, destination, userAgent = activeClientUa) {
  return new Promise((resolve, reject) => {
    const follow = (target, redirects = 0) => {
      if (redirects > 8) {
        reject(new Error("demasiadas redirecciones"))
        return
      }
      https
        .get(
          target,
          {
            headers: {
              "User-Agent": userAgent || YT_UA,
              Accept: "*/*",
              "Accept-Language": "es-ES,es;q=0.9",
              Referer: "https://www.youtube.com/",
              Cookie: cookiesHeader(),
              Range: "bytes=0-"
            }
          },
          (response) => {
            const status = response.statusCode || 0
            if (status >= 300 && status < 400 && response.headers.location) {
              response.resume()
              follow(new URL(response.headers.location, target).toString(), redirects + 1)
              return
            }
            if (status !== 200 && status !== 206) {
              response.resume()
              reject(new Error(`descarga HTTP ${status}`))
              return
            }
            const writer = fs.createWriteStream(destination)
            response.pipe(writer)
            writer.on("finish", () => {
              const size = fs.existsSync(destination) ? fs.statSync(destination).size : 0
              if (size < 20000) {
                removeFile(destination)
                reject(new Error(`archivo invalido (${size} bytes)`))
                return
              }
              const fd = fs.openSync(destination, "r")
              const headBuffer = Buffer.alloc(200)
              const readBytes = fs.readSync(fd, headBuffer, 0, 200, 0)
              fs.closeSync(fd)
              const head = headBuffer.slice(0, readBytes).toString("utf8")
              if (head.trim().startsWith("<")) {
                removeFile(destination)
                reject(new Error("la respuesta no es un archivo de media"))
                return
              }
              resolve(destination)
            })
            writer.on("error", reject)
            response.on("error", reject)
          }
        )
        .on("error", reject)
    }
    follow(url)
  })
}

async function extractAudioFromVideo(videoPath, outputPath) {
  const ffmpeg = await ensureFfmpeg()
  if (!ffmpeg) throw new Error("ffmpeg no disponible")
  const binary = ffmpeg === "ffmpeg" ? "ffmpeg" : `"${ffmpeg}"`
  await conFfmpeg(async () => execAsync(`${binary} -y -i "${videoPath}" -vn -c:a copy "${outputPath}"`, {
    timeout: 180000,
    maxBuffer: 1024 * 1024 * 8
  }))
  removeFile(videoPath)
  return outputPath
}

async function mergeWithAudio(videoPath, audioPath, outputPath) {
  const ffmpeg = await ensureFfmpeg()
  if (!ffmpeg) throw new Error("ffmpeg no disponible")
  const binary = ffmpeg === "ffmpeg" ? "ffmpeg" : `"${ffmpeg}"`
  await conFfmpeg(async () => execAsync(
    `${binary} -y -i "${videoPath}" -i "${audioPath}" -c copy -movflags +faststart "${outputPath}"`,
    { timeout: 180000, maxBuffer: 1024 * 1024 * 8 }
  ))
  removeFile(videoPath)
  removeFile(audioPath)
  return outputPath
}

async function scraperDownload(videoId, kind, prefix) {
  const player = await fetchPlayerData(videoId)
  const formats = pickFormats(player, kind)
  if (formats.length === 0) throw new Error("scraping sin formato utilizable")

  const errors = []
  for (const format of formats.slice(0, 5)) {
    const destination = path.join(root, `${prefix}.${extensionFor(format, kind)}`)
    try {
      if (kind === "audio") {
        await downloadStream(format.url, destination)
        return destination
      }

      const videoOnly = !format.audioQuality
      if (!videoOnly) {
        await downloadStream(format.url, destination)
        return destination
      }

      const audioFormat = pickFormats(player, "audio")[0]
      if (!audioFormat) {
        await downloadStream(format.url, destination)
        return destination
      }

      const videoTmp = path.join(root, `${prefix}_v.${extensionFor(format, "video")}`)
      const audioTmp = path.join(root, `${prefix}_a.${extensionFor(audioFormat, "audio")}`)
      await downloadStream(format.url, videoTmp)
      await downloadStream(audioFormat.url, audioTmp)
      const merged = path.join(root, `${prefix}.mp4`)
      try {
        await mergeWithAudio(videoTmp, audioTmp, merged)
        return merged
      } catch (e) {
        fs.renameSync(videoTmp, destination)
        removeFile(audioTmp)
        return destination
      }
    } catch (e) {
      errors.push(`itag ${format.itag}: ${e?.message || e}`)
      removeFile(destination)
      removeFile(path.join(root, `${prefix}_v.${extensionFor(format, "video")}`))
      removeFile(path.join(root, `${prefix}_a.${extensionFor(format, "audio")}`))
    }
  }

  if (kind === "audio") {
    for (const videoFormat of pickFormats(player, "video").slice(0, 3)) {
      const source = path.join(root, `${prefix}_src.${extensionFor(videoFormat, "video")}`)
      try {
        await downloadStream(videoFormat.url, source)
        const output = path.join(root, `${prefix}.m4a`)
        await extractAudioFromVideo(source, output)
        log("audio extraído del video con ffmpeg")
        return output
      } catch (e) {
        errors.push(`audio desde video ${videoFormat.itag}: ${e?.message || e}`)
        removeFile(source)
      }
    }
  }

  throw new Error(errors.slice(0, 3).join(" | ") || "scraping no pudo descargar")
}

function formatFor(kind) {
  return kind === "audio"
    ? '-f "ba[ext=m4a]/ba/b"'
    : '-f "bv*[height<=480][vcodec^=avc1]+ba[ext=m4a]/b[height<=480][ext=mp4]/b[height<=480]/b"'
}

function cookiesFlag() {
  const cookiesPath = path.join(root, "cookies.txt")
  return fs.existsSync(cookiesPath) ? `--cookies "${cookiesPath}"` : ""
}

const POT_VERSION = "2.0.2"
const POT_PORT = 4416
const potSetupPromise = { current: null }

function sleepMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function pingPotServer() {
  try {
    const response = await fetch(`http://127.0.0.1:${POT_PORT}/ping`, { signal: AbortSignal.timeout(3000) })
    return response.ok
  } catch (e) {
    return false
  }
}

function ytDlpPluginsDir() {
  if (process.platform === "win32") {
    return path.join(process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming"), "yt-dlp", "plugins")
  }
  return path.join(os.homedir(), ".config", "yt-dlp", "plugins")
}

async function setupPotProvider() {
  if (potSetupPromise.current) return potSetupPromise.current
  potSetupPromise.current = (async () => {
    try {
      if (await pingPotServer()) {
        log("servidor PO Token ya está corriendo")
        return true
      }

      const serverDir = path.join(root, "pot_provider", "server")
      let buildMain = path.join(root, "pot_provider", "build", "main.js")
      if (!fs.existsSync(buildMain)) buildMain = path.join(serverDir, "build", "main.js")
      let potCwd = path.join(root, "pot_provider")
      if (fs.existsSync(buildMain) && buildMain.includes(path.join("pot_provider", "server"))) potCwd = serverDir
      if (!fs.existsSync(buildMain)) {
        const srcMain = path.join(serverDir, "src", "main.ts")
        if (!fs.existsSync(srcMain)) {
          log("pot_provider server no encontrado en el repo; capa PO Token omitida")
          return false
        }
        log("compilando servidor PO Token (primera vez)...")
        if (!fs.existsSync(path.join(serverDir, "node_modules", "express"))) {
          await execAsync("npm install --include=dev --no-audit --no-fund", { cwd: serverDir, timeout: 900000, maxBuffer: 1024 * 1024 * 8 })
        }
        await execAsync("npx tsc", { cwd: serverDir, timeout: 600000, maxBuffer: 1024 * 1024 * 8 })
        buildMain = path.join(serverDir, "build", "main.js")
        potCwd = serverDir
        if (!fs.existsSync(buildMain)) {
          log("no se pudo compilar el servidor PO Token; capa omitida")
          return false
        }
      }

      const pluginsDir = ytDlpPluginsDir()
      fs.mkdirSync(pluginsDir, { recursive: true })
      const pluginZip = path.join(pluginsDir, "bgutil-ytdlp-pot-provider.zip")
      if (!fs.existsSync(pluginZip)) {
        log("descargando plugin PO Token para yt-dlp...")
        await downloadFile(
          `https://github.com/Brainicism/bgutil-ytdlp-pot-provider/releases/download/${POT_VERSION}/bgutil-ytdlp-pot-provider.zip`,
          pluginZip
        )
      }

      if (!fs.existsSync(path.join(potCwd, "node_modules", "express"))) {
        log("instalando dependencias del servidor PO Token (solo la primera vez)...")
        await execAsync("npm install --include=dev --no-audit --no-fund", { cwd: potCwd, timeout: 600000, maxBuffer: 1024 * 1024 * 8 })
      }

      const child = spawn(process.execPath, [buildMain, "--port", String(POT_PORT)], {
        cwd: potCwd,
        detached: true,
        stdio: "ignore"
      })
      child.unref()
      for (let i = 0; i < 20; i++) {
        if (await pingPotServer()) {
          log("servidor PO Token listo en 127.0.0.1:" + POT_PORT)
          return true
        }
        await sleepMs(1500)
      }
      log("el servidor PO Token no respondió")
      return false
    } catch (e) {
      log(`capa PO Token no disponible: ${e?.message || e}`)
      return false
    }
  })()
  return potSetupPromise.current
}

let jsRuntimeFlagPromise = null

function jsRuntimeFlag(binary) {
  if (!jsRuntimeFlagPromise) {
    jsRuntimeFlagPromise = (async () => {

      const base = path.basename(String(process.execPath || "")).toLowerCase()
      if (!base.includes("node")) return ""
      const flag = `--js-runtimes "node:${process.execPath}"`
      try {
        await execAsync(`"${binary}" ${flag} --version`, { timeout: 60000 })
        return flag
      } catch {
        return ""
      }
    })()
  }
  return jsRuntimeFlagPromise
}

async function ytDlpAttempt(binary, kind, videoId, filePrefix, output, cookies, ffmpegFlag, client, timeoutMs = 120000) {
  const parts = [`"${binary}"`, formatFor(kind)]
  if (kind !== "audio") parts.push("--merge-output-format mp4")
  const jsFlag = await jsRuntimeFlag(binary)
  if (jsFlag) parts.push(jsFlag)
  if (client) parts.push(`--extractor-args "youtube:player_client=${client}"`)
  if (cookies) parts.push(cookies)
  if (ffmpegFlag) parts.push(ffmpegFlag)
  parts.push("--no-playlist --no-progress --no-warnings --geo-bypass --no-mtime --retries 2 --fragment-retries 2 --socket-timeout 15 --concurrent-fragments 4")
  parts.push(`-o "${output}" "https://www.youtube.com/watch?v=${videoId}"`)
  try {
    await conFfmpeg(async () => execAsync(parts.join(" "), { timeout: timeoutMs, maxBuffer: 1024 * 1024 * 16 }))
  } catch (e) {

    const hay = fs.existsSync(root)
      ? fs.readdirSync(root).some((name) => name.startsWith(`${filePrefix}.`) && !name.endsWith(".part") && !name.endsWith(".ytdl"))
      : false
    if (!hay) throw e
  }
  const nameMatch = fs
    .readdirSync(root)
    .filter((name) => name.startsWith(`${filePrefix}.`) && !name.endsWith(".part") && !name.endsWith(".ytdl"))
    .sort((a, b) => fs.statSync(path.join(root, b)).mtimeMs - fs.statSync(path.join(root, a)).mtimeMs)
  if (nameMatch.length > 0) return path.join(root, nameMatch[0])
  return null
}

async function ytDlpDownload(videoId, kind, prefix) {
  const binary = await ensureYtDlp()
  if (!binary) throw new Error("yt-dlp no disponible")
  const output = path.join(root, `${prefix}.%(ext)s`)
  const cookies = cookiesFlag()
  const ffmpeg = await ensureFfmpeg()
  const ffmpegFlag = ffmpeg && ffmpeg !== "ffmpeg" ? `--ffmpeg-location "${ffmpeg}"` : ""

  const intentos = [
    { client: null, timeoutMs: 90000 },
    { client: "android_vr", timeoutMs: 45000 },
    { client: "tv", timeoutMs: 45000 }
  ]
  for (const intento of intentos) {
    try {
      const found = await ytDlpAttempt(binary, kind, videoId, prefix, output, cookies, ffmpegFlag, intento.client, intento.timeoutMs)
      if (found) {
        log(`descarga OK con yt-dlp (cliente ${intento.client || "automatico"})`)
        return found
      }
    } catch (e) {}
  }

  throw new Error("yt-dlp no pudo descargar (YouTube pidió verificación)")
}

function cleanPrefix(prefix) {
  for (const name of fs.readdirSync(root)) {
    if (name.startsWith(prefix)) removeFile(path.join(root, name))
  }
}

const YT_TMP_DIR = path.join(root, "yt-tmp")
const ALTURA_MAXIMA_LOCAL = 1080
const TAMANO_MAXIMO_LOCAL = "1900M"
const TIMEOUT_DESCARGA_LOCAL = 35 * 60 * 1000

function limpiarYtTmp(prefijo) {
  try {
    if (!fs.existsSync(YT_TMP_DIR)) return
    for (const nombre of fs.readdirSync(YT_TMP_DIR)) {
      if (!prefijo) continue
      if (nombre.startsWith(prefijo)) removeFile(path.join(YT_TMP_DIR, nombre))
    }
  } catch {}
}

let jsRuntimeLocalOk = null
async function soportaJsRuntimeLocal(binary) {
  if (jsRuntimeLocalOk !== null) return jsRuntimeLocalOk
  try {
    await execAsync(`"${binary}" --js-runtimes "node:${process.execPath}" --version`, { timeout: 60000 })
    jsRuntimeLocalOk = true
  } catch {
    jsRuntimeLocalOk = false
  }
  return jsRuntimeLocalOk
}

function urlLocalDe(consulta, videoId) {
  if (videoId) return `https://www.youtube.com/watch?v=${videoId}`
  const texto = String(consulta || "").trim()
  return /^https?:\/\//i.test(texto) ? texto : `ytsearch1:${texto}`
}

async function intentoLocal(binary, url, destino, extras) {
  const altura = Math.min(ALTURA_MAXIMA_LOCAL, Number(extras?.alturaMaxima) || ALTURA_MAXIMA_LOCAL)
  const selector = String(extras?.formato || "").trim() ||
    `bv*[height<=${altura}][vcodec^=avc1][ext=mp4]+ba[ext=m4a]/bv*[height<=${altura}][vcodec^=avc1]+ba[ext=m4a]/bv*[height<=${altura}][vcodec^=avc1]+ba/bv*[height<=${altura}]+ba/b[height<=${altura}]/b`
  const args = [
    "-f", selector,
    "--merge-output-format", "mp4",
    "--max-filesize", TAMANO_MAXIMO_LOCAL,
    "--no-playlist", "--no-warnings", "--geo-bypass", "--no-mtime", "--no-simulate", "--user-agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    "--retries", "1", "--fragment-retries", "1", "--socket-timeout", "10",
    "--no-check-formats",
    "--concurrent-fragments", "8",
    "--newline", "--progress",
    "--print", "after_move:filepath",
    "--print", "json",
    "-o", destino,
    url
  ]
  if (await soportaJsRuntimeLocal(binary)) args.splice(args.length - 1, 0, "--js-runtimes", `node:${process.execPath}`)
  if (extras?.cliente) args.splice(args.length - 1, 0, "--extractor-args", `youtube:player_client=${extras.cliente}`)
  if (extras?.cookies) args.splice(args.length - 1, 0, "--cookies", extras.cookies)
  const ffmpeg = await ensureFfmpeg()
  if (ffmpeg && ffmpeg !== "ffmpeg") args.splice(args.length - 1, 0, "--ffmpeg-location", ffmpeg)

  return await new Promise((resolve, reject) => {
    if (extras?.noCheckFormats === false) {
      const idx = args.indexOf("--no-check-formats")
      if (idx !== -1) args.splice(idx, 1)
    }
    const child = spawn(binary, args, { cwd: root, stdio: ["ignore", "pipe", "pipe"] })
    let restante = ""
    let stderrTodo = ""
    let titulo = null
    let rutaImpresa = null
    let excedeTamano = false
    const timer = setTimeout(() => {
      try { child.kill("SIGKILL") } catch {}
    }, TIMEOUT_DESCARGA_LOCAL)
    const tratarLinea = (linea) => {
      const l = linea.trim()
      if (!l) return
      if (l.startsWith("{")) {
        try {
          const j = JSON.parse(l)
          titulo = j?.title || titulo
        } catch {}
        return
      }
      if (l.includes("larger than max-filesize") || l.includes("File is larger than")) {
        excedeTamano = true
        return
      }
      if (/^\[download\]\s+[\d.]+%/.test(l)) {
        const mPct = l.match(/^\[download\]\s+([\d.]+)%/)
        if (mPct && extras?.onProgreso) {
          try { extras.onProgreso(Number(mPct[1])) } catch {}
        }
        return
      }
      if (!l.startsWith("[")) {

        rutaImpresa = l
      }
    }
    child.stdout.on("data", (d) => {
      restante += d.toString()
      let idx
      while ((idx = restante.indexOf("\n")) >= 0) {
        const linea = restante.slice(0, idx)
        restante = restante.slice(idx + 1)
        tratarLinea(linea)
      }
    })
    child.stderr.on("data", (d) => {
      stderrTodo = (stderrTodo + d.toString()).slice(-4000)
    })
    child.on("error", (e) => {
      clearTimeout(timer)
      reject(e)
    })
    child.on("exit", (code) => {
      clearTimeout(timer)
      if (restante.trim()) tratarLinea(restante)
      logDetalle(`[PLAY2] yt-dlp terminó con código ${code}, stderr: ${String(stderrTodo || "").slice(-4000).replace(/\n/g, " | ")}`)
      if (code !== 0) logDetalle(`[PLAY2] yt-dlp stderr completo:\n${String(stderrTodo || "").slice(-4000)}`)
      if (code === 0 && !excedeTamano) {
        resolve({ ruta: rutaImpresa, titulo })
        return
      }
      const cola = stderrTodo.split("\n").filter((l) => l.trim() && !l.startsWith("WARNING")).slice(-2).join(" ").trim()
      if (excedeTamano) reject(new Error("el video pesa mas de 1.9 GB y WhatsApp no acepta archivos tan grandes"))
      else reject(new Error(cola || `yt-dlp salio con codigo ${code}`))
    })
  })
}

function resolverArchivoLocal(rutaImpresa, prefijo) {
  let ruta = rutaImpresa
  try {
    if (!ruta || !fs.existsSync(ruta)) {
      const candidatos = fs
        .readdirSync(YT_TMP_DIR)
        .filter((n) => n.startsWith(prefijo) && !n.endsWith(".part") && !n.endsWith(".ytdl"))
        .map((n) => path.join(YT_TMP_DIR, n))
        .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)
      ruta = candidatos[0] || null
    }
  } catch {
    ruta = null
  }
  if (!ruta || !fs.existsSync(ruta)) throw new Error("yt-dlp termino pero no dejo el archivo en disco")
  const tamano = fs.statSync(ruta).size
  if (tamano < 1024) throw new Error("el archivo bajado es demasiado chico para ser un video")
  if (tamano > 1900 * 1024 * 1024) {
    removeFile(ruta)
    throw new Error("el video pesa mas de 1.9 GB y WhatsApp no acepta archivos tan grandes")
  }
  return { archivo: ruta, tamano }
}

let descargaLocalActiva = false

function limpiarViejosYtTmp() {
  try {
    if (!fs.existsSync(YT_TMP_DIR)) return
    const corte = Date.now() - 60 * 60 * 1000
    for (const nombre of fs.readdirSync(YT_TMP_DIR)) {
      try {
        const ruta = path.join(YT_TMP_DIR, nombre)
        if (fs.statSync(ruta).mtimeMs < corte) removeFile(ruta)
      } catch {}
    }
  } catch {}
}

function espacioLibreYtTmp() {
  try {
    if (typeof fs.statfsSync !== "function") return null
    const st = fs.statfsSync(YT_TMP_DIR)
    return Number(st.bavail) * Number(st.bsize)
  } catch {
    return null
  }
}

export async function descargarVideoLocal(consulta, opciones = {}) {
  const tope = Date.now() + 5 * 60 * 1000
  while (descargaLocalActiva && Date.now() < tope) await new Promise((r) => setTimeout(r, 1000))
  descargaLocalActiva = true
  try {
    return await descargarVideoLocalInterno(consulta, opciones)
  } finally {
    descargaLocalActiva = false
  }
}

async function descargarVideoLocalInterno(consulta, opciones = {}) {
  fs.mkdirSync(YT_TMP_DIR, { recursive: true })
  limpiarViejosYtTmp()
  const libre = espacioLibreYtTmp()
  if (libre !== null && libre < 3 * 1024 * 1024 * 1024) {
    throw new Error(`no hay espacio en disco para descargar (libres ${(libre / 1024 / 1024 / 1024).toFixed(1)} GB)`)
  }
  const r = await descargarConCapas(consulta, "video", opciones)
  const tamano = fs.statSync(r.archivo).size
  return { archivo: r.archivo, tamano, titulo: r.titulo || "" }
}

const INVIDIOUS_INSTANCES = [
  "https://yt.chocolatemoo53.com",
  "https://invidious.tiekoetter.com"
]
const PIPED_INSTANCES = [
  "https://pipedapi.kavin.rocks",
  "https://pipedapi.leptons.xyz",
  "https://pipedapi.r4fo.com"
]

async function descargarUrlAArchivo(url, destino, timeoutMs = 120000) {
  let res
  try {
    res = await fetch(url, { headers: { "User-Agent": YT_UA }, signal: AbortSignal.timeout(timeoutMs) })
  } catch (e) {
    throw new Error(/timeout|aborted/i.test(String(e?.name || e?.message || e)) ? `descarga timeout ${Math.round(timeoutMs / 1000)}s` : `descarga red: ${String(e?.message || e).slice(0, 150)}`)
  }
  if (!res.ok) {
    const body = await res.text().catch(() => "")
    const err = new Error(`descarga HTTP ${res.status}${body ? `: ${body.replace(/\s+/g, " ").slice(0, 160)}` : ""}`)
    err.status = res.status
    throw err
  }
  const writer = fs.createWriteStream(destino)
  await pipeline(Readable.fromWeb(res.body), writer)
  if (!fs.existsSync(destino) || fs.statSync(destino).size < 1024) { removeFile(destino); throw new Error("archivo vacio") }
  return destino
}

async function descargarViaGifted(videoId, tipo, prefijo) {
  const esAudio = tipo === "audio"
  const quality = esAudio ? "360" : "360"
  const apiUrl = `https://yt.gifted.co.ke/api/dl?url=${encodeURIComponent("https://www.youtube.com/watch?v=" + videoId)}&quality=${quality}`
  let res
  try {
    res = await fetch(apiUrl, { headers: { "User-Agent": YT_UA, Accept: "application/json" }, signal: AbortSignal.timeout(12000) })
  } catch (e) {
    const err = new Error(e?.name === "TimeoutError" || /aborted|timeout/i.test(String(e?.message || e)) ? "timeout 12s sin respuesta" : `red: ${String(e?.message || e)}`)
    throw err
  }
  if (!res.ok) {
    const body = await res.text().catch(() => "")
    const err = new Error(`HTTP ${res.status}${body ? `: ${body.replace(/\s+/g, " ").slice(0, 220)}` : ""}`)
    err.status = res.status
    throw err
  }
  const json = await res.json().catch((e) => { throw new Error(`respuesta no JSON: ${String(e?.message || e).slice(0, 120)}`) })
  const r = json?.results
  if (!r) throw new Error(`sin resultados: ${JSON.stringify(json).slice(0, 200)}`)
  const titulo = r?.title || ""
  if (esAudio) {
    const url = r?.download?.audioUrl || r?.streaming?.audioUrl
    if (!url) throw new Error("sin audio url")
    const dest = path.join(YT_TMP_DIR, `${prefijo}_gifted.m4a`)
    removeFile(dest)
    await descargarUrlAArchivo(url, dest, 25000)
    if (!esMediaReal(dest, "audio")) { removeFile(dest); throw new Error("no es audio real") }
    logDetalle(`[CAPAS] layer4 OK via gifted (audio)`)
    return { archivo: dest, titulo, httpStatus: res.status }
  }
  const vUrl = r?.download?.videoUrl || r?.streaming?.videoUrl
  const aUrl = r?.download?.audioUrl || r?.streaming?.audioUrl
  if (!vUrl || !aUrl) throw new Error("sin urls de video/audio")
  const vFile = path.join(YT_TMP_DIR, `${prefijo}_gifted_v.mp4`)
  const aFile = path.join(YT_TMP_DIR, `${prefijo}_gifted_a.m4a`)
  const out = path.join(YT_TMP_DIR, `${prefijo}_gifted.mp4`)
  removeFile(vFile); removeFile(aFile); removeFile(out)
  await descargarUrlAArchivo(vUrl, vFile, 25000)
  await descargarUrlAArchivo(aUrl, aFile, 25000)
  if (!esMediaReal(vFile, "video")) { removeFile(vFile); removeFile(aFile); throw new Error("video invalido") }
  const ffmpeg = await ensureFfmpeg()
  if (!ffmpeg) {
    logDetalle(`[CAPAS] layer4 OK via gifted (video-only, sin ffmpeg)`)
    return { archivo: vFile, titulo, httpStatus: res.status }
  }
  const bin = ffmpeg === "ffmpeg" ? "ffmpeg" : `"${ffmpeg}"`
  await execAsync(`${bin} -y -i "${vFile}" -i "${aFile}" -c copy -movflags +faststart "${out}"`, { timeout: 180000, maxBuffer: 1024 * 1024 * 8 })
  removeFile(vFile); removeFile(aFile)
  if (!fs.existsSync(out)) throw new Error("merge fallo")
  logDetalle(`[CAPAS] layer4 OK via gifted (video)`)
  return { archivo: out, titulo, httpStatus: res.status }
}

const TIOO_BACKENDS = [
  "https://backend3.tioo.eu.org",
  "https://backend4.tioo.eu.org",
  "https://backend2.tioo.eu.org",
  "https://backend1.tioo.eu.org"
]

// Cooldown en memoria por proveedor: si devuelve 429 o 503, se saltea 120s.
const COOLDOWN_PROVEEDOR_MS = 120 * 1000
const cooldownProveedores = new Map()
function proveedorEnCooldown(nombre) {
  const hasta = cooldownProveedores.get(nombre)
  if (!hasta) return 0
  if (hasta <= Date.now()) {
    cooldownProveedores.delete(nombre)
    return 0
  }
  return hasta
}
function marcarCooldownProveedor(nombre, status) {
  if (status === 429 || status === 503) {
    const hasta = Date.now() + COOLDOWN_PROVEEDOR_MS
    cooldownProveedores.set(nombre, hasta)
    logDetalle(`[CAPAS] ${nombre} en cooldown 120s por HTTP ${status}`)
    return true
  }
  return false
}
function nombreTioo(base) {
  return (base.match(/backend\d+/) || [base])[0]
}

async function descargarViaTioo(videoId, tipo, prefijo, backendBase) {
  const esAudio = tipo === "audio"
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 25000)
  try {
    let res
    try {
      res = await fetch(`${backendBase}/api/downloader/youtube?url=${encodeURIComponent("https://www.youtube.com/watch?v=" + videoId)}`, { headers: { "User-Agent": YT_UA, Accept: "application/json" }, signal: controller.signal })
    } catch (e) {
      const err = new Error(/abort/i.test(String(e?.name || e?.message || "")) ? "timeout 25s sin respuesta" : `red: ${String(e?.message || e).slice(0, 150)}`)
      throw err
    }
    if (!res.ok) {
      const body = await res.text().catch(() => "")
      const err = new Error(`HTTP ${res.status}${body ? `: ${body.replace(/\s+/g, " ").slice(0, 220)}` : ""}`)
      err.status = res.status
      throw err
    }
    const json = await res.json().catch((e) => { throw new Error(`respuesta no JSON: ${String(e?.message || e).slice(0, 120)}`) })
    if (!json?.status) throw new Error(json?.message || `sin status: ${JSON.stringify(json).slice(0, 200)}`)
    const url = esAudio ? json?.mp3 : json?.mp4
    if (!url) throw new Error("sin url")
    const idx = (backendBase.match(/backend(\d+)/) || [])[1] || "x"
    const dest = path.join(YT_TMP_DIR, `${prefijo}_tioo${idx}.${esAudio ? "mp3" : "mp4"}`)
    removeFile(dest)
    await descargarUrlAArchivo(url, dest, 25000)
    if (!esMediaReal(dest, esAudio ? "audio" : "video")) { removeFile(dest); throw new Error("no es media real") }
    logDetalle(`[CAPAS] layer4 OK via tioo ${backendBase}`)
    return { archivo: dest, titulo: json?.title || "", httpStatus: res.status }
  } finally {
    clearTimeout(timer)
  }
}

async function descargarViaApiExterna(videoId, tipo, prefijo, maxHeight) {
  if (!videoId) throw new Error("sin videoId")
  const esAudio = tipo === "audio"
  const errores = []
  // Primero los backends tioo, de mas rapido a mas lento (timeout 25s cada uno).
  for (const base of TIOO_BACKENDS) {
    const nombre = nombreTioo(base)
    if (proveedorEnCooldown(nombre)) {
      errores.push(`tioo ${nombre}: en cooldown`)
      continue
    }
    try {
      const r = await descargarViaTioo(videoId, tipo, prefijo, base)
      return { ...r, proveedor: `tioo ${base}` }
    } catch (e) {
      marcarCooldownProveedor(nombre, e?.status)
      errores.push(`tioo ${nombre}: ${String(e?.message || e).slice(0, 200)}`)
    }
  }
  // Ultimo intento externo: API gifted (timeout 12s).
  if (proveedorEnCooldown("gifted")) {
    errores.push("gifted: en cooldown")
  } else {
    try {
      const r = await descargarViaGifted(videoId, tipo, prefijo)
      return { ...r, proveedor: "gifted" }
    } catch (e) {
      marcarCooldownProveedor("gifted", e?.status)
      errores.push(`gifted: ${String(e?.message || e).slice(0, 200)}`)
    }
  }
  // Invidious
  for (let i = 0; i < INVIDIOUS_INSTANCES.length; i++) {
    const instance = INVIDIOUS_INSTANCES[i]
    try {
      const res = await fetch(`${instance}/api/v1/videos/${videoId}`, { headers: { "User-Agent": YT_UA }, signal: AbortSignal.timeout(20000) })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const json = await res.json()
      const streams = Array.isArray(json?.formatStreams) ? json.formatStreams : []
      let chosen = streams.find((s) => /mp4/i.test(String(s?.container || s?.type || "")) && /720|480|360/i.test(String(s?.quality || s?.qualityLabel || "")))
      if (!chosen) chosen = streams.find((s) => /mp4/i.test(String(s?.container || s?.type || "")))
      if (!chosen?.url) throw new Error("sin stream combinado")
      const dest = path.join(YT_TMP_DIR, `${prefijo}_inv${i}.${esAudio ? "m4a" : "mp4"}`)
      removeFile(dest)
      await descargarUrlAArchivo(chosen.url, dest, 20000)
      if (!esMediaReal(dest, esAudio ? "audio" : "video")) throw new Error("no es media real")
      logDetalle(`[CAPAS] layer4 OK via Invidious ${instance}`)
      return { archivo: dest, titulo: json?.title || "", httpStatus: res.status, proveedor: `invidious ${instance}` }
    } catch (e) {
      errores.push(`invidious ${instance}: ${String(e?.message || e).slice(0, 80)}`)
    }
  }
  // Piped
  for (let i = 0; i < PIPED_INSTANCES.length; i++) {
    const instance = PIPED_INSTANCES[i]
    try {
      const res = await fetch(`${instance}/streams/${videoId}`, { headers: { "User-Agent": YT_UA }, signal: AbortSignal.timeout(20000) })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const json = await res.json()
      const videoStreams = Array.isArray(json?.videoStreams) ? json.videoStreams : []
      const combined = videoStreams.filter((s) => s?.videoOnly === false)
      let chosen = combined.find((s) => /mp4/i.test(String(s?.mimeType || s?.format || "")))
      if (!chosen && combined.length) chosen = combined[0]
      if (!chosen?.url) throw new Error("sin stream combinado")
      const dest = path.join(YT_TMP_DIR, `${prefijo}_piped${i}.mp4`)
      removeFile(dest)
      await descargarUrlAArchivo(chosen.url, dest, 20000)
      if (!esMediaReal(dest, "video")) throw new Error("no es media real")
      logDetalle(`[CAPAS] layer4 OK via Piped ${instance}`)
      return { archivo: dest, titulo: json?.title || "", httpStatus: res.status, proveedor: `piped ${instance}` }
    } catch (e) {
      errores.push(`piped ${instance}: ${String(e?.message || e).slice(0, 80)}`)
    }
  }
  // Respaldo final: scraping directo (InnerTube) sin yt-dlp.
  try {
    const archivo = await scraperDownload(videoId, tipo, prefijo)
    if (archivo && fs.existsSync(archivo)) {
      logDetalle(`[CAPAS] layer4 OK via scraper directo`)
      return { archivo, titulo: "", proveedor: "scraper" }
    }
  } catch (e) {
    errores.push(`scraper: ${String(e?.message || e).slice(0, 80)}`)
  }
  throw new Error(errores.join(" | ").slice(0, 1200) || "APIs externas fallaron")
}

async function ejecutarYtDlpCapa({ binary, url, destino, prefijo, formato, cliente, useCookies, usePot, timeoutMs, tipo }) {
  const args = [
    "-f", formato,
    "--no-playlist", "--no-progress", "--no-warnings", "--geo-bypass", "--no-mtime",
    "--retries", "2", "--fragment-retries", "2", "--socket-timeout", "15",
    "--no-simulate",
    "--print", "after_move:filepath",
    "--print", "after_move:title"
  ]
  if (tipo !== "audio") args.push("--merge-output-format", "mp4")
  const base = path.basename(String(process.execPath || "")).toLowerCase()
  if (base.includes("node")) args.push("--js-runtimes", `node:${process.execPath}`)
  // Impersonación de navegador (curl_cffi) para evitar detección de bot.
  args.push("--impersonate", "chrome")
  if (cliente) args.push("--extractor-args", `youtube:player_client=${cliente}`)
  if (useCookies) {
    const cp = path.join(root, "cookies.txt")
    if (fs.existsSync(cp)) args.push("--cookies", cp)
  }
  if (usePot) {
    await setupPotProvider()
    args.push("--extractor-args", `youtubepot-bgutilhttp:base_url=http://127.0.0.1:${POT_PORT}`)
  }
  const ffmpeg = await ensureFfmpeg()
  if (ffmpeg && ffmpeg !== "ffmpeg") args.push("--ffmpeg-location", ffmpeg)
  args.push("-o", destino, url)
  const cmd = [`"${binary}"`, ...args.map((a) => `"${String(a).replace(/"/g, '\\"')}"`)].join(" ")
  let stdout = ""
  let stderr = ""
  try {
    const r = await execAsync(cmd, { timeout: timeoutMs, maxBuffer: 1024 * 1024 * 16 })
    stdout = String(r?.stdout || "")
    stderr = String(r?.stderr || "")
  } catch (e) {
    stdout = String(e?.stdout || "")
    stderr = String(e?.stderr || e?.message || e)
    if (!String(stderr || "").trim() && (e?.killed || e?.signal)) stderr = `timeout ${timeoutMs}ms (proceso terminado)`
    const err = new Error(stderr || e?.message || "yt-dlp fallo")
    err.stderr = stderr
    const msg = String(stderr || e?.message || e)
    if (/Sign in to confirm you.{0,5}re not a bot|LOGIN_REQUIRED/i.test(msg)) {
      marcarYtDlpBloqueado()
    }
    throw err
  }
  const lineas = stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  let archivo = lineas.find((l) => fs.existsSync(l)) || null
  const titulo = lineas.find((l) => l !== archivo && !fs.existsSync(l)) || ""
  if (!archivo) {
    const candidatos = fs
      .readdirSync(YT_TMP_DIR)
      .filter((n) => n.startsWith(prefijo) && !n.endsWith(".part") && !n.endsWith(".ytdl"))
      .map((n) => path.join(YT_TMP_DIR, n))
      .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)
    archivo = candidatos[0] || null
  }
  if (!archivo || !fs.existsSync(archivo)) {
    const err = new Error(stderr || "yt-dlp no dejo el archivo en disco")
    err.stderr = stderr
    if (/Sign in to confirm you.{0,5}re not a bot|LOGIN_REQUIRED/i.test(String(stderr))) marcarYtDlpBloqueado()
    throw err
  }
  return { archivo, titulo, stderr }
}

async function descargarConCapas(consulta, tipo, opciones = {}) {
  const forceFail = !!(opciones?.forceYtdlpFail || process.env.FORCE_YTDLP_FAIL === "1")
  const trace = Array.isArray(opciones?.trace) ? opciones.trace : null
  const ignorarBloqueo = !!opciones?.ignorarBloqueo
  const saltada = (n) => !ignorarBloqueo && capaSaltada(n)
  const traza = (entrada) => { if (trace) trace.push(entrada) }
  const esAudio = tipo === "audio"
  const videoId = extractVideoId(String(consulta || "")) || opciones?.videoId || (await resolveVideo(consulta))
  const url = videoId ? `https://www.youtube.com/watch?v=${videoId}` : (String(consulta || "").match(/^https?:\/\//i) ? String(consulta) : `ytsearch1:${consulta}`)
  const maxHeight = Number(opciones?.maxHeight) > 0 ? Number(opciones.maxHeight) : (esAudio ? 0 : 720)
  const prefijo = `juvia_capas_${Date.now().toString(36)}_`
  const destino = path.join(YT_TMP_DIR, `${prefijo}.%(ext)s`)
  fs.mkdirSync(YT_TMP_DIR, { recursive: true })
  limpiarViejosYtTmp()
  const libre = espacioLibreYtTmp()
  if (libre !== null && libre < 2 * 1024 * 1024 * 1024) {
    // no bloquear por espacio; solo log
    logDetalle(`[CAPAS] espacio libre bajo: ${Math.round(libre/1024/1024/1024)} GB`)
  }

  const binary = await ensureYtDlp()
  if (!binary && !forceFail) throw new Error("yt-dlp no esta disponible en el servidor")

  const maxH = maxHeight || 720
  const selectorVideo = `bv*[height<=${maxH}][vcodec^=avc1]+ba[ext=m4a]/bv*[height<=${maxH}]+ba/b[height<=${maxH}]/b`
  const selectorAudio = "ba[ext=m4a]/ba/b"

  const intentarCadena = async () => {
    let ultimoError = null
    // Capa 1: formato progresivo simple.
    if (forceFail) {
      traza({ capa: "capa1", ok: false, ms: 0, error: "forzado a fallar" })
    } else if (saltada("capa1")) {
      traza({ capa: "capa1", ok: false, ms: 0, omitida: true, error: `omitida por bloqueo hasta ${new Date(ytDlpBlockedUntil || estadoCapa?.capa1?.skipUntil || 0).toISOString()}` })
    } else {
      const formatos = esAudio ? [selectorAudio] : (maxH >= 720 ? ["22", "18", selectorVideo] : ["18", selectorVideo])
      for (const fmt of formatos) {
        const inicio = Date.now()
        try {
          const r = await ejecutarYtDlpCapa({ binary, url, destino, prefijo, formato: fmt, cliente: null, useCookies: false, usePot: false, timeoutMs: 90000, tipo })
          registrarExitoCapa("capa1")
          traza({ capa: "capa1", intento: `formato ${String(fmt).slice(0, 24)}`, ok: true, ms: Date.now() - inicio })
          logDetalle(`[CAPAS] capa1 OK (formato ${fmt})`)
          return r
        } catch (e) {
          ultimoError = e
          const msg = String(e?.stderr || e?.message || e)
          traza({ capa: "capa1", intento: `formato ${String(fmt).slice(0, 24)}`, ok: false, ms: Date.now() - inicio, error: msg.slice(0, 500) })
          logDetalle(`[CAPAS] capa1 fallo formato ${fmt}: ${msg.slice(0, 120)}`)
          if (ytDlpBlockedUntil > Date.now()) {
            traza({ capa: "capa1", ok: false, ms: 0, omitida: true, error: "bloqueo detectado; se corta la capa" })
            break
          }
        }
      }
      registrarFalloCapa("capa1")
    }
    // Capa 2: rotar clientes.
    if (forceFail) {
      traza({ capa: "capa2", ok: false, ms: 0, error: "forzado a fallar" })
    } else if (saltada("capa2")) {
      traza({ capa: "capa2", ok: false, ms: 0, omitida: true, error: `omitida por bloqueo hasta ${new Date(ytDlpBlockedUntil || estadoCapa?.capa2?.skipUntil || 0).toISOString()}` })
    } else {
      const clientes = ["tv_embedded", "auto", "android_vr", "ios", "mweb", "web_safari"]
      const fmt = esAudio ? selectorAudio : selectorVideo
      for (const c of clientes) {
        const cliente = c === "auto" ? null : c
        const inicio = Date.now()
        try {
          const r = await ejecutarYtDlpCapa({ binary, url, destino, prefijo, formato: fmt, cliente, useCookies: false, usePot: false, timeoutMs: 20000, tipo })
          registrarExitoCapa("capa2")
          traza({ capa: "capa2", intento: `cliente ${c}`, ok: true, ms: Date.now() - inicio })
          logDetalle(`[CAPAS] capa2 OK (cliente ${c})`)
          return r
        } catch (e) {
          ultimoError = e
          const msg = String(e?.stderr || e?.message || e)
          traza({ capa: "capa2", intento: `cliente ${c}`, ok: false, ms: Date.now() - inicio, error: msg.slice(0, 500) })
          logDetalle(`[CAPAS] capa2 fallo cliente ${c}: ${msg.slice(0, 120)}`)
          if (ytDlpBlockedUntil > Date.now()) {
            traza({ capa: "capa2", ok: false, ms: 0, omitida: true, error: "bloqueo detectado; se corta la capa" })
            break
          }
        }
      }
      registrarFalloCapa("capa2")
    }
    // Capa 3: cookies + PO token.
    if (forceFail) {
      traza({ capa: "capa3", ok: false, ms: 0, error: "forzado a fallar" })
    } else if (saltada("capa3")) {
      traza({ capa: "capa3", ok: false, ms: 0, omitida: true, error: `omitida por bloqueo hasta ${new Date(ytDlpBlockedUntil || estadoCapa?.capa3?.skipUntil || 0).toISOString()}` })
    } else {
      const fmt = esAudio ? selectorAudio : selectorVideo
      const inicio = Date.now()
      try {
        const r = await ejecutarYtDlpCapa({ binary, url, destino, prefijo, formato: fmt, cliente: null, useCookies: true, usePot: true, timeoutMs: 60000, tipo })
        registrarExitoCapa("capa3")
        traza({ capa: "capa3", intento: "cookies + PO token", ok: true, ms: Date.now() - inicio })
        logDetalle(`[CAPAS] capa3 OK (cookies/pot)`)
        return r
      } catch (e) {
        ultimoError = e
        const msg = String(e?.stderr || e?.message || e)
        traza({ capa: "capa3", intento: "cookies + PO token", ok: false, ms: Date.now() - inicio, error: msg.slice(0, 500) })
        logDetalle(`[CAPAS] capa3 fallo: ${msg.slice(0, 120)}`)
        registrarFalloCapa("capa3")
      }
    }
    // Capa 4: APIs externas.
    if (saltada("capa4")) {
      traza({ capa: "capa4", ok: false, ms: 0, omitida: true, error: "omitida por fallos repetidos" })
    } else {
      const inicio = Date.now()
      try {
        const r = await descargarViaApiExterna(videoId, tipo, prefijo, maxH)
        registrarExitoCapa("capa4")
        traza({ capa: "capa4", intento: r?.proveedor || "api externa", ok: true, ms: Date.now() - inicio, status: r?.httpStatus || 0 })
        logDetalle(`[CAPAS] capa4 OK`)
        return r
      } catch (e) {
        ultimoError = e
        const msg = String(e?.message || e)
        traza({ capa: "capa4", intento: "proveedores", ok: false, ms: Date.now() - inicio, status: e?.status || 0, error: msg.slice(0, 1200) })
        logDetalle(`[CAPAS] capa4 fallo: ${msg.slice(0, 120)}`)
        registrarFalloCapa("capa4")
      }
    }
    throw ultimoError || new Error("no se pudo descargar")
  }

  try {
    return await intentarCadena()
  } catch (e) {
    if (opciones?.sinReintento) throw e
    logDetalle("[CAPAS] reintento completo en 5s")
    await sleepMs(5000)
    return await intentarCadena()
  }
}

// Prueba cada proveedor de la capa 4 por separado, sin cortar en el primero que anda.
// Devuelve status HTTP, tiempo y error exacto de cada uno.
export async function probarProveedoresCapa4(videoId, tipo = "video") {
  if (!videoId) return []
  fs.mkdirSync(YT_TMP_DIR, { recursive: true })
  const prefijo = `juvia_prov_${Date.now().toString(36)}_`
  const resultados = []
  const correr = async (nombre, fn) => {
    const inicio = Date.now()
    try {
      const r = await fn()
      const ms = Date.now() - inicio
      let bytes = 0
      try { if (r?.archivo && fs.existsSync(r.archivo)) bytes = fs.statSync(r.archivo).size } catch {}
      resultados.push({ proveedor: nombre, ok: true, status: Number(r?.httpStatus) || 200, ms, bytes, error: "" })
      if (r?.archivo) removeFile(r.archivo)
    } catch (e) {
      marcarCooldownProveedor(nombre, e?.status)
      resultados.push({
        proveedor: nombre,
        ok: false,
        status: Number(e?.status) || 0,
        ms: Date.now() - inicio,
        bytes: 0,
        error: String(e?.message || e).slice(0, 400)
      })
    }
  }
  for (const base of TIOO_BACKENDS) {
    const nombre = nombreTioo(base)
    await correr(nombre, () => descargarViaTioo(videoId, tipo, prefijo, base))
  }
  await correr("gifted", () => descargarViaGifted(videoId, tipo, prefijo))
  try {
    for (const n of fs.readdirSync(YT_TMP_DIR)) {
      if (n.startsWith(prefijo)) removeFile(path.join(YT_TMP_DIR, n))
    }
  } catch {}
  return resultados
}

// Diagnóstico completo: corre la cadena real (descargarConCapas) con traza por capa
// y además prueba todos los proveedores de la capa 4 por separado.
export async function diagnosticarCadena(consulta, tipo = "video") {
  const inicio = Date.now()
  const esAudio = tipo === "audio"
  const videoId = extractVideoId(String(consulta || "")) || (await resolveVideo(consulta)) || ""
  const traza = []
  let resultado = null
  let errorFinal = ""
  try {
    const inicioCadena = Date.now()
    const r = await descargarConCapas(videoId ? `https://www.youtube.com/watch?v=${videoId}` : consulta, esAudio ? "audio" : "video", {
      trace: traza,
      ignorarBloqueo: true,
      sinReintento: true,
      videoId
    })
    let bytes = 0
    try { bytes = fs.statSync(r.archivo).size } catch {}
    resultado = { ok: true, proveedor: r.proveedor || "", titulo: r.titulo || "", bytes, ms: Date.now() - inicioCadena, archivo: r.archivo }
    if (r.archivo) removeFile(r.archivo)
  } catch (e) {
    errorFinal = String(e?.message || e).slice(0, 1200)
  }
  const proveedores = videoId ? await probarProveedoresCapa4(videoId, esAudio ? "audio" : "video") : []
  return {
    videoId,
    tipo: esAudio ? "audio" : "video",
    bloqueoYtDlpHasta: ytDlpBlockedUntil,
    estadoCapa: JSON.parse(JSON.stringify(estadoCapa || {})),
    traza,
    resultado,
    errorFinal,
    proveedores,
    msTotal: Date.now() - inicio
  }
}

function extensionFromType(type, kind) {
  if (/mpeg/.test(type)) return ".mp3"
  if (/audio\/mp4/.test(type)) return ".m4a"
  if (/video\/mp4/.test(type)) return ".mp4"
  if (/webm/.test(type)) return ".webm"
  if (/ogg/.test(type)) return ".opus"
  return kind === "audio" ? ".m4a" : ".mp4"
}

async function mensajeDeErrorApi(response, fallback) {
  try {
    const data = await response.json()
    const code = typeof data?.code === "string" ? data.code : typeof data?.error?.code === "string" ? data.error.code : ""
    const texto =
      data?.message ||
      (typeof data?.error === "string" ? data.error : null) ||
      data?.error?.message ||
      code
    if (code && texto && !texto.includes(code)) return `${code}: ${texto}`
    if (texto) return texto
  } catch {}
  return fallback
}

function esMediaReal(file, kind) {
  try {
    const fd = fs.openSync(file, "r")
    const buf = Buffer.alloc(512)
    let leidos = 0
    try {
      leidos = fs.readSync(fd, buf, 0, 512, 0)
    } finally {
      fs.closeSync(fd)
    }
    const head = buf.subarray(0, leidos)
    const texto = head.toString("latin1").toLowerCase()

    if (texto.includes("<!doctype html") || texto.includes("<html") || texto.includes("<?xml") || texto.startsWith("{") || texto.includes("loginform") || texto.includes("encapsulated_error")) return false

    if (kind === "video") {
      if (head.length > 8 && head.subarray(4, 8).toString("latin1") === "ftyp") return true
      if (head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) return true
      if (head.length > 3 && head.subarray(0, 3).toString("latin1") === "FLV") return true
      return false
    }

    if (kind === "imagen") {
      if (head.length > 3 && head[0] === 0xff && head[1] === 0xd8) return true
      if (head.length > 4 && head[0] === 0x89 && head.subarray(1, 4).toString("latin1") === "PNG") return true
      if (head.length > 12 && head.subarray(0, 4).toString("latin1") === "RIFF" && head.subarray(8, 12).toString("latin1") === "WEBP") return true
      if (head.length > 4 && head.subarray(0, 3).toString("latin1") === "GIF") return true

      if (head.length > 12 && head.subarray(4, 8).toString("latin1") === "ftyp") {
        const marca = head.subarray(8, 12).toString("latin1")
        if (/^(hei|mif|msf|avif|heix|hevc)/.test(marca)) return true
      }
      return false
    }

    if (kind === "audio") {
      if (head.length > 3 && head.subarray(0, 3).toString("latin1") === "ID3") return true
      if (head[0] === 0xff && (head[1] & 0xe0) === 0xe0) return true
      if (head.length > 4 && head.subarray(0, 4).toString("latin1") === "OggS") return true
      if (head.length > 4 && head.subarray(0, 4).toString("latin1") === "fLaC") return true
      if (head.length > 4 && head.subarray(0, 4).toString("latin1") === "RIFF") return true
      if (head.length > 8 && head.subarray(4, 8).toString("latin1") === "ftyp") return true
      return false
    }

    if (["video", "facebook", "instagram", "tiktok", "x"].includes(kind)) {
      if (head.length > 8 && head.subarray(4, 8).toString("latin1") === "ftyp") return true
      if (head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) return true
      if (head.length > 3 && head.subarray(0, 3).toString("latin1") === "FLV") return true
      return false
    }

    return true
  } catch {
    return false
  }
}

async function downloadApiFile(url, destination, kind, extraHeaders = {}) {
  const headers = { "User-Agent": "zenith-bot/1.0", "bypass-tunnel-reminder": "true", ...extraHeaders }
  let disposition = ""
  let contentType = ""
  try {
    const head = await abrirRespuesta(url, { method: "HEAD", headers, timeout: 60000 })
    if (head.status >= 200 && head.status < 300) {
      disposition = String(head.headers["content-disposition"] || "")
      contentType = String(head.headers["content-type"] || "")
    } else if (head.status >= 400) {
      head.stream.resume()
      throw new Error(`HTTP ${head.status}`)
    }
    head.stream.resume()
  } catch (e) {

    disposition = ""
    contentType = ""
  }
  if (/json/i.test(contentType)) {
    try {
      const { data, status } = await pedirJson(url, { headers, timeout: 60000 })
      throw new Error((data && (data.message || data.error?.message)) || `HTTP ${status}`)
    } catch (e) {
      throw new Error(String(e?.message || "error de la API propia"))
    }
  }
  const nameMatch = disposition.match(/filename="?([^";]+)"?/i)
  const extension =
    nameMatch && /\.[a-z0-9]{2,4}$/i.test(nameMatch[1])
      ? path.extname(nameMatch[1]).toLowerCase()
      : extensionFromType(contentType, kind)
  const finalPath = destination.replace(/\.part$/, extension)
  await descargarArchivo(url, finalPath, { headers, timeout: 900000, minimo: 1 })
  if (!esMediaReal(finalPath, kind)) {
    try { fs.unlinkSync(finalPath) } catch {}
    throw new Error("lo que devolvi\u00f3 el enlace no es un video/audio/imagen v\u00e1lido (p\u00e1gina de error o login)")
  }
  return finalPath
}

async function customApiDownloadUrl(targetUrl, kind, prefix) {
  const api = customApiInfo()
  if (!api) throw new Error("no configurada")
  const params = new URLSearchParams({
    url: targetUrl,
    mode: kind === "audio" ? "audio" : "video"
  })
  if (api.key) params.set("key", api.key)
  const output = path.join(root, `${prefix}.part`)
  const file = await downloadApiFile(`${api.base}/download?${params.toString()}`, output, kind)
  if (fs.existsSync(file) && fs.statSync(file).size > 10240) {
    log(`descarga OK vía tu API propia (${api.base})`)
    return file
  }
  removeFile(file)
  throw new Error("archivo vacío")
}

async function customApiDownload(videoId, kind, prefix) {
  return customApiDownloadUrl(`https://www.youtube.com/watch?v=${videoId}`, kind, prefix)
}

function esErrorReintentable(msg) {
  const texto = String(msg || "")

  if (/restriccion de edad|AGE_CHECK|VIDEO_UNAVAILABLE|no esta disponible/i.test(texto)) return false

  if (/timeout|timed out|aborted|abort|fetch failed|ECONN|socket|network/i.test(texto)) return true
  return texto.includes("IP_BLOQUEADA") || /anti-bot/i.test(texto)
}

async function zetaCoreDlRetry(query, kind, prefix, quality) {
  let lastError = null
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      return await zetaCoreDl(query, kind, prefix, quality)
    } catch (e) {
      lastError = e
      const msg = String(e?.message || e)
      if (msg.includes("falta la clave")) throw e

      if (esErrorReintentable(msg)) {
        if (attempt < 3) await sleepMs(attempt === 1 ? 2000 : 4000)
        continue
      }

      if (attempt === 1) {
        await sleepMs(1500)
        continue
      }
      throw e
    }
  }
  throw lastError
}

const ZETA_CORE_DEFAULT = "https://zeta-core-api-vercel-app.onrender.com"
const VERCEL_MUERTO = /zeta-core-api\.vercel\.app/i

function zetaCoreConfig() {
  const envBase = String(process.env.ZETA_CORE_URL || "").trim().replace(/\/+$/, "")
  const envValida = /^https?:\/\//i.test(envBase) && !VERCEL_MUERTO.test(envBase)
  let base = envValida ? envBase : ZETA_CORE_DEFAULT
  let bypass = null
  try {
    const file = path.join(root, "zeta-core.txt")
    if (fs.existsSync(file)) {
      const lines = fs
        .readFileSync(file, "utf8")
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
      const baseArchivo = lines[0] && /^https?:\/\//.test(lines[0]) ? lines[0].replace(/\/+$/, "") : ""
      if (!envValida && baseArchivo && !VERCEL_MUERTO.test(baseArchivo)) base = baseArchivo
      const segunda = lines[1] || ""
      const pareceBypass = /^[a-zA-Z0-9]{25,}$/.test(segunda)
      bypass = pareceBypass ? segunda : null
    }
  } catch {}
  return { base, bypass, dlKey: null }
}

function zetaCoreBase() {
  return zetaCoreConfig().base
}

function zetaCoreBases() {
  const principal = zetaCoreConfig().base
  const lista = []
  if (principal) lista.push(principal)
  if (!lista.includes(ZETA_CORE_DEFAULT)) lista.push(ZETA_CORE_DEFAULT)
  return lista
}

function esRutaInexistente(status, msg) {
  return status === 404 || /ruta no encontrada/i.test(String(msg || ""))
}

async function zetaCoreJson(route, params, timeoutMs = 120000) {
  const config = zetaCoreConfig()
  const headers = { "User-Agent": "zenith-bot/1.0", Accept: "application/json" }
  if (config.bypass) headers["x-vercel-protection-bypass"] = config.bypass
  const bases = zetaCoreBases()
  let ultimoError = null
  for (let i = 0; i < bases.length; i++) {
    const base = bases[i]
    try {
      const url = `${base}${route}?${params.toString()}`
      const { status, headers: respHeaders, data } = await pedirJson(url, { headers, timeout: timeoutMs })
      const contentType = String(respHeaders?.["content-type"] || "")
      if (!/json/i.test(contentType)) throw new Error(`la API respondió HTML (HTTP ${status})`)
      if (status === 401) throw new Error(`la API bloqueó el pedido (401)`)
      if (status < 200 || status >= 300) {
        const msg = (data && (data?.error?.message || (typeof data?.error === "string" ? data.error : null) || data?.message)) || `HTTP ${status}`
        throw new Error(msg)
      }
      if (!data || data.ok !== true) {
        const msg =
          data?.error?.message ||
          (typeof data?.error === "string" ? data.error : null) ||
          data?.message ||
          `HTTP ${status}`
        const err = new Error(msg)
        err.status = status
        err.reintentar = data?.reintentar === true

        if (esRutaInexistente(status, msg) && i < bases.length - 1) {
          ultimoError = err
          continue
        }
        throw err
      }
      if (i > 0) log(`ZETA-CORE: respondió el respaldo ${base}`)
      return data
    } catch (e) {
      ultimoError = e
      if (i >= bases.length - 1) throw ultimoError
      log(`ZETA-CORE falló en ${base} (${String(e?.message || e).slice(0, 80)}); probando ${bases[i + 1]}`)
    }
  }
  throw ultimoError || new Error("sin base de ZETA-CORE")
}

async function zetaCoreSaveFile(directUrl, prefix, kind) {
  if (!directUrl || typeof directUrl !== "string") throw new Error("la API no devolvió enlace de descarga")
  const output = path.join(root, `${prefix}.part`)
  const file = await downloadApiFile(directUrl, output, kind)
  if (fs.existsSync(file) && fs.statSync(file).size > 10240) {
    log(`descarga OK vía ZETA-CORE`)
    return file
  }
  removeFile(file)
  throw new Error("archivo vacío de ZETA-CORE")
}

async function zetaCoreDl(query, kind, prefix, quality) {
  const config = zetaCoreConfig()
  const params = new URLSearchParams({
    query: String(query),
    kind: ["audio", "video", "tiktok", "x", "instagram", "facebook"].includes(kind) ? kind : "video"
  })
  if (quality && (kind === "audio" || kind === "video")) params.set("quality", String(quality))
  const output = path.join(root, `${prefix}.part`)
  const bases = zetaCoreBases()
  let ultimoError = null
  for (let i = 0; i < bases.length; i++) {
    const url = `${bases[i]}/dl?${params.toString()}`
    try {
      const file = await downloadApiFile(
        url,
        output,
        kind,
        config.bypass ? { "x-vercel-protection-bypass": config.bypass } : {}
      )
      if (fs.existsSync(file) && fs.statSync(file).size > 10240) {
        log(`descarga OK vía ZETA-CORE /dl (${bases[i]})`)
        return file
      }
      removeFile(file)
      throw new Error("archivo vacío de ZETA-CORE /dl")
    } catch (e) {
      ultimoError = e
      if (i < bases.length - 1) log(`ZETA-CORE /dl falló en ${bases[i]} (${String(e?.message || e).slice(0, 80)}); probando ${bases[i + 1]}`)
    }
  }
  throw ultimoError || new Error("falló la descarga de ZETA-CORE /dl")
}

async function zetaCoreYt(query, kind, prefix) {
  const config = zetaCoreConfig()
  const params = new URLSearchParams({ query })
  if (kind !== "audio") params.set("quality", "720p")
  const data = await zetaCoreJsonReintentado(kind === "audio" ? "/ytmp3" : "/ytmp4", params)
  const duracion = Number(data?.duracion_segundos) || 0
  const dlQuality =
    kind === "video" ? (duracion > 1200 ? "360p" : duracion > 600 ? "480p" : "720p") : null
  try {
    return await zetaCoreDlRetry(data.videoId || query, kind, prefix, dlQuality)
  } catch (dlError) {
    const dlMsg = String(dlError?.message || dlError)
    log(`ZETA-CORE /dl falló (${dlMsg.slice(0, 80)}); probando enlace directo...`)
    const directo = String(data.descarga_directa || data.link || "")
    try {
      return await zetaCoreSaveFile(directo, prefix, kind)
    } catch (directError) {
      if (dlMsg.includes("falta la clave")) throw dlError
      throw directError
    }
  }
}

async function zetaCoreJsonReintentado(route, params) {
  let data = null
  let metaError = null
  for (let intentoMeta = 1; intentoMeta <= 3; intentoMeta++) {
    try {
      data = await zetaCoreJson(route, params)
      break
    } catch (e) {
      metaError = e
      const status = Number(e?.status) || 0
      if (e?.reintentar !== true && !esErrorReintentable(e?.message || e)) throw e
      const maxIntentos = status === 404 ? 2 : 3
      if (intentoMeta >= maxIntentos) throw e
      await sleepMs(status === 502 ? (intentoMeta === 1 ? 3000 : 8000) : 3000)
    }
  }
  if (!data) throw metaError
  return data
}

async function zetaCoreMeta(query, kind) {
  const params = new URLSearchParams({ query: String(query) })
  if (kind !== "audio") params.set("quality", "720p")
  const data = await zetaCoreJsonReintentado(kind === "audio" ? "/ytmp3" : "/ytmp4", params)
  return {
    titulo: data?.titulo || data?.title || "",
    canal: data?.canal || data?.autor || data?.channel || "",
    visitas: Number(data?.visitas ?? data?.views) || null,
    duracion: Number(data?.duracion_segundos) || 0,
    videoId: data?.videoId || query,
    miniatura: data?.miniatura || data?.thumbnail || ""
  }
}

async function zetaCoreTiktok(url, prefix) {
  const data = await zetaCoreJson("/tiktok", new URLSearchParams({ query: url }))
  const links = data?.data?.links || {}
  const direct = links.hd || links.sd || links.wm || data?.data?.url || null
  if (!direct) throw new Error("el video no tiene fuente descargable")
  try {
    return await zetaCoreSaveFile(direct, prefix, "video")
  } catch (cdnError) {
    if (String(cdnError?.message || cdnError).includes("falta la clave")) throw cdnError
    return zetaCoreDlRetry(url, "tiktok", prefix)
  }
}

async function zetaCoreX(url, prefix) {
  const data = await zetaCoreJson("/xvideo", new URLSearchParams({ query: url }))
  const mp4s = (Array.isArray(data.videos) ? data.videos : [])
    .map((v) => String(v?.url || ""))
    .filter((u) => u && !/\.m3u8/i.test(u))
  const bestSinM3u8 = data.best && !/\.m3u8/i.test(String(data.best)) ? String(data.best) : null
  const direct = mp4s[mp4s.length - 1] || bestSinM3u8
  if (!direct) throw new Error("el tweet no tiene video descargable")
  return zetaCoreSaveFile(direct, prefix, "video")
}

function zetaCorePickMedia(data) {
  const links = Array.isArray(data?.links) ? data.links : []
  const fromLinks = links.map((l) => (typeof l === "string" ? l : l?.url)).filter((u) => /^https?:\/\//.test(String(u || "")))
  return data?.descarga_directa || data?.link || data?.url || fromLinks[0] || null
}

function zetaCoreCandidatosMedia(data) {
  const vistos = new Set()
  const salida = []
  const empujar = (u) => {
    const cand = String(u || "")
    if (/^https?:\/\//.test(cand) && !vistos.has(cand)) { vistos.add(cand); salida.push(cand) }
  }
  empujar(data?.descarga_directa); empujar(data?.link); empujar(data?.url); empujar(data?.imagen); empujar(data?.image)
  for (const lista of [data?.links, data?.media, data?.images, data?.imagenes, data?.files]) {
    if (Array.isArray(lista)) for (const item of lista) empujar(typeof item === "string" ? item : item?.url || item?.imagen || item?.image)
  }
  if (!salida.length && (data?.result || data?.data)) return zetaCoreCandidatosMedia(data?.result || data?.data)
  return salida
}

const ES_URL_IMAGEN = /\.(jpe?g|png|webp|gif|heic)(\?|#|$)/i

async function zetaCoreInstagram(url, prefix) {
  let dlError = null

  let candidatos = []
  let info = null
  try {
    const data = await zetaCoreJson("/instagram", new URLSearchParams({ query: url }))
    info = data
    candidatos = zetaCoreCandidatosMedia(data).map((u) => {

      if (/cdninstagram\.com/i.test(u) && /\.(jpe?g|png|webp)/i.test(u)) {
        try {
          const parsed = new URL(u)
          parsed.searchParams.delete("stp")
          return parsed.toString()
        } catch {}
      }
      return u
    })
  } catch {}
  if (candidatos.length >= 2) {
    const delAlbum = []
    for (const directo of candidatos) {
      if (delAlbum.length >= 10) break
      const tipoCand = ES_URL_IMAGEN.test(directo) ? "imagen" : "video"
      try {
        const file = await zetaCoreSaveFile(directo, `${prefix}_alb${delAlbum.length}`, tipoCand)
        delAlbum.push({ file, tipo: tipoCand })
      } catch {

        try {
          const file = await zetaCoreSaveFile(directo, `${prefix}_alb${delAlbum.length}`, tipoCand === "video" ? "imagen" : "video")
          delAlbum.push({ file, tipo: tipoCand === "video" ? "imagen" : "video" })
        } catch {}
      }
    }
    if (delAlbum.length >= 2) return { tipo: "album", items: delAlbum, info }

    for (const b of delAlbum) removeFile(b.file)
  }

  try {
    const file = await zetaCoreDlRetry(url, "instagram", prefix)
    return { file, tipo: "video", info }
  } catch (e) {
    dlError = e
    if (String(e?.message || e).includes("falta la clave")) throw e
  }
  if (!candidatos.length) throw dlError || new Error("el post no tiene media descargable")
  const bajados = []
  for (const directo of candidatos) {
    if (bajados.length >= 5) break
    const tipoCand = ES_URL_IMAGEN.test(directo) ? "imagen" : "video"
    try {
      const file = await zetaCoreSaveFile(directo, `${prefix}_${bajados.length}`, tipoCand)
      bajados.push({ file, tipo: tipoCand })
    } catch {

      try {
        const file = await zetaCoreSaveFile(directo, `${prefix}_${bajados.length}`, tipoCand === "video" ? "imagen" : "video")
        bajados.push({ file, tipo: tipoCand === "video" ? "imagen" : "video" })
      } catch {}
    }
  }
  if (!bajados.length) throw dlError || new Error("el post no tiene media descargable")
  const video = bajados.find((b) => b.tipo === "video")
  if (video) {

    for (const b of bajados) if (b !== video) removeFile(b.file)
    return { file: video.file, tipo: "video", info }
  }
  return { tipo: "imagen", files: bajados.filter((b) => b.tipo === "imagen").map((b) => b.file), info }
}

async function zetaCoreFacebook(url, prefix) {
  try {
    return await zetaCoreDlRetry(url, "facebook", prefix)
  } catch (dlError) {
    const dlMsg = String(dlError?.message || dlError)
    const data = await zetaCoreJson("/facebook", new URLSearchParams({ query: url }))
    const direct = zetaCorePickMedia(data)
    if (!direct) throw new Error("el video no tiene fuente descargable")

    const esLookaside = /lookaside\.fbsbx\.com/i.test(String(direct))
    if (!esLookaside) {
      try {
        return await zetaCoreSaveFile(String(direct), prefix, "video")
      } catch {
        if (dlMsg.includes("falta la clave")) throw dlError
      }
    }
    try {
      return await zetaCoreDlRetry(url, "facebook", prefix)
    } catch {
      if (dlMsg.includes("falta la clave")) throw dlError
      throw dlError
    }
  }
}

function zetaCoreDuracionFb(url) {
  try {
    const texto = String(url || "")
    const candidatos = []
    const directo = texto.match(/[?&]efg=([^&]+)/)
    if (directo) candidatos.push(directo[1])
    const jwt = texto.match(/[?&]token=([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)/)
    if (jwt) {
      const payload = JSON.parse(
        Buffer.from(jwt[1].split(".")[1].replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8")
      )
      const real = String(payload?.url || "")
      const m = real.match(/[?&]efg=([^&]+)/)
      if (m) candidatos.push(m[1])
    }
    for (const efg of candidatos) {
      const limpio = decodeURIComponent(efg).replace(/-/g, "+").replace(/_/g, "/")
      const datos = JSON.parse(Buffer.from(limpio, "base64").toString("utf8"))
      const dur = Number(datos?.duration_s) || 0
      if (dur > 0) return dur
    }
  } catch {}
  return 0
}

async function zetaCoreFacebookInfo(url) {
  try {
    const data = await zetaCoreJson("/facebook", new URLSearchParams({ query: String(url) }), 9000)
    const candidatos = Array.isArray(data?.candidatos) ? data.candidatos.map((u) => String(u || "")) : []
    const directo = String(data?.descarga_directa || data?.link || data?.url || candidatos[0] || "")
    const titulo = String(data?.titulo || data?.title || "").trim()
    return {
      titulo: /^video de facebook$/i.test(titulo) ? "" : titulo,
      calidad: String(data?.calidad || "").trim(),
      duracion: zetaCoreDuracionFb(directo) || candidatos.map(zetaCoreDuracionFb).find((n) => n > 0) || 0
    }
  } catch {
    return null
  }
}

const SPOTIFY_PATHFINDER_URL = "https://api-partner.spotify.com/pathfinder/v1/query"
const SPOTIFY_EMBED_BOOTSTRAP = "https://open.spotify.com/embed/track/1N3OL59js83PkSh3kWy59F"
const SPOTIFY_SEARCH_HASH = "eff59fa0a3d026b88b56fddbcf4bdfa16a186b8175a5c1a358c072e053c2e5b0"
const SPOTIFY_TRACK_HASH = "612585ae06ba435ad26369870deaae23b5c8800a256cd8a57e08eddc25a37294"
const SPOTIFY_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
let spotifyTokenCache = { token: "", expira: 0 }

function normSpotifyTexto(valor) {
  return String(valor || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " y ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

async function spotifyToken(forzar = false) {
  if (!forzar && spotifyTokenCache.token && Date.now() < spotifyTokenCache.expira - 60000) return spotifyTokenCache.token
  const resp = await fetch(SPOTIFY_EMBED_BOOTSTRAP, {
    headers: { "User-Agent": SPOTIFY_UA, Accept: "text/html,application/xhtml+xml", "Accept-Language": "es-419,es;q=0.9" },
    signal: AbortSignal.timeout(20000)
  })
  if (!resp.ok) throw new Error(`Spotify (token) respondió HTTP ${resp.status}`)
  const html = await resp.text()
  const token = (html.match(/"accessToken":"([^"]+)"/) || [])[1] || ""
  if (!token) throw new Error("Spotify no entregó el token de búsqueda")
  const expira = Number((html.match(/"accessTokenExpirationTimestampMs":(\d+)/) || [])[1] || 0)
  spotifyTokenCache = { token, expira: expira || Date.now() + 30 * 60 * 1000 }
  return token
}

async function spotifyPathfinder(operacion, hash, variables, timeoutMs = 25000) {
  const params = new URLSearchParams({
    operationName: operacion,
    variables: JSON.stringify(variables),
    extensions: JSON.stringify({ persistedQuery: { version: 1, sha256Hash: hash } })
  })
  let ultimoError = null
  for (let intento = 1; intento <= 2; intento++) {
    try {
      const token = await spotifyToken(intento > 1)
      const resp = await fetch(`${SPOTIFY_PATHFINDER_URL}?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}`, "app-platform": "WebPlayer", Accept: "application/json", "User-Agent": SPOTIFY_UA },
        signal: AbortSignal.timeout(timeoutMs)
      })
      const texto = await resp.text()
      let data = null
      try { data = JSON.parse(texto) } catch {}
      if (resp.status === 401 && intento === 1) {
        ultimoError = new Error("Spotify rechazó el token")
        spotifyTokenCache.expira = 0
        continue
      }
      if (!resp.ok || !data) throw new Error(`Spotify respondió HTTP ${resp.status}`)
      if (Array.isArray(data.errors) && data.errors.length) {
        const msg = data.errors[0]?.message || "error de búsqueda"
        if (intento === 1 && /persisted|hash|token/i.test(msg)) {
          ultimoError = new Error(`Spotify: ${msg}`)
          spotifyTokenCache.expira = 0
          continue
        }
        throw new Error(`Spotify: ${msg}`)
      }
      return data.data || {}
    } catch (e) {
      ultimoError = e
      if (intento >= 2 || !/token|401|persisted|hash/i.test(String(e?.message || e))) throw e
    }
  }
  throw ultimoError || new Error("Spotify no respondió")
}

function spotifyArtistas(track) {
  const lista = []
  const agregar = (a) => {
    const nombre = a?.profile?.name || a?.name || ""
    if (nombre && !lista.includes(nombre)) lista.push(nombre)
  }
  if (Array.isArray(track?.artists?.items)) {
    track.artists.items.forEach(agregar)
  } else {
    const primeros = Array.isArray(track?.firstArtist?.items) ? track.firstArtist.items : []
    const otros = Array.isArray(track?.otherArtists?.items) ? track.otherArtists.items : []
    primeros.forEach(agregar)
    otros.forEach(agregar)
  }
  return lista
}

function spotifyTrackDesde(track) {
  const id = String(track?.id || String(track?.uri || "").split(":").pop() || "").trim()
  const fuentes = track?.albumOfTrack?.coverArt?.sources || []
  const portada = (fuentes.slice().sort((a, b) => (Number(b?.width) || 0) - (Number(a?.width) || 0))[0]?.url) || ""
  const artistas = spotifyArtistas(track)
  return {
    titulo: String(track?.name || "").trim(),
    artista: artistas.join(", "),
    artista_principal: artistas[0] || "",
    album: String(track?.albumOfTrack?.name || "").trim(),
    genero: "",
    duracion: Math.round(Number(track?.duration?.totalMilliseconds || 0) / 1000) || 0,
    fecha: String(track?.albumOfTrack?.date?.isoString || ""),
    miniatura: portada,
    explicito: String(track?.contentRating?.label || "").toUpperCase().includes("EXPLICIT"),
    spotify_id: id,
    spotify_url: id ? `https://open.spotify.com/track/${id}` : ""
  }
}

function spotifyPuntaje(track, consulta) {
  const q = normSpotifyTexto(consulta)
  const titulo = normSpotifyTexto(track?.titulo)
  const artista = normSpotifyTexto(track?.artista)
  const album = normSpotifyTexto(track?.album)
  if (!q) return 0
  const tokens = q.split(" ").filter((t) => t.length > 1 || /\d/.test(t))
  const total = tokens.length || 1
  let score = 0
  if (titulo === q) score += 120
  else if (titulo.startsWith(q)) score += 70
  else if (q.startsWith(titulo)) score += 50
  if (titulo.includes(q)) score += 40
  let enTitulo = 0
  let enArtista = 0
  let enAlbum = 0
  for (const t of tokens) {
    if (titulo.includes(t)) enTitulo += 1
    if (artista.includes(t)) enArtista += 1
    if (album.includes(t)) enAlbum += 1
  }
  score += (enTitulo / total) * 45 + (enArtista / total) * 30 + (enAlbum / total) * 10
  const principal = normSpotifyTexto(track?.artista_principal)
  if (principal && q.includes(principal)) score += 20
  return score
}

async function spotifyBuscar(consulta, limite = 10) {
  const texto = String(consulta || "").trim()
  if (!texto) throw new Error("falta el texto para buscar en Spotify")
  const data = await spotifyPathfinder("searchDesktop", SPOTIFY_SEARCH_HASH, {
    searchTerm: texto,
    offset: 0,
    limit: Math.max(1, Math.min(10, limite)),
    numberOfTopResults: 5,
    includeAudiobooks: false,
    includePreReleases: true,
    includeAlbumPreReleases: false,
    includeAuthors: false,
    includeEpisodeContentRatingsV2: false
  })
  const items = Array.isArray(data?.searchV2?.tracksV2?.items) ? data.searchV2.tracksV2.items : []
  const tracks = []
  items.forEach((item) => {
    const raw = item?.item?.data || item?.data || item?.item || item
    const track = spotifyTrackDesde(raw)
    if (track.titulo && track.spotify_id) tracks.push(track)
  })
  if (!tracks.length) return []
  return tracks
    .map((track, orden) => ({ track, orden, score: spotifyPuntaje(track, texto) }))
    .sort((a, b) => b.score - a.score || a.orden - b.orden)
    .map((x) => x.track)
}

async function spotifyDetalleTrack(id) {
  const data = await spotifyPathfinder("getTrack", SPOTIFY_TRACK_HASH, { uri: `spotify:track:${id}` })
  const raw = data?.trackUnion
  if (!raw) throw new Error("Spotify no encontró ese track")
  return spotifyTrackDesde(raw)
}

async function spotifyResolverLink(entrada) {
  const texto = String(entrada || "").trim()
  if (!/open\.spotify\.com|spotify:track|spoti\.fi/i.test(texto)) return ""
  const directo = texto.match(/spotify:track:([A-Za-z0-9]{10,})/) || texto.match(/\/track\/([A-Za-z0-9]{10,})/)
  if (directo) return directo[1]
  try {
    const resp = await fetch(texto, { redirect: "follow", headers: { "User-Agent": SPOTIFY_UA }, signal: AbortSignal.timeout(15000) })
    const final = String(resp.url || "")
    const m = final.match(/\/track\/([A-Za-z0-9]{10,})/)
    return m ? m[1] : ""
  } catch {
    return ""
  }
}

async function spotifyInfoDeEntrada(entrada) {
  const texto = String(entrada || "").trim()
  const idLink = await spotifyResolverLink(texto)
  if (idLink) {
    try {
      const info = await spotifyDetalleTrack(idLink)
      if (info.titulo) return info
    } catch (e) {
      logDetalle(`[SPOTIFY] no pude leer el link con Spotify: ${String(e?.message || e).slice(0, 120)}`)
    }
  }

  if (/^https?:\/\//i.test(texto) || /spotify:/i.test(texto)) return null
  let lista = []
  try {
    lista = await spotifyBuscar(texto, 10)
  } catch (e) {

    logDetalle(`[SPOTIFY] búsqueda en Spotify falló: ${String(e?.message || e).slice(0, 120)}`)
    return null
  }

  if (lista.length && spotifyPuntaje(lista[0], texto) >= 20) {
    const mejor = lista[0]
    try {
      const detalle = await spotifyDetalleTrack(mejor.spotify_id)
      return { ...mejor, ...detalle, miniatura: mejor.miniatura || detalle.miniatura, artista_principal: mejor.artista_principal || detalle.artista_principal, fecha: detalle.fecha || mejor.fecha }
    } catch (e) {
      logDetalle(`[SPOTIFY] detalle del track falló: ${String(e?.message || e).slice(0, 120)}`)
      return mejor
    }
  }

  const error = new Error("No encontré esa canción en Spotify. Probá con el título y el artista.")
  error.sinResultados = true
  throw error
}

async function zetaCoreSpotify(url, prefix) {
  const entrada = String(url || "").trim()
  let info = await spotifyInfoDeEntrada(entrada)

  if (!info) {
    try {
      const data = await zetaCoreJson("/spotify", new URLSearchParams({ query: entrada }))
      if (data?.titulo || data?.artista) info = data
    } catch {}
  }

  const titulo = String(info?.titulo || "").trim()
  const artista = String(info?.artista || info?.artista_principal || "").trim()
  const consultaYT = [artista, titulo].filter(Boolean).join(" ").trim() || entrada
  if (consultaYT.trim()) {

    try {
      const { xcasperMeta, xcasperDescargar } = await import("./lib/xcasper.js")
      const mx = await xcasperMeta(consultaYT.trim())
      const vid = mx?.videoId
      if (vid) {
        const r = await xcasperDescargar(vid, "audio")
        if (r?.archivo) return { file: r.archivo, tipo: "audio", info, aviso: info?.aviso || "" }
      }
    } catch (e) {
      logDetalle(`[SPOTIFY] YouTube (xcasper) fallo: ${String(e?.message || e).slice(0, 120)}`)
    }

    try {
      const file = await zetaCoreYt(consultaYT.trim(), "audio", prefix)
      if (file) return { file, tipo: "audio", info, aviso: info?.aviso || "" }
    } catch (e) {
      logDetalle(`[SPOTIFY] YouTube (zeta-core) fallo: ${String(e?.message || e).slice(0, 120)}`)
    }
  }

  try {
    const data = await zetaCoreJson("/spotify", new URLSearchParams({ query: consultaYT.trim() || entrada }))
    const misma = !titulo || !data?.titulo || normSpotifyTexto(data.titulo) === normSpotifyTexto(titulo)
    if (misma) {
      const direct = data?.descarga_directa
      if (direct && !/itunes\.apple\.com/i.test(String(direct))) {
        const file = await zetaCoreSaveFile(String(direct), prefix, "audio")
        return { file, tipo: "audio", info: info || data, aviso: data?.aviso || "" }
      }
      if (data?.preview) {
        const file = await zetaCoreSaveFile(String(data.preview), prefix, "audio")
        return { file, tipo: "audio", info: info || data, aviso: "Solo preview de 30s" }
      }
    }
  } catch {}
  throw new Error(info?.message || "no se pudo descargar el audio de Spotify")
}

async function zetaCorePin(query, limit = 5) {
  const data = await zetaCoreJson("/pin", new URLSearchParams({ query, limit: String(limit) }), 20000)
  const results = (Array.isArray(data.results) ? data.results : [])
    .map((r) => ({
      titulo: String(r?.titulo || r?.title || r?.description || ""),
      imagen: String(r?.imagen || r?.image || r?.url || "")
    }))
    .filter((r) => /^https:\/\/i\.pinimg\.com\//.test(r.imagen))
    .slice(0, limit)
  if (!results.length) throw new Error("sin resultados")
  return results
}

async function zetaCoreTtSearch(query, limit = 5) {
  let lastError = null
  for (let intento = 1; intento <= 2; intento++) {
    try {
      return await zetaCoreTtSearchOnce(query, limit)
    } catch (e) {
      lastError = e
      const msg = String(e?.message || e)

      if (!(msg.includes("BUSQUEDA_INESTABLE") || msg.includes("fuentes de busqueda")) || intento >= 2) throw e
      await sleepMs(2500)
    }
  }
  throw lastError
}

async function zetaCoreTtSearchOnce(query, limit = 5) {
  const data = await zetaCoreJson("/ttsearch", new URLSearchParams({ query, limit: String(limit) }), 15000)
  const results = (Array.isArray(data.results) ? data.results : [])
    .filter((r) => r && /^\d{10,25}$/.test(String(r.videoId || "")) && /^https?:\/\//.test(String(r.url || "")))
    .slice(0, limit)
    .map((r) => ({
      title: String(r.title || ""),
      author: r.author?.username ? `@${r.author.username}` : String(r.author?.nickname || "")
    }))
  if (!results.length) throw new Error("sin resultados")
  return results
}

async function mediaFile(videoId, kind) {
  const prefix = `zenith_${kind}_${Date.now()}_${Math.floor(Math.random() * 100000)}`

  try {
    const file = await zetaCoreYt(videoId, kind, prefix)
    if (kind === "audio") {
      const extension = path.extname(file).toLowerCase()
      if (extension === ".webm" || extension === ".opus") {
        const converted = await convertAudioToMp3(file)
        if (converted) return converted
      }
    }
    return file
  } catch (e) {
    cleanPrefix(prefix)
    throw new Error(String(e?.message || e))
  }
}

async function convertAudioToMp3(input) {
  const ffmpeg = await ensureFfmpeg()
  if (!ffmpeg) return null
  const output = path.join(root, `zenith_audio_${Date.now()}_${Math.floor(Math.random() * 100000)}.mp3`)
  const binary = ffmpeg === "ffmpeg" ? "ffmpeg" : `"${ffmpeg}"`
  try {
    await execAsync(`${binary} -y -i "${input}" -vn -ar 44100 -ac 2 -b:a 128k "${output}"`, {
      timeout: 180000,
      maxBuffer: 1024 * 1024 * 8
    })
    if (fs.existsSync(output) && fs.statSync(output).size > 2048) {
      removeFile(input)
      log("audio webm convertido a mp3")
      return output
    }
  } catch (e) {}
  removeFile(output)
  return null
}

function deepFind(node, predicate, depth = 0) {
  if (!node || typeof node !== "object" || depth > 14) return null
  if (predicate(node)) return node
  const values = Array.isArray(node) ? node : Object.values(node)
  for (const value of values) {
    const found = deepFind(value, predicate, depth + 1)
    if (found) return found
  }
  return null
}

function collectVideos(node, results, depth = 0) {
  if (!node || typeof node !== "object" || depth > 16 || results.length >= 10) return
  const renderer = node.videoRenderer
  if (renderer?.videoId && renderer?.title) {
    const title = (renderer.title.runs || []).map((run) => run.text).join("") || renderer.title.simpleText || ""
    if (title && !results.find((item) => item.id === renderer.videoId)) {
      results.push({ id: renderer.videoId, title })
    }
  }
  const values = Array.isArray(node) ? node : Object.values(node)
  for (const value of values) collectVideos(value, results, depth + 1)
}

async function searchVideos(query, limit = 5) {
  const { apiKey, visitorData } = await getClientConfig()
  const results = []
  try {
    const response = await request(`https://www.youtube.com/youtubei/v1/search?key=${apiKey}&prettyPrint=false`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": YT_UA,
        "X-YouTube-Client-Name": "1",
        "X-YouTube-Client-Version": "2.20250310.01.00",
        ...(visitorData ? { "X-Goog-Visitor-Id": visitorData } : {}),
        Cookie: cookiesHeader(),
        Origin: "https://www.youtube.com"
      },
      body: {
        context: {
          client: {
            clientName: "WEB",
            clientVersion: "2.20250310.01.00",
            hl: "es",
            gl: "ES",
            ...(visitorData ? { visitorData } : {})
          }
        },
        query
      }
    })
    if (response.status === 200) {
      const json = JSON.parse(response.body)
      collectVideos(json, results)
    }
  } catch (e) {}

  if (results.length === 0) {
    for (const url of [
      `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&hl=es&gl=ES`,
      `https://m.youtube.com/results?search_query=${encodeURIComponent(query)}&hl=es&gl=ES`
    ]) {
      try {
        const response = await request(url, { headers: browserHeaders({ "User-Agent": MOBILE_UA }) })
        if (response.status !== 200) continue
        const data = extractJsonAfter(response.body, "ytInitialData")
        if (data) collectVideos(data, results)
        if (results.length > 0) break
      } catch (e) {}
    }
  }

  return results.slice(0, limit)
}

async function searchVideoId(query) {
  const apiKey = await getApiKey()
  try {
    const response = await request(`https://www.youtube.com/youtubei/v1/search?key=${apiKey}&prettyPrint=false`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": YT_UA,
        "X-YouTube-Client-Name": "1",
        "X-YouTube-Client-Version": "2.20250310.01.00",
        Origin: "https://www.youtube.com"
      },
      body: {
        context: { client: { clientName: "WEB", clientVersion: "2.20250310.01.00", hl: "es", gl: "ES" } },
        query
      }
    })
    if (response.status === 200) {
      const json = JSON.parse(response.body)
      const renderer = deepFind(json, (node) => node?.videoRenderer?.videoId)
      if (renderer?.videoRenderer?.videoId) return renderer.videoRenderer.videoId
      const match = response.body.match(/"videoId":"([A-Za-z0-9_-]{11})"/)
      if (match) return match[1]
    }
  } catch (e) {}

  const searchUrls = [
    `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&hl=es&gl=ES`,
    `https://m.youtube.com/results?search_query=${encodeURIComponent(query)}&hl=es&gl=ES`
  ]
  for (const url of searchUrls) {
    try {
      const response = await request(url, { headers: browserHeaders({ "User-Agent": MOBILE_UA }) })
      if (response.status !== 200) continue
      const data = extractJsonAfter(response.body, "ytInitialData")
      if (data) {
        const renderer = deepFind(data, (node) => node?.videoRenderer?.videoId)
        if (renderer?.videoRenderer?.videoId) return renderer.videoRenderer.videoId
      }
      const match = response.body.match(/"videoId":"([A-Za-z0-9_-]{11})"/)
      if (match) return match[1]
      const alt = response.body.match(/\/watch\?v=([A-Za-z0-9_-]{11})/)
      if (alt) return alt[1]
    } catch (e) {}
  }
  return null
}

async function resolveVideo(input) {
  const raw = String(input || "").trim()
  if (!raw) return null
  const direct = extractVideoId(raw)
  if (direct && /youtu/.test(raw)) return direct
  if (/^[A-Za-z0-9_-]{11}$/.test(raw)) return raw

  const scraped = await searchVideoId(raw)
  if (scraped) return scraped

  const coreBusqueda = await zetaCoreJson("/ytsearch", new URLSearchParams({ query: raw, limit: "1" }), 8000).catch(() => null)
  const coreUrl = String(coreBusqueda?.resultados?.[0]?.url || "")
  const coreId = coreUrl ? extractVideoId(coreUrl) : null
  if (coreId) return coreId

  const binary = await ensureYtDlp()
  if (binary) {
    try {
      const { stdout } = await execAsync(
        `"${binary}" "ytsearch1:${raw.replace(/"/g, "")}" --flat-playlist --no-warnings --no-progress --print "%(id)s"`,
        { timeout: 90000, maxBuffer: 1024 * 1024 * 4 }
      )
      const found = String(stdout || "")
        .split("\n")
        .map((line) => line.trim())
        .find((line) => /^[A-Za-z0-9_-]{11}$/.test(line))
      if (found) return found
    } catch (e) {}
  }
  return null
}

let playDlModule
async function loadPlayDl() {
  if (playDlModule !== undefined) return playDlModule
  try {
    const mod = await import("play-dl")
    playDlModule = mod.default || mod
  } catch (e) {
    playDlModule = null
  }
  return playDlModule
}

async function patchedSearch(query, options = {}) {
  const limit = Number(options.limit) > 0 ? Number(options.limit) : 1
  const id = await resolveVideo(query)
  if (!id) return []
  return [
    {
      url: `https://www.youtube.com/watch?v=${id}`,
      title: String(query),
      id,
      durationInSec: 0,
      thumbnails: []
    }
  ].slice(0, limit)
}

async function patchedStream(url, options = {}) {
  const videoId = extractVideoId(url) || (await resolveVideo(url))
  if (!videoId) throw new Error("video no encontrado")
  const kind = Number(options.quality) === 2 ? "audio" : "video"
  const file = await mediaFile(videoId, kind)
  const extension = path.extname(file).replace(".", "") || (kind === "audio" ? "m4a" : "mp4")
  const stream = fs.createReadStream(file)
  const cleanup = () => removeFile(file)
  stream.on("close", cleanup)
  stream.on("error", cleanup)
  return { stream, type: extension }
}

async function patchPlayDl() {
  const play = await loadPlayDl()
  if (!play || typeof play !== "object") {
    log("play-dl no está instalado; el parche queda inactivo")
    return false
  }
  try {
    if (typeof play.search === "function") play.search = patchedSearch
    if (typeof play.stream === "function") play.stream = patchedStream
    log("play-dl parcheado con scraping")
    return true
  } catch (e) {
    log(`no se pudo parchear play-dl: ${e?.message || e}`)
    return false
  }
}

async function checkCookiesSession() {
  const cookies = readCookiesHeader()
  if (!cookies) return { count: 0, loggedIn: false }
  const count = cookies.split(";").length
  try {
    const response = await request("https://www.youtube.com/?hl=es&gl=ES", {
      headers: browserHeaders(),
      timeout: 20000
    })
    if (response.status !== 200) return { count, loggedIn: null }
    const body = response.body.toString("utf8")
    if (body.includes('"loggedIn":true')) return { count, loggedIn: true }
    if (body.includes('"loggedIn":false') || body.includes("Iniciar sesión") || body.includes("Sign in")) {
      return { count, loggedIn: false }
    }
    return { count, loggedIn: null }
  } catch (e) {
    return { count, loggedIn: null }
  }
}

export async function diagnose() {
  const lines = []
  lines.push(`Node: ${process.version}`)

  const binary = await ensureYtDlp()
  if (binary) {
    try {
      const { stdout } = await execAsync(`"${binary}" --version`, { timeout: 60000 })
      lines.push(`yt-dlp: ${String(stdout).trim()} (${binary})`)
    } catch (e) {
      lines.push(`yt-dlp: presente pero falla al ejecutar (${binary})`)
    }
  } else {
    lines.push("yt-dlp: NO disponible")
  }

  const cookieCheck = await checkCookiesSession()
  const cookieState =
    cookieCheck.count === 0
      ? "NO presente"
      : cookieCheck.loggedIn === true
        ? `presente (${cookieCheck.count} cookies, sesión iniciada: SÍ)`
        : cookieCheck.loggedIn === false
          ? `presente (${cookieCheck.count} cookies, sesión iniciada: NO → cookies vencidas o mal exportadas)`
          : `presente (${cookieCheck.count} cookies, sesión iniciada: no se pudo verificar)`
  lines.push(`cookies.txt: ${cookieState}`)

  const potReady = await setupPotProvider()
  lines.push(`PO Token: ${potReady ? "servidor activo" : "no disponible (mirá los logs del servidor para el motivo)"}`)

  const customApi = customApiInfo()
  if (!customApi) {
    lines.push("API propia: no configurada (opcional; mirá la carpeta zenith-api)")
  } else {
    try {
      const healthResponse = await fetch(`${customApi.base}/health`, {
        headers: { Accept: "application/json", "bypass-tunnel-reminder": "true" },
        signal: AbortSignal.timeout(15000)
      })
      const healthData = await healthResponse.json().catch(() => null)
      lines.push(
        healthData?.ok
          ? `API propia: OK (${customApi.base})`
          : `API propia: respondió raro (HTTP ${healthResponse.status})`
      )
    } catch (e) {
      lines.push(`API propia: configurada pero NO responde (${String(e?.message || e).slice(0, 60)})`)
    }
  }

  try {
    const started = Date.now()
    const file = await mediaFile("jNQXAC9IVRw", "audio")
    const size = fs.existsSync(file) ? fs.statSync(file).size : 0
    lines.push(`descarga de prueba: OK (${Math.round(size / 1024)} KB en ${Math.round((Date.now() - started) / 1000)}s)`)
    removeFile(file)
  } catch (e) {
    lines.push(`descarga de prueba: FALLÓ → ${String(e?.message || e).slice(0, 350)}`)
  }

  return lines.join("\n")
}

function enlaceDeYouTube(query) {
  const texto = String(query || "").trim()
  const id = extractVideoId(texto)
  if (id) return `https://www.youtube.com/watch?v=${id}`
  if (/^https?:\/\//.test(texto)) return texto
  return ""
}

function numeroDe(v) {
  const n = Number(String(v ?? "").toString().replace(/\D/g, ""))
  return Number.isFinite(n) && n > 0 ? n : null
}

async function metaVistaYoutube(videoId) {
  if (!videoId) return null
  const urls = [
    `https://www.youtube.com/watch?v=${videoId}&hl=es&gl=ES&bpctr=9999999999`,
    `https://m.youtube.com/watch?v=${videoId}&hl=es&gl=ES`
  ]
  for (const url of urls) {
    try {
      const respuesta = await request(url, { headers: browserHeaders() })
      if (respuesta.status !== 200) continue
      const player = extractJsonAfter(respuesta.body, "ytInitialPlayerResponse")
      const detalles = player?.videoDetails || {}
      const cuerpo = respuesta.body
      const likes =
        numeroDe(cuerpo.match(/like this video along with ([\d.,]+) other/i)?.[1]) ??
        numeroDe(cuerpo.match(/junto con ([\d.,]+) personas/i)?.[1]) ??
        numeroDe(cuerpo.match(/"likeCount":"?(\d+)"?/)?.[1]) ??
        numeroDe(detalles.likeCount)
      const micro = player?.microformat?.playerMicroformatRenderer || {}
      const publicacion = String(
        cuerpo.match(/"publishDate":"([^"]+)"/)?.[1] || micro.publishDate || micro.uploadDate || ""
      ).slice(0, 10)
      const datos = {
        titulo: String(detalles.title || "").trim(),
        canal: String(detalles.author || "").trim(),
        visitas: numeroDe(detalles.viewCount),
        likes,
        duracion: Number(detalles.lengthSeconds) || 0,
        publicacion,
        miniatura: detalles.thumbnail?.thumbnails?.slice(-1)?.[0]?.url || ""
      }
      if (datos.titulo || datos.canal || datos.visitas || datos.likes || datos.duracion) return datos
    } catch (e) {}
  }
  return null
}

export async function zetaCorePlayMeta(query, kind) {
  const texto = String(query || "").trim()

  try {
    const data = await nexuryGet(`/api/youtube?query=${encodeURIComponent(texto)}&type=${kind === "audio" ? "audio" : "video"}`)
    const videoId = extractVideoId(String(data?.videoId || "")) || extractVideoId(String(data?.url || "")) || extractVideoId(texto) || null
    const duracionTexto = typeof data?.duration === "object" ? (data.duration.text || "") : (data?.duration || "")
    const meta = {
      videoId,
      titulo: data?.title || "",
      canal: data?.author || "",
      visitas: numeroDe(data?.views),
      likes: 0,
      duracion: nexuryDuracionSegundos(duracionTexto),
      link: String(data?.url || enlaceDeYouTube(texto)),
      miniatura: data?.thumbnail || "",
      descargaDirecta: String(data?.download?.url || "").trim(),
      consulta: texto
    }
    if (meta.videoId && (!meta.canal || !meta.visitas || !meta.duracion)) {
      try {
        const extra = await metaVistaYoutube(meta.videoId)
        if (extra) {
          meta.titulo = meta.titulo || extra.titulo
          meta.canal = meta.canal || extra.canal
          meta.visitas = meta.visitas || extra.visitas
          meta.likes = meta.likes || extra.likes
          meta.duracion = meta.duracion || extra.duracion
          meta.miniatura = meta.miniatura || extra.miniatura
        }
      } catch (e) {}
    }
    return meta
  } catch (eNexury) {

  }
  const params = new URLSearchParams(/^https?:\/\//i.test(texto) ? { url: texto } : { query: texto })

  if (kind !== "audio") params.set("quality", "1080p")
  const data = await zetaCoreJsonReintentado(kind === "audio" ? "/ytmp3" : "/ytmp4", params)
  if (data?.aviso) log(`ZETA-CORE aviso: ${String(data.aviso).slice(0, 120)}`)
  const videoId = extractVideoId(String(data?.videoId || "")) || extractVideoId(String(data?.link || "")) || extractVideoId(texto) || null
  const meta = {
    videoId,
    titulo: data?.titulo || data?.title || "",
    canal: data?.canal || data?.autor || data?.channel || "",
    visitas: numeroDe(data?.visitas ?? data?.views),
    likes: numeroDe(data?.likes),
    duracion: Number(data?.duracion_segundos) || 0,
    link: String(data?.link || enlaceDeYouTube(texto)),
    miniatura: data?.miniatura || data?.thumbnail || "",
    descargaDirecta: String(data?.descarga_directa || "").trim(),
    consulta: texto
  }
  if (meta.videoId && (!meta.canal || !meta.visitas || !meta.likes || !meta.duracion)) {
    try {
      const extra = await metaVistaYoutube(meta.videoId)
      if (extra) {
        meta.titulo = meta.titulo || extra.titulo
        meta.canal = meta.canal || extra.canal
        meta.visitas = meta.visitas || extra.visitas
        meta.likes = meta.likes || extra.likes
        meta.duracion = meta.duracion || extra.duracion
        meta.miniatura = meta.miniatura || extra.miniatura
      }
    } catch (e) {}
  }
  return meta
}

function zetaCoreDlClaves() {
  try {
    const file = path.join(root, "zeta-core.txt")
    if (fs.existsSync(file)) {
      const lines = fs
        .readFileSync(file, "utf8")
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
      const candidatas = [lines[2], lines[1]].filter((c) => c && !/^https?:\/\//i.test(c))
      return [...new Set(candidatas)]
    }
  } catch {}
  return []
}

function urlConClaveDl(urlTexto, clave) {
  let url
  try {
    url = new URL(String(urlTexto))
  } catch {
    return String(urlTexto)
  }
  if (!/\/dl\/?$/.test(url.pathname)) return String(urlTexto)
  if (url.searchParams.get("key")) return String(urlTexto)
  if (!clave) throw new Error("la API devolvio un enlace /dl que exige clave pero falta la clave en la linea 3 de zeta-core.txt")
  url.searchParams.set("key", clave)
  return url.toString()
}

function mensajeDeCuerpoJson(data, fallback) {
  const d = data && typeof data === "object" ? data : {}
  const code = typeof d.code === "string" ? d.code : ""
  const texto = d.message || (typeof d.error === "string" ? d.error : "") || d.error?.message || ""
  const combinado = `${code} ${texto}`
  if (/AGE_CHECK|AGE_RESTRICTED|restricci[oó]n de edad|restriccion de edad/i.test(combinado)) return "restriccion de edad"
  return code && texto && !texto.includes(code) ? `${code}: ${texto}` : texto || fallback || "error de ZETA-CORE"
}

async function descargarZetaDirecto(directo, config, claves) {
  const headers = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
    Accept: "*/*"
  }
  let usada = ""
  let esWrapperDl = false
  try {
    esWrapperDl = /\/dl\/?$/.test(new URL(directo).pathname)
  } catch {}
  if (esWrapperDl) {
    const existente = (() => {
      try {
        const v = new URL(directo).searchParams.get("key")
        return v ? v : ""
      } catch {
        return ""
      }
    })()
    if (existente) {
      usada = existente
      directo = String(directo)
    } else {
      if (!claves || !claves.length) throw new Error("la API devolvio un enlace /dl que exige clave pero falta la clave en la linea 3 de zeta-core.txt")
      directo = urlConClaveDl(directo, claves[0])
      try {
        usada = new URL(directo).searchParams.get("key") || ""
      } catch {}
    }
    if (usada) headers["x-api-key"] = usada
  }
  if (config.bypass) headers["x-vercel-protection-bypass"] = config.bypass
  for (let intento = 1; intento <= 3; intento++) {
    const archivoTemporal = path.join(root, `juvia_zeta_directo_${Date.now().toString(36)}.part`)
    try {
      await descargarArchivo(directo, archivoTemporal, { headers, timeout: 600000, minimo: 1 })
      const buffer = fs.readFileSync(archivoTemporal)
      try { fs.rmSync(archivoTemporal, { force: true }) } catch {}
      const pareceJson = buffer.length && (buffer[0] === 0x7b || buffer[0] === 0x5b)
      const pareceHtml = buffer.length && buffer[0] === 0x3c
      if (pareceJson) {
        let data = null
        try { data = JSON.parse(buffer.toString("utf8")) } catch {}
        if (data && (data.ok === false || data.error || data.message)) {
          const e = new Error(mensajeDeCuerpoJson(data, "la API no devolvio el archivo"))
          e.status = 502
          e.reintentar = data?.reintentar === true
          throw e
        }
      } else if (pareceHtml) {
        throw new Error("el enlace de descarga devolvio HTML en lugar del archivo (token del CDN vencido)")
      }
      if (!buffer.length) throw new Error("archivo vacío de ZETA-CORE")
      if (buffer.length < 1024) throw new Error("el archivo recibido es demasiado chico para ser un media valido")
      return buffer
    } catch (e) {
      try { fs.rmSync(archivoTemporal, { force: true }) } catch {}
      let status = Number(e?.response?.status || e?.status) || 0
      if (!status) { const m = String(e?.message || "").match(/HTTP (\d+)/); if (m) status = Number(m[1]) }
      let reintentar = e?.reintentar === true
      let mensaje = String(e?.message || e)
      if (status && e?.response?.data) {
        try {
          const data = JSON.parse(Buffer.from(e.response.data).toString("utf8"))
          reintentar = data?.reintentar === true
          mensaje = mensajeDeCuerpoJson(data, `HTTP ${status}`)
        } catch {}
      }
      if (/^Request failed with status code/i.test(mensaje) && status && mensaje.endsWith(String(status))) mensaje = `HTTP ${status}`
      if (status === 401) {
        const restante = (claves || []).find((c) => c !== usada) || null
        const err = new Error(restante ? "clave /dl rechazada (401)" : "clave /dl rechazada (401): la DL_KEY del entorno de Vercel esta desactualizada")
        err.esClaveRechazada = true
        err.claveRechazada = usada
        err.siguienteClave = restante
        throw err
      }
      if (status === 400 || status === 404) throw new Error(mensaje)
      if (status === 502 && reintentar && intento < 3) {
        await sleepMs(intento === 1 ? 3000 : 8000)
        continue
      }
      throw new Error(mensaje)
    }
  }
  throw new Error("fallo la descarga de ZETA-CORE")
}

export async function zetaCorePlayDl(meta, kind) {
  try {
  if (!meta || typeof meta !== "object") meta = { descargaDirecta: meta, videoId: meta }
  const config = zetaCoreConfig()
  const claves = zetaCoreDlClaves()
  const wrapperDe = (id) => {
    const params = new URLSearchParams({ query: String(id), kind: kind === "audio" ? "audio" : "video" })
    if (kind !== "audio") params.set("quality", "1080p")
    return `${config.base}/dl?${params.toString()}`
  }
  let directo = String(meta.descargaDirecta || "").trim() || (meta.videoId ? wrapperDe(meta.videoId) : "")
  if (!/^https?:\/\//i.test(directo)) throw new Error("la API no devolvio enlace de descarga")
  let wrapperProbado = Boolean(meta.videoId) && directo === wrapperDe(meta.videoId)
  let ultimoError = null
  const clavesProbadas = new Set()
  for (let ciclo = 1; ciclo <= 4; ciclo++) {
    try {
      return await descargarZetaDirecto(directo, config, claves)
    } catch (e) {
      if (e?.esClaveRechazada) {
        if (e?.claveRechazada) clavesProbadas.add(String(e.claveRechazada))
        if (e?.siguienteClave && !clavesProbadas.has(String(e.siguienteClave))) {
          clavesProbadas.add(String(e.siguienteClave))
          try {
            const u = new URL(directo)
            if (/\/dl\/?$/.test(u.pathname)) {
              u.searchParams.set("key", e.siguienteClave)
              directo = u.toString()
              continue
            }
          } catch {}
        }
        throw new Error("clave /dl rechazada (401): la DL_KEY del entorno de Vercel esta desactualizada")
      }
      ultimoError = e
      const msg = String(e?.message || e)
      if (/401|falta la clave|restriccion de edad|no esta disponible|VIDEO_UNAVAILABLE|VIDEO_ID_INVALID|HTTP 400|HTTP 404/.test(msg)) throw e
      if (ciclo >= 4) throw e
      await sleepMs(ciclo === 1 ? 3000 : 8000)
      let nuevo = ""
      if (!wrapperProbado && meta.videoId) {
        nuevo = wrapperDe(meta.videoId)
        wrapperProbado = true
      } else if (meta.consulta) {
        try {
          const fresco = await zetaCorePlayMeta(meta.consulta, kind)
          nuevo = String(fresco?.descargaDirecta || "").trim()
        } catch {}
      }
      if (!/^https?:\/\//i.test(nuevo) || nuevo === directo) throw ultimoError
      directo = nuevo
    }
  }
  } catch (eZeta) {

    throw eZeta
  }
}

// Info completa de un video (o del primer resultado de una busqueda) con una
// sola llamada a yt-dlp: titulo, duracion, miniatura y formatos con bitrate y
// peso. Sirve para elegir la calidad adaptativa sin descargar nada.
export async function obtenerInfoYoutube(consulta, opciones = {}) {
  const texto = String(consulta || "").trim()
  if (!texto) throw new Error("no encontré ese video en YouTube")
  const binary = await ensureYtDlp()
  if (!binary) throw new Error("yt-dlp no esta disponible en el servidor")
  const idDirecto = extractVideoId(texto)
  const entrada = idDirecto
    ? `https://www.youtube.com/watch?v=${idDirecto}`
    : /^https?:\/\//i.test(texto)
      ? texto
      : `ytsearch1:${texto}`
  const cookiesPath = path.join(root, "cookies.txt")
  const clientes = Array.isArray(opciones?.clientes) ? opciones.clientes : ["tv_embedded", null]
  let ultimoError = null
  for (const cliente of clientes) {
    const args = ["--dump-json", "--no-download", "--no-playlist", "--no-warnings", "--geo-bypass", "--skip-download", "--no-check-formats"]
    if (fs.existsSync(cookiesPath)) args.push("--cookies", cookiesPath)
    const base = path.basename(String(process.execPath || "")).toLowerCase()
    if (base.includes("node")) args.push("--js-runtimes", `node:${process.execPath}`)
    if (cliente) args.push("--extractor-args", `youtube:player_client=${cliente}`)
    args.push(entrada)
    try {
      const { stdout } = await ejecutar(binary, args, {
        timeout: Number(opciones?.timeoutMs) > 0 ? Number(opciones.timeoutMs) : 12000,
        maxBuffer: 64 * 1024 * 1024,
        windowsHide: true,
        cwd: root
      })
      const linea = String(stdout || "").split(/\r?\n/).map((l) => l.trim()).find((l) => l.startsWith("{"))
      if (!linea) throw new Error("yt-dlp no devolvio informacion del video")
      const j = JSON.parse(linea)
      const id = extractVideoId(String(j.id || "")) || idDirecto || ""
      const formatos = (Array.isArray(j.formats) ? j.formats : []).map((f) => ({
        format_id: f.format_id,
        ext: f.ext,
        vcodec: f.vcodec,
        acodec: f.acodec,
        height: Number(f.height) || 0,
        width: Number(f.width) || 0,
        fps: Number(f.fps) || 0,
        tbr: Number(f.tbr) || 0,
        abr: Number(f.abr) || 0,
        filesize: Number(f.filesize) || 0,
        filesize_approx: Number(f.filesize_approx) || 0,
        protocol: f.protocol || ""
      }))
      return {
        videoId: id,
        titulo: String(j.title || ""),
        canal: String(j.channel || j.uploader || ""),
        visitas: Number(j.view_count) || 0,
        likes: Number(j.like_count) || 0,
        duracion: Number(j.duration) || 0,
        miniatura: String(j.thumbnail || (id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : "")),
        publicacion: String(j.upload_date || ""),
        descripcion: String(j.description || "").slice(0, 140),
        alturaMaxima: Math.max(0, ...formatos.map((f) => f.height || 0)),
        fps: Number(j.fps) || 0,
        formatos
      }
    } catch (e) {
      ultimoError = e
    }
  }
  throw ultimoError || new Error("yt-dlp no devolvio informacion del video")
}

export async function descargarYoutubeLocal(consulta, tipo = "video", opciones = {}) {
  const texto = String(consulta || "").trim()
  if (!texto) throw new Error("no encontré ese video en YouTube")
  const videoId = extractVideoId(texto) || (await resolveVideo(texto))
  if (!videoId) throw new Error("no encontré ese video en YouTube")
  const esAudio = tipo === "audio"
  const r = await descargarConCapas(consulta, esAudio ? "audio" : "video", { ...opciones, videoId })
  return { archivo: r.archivo, titulo: r.titulo || "", tipo: esAudio ? "audio" : "video", videoId }
}

export {
  ensureYtDlp,
  ensureFfmpeg,
  resolveVideo,
  searchVideos,
  mediaFile,
  patchPlayDl,
  patchedSearch,
  patchedStream,
  customApiInfo,
  customApiDownloadUrl,
  zetaCoreFacebookInfo,
  zetaCoreBase,
  zetaCoreYt,
  zetaCoreMeta,
  zetaCoreDl,
  zetaCoreTiktok,
  zetaCoreX,
  zetaCoreInstagram,
  zetaCoreFacebook,
  zetaCoreSpotify,
  spotifyBuscar,
  spotifyDetalleTrack,
  zetaCoreTtSearch,
  zetaCorePin,
  metaVistaYoutube,
  checkCookiesSession,
  descargarConCapas,
  diagnoseVideo
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (invokedDirectly) {
  const query = process.argv.slice(2).join(" ").trim() || "hola remix"
  const id = await resolveVideo(query)
  if (!id) {
    logDetalle("No se encontró el video")
    process.exit(1)
  }
  const file = await mediaFile(id, "audio")
  logDetalle(`OK ${file}`)
}

async function diagnoseVideo(query) {
  const lines = []
  const t = String(query || "").trim()
  const m = t.match(/(?:v=|youtu\.be\/|shorts\/)([A-Za-z0-9_-]{11})/)
  const id = m ? m[1] : (/^[A-Za-z0-9_-]{11}$/.test(t) ? t : "")
  const url = id ? `https://www.youtube.com/watch?v=${id}` : t
  lines.push(`URL: ${url}`)

  const binary = await ensureYtDlp()
  if (!binary) {
    lines.push("yt-dlp: NO disponible")
    return lines.join("\n")
  }
  try {
    const { stdout } = await execAsync(`"${binary}" --version`, { timeout: 30000 })
    lines.push(`yt-dlp: ${String(stdout).trim()} (${binary})`)
  } catch (e) {
    lines.push(`yt-dlp: error al ejecutar (${String(e?.message || e).slice(0, 120)})`)
  }

  try {
    const c = await checkCookiesSession()
    const cookieState =
      c.count === 0
        ? "NO presente"
        : c.loggedIn === true
          ? `presente (${c.count} cookies, sesion: SI)`
          : c.loggedIn === false
            ? `presente (${c.count} cookies, sesion: NO)`
            : `presente (${c.count} cookies, sesion: no verificada)`
    lines.push(`cookies: ${cookieState}`)
  } catch (e) {
    lines.push(`cookies: error (${String(e?.message || e).slice(0, 120)})`)
  }

  const selector = "bv*[height<=720][filesize_approx<?55M][vcodec^=avc1][ext=mp4]+ba[ext=m4a]/bv*[height<=720][filesize_approx<?55M][vcodec^=avc1]+ba[ext=m4a]/bv*[height<=480][filesize_approx<?55M][vcodec^=avc1][ext=mp4]+ba[ext=m4a]/bv*[height<=360][vcodec^=avc1][ext=mp4]+ba[ext=m4a]/b[height<=720]/b"

  const intentos = [
    { cliente: "tv_embedded", noCheck: true },
    { cliente: "tv_embedded", noCheck: false },
    { cliente: "auto", noCheck: true },
    { cliente: "auto", noCheck: false }
  ]

  for (const it of intentos) {
    const args = [
      "-f", selector,
      "--merge-output-format", "mp4",
      "--max-filesize", "1900M",
      "--no-playlist", "--no-warnings", "--geo-bypass", "--no-mtime", "--no-simulate",
      "--user-agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      "--retries", "1", "--fragment-retries", "1", "--socket-timeout", "10",
      "--concurrent-fragments", "8",
      "--print", "after_move:filepath"
    ]
    if (it.noCheck) args.push("--no-check-formats")
    if (it.cliente !== "auto") args.push("--extractor-args", `youtube:player_client=${it.cliente}`)
    args.push("-o", "/tmp/ytdebug.%(ext)s", url)

    const inicio = Date.now()
    let rc = 0
    let stderr = ""
    let stdout = ""
    try {
      const r = await execAsync(`"${binary}" ${args.map((a) => `"${String(a).replace(/"/g, '\\"')}"`).join(" ")}`, { timeout: 120000, maxBuffer: 1024 * 1024 * 4 })
      stdout = String(r.stdout || "")
      stderr = String(r.stderr || "")
    } catch (e) {
      rc = typeof e?.code === "number" ? e.code : 1
      stdout = String(e?.stdout || "")
      stderr = String(e?.stderr || e?.message || "")
    }
    const dur = Date.now() - inicio
    const ultimas = stderr.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(-3).join(" | ") || "(sin stderr)"
    lines.push(`${it.cliente}/${it.noCheck ? "no-check" : "check"}: ${rc === 0 ? "OK" : "FAIL"} ${Math.round(dur / 1000)}s`)
    lines.push(`  ${ultimas.slice(0, 260)}`)
    try {
      const fs = await import("node:fs")
      for (const n of fs.readdirSync("/tmp")) {
        if (n.startsWith("ytdebug.")) try { fs.rmSync(`/tmp/${n}`, { force: true }) } catch {}
      }
    } catch {}
  }

  return lines.join("\n")
}
