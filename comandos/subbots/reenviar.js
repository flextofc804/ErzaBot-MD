import { panel, obtenerMetaGrupo, getGroupSettings, getUserEconomy, getUserProfile, getUserGacha, getWarns, addXP, formatCoins, getRarityColor, reaccionar, startTyping, stopTyping, sleep, tempFile, removeFile, searchHistory, ttSearchCooldown, gachaCharacters, config, downloadMediaMessage, getContentType, fs, path, pino, axios, crypto, enviarPortada, decorarPortada, fmtDuracion, fmtVisitas, isNsfwText, normalizeText, menuCategorias, contarUsuariosBot, formatearUptime, fechaHoraArgentina, imageToSticker, videoToSticker, stickerToImage, primerFrameVideo, loadSharp, loadFfmpeg, stickerListo, spackPorNombre, SPACK_PENDIENTES, mandarPackReal, sendAlbumVideos, enviarMenuVisual, elegirSimbolos, estilizarLetra, jidCore, jidVariantSet, jidANumero, numeroLimpioSub, pinSearchCooldown, iniciarSubBot, detenerSubBot, SUBBOTS, PEDIGO_CODIGO, PREFIJOS_BASE } from "../../lib/legacy-bridge.js"

export default {
  command: ["reenviar","recode"],
  category: "subbots",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  soloPrincipal: true,
  description: "Migrado de index-legacy.js (reenviar, recode)",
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
    const command = "reenviar"
    const quoted = m.quoted
    const mentioned = m.mentioned
    const prefix = m.prefix || ctx.prefix
    const db = ctx.db
    const saveDB = ctx.guardarDB
    const getGroupMeta = (s, j) => obtenerMetaGrupo(s, j || from)

if (isGroup) {
  await reply(`${panel(`CODIGO DE VINCULACION`, `> Este comando es por privado\n> Escribime al chat privado del bot: .reenviar`)}`)
  return
}
const pedidoReenvio = PEDIGO_CODIGO.get(senderNumber)
if (!pedidoReenvio?.codigo || pedidoReenvio.vence < Date.now()) {
  await reply(`${panel(`CODIGO DE VINCULACION`, `> No tenes un codigo de vinculación activo \u23f3\n> Pedí uno con .code <numero>\n> Ejemplo: .code 5491127289595`)}`)
  return
}
const minutosRestantes = Math.max(1, Math.ceil((pedidoReenvio.vence - Date.now()) / 60000))
await reply(`${panel(`CODIGO DE VINCULACION`, `> @${senderNumber} reenviando tu codigo \ud83d\udc8c\n> Vence en ${minutosRestantes} min\n> Lo envio en el mensaje siguiente`)}`)
await sock.sendMessage(from, { text: pedidoReenvio.codigo })
  }
}
