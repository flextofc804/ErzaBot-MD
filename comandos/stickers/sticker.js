import { panel, obtenerMetaGrupo, getGroupSettings, getUserEconomy, getUserProfile, getUserGacha, getWarns, addXP, formatCoins, getRarityColor, reaccionar, startTyping, stopTyping, sleep, tempFile, removeFile, searchHistory, ttSearchCooldown, gachaCharacters, config, downloadMediaMessage, getContentType, fs, path, pino, axios, crypto, enviarPortada, decorarPortada, fmtDuracion, fmtVisitas, isNsfwText, normalizeText, menuCategorias, contarUsuariosBot, formatearUptime, fechaHoraArgentina, imageToSticker, videoToSticker, stickerToImage, primerFrameVideo, loadSharp, loadFfmpeg, stickerListo, spackPorNombre, SPACK_PENDIENTES, mandarPackReal, sendAlbumVideos, enviarMenuVisual, elegirSimbolos, estilizarLetra, jidCore, jidVariantSet, jidANumero, numeroLimpioSub, pinSearchCooldown, iniciarSubBot, detenerSubBot, SUBBOTS, PEDIGO_CODIGO, PREFIJOS_BASE } from "../../lib/legacy-bridge.js"

// El media citado (o mandado junto al comando) puede venir envuelto:
// ver-una-vez, temporal o documento con texto. Hay que abrir el envoltorio
// antes de buscar la imagen o el video, si no el sticker no se crea.
const ENVOLTORIOS = [
  "ephemeralMessage",
  "viewOnceMessage",
  "viewOnceMessageV2",
  "viewOnceMessageV2Extension",
  "documentWithCaptionMessage"
]

function desenvolver(contenido) {
  let actual = contenido || null
  for (let i = 0; i < 4 && actual; i++) {
    const envoltorio = ENVOLTORIOS.find((clave) => actual && actual[clave] && actual[clave].message)
    if (!envoltorio) break
    actual = actual[envoltorio].message
  }
  return actual
}

// Que trae el mensaje: "imagen", "video", "sticker", "audio" o nada.
function tipoDe(contenido) {
  if (!contenido || typeof contenido !== "object") return ""
  if (contenido.imageMessage) return "imagen"
  if (contenido.videoMessage) return "video"
  if (contenido.stickerMessage) return "sticker"
  const documento = contenido.documentMessage
  if (documento) {
    const tipo = String(documento.mimetype || "").toLowerCase()
    if (tipo === "image/webp") return "sticker"
    if (tipo.startsWith("image/")) return "imagen"
    if (tipo.startsWith("video/")) return "video"
  }
  if (contenido.audioMessage) return "audio"
  return ""
}

function esWebp(buffer) {
  return (
    Buffer.isBuffer(buffer) &&
    buffer.length > 30 &&
    buffer.subarray(0, 4).toString("latin1") === "RIFF" &&
    buffer.subarray(8, 12).toString("latin1") === "WEBP"
  )
}

function esAnimado(buffer) {
  return esWebp(buffer) && buffer.includes("ANIM")
}

// WhatsApp acepta stickers animados hasta 1 MB y estaticos hasta 100 KB.
function entraEnWhatsApp(buffer) {
  if (!esWebp(buffer)) return false
  return buffer.length <= (esAnimado(buffer) ? 1024 * 1024 : 100 * 1024)
}

export default {
  command: ["sticker","s","stickers"],
  category: "stickers",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Migrado de index-legacy.js (sticker, s, stickers)",
  async execute(sock, m, args, ctx) {
    const msg = (m && m.mensaje && m.mensaje.key) ? m.mensaje : { key: { remoteJid: m?.chat, id: m?.id, fromMe: false }, message: {} }
    if (!msg.key.remoteJid) msg.key.remoteJid = m?.chat
    const from = msg.key.remoteJid || m?.chat
    const reply = (texto, extra) => m.reply(texto, extra)

    const contenidoPropio = desenvolver(msg?.message || {})
    const contenidoCitado = desenvolver(m.quoted || null)
    const tipoCitado = tipoDe(contenidoCitado)
    const tipoPropio = tipoDe(contenidoPropio)
    const tipo = tipoCitado || tipoPropio
    const contenido = tipoCitado ? contenidoCitado : contenidoPropio
    const prefix = m.prefix || ctx?.prefix || "."

    if (!tipo) {
      await reply(panel("¿QUÉ IMAGEN HACEMOS STICKER?", `> Uso de comando: respondé a una imagen o video con \`${prefix}s\`\n> Ejemplo: *${prefix}s* (respondiendo a una foto)`))
      return
    }
    if (tipo === "audio") {
      await reply("Eso es un audio. Mandá una imagen o un video para hacer el sticker")
      return
    }

    try {
      const buffer = await downloadMediaMessage({ message: contenido }, "buffer", {}, { logger: pino({ level: "silent" }) })
      if (!buffer || !buffer.length) {
        await reply("No pude bajar el archivo. Probá de nuevo")
        return
      }

      // Un sticker que ya es webp se manda tal cual: así no pierde la animación.
      let sticker = esWebp(buffer) && entraEnWhatsApp(buffer) ? buffer : null

      if (!sticker && tipo === "sticker") {
        sticker = await stickerListo(buffer)
      }
      if (!sticker && tipo === "video") {
        try {
          sticker = await videoToSticker(buffer)
        } catch {
          // Si el video no se puede animar, queda la primera imagen.
          sticker = await imageToSticker(await primerFrameVideo(buffer))
        }
        if (sticker && !entraEnWhatsApp(sticker)) {
          sticker = await imageToSticker(await primerFrameVideo(buffer))
        }
      }
      if (!sticker && tipo === "imagen") {
        sticker = await imageToSticker(buffer)
      }
      if (!sticker) {
        await reply("No pude convertir eso en sticker")
        return
      }

      await sock.sendMessage(from, { sticker }, { quoted: msg })
    } catch (e) {
      console.error("[sticker]", e)
      await reply("No pude hacer el sticker. Intentá de nuevo")
    }
  }
}
