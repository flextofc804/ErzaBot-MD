import { panel, panelStart, PANEL_FOOTER, obtenerMetaGrupo, getGroupSettings, getUserEconomy, getUserProfile, getUserGacha, getWarns, addXP, formatCoins, getRarityColor, reaccionar, startTyping, stopTyping, sleep, tempFile, removeFile, searchHistory, ttSearchCooldown, gachaCharacters, config, downloadMediaMessage, getContentType, fs, path, pino, axios, crypto, enviarPortada, decorarPortada, fmtDuracion, fmtVisitas, isNsfwText, normalizeText, menuCategorias, contarUsuariosBot, formatearUptime, fechaHoraArgentina, imageToSticker, videoToSticker, stickerToImage, primerFrameVideo, loadSharp, loadFfmpeg, stickerListo, spackPorNombre, SPACK_PENDIENTES, mandarPackReal, sendAlbumVideos, enviarMenuVisual, elegirSimbolos, estilizarLetra, jidCore, jidVariantSet, jidANumero, numeroLimpioSub, pinSearchCooldown, iniciarSubBot, detenerSubBot, SUBBOTS, PEDIGO_CODIGO, PREFIJOS_BASE } from "../../lib/legacy-bridge.js"

export default {
  command: ["marryhistory","marriagehistory","historialmatrimonio"],
  category: "perfil",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Migrado de index-legacy.js (marryhistory, marriagehistory, historialmatrimonio)",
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
    const command = "marryhistory"
    const quoted = m.quoted
    const mentioned = m.mentioned
    const prefix = m.prefix || ctx.prefix
    const db = ctx.db
    const saveDB = ctx.guardarDB
    const getGroupMeta = (s, j) => obtenerMetaGrupo(s, j || from)

const histTarget = mentioned.length > 0 ? mentioned[0] : sender
const historyUser = getUserProfile(histTarget)
if (historyUser.marryHistory.length === 0) {
  await reply("No hay historial de matrimonios")
  return
}
let historyText = panelStart(`HISTORIAL MATRIMONIAL`, ``)
const historyMenciones = [histTarget]
historyUser.marryHistory.forEach(h => {
  const pareja = String(h.partner || "")
  if (pareja) historyMenciones.push(pareja)
  historyText += `> ${h.action === "marry" ? "💍 Casado" : "💔 Divorciado"} con @${pareja.split("@")[0]}\n`
})
historyText += PANEL_FOOTER
await replyWithMention(historyText, [...new Set(historyMenciones)])
  }
}
