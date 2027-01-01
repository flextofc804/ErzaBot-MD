import fs from "fs"
import path from "path"
import { panel } from "../../lib/handler.js"
import { downloadMediaMessage } from "@whiskeysockets/baileys"
import pino from "pino"
import FormData from "form-data"

const logger = pino({ level: "silent" })

function borrar(archivo) {
  try { if (archivo && fs.existsSync(archivo)) fs.unlinkSync(archivo) } catch {}
}

async function descargarMedia(m, sock) {
  // replied media
  const ctx = m.mensaje?.message?.extendedTextMessage?.contextInfo
  if (ctx?.quotedMessage) {
    const quotedMsg = {
      key: { remoteJid: m.chat, fromMe: false, id: ctx.stanzaId, participant: ctx.participant },
      message: ctx.quotedMessage
    }
    try {
      const buf = await downloadMediaMessage(quotedMsg, "buffer", {}, { logger, reuploadRequest: sock.updateMediaMessage })
      return buf
    } catch (e) {
      console.log(`[WHATMUSIC] download quoted fallo: ${String(e?.message || e).slice(0, 120)}`)
    }
  }
  // own media
  try {
    const buf = await downloadMediaMessage(m.mensaje || m, "buffer", {}, { logger })
    return buf
  } catch (e) {
    console.log(`[WHATMUSIC] download own fallo: ${String(e?.message || e).slice(0, 120)}`)
  }
  return null
}

function esVideo(buf) {
  // heurística por magic bytes
  if (!buf || buf.length < 12) return false
  const head = buf.slice(0, 12).toString("latin1")
  return head.includes("ftyp") || head.startsWith("\x00\x00\x00") && buf.slice(4, 8).toString() === "ftyp"
}

export default {
  command: ["whatmusic", "whmusic", "shazam", "identify"],
  category: "descargas",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Identifica la música de un audio/video respondido",
  async execute(sock, m, args, ctx) {
    m.reaccionar(["⏳", "🎵"]).catch(() => {})
    let archivo = null
    let audioPath = null
    try {
      const buf = await descargarMedia(m, sock)
      if (!buf || buf.length < 1000) {
        await m.reply(panel("¿QUÉ MÚSICA IDENTIFICAMOS?", `> Uso de comando: respondé a un audio/video con \`${ctx.prefix}whatmusic\`\n> Ejemplo: *${ctx.prefix}whatmusic* https://...`))
        return
      }
      archivo = path.join(process.cwd(), `juvia_wm_${Date.now()}.bin`)
      fs.writeFileSync(archivo, buf)

      // si es video, extraer audio
      const { execFile } = await import("child_process")
      const { promisify } = await import("util")
      const exec = promisify(execFile)
      const ffmpegBin = (await import("ffmpeg-static")).default
      audioPath = archivo + "_audio.mp3"
      try {
        await exec(ffmpegBin, ["-y", "-i", archivo, "-vn", "-t", "20", "-c:a", "libmp3lame", "-q:a", "4", audioPath], { timeout: 120000 })
      } catch (e) {
        // maybe already audio; try copy
        try { fs.copyFileSync(archivo, audioPath) } catch {}
      }
      if (!fs.existsSync(audioPath) || fs.statSync(audioPath).size < 1024) {
        // fallback: usar el archivo original
        audioPath = archivo
      }

      const token = process.env.AUDD_API_TOKEN || "test"
      const form = new FormData()
      form.append("api_token", token)
      form.append("file", fs.createReadStream(audioPath), { filename: "audio.mp3", contentType: "audio/mpeg" })
      form.append("return", "apple_music,spotify")

      const axiosMod = await import("axios")
      const axios = axiosMod.default || axiosMod
      const res = await axios.post("https://api.audd.io/", form, { headers: form.getHeaders(), maxBodyLength: Infinity, maxContentLength: Infinity, timeout: 120000 })
      const json = (res && res.data) ? res.data : {}
      if (!json || json.status !== "success") {
        await m.reply(panel("ERROR EN WHATMUSIC", `❌ No se pudo reconocer.\n> ${json?.error?.error_message || json?.error?.message || "respuesta inválida"}`))
        return
      }
      const r = json.result
      if (!r) {
        await m.reply(panel("SIN RESULTADO", "> No se encontró música en ese audio."))
        return
      }

      // cover
      let coverUrl = null
      if (r.apple_music?.artwork?.url) {
        coverUrl = r.apple_music.artwork.url.replace("{w}", "600").replace("{h}", "600")
      } else if (Array.isArray(r.spotify?.album?.images) && r.spotify.album.images.length) {
        coverUrl = r.spotify.album.images[0].url
      }

      // likes/popularity
      const popularity = r.spotify?.popularity
      const vistas = null

      // youtube best-effort
      let yt = null
      try {
        const q = encodeURIComponent(`${r.artist || ""} ${r.title || ""} official music video`)
        const searchRes = await fetch(`https://www.youtube.com/results?search_query=${q}`, { headers: { "User-Agent": "Mozilla/5.0" } })
        const html = await searchRes.text()
        const vidMatch = html.match(/"videoId":"([A-Za-z0-9_-]{11})"/)
        if (vidMatch) {
          const vid = vidMatch[1]
          const pageRes = await fetch(`https://www.youtube.com/watch?v=${vid}`, { headers: { "User-Agent": "Mozilla/5.0" } })
          const pageHtml = await pageRes.text()
          const viewsMatch = pageHtml.match(/"viewCount":"(\d+)"/)
          const likesMatch = pageHtml.match(/"likeCount":"(\d+)"/) || pageHtml.match(/"likes":\{"simpleText":"([\d.,]+)"/)
          yt = {
            id: vid,
            url: `https://www.youtube.com/watch?v=${vid}`,
            views: viewsMatch ? viewsMatch[1] : null,
            likes: likesMatch ? likesMatch[1] : null
          }
        }
      } catch (e) {
        console.log(`[WHATMUSIC] youtube fallo: ${String(e?.message || e).slice(0, 120)}`)
      }

      // caption
      const lineas = []
      lineas.push("┌─💙 𝗝𝗨𝗩𝗜𝗔𝗕𝗢𝗧-𝗠𝗗")
      lineas.push("├ 🎵 𝗪𝗛𝗔𝗧 𝗠𝗨𝗦𝗜𝗖")
      if (r.title) lineas.push(`├ 🎶 𝗧𝗶𝘁𝘂𝗹𝗼: ${r.title}`)
      if (r.artist) lineas.push(`├ 👤 𝗔𝗿𝘁𝗶𝘀𝘁𝗮: ${r.artist}`)
      if (r.album) lineas.push(`├ 💿 𝗔́𝗹𝗯𝘂𝗺: ${r.album}`)
      if (r.release_date) lineas.push(`├ 📅 𝗙𝗲𝗰𝗵𝗮: ${r.release_date}`)
      if (r.label) lineas.push(`├ 🏷️ 𝗟𝗮𝗯𝗲𝗹: ${r.label}`)
      if (r.timecode) lineas.push(`├ ⏱️ 𝗧𝗶𝗺𝗲𝗰𝗼𝗱𝗲: ${r.timecode}`)
      if (popularity != null) lineas.push(`├ 🔥 𝗣𝗼𝗽𝘂𝗹𝗮𝗿𝗶𝗱𝗮𝗱: ${popularity}/100`)
      if (yt?.views) lineas.push(`├ 👀 𝗩𝗶𝘀𝘁𝗮𝘀 (YT): ${fmtNum(yt.views)}`)
      if (yt?.likes) lineas.push(`├ ❤️ 𝗟𝗶𝗸𝗲𝘀 (YT): ${fmtNum(yt.likes)}`)
      if (r.song_link) lineas.push(`├ 🔗 ${r.song_link}`)
      if (yt?.url) lineas.push(`├ 📺 ${yt.url}`)
      lineas.push("└─⬇️ 𝗝𝗨𝗩𝗜𝗔𝗕𝗢𝗧-𝗠𝗗")
      const caption = lineas.join("\n")

      if (coverUrl) {
        try {
          await sock.sendMessage(m.chat, { image: { url: coverUrl }, caption }, { quoted: m.mensaje || undefined })
        } catch (e) {
          console.log(`[WHATMUSIC] portada fallo: ${String(e?.message || e).slice(0, 120)}`)
          await m.reply(caption)
        }
      } else {
        await m.reply(caption)
      }
      m.reaccionar(["✅", "🎵"]).catch(() => {})
    } catch (error) {
      console.log(`[WHATMUSIC] fallo: ${String(error?.message || error).slice(0, 160)}`)
      await m.reply(panel("ERROR EN WHATMUSIC", `❌ No pude identificar la música.\n> ${String(error?.message || error).slice(0, 140)}`))
      m.reaccionar(["❌"]).catch(() => {})
    } finally {
      borrar(archivo)
      if (audioPath && audioPath !== archivo) borrar(audioPath)
    }
  }
}

function fmtNum(n) {
  const v = Number(n)
  if (!Number.isFinite(v)) return String(n)
  if (v >= 1e6) return `${(v / 1e6).toFixed(1).replace(/\.0$/, "")}M`
  if (v >= 1e3) return `${(v / 1e3).toFixed(1).replace(/\.0$/, "")}K`
  return String(Math.round(v))
}
