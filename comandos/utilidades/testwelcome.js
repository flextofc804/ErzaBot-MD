import { panel, obtenerMetaGrupo, getGroupSettings, getUserEconomy, getUserProfile, getUserGacha, getWarns, addXP, formatCoins, getRarityColor, reaccionar, startTyping, stopTyping, sleep, tempFile, removeFile, searchHistory, ttSearchCooldown, gachaCharacters, config, downloadMediaMessage, getContentType, fs, path, pino, axios, crypto, enviarPortada, decorarPortada, fmtDuracion, fmtVisitas, isNsfwText, normalizeText, menuCategorias, contarUsuariosBot, formatearUptime, fechaHoraArgentina, imageToSticker, videoToSticker, stickerToImage, primerFrameVideo, loadSharp, loadFfmpeg, stickerListo, spackPorNombre, SPACK_PENDIENTES, mandarPackReal, sendAlbumVideos, enviarMenuVisual, elegirSimbolos, estilizarLetra, jidCore, jidVariantSet, jidANumero, numeroLimpioSub, pinSearchCooldown, iniciarSubBot, detenerSubBot, SUBBOTS, PEDIGO_CODIGO, PREFIJOS_BASE } from "../../lib/legacy-bridge.js"
import { enviarBienvenida, enviarDespedida } from "../../lib/bienvenida.js"

export default {
  command: ["testwelcome","testgoodbye"],
  category: "utilidades",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Probar la bienvenida con foto y menú",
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
    const command = "testwelcome"
    const quoted = m.quoted
    const mentioned = m.mentioned
    const prefix = m.prefix || ctx.prefix
    const db = ctx.db
    const saveDB = ctx.guardarDB
    const getGroupMeta = (s, j) => obtenerMetaGrupo(s, j || from)

if (!isGroup) {
  await reply("Este comando solo funciona en grupos")
  return
}
if (!(await isAdmin())) {
  await reply("Solo admins pueden usar este comando")
  return
}
const testSettings = getGroupSettings(from)
let testMeta = null
try { testMeta = await sock.groupMetadata(from) } catch {}
const esGoodbye = /testgoodbye/i.test(String(m.text || m.mensaje?.message?.conversation || m.mensaje?.message?.extendedTextMessage?.text || ""))
if (esGoodbye) {
  await enviarDespedida(sock, from, sender, { ...testSettings, meta: testMeta })
  await reply("Despedida de prueba enviada")
} else {
  await enviarBienvenida(sock, from, sender, { ...testSettings, meta: testMeta })
}
  }
}
