import { panel, obtenerMetaGrupo, getGroupSettings, getUserEconomy, getUserProfile, getUserGacha, getWarns, addXP, formatCoins, getRarityColor, reaccionar, startTyping, stopTyping, sleep, tempFile, removeFile, searchHistory, ttSearchCooldown, gachaCharacters, config, downloadMediaMessage, getContentType, fs, path, pino, axios, crypto, enviarPortada, decorarPortada, fmtDuracion, fmtVisitas, isNsfwText, normalizeText, menuCategorias, contarUsuariosBot, formatearUptime, fechaHoraArgentina, imageToSticker, videoToSticker, stickerToImage, primerFrameVideo, loadSharp, loadFfmpeg, stickerListo, spackPorNombre, SPACK_PENDIENTES, mandarPackReal, sendAlbumVideos, enviarMenuVisual, elegirSimbolos, estilizarLetra, jidCore, jidVariantSet, jidANumero, numeroLimpioSub, pinSearchCooldown, iniciarSubBot, detenerSubBot, SUBBOTS, PEDIGO_CODIGO, PREFIJOS_BASE } from "../../lib/legacy-bridge.js"

export default {
  command: ["sticker","s","stickers"],
  category: "stickers",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Migrado de index-legacy.js (sticker, s, stickers)",
  async execute(sock, m, args, ctx) {
    const msg = m.mensaje || { key: m.key, message: {} }
    const from = m.chat
    const sender = m.sender
    const senderNumber = m.senderNumber
    const isGroup = m.isGroup
    const isOwner = m.esOwner
    const isAdmin = async () => m.esAdmin
    const isBotAdmin = async () => m.botEsAdmin
    const reply = (texto, extra) => m.reply(texto, extra)
    const replyWithMention = (texto, menciones) => m.replyMencion(texto, menciones)
    const text = args.join(" ")
    const command = "sticker"
    const quoted = m.quoted
    const mentioned = m.mentioned
    const prefix = m.prefix || ctx.prefix
    const db = ctx.db
    const saveDB = ctx.guardarDB
    const getGroupMeta = (s, j) => obtenerMetaGrupo(s, j || from)

if (!quoted && !msg.message.imageMessage && !msg.message.videoMessage) {
  await reply("Responde a una imagen o video con #sticker")
  return
}
try {
  const mediaMsg = quoted ? { message: quoted } : msg
  const buffer = await downloadMediaMessage(mediaMsg, "buffer", {}, { logger: pino({ level: "silent" }) })
  if (!buffer) {
    await reply("No pude descargar el media")
    return
  }
  const isVideo = quoted?.videoMessage || msg.message.videoMessage
  let stickerBuffer = null
  try {
    stickerBuffer = isVideo ? await videoToSticker(buffer) : await imageToSticker(buffer)
  } catch (eVideo) {
    if (!isVideo) throw eVideo
    // si el sticker animado del video falla, ultimo recurso: primera
    // imagen del video como sticker estatico (sharp no lee mp4, hay
    // que extraer el frame con ffmpeg primero)
    stickerBuffer = await imageToSticker(await primerFrameVideo(buffer))
  }
  await sock.sendMessage(from, { sticker: stickerBuffer }, { quoted: msg })
} catch (e) {
  await reply(`Error al crear sticker (${String(e?.message || e).slice(0, 60)})`)
}
  }
}
