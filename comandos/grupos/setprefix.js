import { panel, obtenerMetaGrupo, getGroupSettings, getUserEconomy, getUserProfile, getUserGacha, getWarns, addXP, formatCoins, getRarityColor, reaccionar, startTyping, stopTyping, sleep, tempFile, removeFile, searchHistory, ttSearchCooldown, gachaCharacters, config, downloadMediaMessage, getContentType, fs, path, pino, axios, crypto, enviarPortada, decorarPortada, fmtDuracion, fmtVisitas, isNsfwText, normalizeText, menuCategorias, contarUsuariosBot, formatearUptime, fechaHoraArgentina, imageToSticker, videoToSticker, stickerToImage, primerFrameVideo, loadSharp, loadFfmpeg, stickerListo, spackPorNombre, SPACK_PENDIENTES, mandarPackReal, sendAlbumVideos, enviarMenuVisual, elegirSimbolos, estilizarLetra, jidCore, jidVariantSet, jidANumero, numeroLimpioSub, pinSearchCooldown, iniciarSubBot, detenerSubBot, SUBBOTS, PEDIGO_CODIGO, PREFIJOS_BASE } from "../../lib/legacy-bridge.js"

export default {
  command: ["setprefix"],
  category: "grupos",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Migrado de index-legacy.js (setprefix)",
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
    const command = "setprefix"
    const quoted = m.quoted
    const mentioned = m.mentioned
    const prefix = m.prefix || ctx.prefix
    const db = ctx.db
    const saveDB = ctx.guardarDB
    const getGroupMeta = (s, j) => obtenerMetaGrupo(s, j || from)

if (!isOwner) {
  await reply("Solo el owner puede cambiar los prefijos")
  return
}
db.settings = db.settings || {}
const extras = Array.isArray(db.settings.prefijosExtra) ? [...db.settings.prefijosExtra] : []
const sub = String(args[0] || "").toLowerCase()
if (sub !== "add" && sub !== "del") {
  await reply(`Prefijos actuales: ${PREFIJOS_BOT.join(" ")}\nUso: ${config.prefix}setprefix add <caracter> | ${config.prefix}setprefix del <caracter>\nEj: #setprefix add >`)
  return
}
const nuevo = String(args[1] || "")
if (nuevo.length !== 1) {
  await reply("Manda un solo caracter, ej: #setprefix add >")
  return
}
if (sub === "add") {
  if (PREFIJOS_BASE.includes(nuevo)) {
    await reply(`Ese prefijo ya esta por defecto. Actuales: ${PREFIJOS_BOT.join(" ")}`)
    return
  }
  if (!extras.includes(nuevo)) extras.push(nuevo)
  if (!PREFIJOS_BOT.includes(nuevo)) PREFIJOS_BOT.push(nuevo)
  db.settings.prefijosExtra = extras
  saveDB()
  await reply(`Prefijo *${nuevo}* agregado\nPrefijos: ${PREFIJOS_BOT.join(" ")}`)
} else {
  if (PREFIJOS_BASE.includes(nuevo)) {
    await reply("El prefijo base no se puede quitar")
    return
  }
  const i = PREFIJOS_BOT.indexOf(nuevo)
  if (i >= 0) PREFIJOS_BOT.splice(i, 1)
  db.settings.prefijosExtra = extras.filter((c) => c !== nuevo)
  saveDB()
  await reply(`Prefijo *${nuevo}* quitado\nPrefijos: ${PREFIJOS_BOT.join(" ")}`)
}
  }
}
