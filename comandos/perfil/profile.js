import { panel, obtenerMetaGrupo, getGroupSettings, getUserEconomy, getUserProfile, getUserGacha, getWarns, addXP, formatCoins, getRarityColor, reaccionar, startTyping, stopTyping, sleep, tempFile, removeFile, searchHistory, ttSearchCooldown, gachaCharacters, config, downloadMediaMessage, getContentType, fs, path, pino, axios, crypto, enviarPortada, decorarPortada, fmtDuracion, fmtVisitas, isNsfwText, normalizeText, menuCategorias, contarUsuariosBot, formatearUptime, fechaHoraArgentina, imageToSticker, videoToSticker, stickerToImage, primerFrameVideo, loadSharp, loadFfmpeg, stickerListo, spackPorNombre, SPACK_PENDIENTES, mandarPackReal, sendAlbumVideos, enviarMenuVisual, elegirSimbolos, estilizarLetra, jidCore, jidVariantSet, jidANumero, numeroLimpioSub, pinSearchCooldown, iniciarSubBot, detenerSubBot, SUBBOTS, PEDIGO_CODIGO, PREFIJOS_BASE } from "../../lib/legacy-bridge.js"
import { generarImagenPerfil } from "../../lib/plantillas.js"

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
const esPropio = profileTarget === sender
const mencionesPerfil = []
const nombrePerfil = esPropio ? `*${m.pushName || "Tú"}*` : `@${profileTarget.split("@")[0]}`
if (!esPropio) mencionesPerfil.push(profileTarget)
const nivelPerfil = Math.max(1, Number(profileUser.level) || 1)
const xpPerfil = Math.max(0, Number(profileUser.xp) || 0)
const xpNecesario = nivelPerfil * 100
const progresoPerfil = Math.min(100, Math.floor((xpPerfil / xpNecesario) * 100))
const llenosPerfil = Math.round(progresoPerfil / 10)
const barraPerfil = "█".repeat(llenosPerfil) + "░".repeat(10 - llenosPerfil)
let parejaPerfil = "Soltero/a"
if (profileUser.married) {
  const pareja = String(profileUser.married)
  if (pareja === sender) {
    parejaPerfil = esPropio ? `*${m.pushName || "Tú"}*` : "@" + pareja.split("@")[0]
    if (!esPropio) mencionesPerfil.push(pareja)
  } else {
    parejaPerfil = "@" + pareja.split("@")[0]
    mencionesPerfil.push(pareja)
  }
}
const cuerpoPerfil = [
  `> 👤 Usuario: ${nombrePerfil}`,
  `> 🏅 Nivel: ${nivelPerfil}`,
  `> ✨ XP: ${xpPerfil}/${xpNecesario} (${progresoPerfil}%)`,
  `> ${barraPerfil}`,
  `> 💰 Coins: ${formatCoins(profileEcon.coins + profileEcon.bank)}`,
  `> 🎴 Waifus: ${profileGacha.characters.length}`,
  `> 📝 Descripción: ${profileUser.description || "Sin descripción"}`,
  `> 🎂 Cumpleaños: ${profileUser.birthday || "No establecido"}`,
  `> 🎭 Género: ${profileUser.genre || "No establecido"}`,
  `> ⭐ Favorito: ${profileUser.favourite || "No establecido"}`,
  `> 💍 Casado con: ${parejaPerfil}`
].join("\n")
const textoPerfil = panel(esPropio ? "MI PERFIL" : "PERFIL", cuerpoPerfil)
const menciones = [...new Set(mencionesPerfil)]
const nombreTarjeta = esPropio
  ? (m.pushName || "Usuario")
  : (`@${profileTarget.split("@")[0]}`)
const tarjetaPerfil = await generarImagenPerfil({
  sock,
  jid: profileTarget,
  nombre: nombreTarjeta,
  nivel: nivelPerfil,
  xp: xpPerfil,
  xpNecesario,
  coins: profileEcon.coins + profileEcon.bank,
  favorito: profileUser.favourite || ""
})
if (tarjetaPerfil) {
  try {
    await sock.sendMessage(from, {
      image: tarjetaPerfil,
      caption: textoPerfil,
      ...(menciones.length ? { mentions: menciones } : {})
    }, { quoted: msg })
    return
  } catch {}
}
await reply(textoPerfil, menciones.length ? { mentions: menciones } : {})
  }
}
