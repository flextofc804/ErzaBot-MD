import { panel, obtenerMetaGrupo, getGroupSettings, getUserEconomy, getUserProfile, getUserGacha, getWarns, addXP, formatCoins, getRarityColor, reaccionar, startTyping, stopTyping, sleep, tempFile, removeFile, searchHistory, ttSearchCooldown, gachaCharacters, config, downloadMediaMessage, getContentType, fs, path, pino, axios, crypto, enviarPortada, decorarPortada, fmtDuracion, fmtVisitas, isNsfwText, normalizeText, menuCategorias, contarUsuariosBot, formatearUptime, fechaHoraArgentina, imageToSticker, videoToSticker, stickerToImage, primerFrameVideo, loadSharp, loadFfmpeg, stickerListo, spackPorNombre, SPACK_PENDIENTES, mandarPackReal, sendAlbumVideos, enviarMenuVisual, elegirSimbolos, estilizarLetra, jidCore, jidVariantSet, jidANumero, numeroLimpioSub, pinSearchCooldown, iniciarSubBot, detenerSubBot, SUBBOTS, PEDIGO_CODIGO, PREFIJOS_BASE } from "../../lib/legacy-bridge.js"

export default {
  command: ["modo"],
  category: "admin",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Migrado de index-legacy.js (modo)",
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
    const command = "modo"
    const quoted = m.quoted
    const mentioned = m.mentioned
    const prefix = m.prefix || ctx.prefix
    const db = ctx.db
    const saveDB = ctx.guardarDB
    const getGroupMeta = (s, j) => obtenerMetaGrupo(s, j || from)

if (!isOwner) { await reply("Este comando solo lo puede usar el dueño del bot"); return }
if (args[0] === "privado" || args[0] === "private" || args[0] === "priv") {
  db.settings.modoPrivado = true
  saveDB()
  await reply("*Modo privado activado* 🔒\nSolo vos podés usar comandos. Para volver: `.modo publico`")
} else if (args[0] === "publico" || args[0] === "public" || args[0] === "pub") {
  db.settings.modoPrivado = false
  saveDB()
  await reply("*Modo público activado* 🌐\nTodos pueden usar los comandos.")
} else {
  const modoActual = db.settings?.modoPrivado === true ? "PRIVADO 🔒 (solo vos)" : "PÚBLICO 🌐 (todos)"
  await reply(`Modo actual: *${modoActual}*\n\nCambiar con:\n• \`.modo privado\` = solo vos\n• \`.modo publico\` = todos`)
}
  }
}
