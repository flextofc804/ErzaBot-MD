import { panel, obtenerMetaGrupo, getGroupSettings, getUserEconomy, getUserProfile, getUserGacha, getWarns, addXP, formatCoins, getRarityColor, reaccionar, startTyping, stopTyping, sleep, tempFile, removeFile, searchHistory, ttSearchCooldown, gachaCharacters, config, downloadMediaMessage, getContentType, fs, path, pino, axios, crypto, enviarPortada, decorarPortada, fmtDuracion, fmtVisitas, isNsfwText, normalizeText, menuCategorias, contarUsuariosBot, formatearUptime, fechaHoraArgentina, imageToSticker, videoToSticker, stickerToImage, primerFrameVideo, loadSharp, loadFfmpeg, stickerListo, spackPorNombre, SPACK_PENDIENTES, mandarPackReal, sendAlbumVideos, enviarMenuVisual, elegirSimbolos, estilizarLetra, jidCore, jidVariantSet, jidANumero, numeroLimpioSub, pinSearchCooldown, iniciarSubBot, detenerSubBot, SUBBOTS, PEDIGO_CODIGO, PREFIJOS_BASE } from "../../lib/legacy-bridge.js"

export default {
  command: ["warn"],
  category: "utilidades",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Migrado de index-legacy.js (warn)",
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
    const command = "warn"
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
if (!(await isAdmin())) { await reply("Solo admins pueden usar este comando"); return }
if (mentioned.length === 0) {
  await reply(panel("¿A QUIÉN ADVERTIMOS?", `> Uso de comando: #warn @usuario [razón]`))
  return
}
const warnTarget = mentioned[0]
const warnData = getWarns(from, warnTarget)
warnData.count++
warnData.reasons.push(text.replace(/@\d+/, "").trim() || "Sin razón")
const groupSettings = getGroupSettings(from)
if (warnData.count >= groupSettings.warnLimit) {
  if (await isBotAdmin()) {
    await sock.groupParticipantsUpdate(from, [warnTarget], "remove")
  }
  await reply(`@${warnTarget.split("@")[0]} fue expulsado por alcanzar el límite de warns`)
  warnData.count = 0
  warnData.reasons = []
} else {
  await reply(`@${warnTarget.split("@")[0]} tiene ${warnData.count}/${groupSettings.warnLimit} warns`)
}
saveDB()
  }
}
