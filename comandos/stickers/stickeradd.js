import { panel, obtenerMetaGrupo, getGroupSettings, getUserEconomy, getUserProfile, getUserGacha, getWarns, addXP, formatCoins, getRarityColor, reaccionar, startTyping, stopTyping, sleep, tempFile, removeFile, searchHistory, ttSearchCooldown, gachaCharacters, config, downloadMediaMessage, getContentType, fs, path, pino, axios, crypto, enviarPortada, decorarPortada, fmtDuracion, fmtVisitas, isNsfwText, normalizeText, menuCategorias, contarUsuariosBot, formatearUptime, fechaHoraArgentina, imageToSticker, videoToSticker, stickerToImage, primerFrameVideo, loadSharp, loadFfmpeg, stickerListo, spackPorNombre, SPACK_PENDIENTES, mandarPackReal, sendAlbumVideos, enviarMenuVisual, elegirSimbolos, estilizarLetra, jidCore, jidVariantSet, jidANumero, numeroLimpioSub, pinSearchCooldown, iniciarSubBot, detenerSubBot, SUBBOTS, PEDIGO_CODIGO, PREFIJOS_BASE } from "../../lib/legacy-bridge.js"

export default {
  command: ["stickeradd","addsticker"],
  category: "stickers",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Migrado de index-legacy.js (stickeradd, addsticker)",
  async execute(sock, m, args, ctx) {
    const msg = (m && m.mensaje && m.mensaje.key) ? m.mensaje : { key: { remoteJid: m?.chat, id: m?.id, fromMe: false }, message: {} }
    if (!msg.key.remoteJid) msg.key.remoteJid = m?.chat
    const from = msg.key.remoteJid || m?.chat
    const sender = m.sender
    const senderNumber = m.senderNumber
    const isGroup = m.isGroup
    const isOwner = m.esOwner
    const isAdmin = async () => m.esAdmin
    const isBotAdmin = async () => m.botEsAdmin
    const reply = (texto, extra) => m.reply(texto, extra)
    const replyWithMention = (texto, menciones) => m.replyMencion(texto, menciones)
    const text = args.join(" ")
    const command = "stickeradd"
    const quoted = m.quoted
    const mentioned = m.mentioned
    const prefix = m.prefix || ctx.prefix
    const db = ctx.db
    const saveDB = ctx.guardarDB
    const getGroupMeta = (s, j) => obtenerMetaGrupo(s, j || from)

if (!text) {
  await reply(panel("¿A QUÉ PACK AGREGAMOS?", `> Uso de comando: #stickeradd <nombre_pack>`))
  return
}
if (!quoted || !quoted.stickerMessage) {
  await reply("Responde a un sticker con #stickeradd <pack>")
  return
}
if (!db.stickers[sender]?.packs[text]) {
  await reply("No tienes un pack con ese nombre")
  return
}
try {
  const buffer = await downloadMediaMessage({ message: quoted }, "buffer", {}, { logger: pino({ level: "silent" }) })
  const base64 = buffer.toString("base64")
  db.stickers[sender].packs[text].stickers.push(base64)
  saveDB()
  await reply("Sticker añadido al pack")
} catch (e) {
  await reply("Error al añadir sticker")
}
  }
}
