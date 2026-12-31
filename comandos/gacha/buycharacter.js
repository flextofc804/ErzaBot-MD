import { panel, obtenerMetaGrupo, getGroupSettings, getUserEconomy, getUserProfile, getUserGacha, getWarns, addXP, formatCoins, getRarityColor, reaccionar, startTyping, stopTyping, sleep, tempFile, removeFile, searchHistory, ttSearchCooldown, gachaCharacters, config, downloadMediaMessage, getContentType, fs, path, pino, axios, crypto, enviarPortada, decorarPortada, fmtDuracion, fmtVisitas, isNsfwText, normalizeText, menuCategorias, contarUsuariosBot, formatearUptime, fechaHoraArgentina, imageToSticker, videoToSticker, stickerToImage, primerFrameVideo, loadSharp, loadFfmpeg, stickerListo, spackPorNombre, SPACK_PENDIENTES, mandarPackReal, sendAlbumVideos, enviarMenuVisual, elegirSimbolos, estilizarLetra, jidCore, jidVariantSet, jidANumero, numeroLimpioSub, pinSearchCooldown, iniciarSubBot, detenerSubBot, SUBBOTS, PEDIGO_CODIGO, PREFIJOS_BASE } from "../../lib/legacy-bridge.js"

export default {
  command: ["buycharacter","buychar","buyc"],
  category: "gacha",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Migrado de index-legacy.js (buycharacter, buychar, buyc)",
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
    const command = "buycharacter"
    const quoted = m.quoted
    const mentioned = m.mentioned
    const prefix = m.prefix || ctx.prefix
    const db = ctx.db
    const saveDB = ctx.guardarDB
    const getGroupMeta = (s, j) => obtenerMetaGrupo(s, j || from)

if (!text) {
  await reply(panel("¿QUÉ PERSONAJE COMPRAMOS?", `> Uso de comando: #buycharacter <nombre>`))
  return
}
const buyChar = gachaCharacters.find(c => c.name.toLowerCase().includes(text.toLowerCase()))
if (!buyChar) {
  await reply("Personaje no encontrado")
  return
}
const buyUser = getUserEconomy(sender)
const buyGacha = getUserGacha(sender)
if (buyUser.coins < buyChar.value) {
  await reply(`Necesitas ${formatCoins(buyChar.value)} coins`)
  return
}
const alreadyOwned = buyGacha.characters.find(c => c.name === buyChar.name)
if (alreadyOwned) {
  await reply("Ya tienes este personaje")
  return
}
buyUser.coins -= buyChar.value
buyGacha.characters.push({ ...buyChar, claimedAt: Date.now() })
saveDB()
await reply(`${panel(`COMPRA EXITOSA`, `> ${buyChar.name}\n> ${buyChar.series}\n> Pagaste: ${formatCoins(buyChar.value)} coins`)}`)
  }
}
