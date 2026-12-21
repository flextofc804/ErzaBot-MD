import { panel, panelStart, PANEL_FOOTER, obtenerMetaGrupo, getGroupSettings, getUserEconomy, getUserProfile, getUserGacha, getWarns, addXP, formatCoins, getRarityColor, reaccionar, startTyping, stopTyping, sleep, tempFile, removeFile, searchHistory, ttSearchCooldown, gachaCharacters, config, downloadMediaMessage, getContentType, fs, path, pino, axios, crypto, enviarPortada, decorarPortada, fmtDuracion, fmtVisitas, isNsfwText, normalizeText, menuCategorias, contarUsuariosBot, formatearUptime, fechaHoraArgentina, imageToSticker, videoToSticker, stickerToImage, primerFrameVideo, loadSharp, loadFfmpeg, stickerListo, spackPorNombre, SPACK_PENDIENTES, mandarPackReal, sendAlbumVideos, enviarMenuVisual, elegirSimbolos, estilizarLetra, jidCore, jidVariantSet, jidANumero, numeroLimpioSub, pinSearchCooldown, iniciarSubBot, detenerSubBot, SUBBOTS, PEDIGO_CODIGO, PREFIJOS_BASE } from "../../lib/legacy-bridge.js"

export default {
  command: ["leaderboard","lboard","top"],
  category: "perfil",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Migrado de index-legacy.js (leaderboard, lboard, top)",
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
    const command = "leaderboard"
    const quoted = m.quoted
    const mentioned = m.mentioned
    const prefix = m.prefix || ctx.prefix
    const db = ctx.db
    const saveDB = ctx.guardarDB
    const getGroupMeta = (s, j) => obtenerMetaGrupo(s, j || from)

const topUsers = Object.entries(db.profiles)
  .map(([id, data]) => ({ id, level: Math.max(1, Number(data?.level) || 1), xp: Math.max(0, Number(data?.xp) || 0) }))
  .sort((a, b) => b.level - a.level || b.xp - a.xp)
  .slice(0, 10)
if (topUsers.length === 0) {
  await reply(panel("RANKING NIVELES", "> Todavía no hay usuarios con nivel\n> Escribí en el grupo para ganar XP"))
  return
}
let topText = panelStart(`RANKING NIVELES`, ``)
topUsers.forEach((entry, i) => {
  const medal = i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : `${i + 1}.`
  topText += `> ${medal} @${entry.id.split("@")[0]}: Nivel ${entry.level} (${entry.xp} XP)\n`
})
topText += PANEL_FOOTER
await replyWithMention(topText, topUsers.map(e => e.id))
  }
}
