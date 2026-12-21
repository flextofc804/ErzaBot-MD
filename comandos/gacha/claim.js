import { panel, obtenerMetaGrupo, getGroupSettings, getUserEconomy, getUserProfile, getUserGacha, getWarns, addXP, formatCoins, getRarityColor, reaccionar, startTyping, stopTyping, sleep, tempFile, removeFile, searchHistory, ttSearchCooldown, gachaCharacters, config, downloadMediaMessage, getContentType, fs, path, pino, axios, crypto, enviarPortada, decorarPortada, fmtDuracion, fmtVisitas, isNsfwText, normalizeText, menuCategorias, contarUsuariosBot, formatearUptime, fechaHoraArgentina, imageToSticker, videoToSticker, stickerToImage, primerFrameVideo, loadSharp, loadFfmpeg, stickerListo, spackPorNombre, SPACK_PENDIENTES, mandarPackReal, sendAlbumVideos, enviarMenuVisual, elegirSimbolos, estilizarLetra, jidCore, jidVariantSet, jidANumero, numeroLimpioSub, pinSearchCooldown, iniciarSubBot, detenerSubBot, SUBBOTS, PEDIGO_CODIGO, PREFIJOS_BASE } from "../../lib/legacy-bridge.js"

export default {
  command: ["claim","c","reclamar"],
  category: "gacha",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Migrado de index-legacy.js (claim, c, reclamar)",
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
    const command = "claim"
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
if (!db.settings.pendingClaims?.[from]) {
  await reply("Primero tira con .wr")
  return
}
const pending = db.settings.pendingClaims[from]
if (Date.now() - pending.timestamp > 60000) {
  delete db.settings.pendingClaims[from]
  saveDB()
  await reply("El tiempo para reclamar expiró")
  return
}
if (pending.resolution) {
  await reply("Ya fue reclamado")
  return
}
if (pending.for && pending.for !== sender) {
  await reply("Este personaje salió para otra persona. Tira con *.wr*")
  return
}
const claimUser = getUserGacha(sender)
const nombreReclamo = pending.character.nombre || pending.character.name
const alreadyHas = claimUser.characters.find(c => (c.nombre || c.name) === nombreReclamo)
if (alreadyHas) {
  await reply("Ya tienes este personaje en tu harem")
  return
}
claimUser.characters.push({ ...pending.character, claimedAt: Date.now() })
claimUser.claims++
pending.resolution = { by: sender, ts: Date.now() }
addXP(sender, 20)
saveDB()
const reclamoNombre = pending.character.nombre || pending.character.name
const reclamoRareza = pending.character.rareza || pending.character.rarity
const reclamoProb = pending.character.probabilidad || ""
const senderNum = String(sender).split("@")[0].replace(/:.*$/, "")
await replyWithMention(`✅ @${senderNum} reclamo a ${reclamoNombre} (${reclamoRareza}) ¡Te toco ${reclamoProb}!`, [sender])
  }
}
