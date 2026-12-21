import { panel, panelStart, PANEL_FOOTER, obtenerMetaGrupo, getGroupSettings, getUserEconomy, getUserProfile, getUserGacha, getWarns, addXP, formatCoins, getRarityColor, reaccionar, startTyping, stopTyping, sleep, tempFile, removeFile, searchHistory, ttSearchCooldown, gachaCharacters, config, downloadMediaMessage, getContentType, fs, path, pino, axios, crypto, enviarPortada, decorarPortada, fmtDuracion, fmtVisitas, isNsfwText, normalizeText, menuCategorias, contarUsuariosBot, formatearUptime, fechaHoraArgentina, imageToSticker, videoToSticker, stickerToImage, primerFrameVideo, loadSharp, loadFfmpeg, stickerListo, spackPorNombre, SPACK_PENDIENTES, mandarPackReal, sendAlbumVideos, enviarMenuVisual, elegirSimbolos, estilizarLetra, jidCore, jidVariantSet, jidANumero, numeroLimpioSub, pinSearchCooldown, iniciarSubBot, detenerSubBot, SUBBOTS, PEDIGO_CODIGO, PREFIJOS_BASE } from "../../lib/legacy-bridge.js"

export default {
  command: ["waifusboard","waifustop","topwaifus","wtop"],
  category: "gacha",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Migrado de index-legacy.js (waifusboard, waifustop, topwaifus, wtop)",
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
    const command = "waifusboard"
    const quoted = m.quoted
    const mentioned = m.mentioned
    const prefix = m.prefix || ctx.prefix
    const db = ctx.db
    const saveDB = ctx.guardarDB
    const getGroupMeta = (s, j) => obtenerMetaGrupo(s, j || from)

const waifuTop = Object.entries(db.gacha)
  .map(([id, data]) => ({ id, count: (Array.isArray(data?.characters) ? data.characters : Array.isArray(data?.harem) ? data.harem : []).length }))
  .filter(e => e.count > 0)
  .sort((a, b) => b.count - a.count)
  .slice(0, 10)
if (waifuTop.length === 0) {
  await reply(panel("RANKING WAIFUS", "> Todavía no hay harenes\n> Tira con *.wr* y reclama con *.c*"))
  return
}
let waifuText = panelStart(`RANKING WAIFUS`, ``)
waifuTop.forEach((entry, i) => {
  const medal = i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : `${i + 1}.`
  waifuText += `> ${medal} @${entry.id.split("@")[0]}: ${entry.count} ${entry.count === 1 ? "waifu" : "waifus"}\n`
})
waifuText += PANEL_FOOTER
await replyWithMention(waifuText, waifuTop.map(e => e.id))
  }
}
