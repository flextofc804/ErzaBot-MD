import { panel, obtenerMetaGrupo, getGroupSettings, getUserEconomy, getUserProfile, getUserGacha, getWarns, addXP, formatCoins, getRarityColor, reaccionar, startTyping, stopTyping, sleep, tempFile, removeFile, searchHistory, ttSearchCooldown, gachaCharacters, config, downloadMediaMessage, getContentType, fs, path, pino, axios, crypto, enviarPortada, decorarPortada, fmtDuracion, fmtVisitas, isNsfwText, normalizeText, menuCategorias, contarUsuariosBot, formatearUptime, fechaHoraArgentina, imageToSticker, videoToSticker, stickerToImage, primerFrameVideo, loadSharp, loadFfmpeg, stickerListo, spackPorNombre, SPACK_PENDIENTES, mandarPackReal, sendAlbumVideos, enviarMenuVisual, elegirSimbolos, estilizarLetra, jidCore, jidVariantSet, jidANumero, numeroLimpioSub, pinSearchCooldown, iniciarSubBot, detenerSubBot, SUBBOTS, PEDIGO_CODIGO, PREFIJOS_BASE } from "../../lib/legacy-bridge.js"

export default {
  command: ["uno"],
  category: "utilidades",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Migrado de index-legacy.js (uno)",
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
    const command = "uno"
    const quoted = m.quoted
    const mentioned = m.mentioned
    const prefix = m.prefix || ctx.prefix
    const db = ctx.db
    const saveDB = ctx.guardarDB
    const getGroupMeta = (s, j) => obtenerMetaGrupo(s, j || from)

const unoSub = args[0]?.toLowerCase()
if (!db.uno[from]) db.uno[from] = { players: [], started: false, pot: 0 }
const unoGame = db.uno[from]
if (unoSub === "create") {
  const bet = parseInt(args[1]) || 100
  unoGame.players = [sender]
  unoGame.started = false
  unoGame.pot = bet
  saveDB()
  await reply(`Partida de UNO creada con apuesta de ${bet} coins. Usa #uno join para unirte.`)
} else if (unoSub === "join") {
  if (unoGame.players.includes(sender)) {
    await reply("Ya estás en la partida")
    return
  }
  unoGame.players.push(sender)
  saveDB()
  await reply(`@${senderNumber} se unió a la partida de UNO. Total jugadores: ${unoGame.players.length}`)
} else if (unoSub === "start") {
  if (unoGame.players.length === 0) {
    await reply("No hay partida creada. Usa #uno create")
    return
  }
  unoGame.started = true
  saveDB()
  await reply("¡Partida de UNO iniciada!")
} else if (unoSub === "leave") {
  unoGame.players = unoGame.players.filter(p => p !== sender)
  saveDB()
  await reply("Saliste de la partida de UNO")
} else {
  await reply(panel("¿CÓMO JUGAMOS AL UNO?", `> Uso de comando: #uno <create <apuesta> | join | start | leave>`))
}
  }
}
