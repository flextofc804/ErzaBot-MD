import { panel, panelStart, PANEL_FOOTER, obtenerMetaGrupo, getGroupSettings, getUserEconomy, getUserProfile, getUserGacha, getWarns, addXP, formatCoins, getRarityColor, reaccionar, startTyping, stopTyping, sleep, tempFile, removeFile, searchHistory, ttSearchCooldown, gachaCharacters, config, downloadMediaMessage, getContentType, fs, path, pino, axios, crypto, enviarPortada, decorarPortada, fmtDuracion, fmtVisitas, isNsfwText, normalizeText, menuCategorias, contarUsuariosBot, formatearUptime, fechaHoraArgentina, imageToSticker, videoToSticker, stickerToImage, primerFrameVideo, loadSharp, loadFfmpeg, stickerListo, spackPorNombre, SPACK_PENDIENTES, mandarPackReal, sendAlbumVideos, enviarMenuVisual, elegirSimbolos, estilizarLetra, jidCore, jidVariantSet, jidANumero, numeroLimpioSub, pinSearchCooldown, iniciarSubBot, detenerSubBot, SUBBOTS, PEDIGO_CODIGO, PREFIJOS_BASE } from "../../lib/legacy-bridge.js"

export default {
  command: ["waifus","claims","waifu"],
  category: "gacha",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Migrado de index-legacy.js (waifus, claims)",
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
    const command = "waifus"
    const quoted = m.quoted
    const mentioned = m.mentioned
    const prefix = m.prefix || ctx.prefix
    const db = ctx.db
    const saveDB = ctx.guardarDB
    const getGroupMeta = (s, j) => obtenerMetaGrupo(s, j || from)

const haremTarget = mentioned.length > 0 ? mentioned[0] : sender
const haremUser = getUserGacha(haremTarget)
const listaHarem = haremUser.characters || []
const haremEsPropio = haremTarget === sender
if (listaHarem.length === 0) {
  await reply(panel(haremEsPropio ? "MI HAREM" : "HAREM", "> 🎴 Todavía no tenés personajes\n> Tira con *.wr* y reclama con *.c*"))
  return
}
let haremText = panelStart(haremEsPropio ? "MI HAREM" : `HAREM DE @${haremTarget.split("@")[0]}`, `> Total: ${listaHarem.length} ${listaHarem.length === 1 ? "personaje" : "personajes"}\n`)
listaHarem.slice(0, 20).forEach((char, i) => {
  const nombreChar = char.nombre || char.name || "?"
  const serieChar = char.serie || char.series || ""
  const rarezaChar = char.rareza || char.rarity || ""
  haremText += `> ${i + 1}. ${getRarityColor(rarezaChar)} ${nombreChar}${serieChar ? ` — ${serieChar}` : ""}\n`
})
if (listaHarem.length > 20) haremText += `> ...y ${listaHarem.length - 20} más\n`
haremText += PANEL_FOOTER
await reply(haremText, haremEsPropio ? {} : { mentions: [haremTarget] })
  }
}
