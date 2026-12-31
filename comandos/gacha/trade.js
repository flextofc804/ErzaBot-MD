import { panel, obtenerMetaGrupo, getGroupSettings, getUserEconomy, getUserProfile, getUserGacha, getWarns, addXP, formatCoins, getRarityColor, reaccionar, startTyping, stopTyping, sleep, tempFile, removeFile, searchHistory, ttSearchCooldown, gachaCharacters, config, downloadMediaMessage, getContentType, fs, path, pino, axios, crypto, enviarPortada, decorarPortada, fmtDuracion, fmtVisitas, isNsfwText, normalizeText, menuCategorias, contarUsuariosBot, formatearUptime, fechaHoraArgentina, imageToSticker, videoToSticker, stickerToImage, primerFrameVideo, loadSharp, loadFfmpeg, stickerListo, spackPorNombre, SPACK_PENDIENTES, mandarPackReal, sendAlbumVideos, enviarMenuVisual, elegirSimbolos, estilizarLetra, jidCore, jidVariantSet, jidANumero, numeroLimpioSub, pinSearchCooldown, iniciarSubBot, detenerSubBot, SUBBOTS, PEDIGO_CODIGO, PREFIJOS_BASE } from "../../lib/legacy-bridge.js"

export default {
  command: ["trade","intercambiar"],
  category: "gacha",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Migrado de index-legacy.js (trade, intercambiar)",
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
    const command = "trade"
    const quoted = m.quoted
    const mentioned = m.mentioned
    const prefix = m.prefix || ctx.prefix
    const db = ctx.db
    const saveDB = ctx.guardarDB
    const getGroupMeta = (s, j) => obtenerMetaGrupo(s, j || from)

const accionTrade = String(args[0] || "").toLowerCase()
if (["accept", "aceptar", "reject", "rechazar"].includes(accionTrade)) {
  const oferta = db.settings.pendingTrades?.[sender]
  if (!oferta) {
    await reply("No tienes ofertas de intercambio pendientes")
    return
  }
  if (accionTrade === "reject" || accionTrade === "rechazar") {
    delete db.settings.pendingTrades[sender]
    saveDB()
    await replyWithMention(`❌ @${sender.split("@")[0]} rechazó el intercambio`, [oferta.from])
    return
  }
  if (Date.now() - (oferta.timestamp || 0) > 5 * 60 * 1000) {
    delete db.settings.pendingTrades[sender]
    saveDB()
    await reply("La oferta de intercambio expiró")
    return
  }
  const giverGacha = getUserGacha(oferta.from)
  const receiverGacha = getUserGacha(sender)
  const nombreDado = oferta.give.nombre || oferta.give.name
  const nombreRecibido = oferta.receive.nombre || oferta.receive.name
  const idxDado = giverGacha.characters.findIndex(c => (c.nombre || c.name) === nombreDado)
  const idxRecibido = receiverGacha.characters.findIndex(c => (c.nombre || c.name) === nombreRecibido)
  if (idxDado === -1 || idxRecibido === -1) {
    delete db.settings.pendingTrades[sender]
    saveDB()
    await reply("El intercambio ya no es posible: alguien ya no tiene el personaje")
    return
  }
  const charDado = giverGacha.characters.splice(idxDado, 1)[0]
  const charRecibido = receiverGacha.characters.splice(idxRecibido, 1)[0]
  giverGacha.characters.push(charRecibido)
  receiverGacha.characters.push(charDado)
  delete db.settings.pendingTrades[sender]
  saveDB()
  await replyWithMention(`✅ Intercambio hecho con @${oferta.from.split("@")[0]}\n> Te llevas: ${nombreDado}\n> Das: ${nombreRecibido}`, [oferta.from])
  return
}
if (mentioned.length === 0 || args.length < 2) {
  await reply(panel("¿CON QUIÉN TRADING?", `> Uso de comando: #trade @usuario <tu_personaje> | <su_personaje>\n> Aceptar: #trade accept\n> Rechazar: #trade reject`))
  return
}
const tradeParts = text.split("|")
if (tradeParts.length < 2) {
  await reply(panel("¿CON QUIÉN TRADING?", `> Uso de comando: #trade @usuario <tu_personaje> | <su_personaje>`))
  return
}
const tradeTarget = mentioned[0]
const yourCharName = tradeParts[0].replace(/@\d+/, "").trim()
const theirCharName = tradeParts[1].trim()
const yourGacha = getUserGacha(sender)
const theirGacha = getUserGacha(tradeTarget)
const yourChar = yourGacha.characters.find(c => (c.nombre || c.name || "").toLowerCase().includes(yourCharName.toLowerCase()))
const theirChar = theirGacha.characters.find(c => (c.nombre || c.name || "").toLowerCase().includes(theirCharName.toLowerCase()))
if (!yourChar) {
  await reply("No tienes ese personaje")
  return
}
if (!theirChar) {
  await reply("La otra persona no tiene ese personaje")
  return
}
if (!db.settings.pendingTrades) db.settings.pendingTrades = {}
db.settings.pendingTrades[tradeTarget] = {
  from: sender,
  give: yourChar,
  receive: theirChar,
  timestamp: Date.now()
}
saveDB()
await replyWithMention(`${panel(`INTERCAMBIO`, `> @${tradeTarget.split("@")[0]}\n> Te ofrecen: ${yourChar.nombre || yourChar.name}\n> Por tu: ${theirChar.nombre || theirChar.name}\n> Escribe #trade accept para aceptar\n> O #trade reject para rechazar`)}`, [tradeTarget])
  }
}
