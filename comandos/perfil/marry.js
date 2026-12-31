import { panel, obtenerMetaGrupo, getGroupSettings, getUserEconomy, getUserProfile, getUserGacha, getWarns, addXP, formatCoins, getRarityColor, reaccionar, startTyping, stopTyping, sleep, tempFile, removeFile, searchHistory, ttSearchCooldown, gachaCharacters, config, downloadMediaMessage, getContentType, fs, path, pino, axios, crypto, enviarPortada, decorarPortada, fmtDuracion, fmtVisitas, isNsfwText, normalizeText, menuCategorias, contarUsuariosBot, formatearUptime, fechaHoraArgentina, imageToSticker, videoToSticker, stickerToImage, primerFrameVideo, loadSharp, loadFfmpeg, stickerListo, spackPorNombre, SPACK_PENDIENTES, mandarPackReal, sendAlbumVideos, enviarMenuVisual, elegirSimbolos, estilizarLetra, jidCore, jidVariantSet, jidANumero, numeroLimpioSub, pinSearchCooldown, iniciarSubBot, detenerSubBot, SUBBOTS, PEDIGO_CODIGO, PREFIJOS_BASE } from "../../lib/legacy-bridge.js"

export default {
  command: ["marry","casarse"],
  category: "perfil",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Migrado de index-legacy.js (marry, casarse)",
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
    const replyMencion = (texto, menciones) => m.replyMencion(texto, menciones)
    const text = args.join(" ")
    const command = "marry"
    const quoted = m.quoted
    const mentioned = m.mentioned
    const prefix = m.prefix || ctx.prefix
    const db = ctx.db
    const saveDB = ctx.guardarDB
    const getGroupMeta = (s, j) => obtenerMetaGrupo(s, j || from)

if (!db.settings.pendingMarriages) db.settings.pendingMarriages = {}

if (String(args[0] || "").toLowerCase() === "accept") {
  const marriage = db.settings.pendingMarriages[sender]
  if (!marriage) {
    await reply("No tienes propuestas pendientes")
    return
  }
  if (Date.now() - marriage.timestamp > 5 * 60 * 1000) {
    delete db.settings.pendingMarriages[sender]
    saveDB()
    await reply("La propuesta expiró")
    return
  }
  const marryUser2 = getUserProfile(marriage.from)
  const marryTarget2 = getUserProfile(sender)
  if (marryUser2.married || marryTarget2.married) {
    delete db.settings.pendingMarriages[sender]
    saveDB()
    await reply("Uno de los dos ya está casado")
    return
  }
  marryUser2.married = sender
  marryTarget2.married = marriage.from
  marryUser2.marryHistory.push({ partner: sender, action: "marry", date: Date.now() })
  marryTarget2.marryHistory.push({ partner: marriage.from, action: "marry", date: Date.now() })
  delete db.settings.pendingMarriages[sender]
  saveDB()
  await replyMencion(`💍 @${marriage.from.split("@")[0]} y @${sender.split("@")[0]} ahora están casados`, [marriage.from, sender])
  return
}

if (String(args[0] || "").toLowerCase() === "reject") {
  if (!db.settings.pendingMarriages[sender]) {
    await reply("No tienes propuestas pendientes")
    return
  }
  delete db.settings.pendingMarriages[sender]
  saveDB()
  await reply("Propuesta rechazada")
  return
}

if (mentioned.length === 0) {
  await reply(panel("¿CON QUIÉN NOS CASAMOS?", `> Uso de comando: #marry @usuario`))
  return
}
const marryTarget = mentioned[0]
const marryUser = getUserProfile(sender)
const marryTargetProfile = getUserProfile(marryTarget)
if (marryUser.married) {
  await reply("Ya estás casado")
  return
}
if (marryTargetProfile.married) {
  await reply("Esa persona ya está casada")
  return
}
db.settings.pendingMarriages[marryTarget] = { from: sender, timestamp: Date.now() }
saveDB()
await replyMencion(`@${marryTarget.split("@")[0]} escribe #marry accept para aceptar la propuesta de @${sender.split("@")[0]}`, [marryTarget, sender])
  }
}
