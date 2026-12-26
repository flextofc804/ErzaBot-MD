import { panel, desenvuelto } from "../../lib/handler.js"
import { loadSharp, tempFile, removeFile } from "../../lib/media-tools.js"
import { downloadMediaMessage } from "@whiskeysockets/baileys"
import { execFile } from "child_process"
import ffmpegPath from "ffmpeg-static"
import pino from "pino"
import fs from "fs"
import path from "path"

// Mejora una imagen: la agranda 2x (hasta 4096 px de ancho) con filtro
// Lanczos y le aplica nitidez. Si existe "sharp" lo usa; si no, usa ffmpeg.
//   .hd (respondiendo a una imagen) -> devuelve la imagen mejorada en HD
// También manda una copia como archivo para que WhatsApp no la comprima.

const MAX_ANCHO = 4096

function imagenDe(contenido) {
  if (!contenido || typeof contenido !== "object") return false
  if (contenido.imageMessage) return true
  const doc = contenido.documentMessage
  if (doc && String(doc.mimetype || "").toLowerCase().startsWith("image/")) return true
  return false
}

async function mejorarImagen(buffer) {
  const sharp = await loadSharp()
  if (sharp) {
    const meta = await sharp(buffer, { failOn: "none" }).metadata().catch(() => ({}))
    const ancho = Number(meta?.width) || 0
    const nuevoAncho = ancho ? Math.min(Math.max(1, Math.round(ancho * 2)), MAX_ANCHO) : MAX_ANCHO
    return await sharp(buffer, { failOn: "none" })
      .rotate()
      .resize({ width: nuevoAncho, kernel: "lanczos3", withoutEnlargement: false })
      .sharpen({ sigma: 1.2 })
      .jpeg({ quality: 95, chromaSubsampling: "4:4:4" })
      .toBuffer()
  }

  const entrada = tempFile("img")
  const salida = tempFile("jpg")
  fs.writeFileSync(entrada, buffer)
  try {
    const binario = ffmpegPath && fs.existsSync(ffmpegPath) ? ffmpegPath : "ffmpeg"
    const filtro = `scale='min(iw*2,${MAX_ANCHO})':-2:flags=lanczos,unsharp=5:5:0.8:5:5:0.0`
    await new Promise((resolver, rechazar) => {
      execFile(
        binario,
        ["-y", "-i", entrada, "-vf", filtro, "-q:v", "1", "-frames:v", "1", "-an", salida],
        { timeout: 60000 },
        (error) => (error ? rechazar(error) : resolver())
      )
    })
    return fs.readFileSync(salida)
  } finally {
    removeFile(entrada)
    removeFile(salida)
  }
}

export default {
  command: ["hd", "mejorar", "enhance"],
  category: "utilidades",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Mejora una imagen en HD (responde a la imagen con .hd)",
  async execute(sock, m, args, ctx) {
    const prefix = ctx.prefix || m.prefix || "."
    const msg = m.mensaje || { key: m.key, message: {} }
    const from = m.chat

    const citado = m.quoted ? desenvuelto(m.quoted) : null
    const propio = desenvuelto(msg.message || {})
    const contenido = [citado, propio].find((c) => imagenDe(c))

    if (!contenido) {
      await m.reply(
        panel(
          "MEJORAR IMAGEN EN HD",
          [
            "> Responde a una imagen con el comando:",
            `> *${prefix}hd*`,
            "> Te la devuelvo mejorada y con más resolución ✨"
          ].join("\n")
        )
      )
      return
    }

    try {
      if (typeof m.reaccionar === "function") await m.reaccionar("✨").catch(() => {})
    } catch {}
    try {
      if (typeof m.escribiendo === "function") await m.escribiendo(true)
    } catch {}

    try {
      const original = await downloadMediaMessage({ message: contenido }, "buffer", {}, { logger: pino({ level: "silent" }) })
      if (!original || !original.length) throw new Error("sin imagen")

      const mejorada = await mejorarImagen(original)

      await sock.sendMessage(
        from,
        { image: mejorada, caption: "✨ Imagen mejorada en HD (2x)" },
        { quoted: msg }
      )

      // Copia como documento: WhatsApp no la recomprime y conserva la calidad.
      const tmp = path.join(process.cwd(), `erzabot_hd_${Date.now()}.jpg`)
      fs.writeFileSync(tmp, mejorada)
      try {
        await sock.sendMessage(
          from,
          {
            document: { url: tmp },
            mimetype: "image/jpeg",
            fileName: `hd_${Date.now()}.jpg`,
            caption: "📎 Versión HD sin compresión"
          },
          { quoted: msg }
        )
      } finally {
        removeFile(tmp)
      }
    } catch (error) {
      await m.reply(
        panel(
          "ERROR AL MEJORAR LA IMAGEN",
          [
            "> No pude mejorar esa imagen 😕",
            "> Prueba de nuevo respondiendo a la foto con:",
            `> *${prefix}hd*`
          ].join("\n")
        )
      )
    } finally {
      try {
        if (typeof m.escribiendo === "function") await m.escribiendo(false)
      } catch {}
    }
  }
}
