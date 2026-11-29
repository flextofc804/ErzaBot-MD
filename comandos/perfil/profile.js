import { panel, obtenerMetaGrupo, getGroupSettings, getUserEconomy, getUserProfile, getUserGacha, getWarns, addXP, formatCoins, getRarityColor, reaccionar, startTyping, stopTyping, sleep, tempFile, removeFile, searchHistory, ttSearchCooldown, gachaCharacters, config, downloadMediaMessage, getContentType, fs, path, pino, axios, crypto, enviarPortada, decorarPortada, fmtDuracion, fmtVisitas, isNsfwText, normalizeText, menuCategorias, contarUsuariosBot, formatearUptime, fechaHoraArgentina, imageToSticker, videoToSticker, stickerToImage, primerFrameVideo, loadSharp, loadFfmpeg, stickerListo, spackPorNombre, SPACK_PENDIENTES, mandarPackReal, sendAlbumVideos, enviarMenuVisual, elegirSimbolos, estilizarLetra, jidCore, jidVariantSet, jidANumero, numeroLimpioSub, pinSearchCooldown, iniciarSubBot, detenerSubBot, SUBBOTS, PEDIGO_CODIGO, PREFIJOS_BASE } from "../../lib/legacy-bridge.js"

export default {
  command: ["profile"],
  category: "perfil",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Migrado de index-legacy.js (profile)",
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
    const command = "profile"
    const quoted = m.quoted
    const mentioned = m.mentioned
    const prefix = m.prefix || ctx.prefix
    const db = ctx.db
    const saveDB = ctx.guardarDB
    const getGroupMeta = (s, j) => obtenerMetaGrupo(s, j || from)

const profileTarget = mentioned.length > 0 ? mentioned[0] : sender
const profileUser = getUserProfile(profileTarget)
const profileEcon = getUserEconomy(profileTarget)
const profileGacha = getUserGacha(profileTarget)
await reply(`${panel(`PERFIL DE @${profileTarget.split("@")[0]}`, `> 📊 Nivel: ${profileUser.level}\n> ✨ XP: ${profileUser.xp}/${profileUser.level * 100}\n> 💰 Coins: ${formatCoins(profileEcon.coins + profileEcon.bank)}\n> 🎴 Waifus: ${profileGacha.characters.length}\n> 📝 Descripción: ${profileUser.description}\n> 🎂 Cumpleaños: ${profileUser.birthday || "No establecido"}\n> 🎭 Género: ${profileUser.genre || "No establecido"}\n> ⭐ Favorito: ${profileUser.favourite || "No establecido"}\n> 💍 Casado con: ${profileUser.married ? "@" + profileUser.married.split("@")[0] : "Soltero"}`)}`)
  }
}
