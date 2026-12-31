import { panel, obtenerMetaGrupo, getGroupSettings, getUserEconomy, getUserProfile, getUserGacha, getWarns, addXP, formatCoins, getRarityColor, reaccionar, startTyping, stopTyping, sleep, tempFile, removeFile, searchHistory, ttSearchCooldown, gachaCharacters, config, downloadMediaMessage, getContentType, fs, path, pino, axios, crypto, enviarPortada, decorarPortada, fmtDuracion, fmtVisitas, isNsfwText, normalizeText, menuCategorias, contarUsuariosBot, formatearUptime, fechaHoraArgentina, imageToSticker, videoToSticker, stickerToImage, primerFrameVideo, loadSharp, loadFfmpeg, stickerListo, spackPorNombre, SPACK_PENDIENTES, mandarPackReal, sendAlbumVideos, enviarMenuVisual, elegirSimbolos, estilizarLetra, jidCore, jidVariantSet, jidANumero, numeroLimpioSub, pinSearchCooldown, iniciarSubBot, detenerSubBot, SUBBOTS, PEDIGO_CODIGO, PREFIJOS_BASE } from "../../lib/legacy-bridge.js"

export default {
  command: ["crime"],
  category: "economia",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Migrado de index-legacy.js (crime)",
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
    const command = "crime"
    const quoted = m.quoted
    const mentioned = m.mentioned
    const prefix = m.prefix || ctx.prefix
    const db = ctx.db
    const saveDB = ctx.guardarDB
    const getGroupMeta = (s, j) => obtenerMetaGrupo(s, j || from)

const crimeUser = getUserEconomy(sender)
const crimeNow = Date.now()
const crimeCooldown = 2 * 60 * 60 * 1000
if (crimeNow - crimeUser.lastCrime < crimeCooldown) {
  const remaining = crimeCooldown - (crimeNow - crimeUser.lastCrime)
  const minutes = Math.floor(remaining / 60000)
  await reply(`${panel(`CRIMEN`, `> La policía te busca\n> Vuelve en: ${minutes} minutos`)}`)
} else {
  const successCrime = Math.random() > 0.4
  if (successCrime) {
    const amount = Math.floor(Math.random() * 3000) + 1000
    crimeUser.coins += amount
    crimeUser.lastCrime = crimeNow
    addXP(sender, Math.max(5, Math.round(amount / 10)))
    saveDB()
    await reply(`${panel(`CRIMEN EXITOSO`, `> Robaste: ${formatCoins(amount)} coins\n> Cartera: ${formatCoins(crimeUser.coins)} coins`)}`)
  } else {
    const fine = Math.min(Math.floor(Math.random() * 1000) + 500, crimeUser.coins)
    crimeUser.coins = Math.max(0, crimeUser.coins - fine)
    crimeUser.lastCrime = crimeNow
    saveDB()
    await reply(`${panel(`CRIMEN FALLIDO`, `> Te atraparon\n> Multa: ${formatCoins(fine)} coins\n> Cartera: ${formatCoins(crimeUser.coins)} coins`)}`)
  }
}
  }
}
