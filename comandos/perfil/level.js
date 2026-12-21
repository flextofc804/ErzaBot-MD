import { panel, obtenerMetaGrupo, getGroupSettings, getUserEconomy, getUserProfile, getUserGacha, getWarns, addXP, formatCoins, getRarityColor, reaccionar, startTyping, stopTyping, sleep, tempFile, removeFile, searchHistory, ttSearchCooldown, gachaCharacters, config, downloadMediaMessage, getContentType, fs, path, pino, axios, crypto, enviarPortada, decorarPortada, fmtDuracion, fmtVisitas, isNsfwText, normalizeText, menuCategorias, contarUsuariosBot, formatearUptime, fechaHoraArgentina, imageToSticker, videoToSticker, stickerToImage, primerFrameVideo, loadSharp, loadFfmpeg, stickerListo, spackPorNombre, SPACK_PENDIENTES, mandarPackReal, sendAlbumVideos, enviarMenuVisual, elegirSimbolos, estilizarLetra, jidCore, jidVariantSet, jidANumero, numeroLimpioSub, pinSearchCooldown, iniciarSubBot, detenerSubBot, SUBBOTS, PEDIGO_CODIGO, PREFIJOS_BASE } from "../../lib/legacy-bridge.js"

export default {
  command: ["level","lvl","xp","nivel"],
  category: "perfil",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Migrado de index-legacy.js (level, lvl)",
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
    const command = "level"
    const quoted = m.quoted
    const mentioned = m.mentioned
    const prefix = m.prefix || ctx.prefix
    const db = ctx.db
    const saveDB = ctx.guardarDB
    const getGroupMeta = (s, j) => obtenerMetaGrupo(s, j || from)

const lvlTarget = mentioned.length > 0 ? mentioned[0] : sender
const lvlUser = getUserProfile(lvlTarget)
const lvlEsPropio = lvlTarget === sender
const lvlMenciones = lvlEsPropio ? [] : [lvlTarget]
const lvlNombre = lvlEsPropio ? `*${m.pushName || "Tú"}*` : `@${lvlTarget.split("@")[0]}`
const lvlNivel = Math.max(1, Number(lvlUser.level) || 1)
const lvlXp = Math.max(0, Number(lvlUser.xp) || 0)
const lvlNecesario = lvlNivel * 100
const lvlProgreso = Math.min(100, Math.floor((lvlXp / lvlNecesario) * 100))
const lvlLlenos = Math.round(lvlProgreso / 10)
const lvlBarra = "█".repeat(lvlLlenos) + "░".repeat(10 - lvlLlenos)
const lvlRanking = Object.entries(db.profiles)
  .map(([id, data]) => ({ id, level: Math.max(1, Number(data.level) || 1), xp: Number(data.xp) || 0 }))
  .sort((a, b) => b.level - a.level || b.xp - a.xp)
const lvlPuesto = lvlRanking.findIndex(e => e.id === lvlTarget) + 1
const lvlCuerpo = [
  `> 👤 Usuario: ${lvlNombre}`,
  `> 🏅 Nivel: *${lvlNivel}*`,
  `> ✨ XP: ${lvlXp}/${lvlNecesario} (${lvlProgreso}%)`,
  `> ${lvlBarra}`,
  `> 📈 Falta: ${lvlNecesario - lvlXp} XP para nivel ${lvlNivel + 1}`,
  `> 🏆 Puesto: ${lvlPuesto > 0 ? "#" + lvlPuesto : "Sin puesto"} de ${lvlRanking.length}`
].join("\n")
await reply(panel(lvlEsPropio ? "TU NIVEL" : "NIVEL", lvlCuerpo), lvlMenciones.length ? { mentions: lvlMenciones } : {})
  }
}
