import fs from "fs"
import path from "path"
import { Readable } from "stream"
import { spawn } from "child_process"
import { panel } from "../../lib/handler.js"
import ffmpegPath from "ffmpeg-static"

const AUDIO_CMDS = ["play", "mp3", "ytaudio", "ytmp3", "musica", "cancion", "audio"]
const VIDEO_CMDS = ["play2", "mp4", "ytvideo", "ytmp4", "video", "vid"]
const ALL_CMDS = [...AUDIO_CMDS, ...VIDEO_CMDS]

const TEMP_DIR = path.resolve(process.cwd(), "temp")
function ensureTemp() {
  try { fs.mkdirSync(TEMP_DIR, { recursive: true }) } catch {}
}
function tempFile(ext) {
  ensureTemp()
  return path.join(TEMP_DIR, `juviabot_${Date.now()}_${Math.random().toString(36).slice(2)}${ext}`)
}
function removeFile(filePath) {
  try { if (filePath) fs.unlinkSync(filePath) } catch {}
}
function fileSize(filePath) {
  try { return fs.statSync(filePath).size } catch { return 0 }
}

const API_BASE = "https://api.nexurywa.xyz"
function nexuryKey() {
  return process.env.NEXURY_API_KEY || process.env.NEXURY_KEY || ""
}
async function nexuryGet(endpoint) {
  const key = nexuryKey()
  if (!key) throw new Error("Falta NEXURY_API_KEY o NEXURY_KEY en el entorno")
  const res = await fetch(`${API_BASE}${endpoint}`, { headers: { "X-API-Key": key } })
  if (!res.ok) throw new Error(`NEXURY HTTP ${res.status}`)
  const json = await res.json()
  if (!json?.status) throw new Error(json?.message || "NEXURY devolvió error")
  return json.data
}

function duracionSegundos(meta) {
  if (typeof meta?.duration?.seconds === "number") return meta.duration.seconds
  const texto = String(meta?.duration?.text || meta?.duration || meta?.duracion || "").trim()
  const partes = texto.split(":").map((n) => Number(n))
  if (partes.some((n) => Number.isNaN(n)) || !partes.length) return 0
  if (partes.length === 3) return partes[0] * 3600 + partes[1] * 60 + partes[2]
  if (partes.length === 2) return partes[0] * 60 + partes[1]
  return partes[0] || 0
}

function normalizarMeta(search, download) {
  const autor = search?.author?.name || search?.author || download?.author || ""
  return {
    title: download?.title || search?.title || "",
    url: download?.url || search?.url || "",
    author: autor,
    views: search?.views || download?.views || "",
    duration: search?.duration || download?.duration || "",
    publishDate: search?.publishDate || download?.publishDate || "",
    description: search?.description || search?.descripcion || download?.description || ""
  }
}

function buildDesign(meta, tipo) {
  const etiqueta = tipo === "VIDEO" ? "𝐕𝐈𝐃𝐄𝐎" : "𝐀𝐔𝐃𝐈𝐎"
  const duracion = typeof meta.duration === "object" ? (meta.duration.text || "") : (meta.duration || "")
  return [
    `🗽⃢⃢🗿 「 ✦ ${etiqueta} ✦ 」 🗽⃢⃢🗿`,
    "┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈",
    `𝐂𝐚𝐧𝐚𝐥: ${meta.author || ""}`,
    `𝐓𝐢𝐭𝐮𝐥𝐨: ${meta.title || ""}`,
    `𝐋𝐢𝐧𝐤: ${meta.url || ""}`,
    `𝐕𝐢𝐬𝐢𝐭𝐚𝐬: ${meta.views || ""}`,
    `𝐃𝐮𝐫𝐚𝐜𝐢𝐨𝐧: ${duracion}`,
    `𝐏𝐮𝐛𝐥𝐢𝐜𝐚𝐝𝐨: ${meta.publishDate || ""}`,
    `𝐃𝐞𝐬𝐜𝐫𝐢𝐩𝐜𝐢𝐨𝐧: ${String(meta.description || "").slice(0, 220)}`,
    "┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈",
    "( :̲̅:̲̅:[̲̅:★:]̲̅:̲̅:̲̅:̲̅ ) 𝐉𝐮𝐯𝐢𝐚𝐁𝐨𝐭-𝐌𝐃/𝐎𝐅𝐂"
  ].join("\n")
}

async function downloadFile(url, destino) {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Descarga HTTP ${res.status}`)
  const salida = fs.createWriteStream(destino)
  await new Promise((resolve, reject) => {
    Readable.fromWeb(res.body).pipe(salida)
    salida.on("finish", resolve)
    salida.on("error", reject)
  })
}

async function buscarMetadata(consulta) {
  const data = await nexuryGet(`/api/search/youtube?query=${encodeURIComponent(consulta)}`)
  const item = Array.isArray(data) ? data[0] : data
  if (!item) throw new Error("Sin resultados en NEXURY")
  return item
}

async function descargarNexury(consulta, tipo, quality) {
  const qs = `?query=${encodeURIComponent(consulta)}&type=${tipo}${quality ? `&quality=${encodeURIComponent(quality)}` : ""}`
  const data = await nexuryGet(`/api/youtube${qs}`)
  const urlDescarga = data?.download?.url
  if (!urlDescarga) throw new Error("NEXURY no devolvió URL de descarga")
  return { meta: data, downloadUrl: urlDescarga }
}

function runFfmpeg(args) {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath, args, { stdio: "ignore" })
    proc.on("close", (code) => (code === 0 ? resolve() : reject(new Error("ffmpeg falló"))))
    proc.on("error", reject)
  })
}

async function comprimirVideo(entrada, salida) {
  const intentos = [
    { escala: 854, crf: 28 },
    { escala: 640, crf: 30 },
    { escala: 480, crf: 32 }
  ]
  for (const intento of intentos) {
    try {
      await runFfmpeg([
        "-y", "-i", entrada,
        "-vf", `scale=-2:${intento.escala}`,
        "-c:v", "libx264", "-preset", "fast", "-crf", String(intento.crf),
        "-c:a", "aac", "-b:a", "128k",
        "-movflags", "+faststart",
        salida
      ])
      if (fs.existsSync(salida) && fileSize(salida) < 95 * 1024 * 1024) return true
    } catch {}
  }
  return fs.existsSync(salida)
}

async function runYtDlpJson(consulta) {
  return new Promise((resolve, reject) => {
    const proc = spawn("yt-dlp", ["-J", "--no-playlist", consulta], { stdio: ["ignore", "pipe", "pipe"] })
    let salida = ""
    proc.stdout.on("data", (d) => { salida += d })
    proc.on("close", (code) => {
      if (code !== 0) return reject(new Error("yt-dlp falló"))
      try { resolve(JSON.parse(salida)) } catch (e) { reject(e) }
    })
    proc.on("error", reject)
  })
}

async function runYtDlp(args) {
  return new Promise((resolve, reject) => {
    const proc = spawn("yt-dlp", args, { stdio: "ignore" })
    proc.on("close", (code) => (code === 0 ? resolve() : reject(new Error("yt-dlp falló"))))
    proc.on("error", reject)
  })
}

async function fallbackYtDlp(consulta, esAudio) {
  const info = await runYtDlpJson(consulta)
  const destino = tempFile(esAudio ? ".mp3" : ".mp4")
  if (esAudio) {
    await runYtDlp(["-x", "--audio-format", "mp3", "-o", destino, consulta])
  } else {
    await runYtDlp(["-f", "best[ext=mp4]/best", "-o", destino, consulta])
  }
  const meta = {
    title: info?.title || "",
    url: info?.webpage_url || consulta,
    author: info?.uploader || info?.channel || "",
    views: info?.view_count ? `${info.view_count} visualizaciones` : "",
    duration: info?.duration ? { text: `${Math.floor(info.duration / 60)}:${String(info.duration % 60).padStart(2, "0")}`, seconds: info.duration } : "",
    publishDate: info?.upload_date || "",
    description: info?.description || ""
  }
  return { meta, filePath: destino }
}

async function obtenerVideo(consulta, segundosDuracion) {
  const longDur = segundosDuracion > 900
  let qualities = longDur ? ["480p", "360p", "240p"] : ["720p"]
  let resultado = null
  let ultimo = null
  let ultimoError = null
  for (const q of qualities) {
    try {
      const { meta, downloadUrl } = await descargarNexury(consulta, "video", q)
      const destino = tempFile(".mp4")
      await downloadFile(downloadUrl, destino)
      const size = fileSize(destino)
      const candidato = { meta, filePath: destino, quality: q, size }
      ultimo = candidato
      if (!longDur || size <= 90 * 1024 * 1024) {
        resultado = candidato
        break
      }
    } catch (e) {
      ultimoError = e
    }
  }
  if (!resultado) resultado = ultimo
  if (!resultado) throw (ultimoError || new Error("No se pudo descargar el video"))

  if (!longDur && resultado.size > 90 * 1024 * 1024) {
    qualities = ["480p", "360p", "240p"]
    for (const q of qualities) {
      try {
        const { meta, downloadUrl } = await descargarNexury(consulta, "video", q)
        const destino = tempFile(".mp4")
        await downloadFile(downloadUrl, destino)
        const size = fileSize(destino)
        const candidato = { meta, filePath: destino, quality: q, size }
        ultimo = candidato
        if (size <= 90 * 1024 * 1024) {
          resultado = candidato
          break
        }
      } catch (e) {
        ultimoError = e
      }
    }
    if (!resultado) resultado = ultimo
    if (!resultado) throw (ultimoError || new Error("No se pudo descargar el video"))
  }

  const esLargo = segundosDuracion > 900 || resultado.size > 90 * 1024 * 1024
  if (esLargo && resultado.size > 90 * 1024 * 1024) {
    const comprimido = tempFile(".mp4")
    const ok = await comprimirVideo(resultado.filePath, comprimido)
    if (ok && fs.existsSync(comprimido)) {
      removeFile(resultado.filePath)
      resultado.filePath = comprimido
      resultado.size = fileSize(comprimido)
    }
  }
  return resultado
}

export default {
  name: "youtube",
  aliases: ["youtube"],
  command: ["youtube"],
  category: "descargas",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Descarga audio o video de YouTube usando NEXURY",
  async execute(sock, msg, args, ctx = {}) {
    const consulta = String(args.join(" ") || "").trim()
    const prefijo = ctx?.prefix || "."
    if (!consulta) {
      const ayuda = msg.reply
        ? await msg.reply(panel("¿QUÉ DESCARGAMOS DE YOUTUBE?", `> Uso de comando: \`${prefijo}play\` o \`${prefijo}video\` + nombre o link\n> Ejemplo: *${prefijo}play* una noche en Medellín`))
        : null
      return ayuda
    }

    const comandoInvocado = String(msg?.text || msg?.texto || "")
      .trim()
      .split(/\s+/)[0]
      .replace(/^[^a-zA-Z0-9]+/, "")
      .toLowerCase()
    const esVideo = VIDEO_CMDS.includes(comandoInvocado)
    const esAudio = !esVideo

    try { msg.reaccionar?.(esAudio ? ["⏳", "🎧", "🔎"] : ["⏳", "🎬", "🔎"]) } catch {}

    let meta = null
    let archivo = null
    try {
      const search = await buscarMetadata(consulta)
      const segundos = duracionSegundos(search)
      if (esAudio) {
        const quality = segundos > 3600 ? "64kbps" : "128kbps"
        const dl = await descargarNexury(consulta, "audio", quality)
        archivo = tempFile(".mp3")
        await downloadFile(dl.downloadUrl, archivo)
        meta = normalizarMeta(search, dl.meta)
      } else {
        const resultado = await obtenerVideo(consulta, segundos)
        archivo = resultado.filePath
        meta = normalizarMeta(search, resultado.meta)
      }
    } catch (errorNexury) {
      throw errorNexury
    }

    try {
      const design = buildDesign(meta, esAudio ? "AUDIO" : "VIDEO")
    const segundosFinal = duracionSegundos(meta)
    const sizeFinal = fileSize(archivo)
    const esLargo = esAudio
      ? segundosFinal > 3600
      : (segundosFinal > 900 || sizeFinal > 90 * 1024 * 1024)

    if (esLargo) {
      await sock.sendMessage(
        msg.chat,
        {
          document: { url: archivo },
          mimetype: esAudio ? "audio/mpeg" : "video/mp4",
          fileName: esAudio ? "juviabot_audio.mp3" : "juviabot_video.mp4",
          caption: design
        },
        { quoted: msg.mensaje || undefined }
      )
    } else {
      await msg.reply(design)
      if (esAudio) {
        await sock.sendMessage(
          msg.chat,
          { audio: { url: archivo }, mimetype: "audio/mpeg", ptt: false },
          { quoted: msg.mensaje || undefined }
        )
      } else if (sizeFinal > 50 * 1024 * 1024) {
        await sock.sendMessage(
          msg.chat,
          { document: { url: archivo }, mimetype: "video/mp4", fileName: "juviabot_video.mp4" },
          { quoted: msg.mensaje || undefined }
        )
      } else {
        try {
          await sock.sendMessage(
            msg.chat,
            { video: { url: archivo }, mimetype: "video/mp4" },
            { quoted: msg.mensaje || undefined }
          )
        } catch {
          await sock.sendMessage(
            msg.chat,
            { document: { url: archivo }, mimetype: "video/mp4", fileName: "juviabot_video.mp4" },
            { quoted: msg.mensaje || undefined }
          )
        }
      }
    }

    try { msg.reaccionar?.(["✅"]) } catch {}
    removeFile(archivo)
  } catch (error) {
    try { msg.reaccionar?.(["❌"]) } catch {}
    await msg.reply(panel("ERROR EN YOUTUBE", `> ${String(error?.message || error).slice(0, 220)}`))
  }
}
}
