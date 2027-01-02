import fs from "fs"
import os from "os"
import path from "path"
import axios from "axios"
import { exec as execCb } from "child_process"
import { promisify } from "util"
import { createCanvas, GlobalFonts } from "@napi-rs/canvas"

const execAsync = promisify(execCb)

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"

let fontsRegistered = false
function registrarFuentes() {
  if (fontsRegistered) return
  fontsRegistered = true
  const candidatos = [
    path.resolve(process.cwd(), "assets", "fonts"),
    path.resolve(process.cwd(), "assets", "fonts")
  ]
  const pares = [
    ["Poppins-Bold.ttf", "Poppins"],
    ["NotoColorEmoji.ttf", "NotoColorEmoji"]
  ]
  for (const dir of candidatos) {
    for (const [archivo, nombre] of pares) {
      const ruta = path.join(dir, archivo)
      try {
        if (fs.existsSync(ruta)) GlobalFonts.registerFromPath(ruta, nombre)
      } catch {}
    }
  }
  try {
    const sys = "C:/Windows/Fonts/seguiemj.ttf"
    if (fs.existsSync(sys)) GlobalFonts.registerFromPath(sys, "SegoeEmoji")
  } catch {}
}

let ffmpegStaticPath = null
try {
  ffmpegStaticPath = (await import("ffmpeg-static")).default
} catch {}
function ffmpegBin() {
  if (ffmpegStaticPath && fs.existsSync(ffmpegStaticPath)) return ffmpegStaticPath
  return "ffmpeg"
}

function limpiarTextoVoz(texto) {
  let s = String(texto || "")
  s = s.replace(/[\p{Extended_Pictographic}\p{Emoji_Presentation}\p{Emoji_Component}\p{Emoji}]/gu, " ")
  s = s.replace(/[^\p{L}\p{N}\s.,!?¡¿'"-]/gu, " ")
  s = s.replace(/\s+/g, " ").trim()
  if (!s) s = "emoji"
  return s
}

function partirTexto(texto, maxLen) {
  const words = String(texto || "").split(/\s+/).filter(Boolean)
  const chunks = []
  let cur = ""
  for (const w of words) {
    if ((cur + " " + w).trim().length <= maxLen) {
      cur = (cur + " " + w).trim()
    } else {
      if (cur) chunks.push(cur)
      cur = w
    }
  }
  if (cur) chunks.push(cur)
  return chunks.length ? chunks : ["emoji"]
}

async function generarAudio(textoVoz) {
  const chunks = partirTexto(textoVoz, 180)
  const buffers = []
  for (const chunk of chunks) {
    const url = `https://translate.google.com/translate_tts?ie=UTF-8&tl=es-AR&client=tw-ob&q=${encodeURIComponent(chunk)}`
    const r = await axios.get(url, { responseType: "arraybuffer", headers: { "User-Agent": UA }, timeout: 20000 })
    const buf = Buffer.from(r?.data || [])
    if (!buf.length) throw new Error("TTS devolvio audio vacio")
    buffers.push(buf)
  }
  return Buffer.concat(buffers)
}

function wrapText(ctx, text, maxWidth) {
  const words = String(text || "").split(/\s+/).filter(Boolean)
  const lines = []
  let current = ""
  for (const word of words) {
    const test = current ? current + " " + word : word
    if (ctx.measureText(test).width <= maxWidth) {
      current = test
    } else {
      if (current) lines.push(current)
      if (ctx.measureText(word).width > maxWidth) {
        let chunk = ""
        for (const ch of [...word]) {
          if (ctx.measureText(chunk + ch).width <= maxWidth) {
            chunk += ch
          } else {
            if (chunk) lines.push(chunk)
            chunk = ch
          }
        }
        if (chunk) current = chunk
        else current = ""
      } else {
        current = word
      }
    }
  }
  if (current) lines.push(current)
  if (!lines.length) lines.push(String(text || ""))
  return lines
}

async function renderStickerWebp(texto) {
  registrarFuentes()
  const W = 512
  const H = 512
  const pad = 40
  const canvas = createCanvas(W, H)
  const ctx = canvas.getContext("2d")
  ctx.fillStyle = "#ffffff"
  ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = "#000000"
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"

  const maxWidth = W - pad * 2
  const maxHeight = H - pad * 2

  let fontSize = 120
  let lines = []
  while (fontSize >= 20) {
    ctx.font = `bold ${fontSize}px Poppins, NotoColorEmoji, SegoeEmoji`
    lines = wrapText(ctx, texto, maxWidth)
    const lineHeight = Math.round(fontSize * 1.15)
    if (lines.length * lineHeight <= maxHeight) break
    fontSize -= 2
  }
  const lineHeight = Math.round(fontSize * 1.15)
  const totalHeight = lines.length * lineHeight
  const startY = (H - totalHeight) / 2 + lineHeight / 2
  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i], W / 2, startY + i * lineHeight)
  }
  return canvas.toBuffer("image/webp")
}

async function mp3AOpusOgg(mp3Buf) {
  const token = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  const tmpDir = os.tmpdir()
  const inFile = path.join(tmpDir, `brat2-${token}.mp3`)
  const outFile = path.join(tmpDir, `brat2-${token}.ogg`)
  fs.writeFileSync(inFile, mp3Buf)
  try {
    const bin = ffmpegBin()
    const cmd = `"${bin}" -y -i "${inFile}" -c:a libopus -b:a 48k -vbr on -application voip "${outFile}"`
    await execAsync(cmd, { timeout: 60000 })
    if (!fs.existsSync(outFile) || !fs.statSync(outFile).size) throw new Error("ffmpeg no genero ogg")
    return fs.readFileSync(outFile)
  } finally {
    try { fs.unlinkSync(inFile) } catch {}
    try { fs.unlinkSync(outFile) } catch {}
  }
}

export default {
  categoria: "stickers",
  comandos: ["brat2"],
  ayuda: "brat2 <texto> - sticker estilo brat + nota de voz",
  ejecutar: async (ctx) => {
    const { sock, from, msg, text, reply, reaccionar } = ctx
    const texto = String(text || "").trim().slice(0, 300)
    if (!texto) {
      await reply([
        "✧﹒˚﹒﹒˚﹒✧",
        "✿ 𝘣𝘳𝘢𝘵2 ✿",
        "escribe .brat2 + tu texto ✎",
        "✦ ejemplo: .brat2 hola beba ✦",
        "✧﹒˚﹒﹒˚﹒✧"
      ].join("\n"))
      return
    }
    await reaccionar(["🖼️"])
    try {
      const stickerBuf = await renderStickerWebp(texto)
      await sock.sendMessage(from, { sticker: stickerBuf }, { quoted: msg })

      const textoVoz = limpiarTextoVoz(texto)
      let audioBuf
      try {
        const mp3Buf = await generarAudio(textoVoz)
        try {
          audioBuf = await mp3AOpusOgg(mp3Buf)
          await sock.sendMessage(from, { audio: audioBuf, mimetype: "audio/ogg; codecs=opus", ptt: true }, { quoted: msg })
        } catch (eConv) {
          console.error("[brat2] conversion ogg fallo, envio mp3:", eConv?.message || eConv)
          await sock.sendMessage(from, { audio: mp3Buf, mimetype: "audio/mpeg", ptt: true }, { quoted: msg })
        }
      } catch (eTts) {
        console.error("[brat2] TTS fallo:", eTts?.message || eTts)
        await reply("❌ No se pudo generar la voz. Intenta de nuevo.")
      }
      await reaccionar(["✅"])
    } catch (e) {
      console.error("[brat2] error:", e?.message || e, e?.stack || "")
      await reply(`❌ Error generando el sticker: ${String(e?.message || e).slice(0, 200)}`)
    }
  }
}
