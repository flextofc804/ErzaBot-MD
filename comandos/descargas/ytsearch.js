import { panel, obtenerMetaGrupo, getGroupSettings, getUserEconomy, getUserProfile, getUserGacha, getWarns, addXP, formatCoins, getRarityColor, reaccionar, startTyping, stopTyping, sleep, tempFile, removeFile, searchHistory, ttSearchCooldown, gachaCharacters, config, downloadMediaMessage, getContentType, fs, path, pino, axios, crypto, enviarPortada, decorarPortada, fmtDuracion, fmtVisitas, isNsfwText, normalizeText, menuCategorias, contarUsuariosBot, formatearUptime, fechaHoraArgentina, imageToSticker, videoToSticker, stickerToImage, primerFrameVideo, loadSharp, loadFfmpeg, stickerListo, spackPorNombre, SPACK_PENDIENTES, mandarPackReal, sendAlbumVideos, enviarMenuVisual, elegirSimbolos, estilizarLetra, jidCore, jidVariantSet, jidANumero, numeroLimpioSub, pinSearchCooldown, iniciarSubBot, detenerSubBot, SUBBOTS, PEDIGO_CODIGO, PREFIJOS_BASE } from "../../lib/legacy-bridge.js"

export default {
  command: ["ytsearch","search"],
  category: "descargas",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Migrado de index-legacy.js (ytsearch, search)",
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
    const command = "ytsearch"
    const quoted = m.quoted
    const mentioned = m.mentioned
    const prefix = m.prefix || ctx.prefix
    const db = ctx.db
    const saveDB = ctx.guardarDB
    const getGroupMeta = (s, j) => obtenerMetaGrupo(s, j || from)

if (!text) {
  await reply(panel("¿QUÉ BUSCAMOS EN YOUTUBE?", `> Uso de comando: #ytsearch <término>`))
  return
}
try {
  const { searchVideos } = await import("../../youtube.js")
  const results = await searchVideos(text, 5)
  if (results.length === 0) {
    await reply("No se encontraron resultados")
    return
  }
  searchHistory.set(from, results)
  let searchText = "╭───────────────────────╮\n  🔎 *RESULTADOS*\n╰───────────────────────╯"
  results.forEach((item, index) => {
    searchText += `\n⌁ ${index + 1}. ${item.title.slice(0, 70)}`
  })
  searchText += `\n\n✦ ${config.prefix}play <número> ▸ audio\n✦ ${config.prefix}mp4 <número> ▸ video\n✦ ${config.prefix}play2 <número> ▸ video`
  await reply(searchText)
} catch (e) {
  console.log("Error en ytsearch:", e?.message || e)
  await reply("Error al buscar")
}
  }
}
