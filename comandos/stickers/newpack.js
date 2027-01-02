import { panel, obtenerMetaGrupo, getGroupSettings, getUserEconomy, getUserProfile, getUserGacha, getWarns, addXP, formatCoins, getRarityColor, reaccionar, startTyping, stopTyping, sleep, tempFile, removeFile, searchHistory, ttSearchCooldown, gachaCharacters, config, downloadMediaMessage, getContentType, fs, path, pino, axios, crypto, enviarPortada, decorarPortada, fmtDuracion, fmtVisitas, isNsfwText, normalizeText, menuCategorias, contarUsuariosBot, formatearUptime, fechaHoraArgentina, imageToSticker, videoToSticker, stickerToImage, primerFrameVideo, loadSharp, loadFfmpeg, stickerListo, spackPorNombre, SPACK_PENDIENTES, mandarPackReal, sendAlbumVideos, enviarMenuVisual, elegirSimbolos, estilizarLetra, jidCore, jidVariantSet, jidANumero, numeroLimpioSub, pinSearchCooldown, iniciarSubBot, detenerSubBot, SUBBOTS, PEDIGO_CODIGO, PREFIJOS_BASE } from "../../lib/legacy-bridge.js"

export default {
  command: ["newpack","newstickerpack"],
  category: "stickers",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Migrado de index-legacy.js (newpack, newstickerpack)",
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
    const command = "newpack"
    const quoted = m.quoted
    const mentioned = m.mentioned
    const prefix = m.prefix || ctx.prefix
    const db = ctx.db
    const saveDB = ctx.guardarDB
    const getGroupMeta = (s, j) => obtenerMetaGrupo(s, j || from)

if (!text) {
  await reply(panel("¿QUÉ PACK CREAMOS?", `> Uso de comando: #newpack <nombre>`))
  return
}
if (!db.stickers[sender]) db.stickers[sender] = { packs: {} }
if (db.stickers[sender].packs[text]) {
  await reply("Ya tienes un pack con ese nombre")
  return
}
db.stickers[sender].packs[text] = { stickers: [], private: false, favorite: false, desc: "" }
saveDB()
await reply(`${panel(`PACK CREADO`, `> Nombre: ${text}\n> Usa #stickeradd para añadir stickers`)}`)
  }
}
