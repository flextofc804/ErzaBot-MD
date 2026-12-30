import { panel, obtenerMetaGrupo, getGroupSettings, getUserEconomy, getUserProfile, getUserGacha, getWarns, addXP, formatCoins, getRarityColor, reaccionar, startTyping, stopTyping, sleep, tempFile, removeFile, searchHistory, ttSearchCooldown, gachaCharacters, config, downloadMediaMessage, getContentType, fs, path, pino, axios, crypto, enviarPortada, decorarPortada, fmtDuracion, fmtVisitas, isNsfwText, normalizeText, menuCategorias, contarUsuariosBot, formatearUptime, fechaHoraArgentina, imageToSticker, videoToSticker, stickerToImage, primerFrameVideo, loadSharp, loadFfmpeg, stickerListo, spackPorNombre, SPACK_PENDIENTES, mandarPackReal, sendAlbumVideos, enviarMenuVisual, elegirSimbolos, estilizarLetra, jidCore, jidVariantSet, jidANumero, numeroLimpioSub, pinSearchCooldown, iniciarSubBot, detenerSubBot, SUBBOTS, PEDIGO_CODIGO, PREFIJOS_BASE } from "../../lib/legacy-bridge.js"

export default {
  command: ["work","w"],
  category: "economia",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Migrado de index-legacy.js (work, w)",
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
    const command = "work"
    const quoted = m.quoted
    const mentioned = m.mentioned
    const prefix = m.prefix || ctx.prefix
    const db = ctx.db
    const saveDB = ctx.guardarDB
    const getGroupMeta = (s, j) => obtenerMetaGrupo(s, j || from)

const workUser = getUserEconomy(sender)
const workNow = Date.now()
const workCooldown = 60 * 60 * 1000
if (workNow - workUser.lastWork < workCooldown) {
  const remaining = workCooldown - (workNow - workUser.lastWork)
  const minutes = Math.floor(remaining / 60000)
  await reply(`${panel(`TRABAJO`, `> Debes descansar\n> Vuelve en: ${minutes} minutos`)}`)
} else {
  const jobs = ["Programador", "Diseñador", "Camarero", "Conductor", "Abogado", "Médico", "Ingeniero", "Arquitecto", "Profesor", "Policía"]
  const job = jobs[Math.floor(Math.random() * jobs.length)]
  const amount = Math.floor(Math.random() * 1500) + 500
  workUser.coins += amount
  workUser.lastWork = workNow
  addXP(sender, 10)
  saveDB()
  await reply(`${panel(`TRABAJO`, `> Trabajaste como: ${job}\n> Ganaste: ${formatCoins(amount)} coins\n> Cartera: ${formatCoins(workUser.coins)} coins`)}`)
}
  }
}
