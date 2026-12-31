import { panel, obtenerMetaGrupo, getGroupSettings, getUserEconomy, getUserProfile, getUserGacha, getWarns, addXP, formatCoins, getRarityColor, reaccionar, startTyping, stopTyping, sleep, tempFile, removeFile, searchHistory, ttSearchCooldown, gachaCharacters, config, downloadMediaMessage, getContentType, fs, path, pino, axios, crypto, enviarPortada, decorarPortada, fmtDuracion, fmtVisitas, isNsfwText, normalizeText, menuCategorias, contarUsuariosBot, formatearUptime, fechaHoraArgentina, imageToSticker, videoToSticker, stickerToImage, primerFrameVideo, loadSharp, loadFfmpeg, stickerListo, spackPorNombre, SPACK_PENDIENTES, mandarPackReal, sendAlbumVideos, enviarMenuVisual, elegirSimbolos, estilizarLetra, jidCore, jidVariantSet, jidANumero, numeroLimpioSub, pinSearchCooldown, iniciarSubBot, detenerSubBot, SUBBOTS, PEDIGO_CODIGO, PREFIJOS_BASE } from "../../lib/legacy-bridge.js"

export default {
  command: ["roulette","rt"],
  category: "economia",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Migrado de index-legacy.js (roulette, rt)",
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
    const command = "roulette"
    const quoted = m.quoted
    const mentioned = m.mentioned
    const prefix = m.prefix || ctx.prefix
    const db = ctx.db
    const saveDB = ctx.guardarDB
    const getGroupMeta = (s, j) => obtenerMetaGrupo(s, j || from)

const rtUser = getUserEconomy(sender)
if (args.length < 2) {
  await reply(panel("¿A QUÉ APOSTAMOS?", `> Uso de comando: #roulette [red/black/green] [cantidad]`))
  return
}
let rtChoice = args[0].toLowerCase()
if (rtChoice === "red") rtChoice = "rojo"
if (rtChoice === "black") rtChoice = "negro"
if (rtChoice === "green") rtChoice = "verde"
const rtAmount = parseInt(args[1])
if (!["rojo", "negro", "verde"].includes(rtChoice)) {
  await reply("Elige: rojo, negro o verde")
  return
}
if (isNaN(rtAmount) || rtAmount < 10) {
  await reply("Apuesta mínima: 10 coins")
  return
}
if (rtUser.coins < rtAmount) {
  await reply("No tienes suficientes coins")
  return
}
const num = Math.floor(Math.random() * 37)
let color = "verde"
if (num > 0) {
  color = num % 2 === 0 ? "negro" : "rojo"
}
if (rtChoice === color) {
  const multiplier = color === "verde" ? 14 : 2
  const win = rtAmount * multiplier
  rtUser.coins += win
  addXP(sender, Math.max(5, Math.round(win / 10)))
  saveDB()
  await reply(`${panel(`RULETA`, `> Número: ${num} (${color})\n> Ganaste: ${formatCoins(win)} coins\n> Cartera: ${formatCoins(rtUser.coins)} coins`)}`)
} else {
  rtUser.coins = Math.max(0, rtUser.coins - rtAmount)
  saveDB()
  await reply(`${panel(`RULETA`, `> Número: ${num} (${color})\n> Perdiste: ${formatCoins(rtAmount)} coins\n> Cartera: ${formatCoins(rtUser.coins)} coins`)}`)
}
  }
}
