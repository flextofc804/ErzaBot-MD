import { panel, obtenerMetaGrupo, getGroupSettings, getUserEconomy, getUserProfile, getUserGacha, getWarns, addXP, formatCoins, getRarityColor, reaccionar, startTyping, stopTyping, sleep, tempFile, removeFile, searchHistory, ttSearchCooldown, gachaCharacters, config, downloadMediaMessage, getContentType, fs, path, pino, axios, crypto, enviarPortada, decorarPortada, fmtDuracion, fmtVisitas, isNsfwText, normalizeText, menuCategorias, contarUsuariosBot, formatearUptime, fechaHoraArgentina, imageToSticker, videoToSticker, stickerToImage, primerFrameVideo, loadSharp, loadFfmpeg, stickerListo, spackPorNombre, SPACK_PENDIENTES, mandarPackReal, sendAlbumVideos, enviarMenuVisual, elegirSimbolos, estilizarLetra, jidCore, jidVariantSet, jidANumero, numeroLimpioSub, pinSearchCooldown, iniciarSubBot, detenerSubBot, SUBBOTS, PEDIGO_CODIGO, PREFIJOS_BASE } from "../../lib/legacy-bridge.js"

export default {
  command: ["steal","robar","rob"],
  category: "economia",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Migrado de index-legacy.js (steal, robar, rob)",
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
    const command = "steal"
    const quoted = m.quoted
    const mentioned = m.mentioned
    const prefix = m.prefix || ctx.prefix
    const db = ctx.db
    const saveDB = ctx.guardarDB
    const getGroupMeta = (s, j) => obtenerMetaGrupo(s, j || from)

if (!isGroup) {
  await reply("Este comando solo funciona en grupos")
  return
}
const stealUser = getUserEconomy(sender)
const stealNow = Date.now()
const stealCooldown = 4 * 60 * 60 * 1000
if (stealNow - stealUser.lastSteal < stealCooldown) {
  const remaining = stealCooldown - (stealNow - stealUser.lastSteal)
  const minutes = Math.floor(remaining / 60000)
  await reply(`${panel(`ROBAR`, `> Debes esperar\n> Vuelve en: ${minutes} minutos`)}`)
  return
}
if (mentioned.length === 0) {
  await reply("Menciona a alguien para robarle")
  return
}
const target = mentioned[0]
const targetEcon = getUserEconomy(target)
if (targetEcon.coins < 100) {
  await reply("Esa persona no tiene suficientes coins para robar")
  return
}
const successSteal = Math.random() > 0.5
if (successSteal) {
  const amount = Math.floor(Math.random() * Math.min(targetEcon.coins, 2000)) + 100
  stealUser.coins += amount
  targetEcon.coins -= amount
  stealUser.lastSteal = stealNow
  saveDB()
  await reply(`${panel(`ROBÓ EXITOSO`, `> Robaste: ${formatCoins(amount)} coins\n> De: @${target.split("@")[0]}`)}`)
} else {
  const fine = Math.min(Math.floor(Math.random() * 800) + 200, stealUser.coins)
  stealUser.coins -= fine
  stealUser.lastSteal = stealNow
  saveDB()
  await reply(`${panel(`ROBÓ FALLIDO`, `> Te atraparon\n> Multa: ${formatCoins(fine)} coins`)}`)
}
  }
}
