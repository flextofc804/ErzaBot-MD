import { panel, obtenerMetaGrupo, getGroupSettings, getUserEconomy, getUserProfile, getUserGacha, getWarns, addXP, formatCoins, getRarityColor, reaccionar, startTyping, stopTyping, sleep, tempFile, removeFile, searchHistory, ttSearchCooldown, gachaCharacters, config, downloadMediaMessage, getContentType, fs, path, pino, axios, crypto, enviarPortada, decorarPortada, fmtDuracion, fmtVisitas, isNsfwText, normalizeText, menuCategorias, contarUsuariosBot, formatearUptime, fechaHoraArgentina, imageToSticker, videoToSticker, stickerToImage, primerFrameVideo, loadSharp, loadFfmpeg, stickerListo, spackPorNombre, SPACK_PENDIENTES, mandarPackReal, sendAlbumVideos, enviarMenuVisual, elegirSimbolos, estilizarLetra, jidCore, jidVariantSet, jidANumero, numeroLimpioSub, pinSearchCooldown, iniciarSubBot, detenerSubBot, SUBBOTS, PEDIGO_CODIGO, PREFIJOS_BASE } from "../../lib/legacy-bridge.js"

export default {
  command: ["coinflip","flip","cf"],
  category: "economia",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Migrado de index-legacy.js (coinflip, flip, cf)",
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
    const command = "coinflip"
    const quoted = m.quoted
    const mentioned = m.mentioned
    const prefix = m.prefix || ctx.prefix
    const db = ctx.db
    const saveDB = ctx.guardarDB
    const getGroupMeta = (s, j) => obtenerMetaGrupo(s, j || from)

const cfUser = getUserEconomy(sender)
let cfChoice = "cara"
let cfAmount = 50
if (args.length >= 2) {
  if (["cara", "cruz"].includes(args[0].toLowerCase())) {
    cfChoice = args[0].toLowerCase()
    cfAmount = parseInt(args[1]) || 50
  } else {
    cfAmount = parseInt(args[0]) || 50
    cfChoice = ["cara", "cruz"].includes(args[1]?.toLowerCase()) ? args[1].toLowerCase() : "cara"
  }
} else if (args.length === 1) {
  if (["cara", "cruz"].includes(args[0].toLowerCase())) {
    cfChoice = args[0].toLowerCase()
  } else {
    cfAmount = parseInt(args[0]) || 50
  }
}
if (isNaN(cfAmount) || cfAmount < 10) cfAmount = 10
if (cfUser.coins < cfAmount) {
  await reply("No tienes suficientes coins")
  return
}
const resultCF = Math.random() > 0.5 ? "cara" : "cruz"
if (cfChoice === resultCF) {
  cfUser.coins += cfAmount
  addXP(sender, Math.max(5, Math.round(cfAmount / 10)))
  saveDB()
  await reply(`${panel(`COINFLIP`, `> Salió: ${resultCF}\n> Ganaste: ${formatCoins(cfAmount)} coins\n> Cartera: ${formatCoins(cfUser.coins)} coins`)}`)
} else {
  cfUser.coins = Math.max(0, cfUser.coins - cfAmount)
  saveDB()
  await reply(`${panel(`COINFLIP`, `> Salió: ${resultCF}\n> Perdiste: ${formatCoins(cfAmount)} coins\n> Cartera: ${formatCoins(cfUser.coins)} coins`)}`)
}
  }
}
