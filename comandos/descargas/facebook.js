import { panel, obtenerMetaGrupo, getGroupSettings, getUserEconomy, getUserProfile, getUserGacha, getWarns, addXP, formatCoins, getRarityColor, reaccionar, startTyping, stopTyping, sleep, tempFile, removeFile, searchHistory, ttSearchCooldown, gachaCharacters, config, downloadMediaMessage, getContentType, fs, path, pino, axios, crypto, enviarPortada, decorarPortada, fmtDuracion, fmtVisitas, isNsfwText, normalizeText, menuCategorias, contarUsuariosBot, formatearUptime, fechaHoraArgentina, imageToSticker, videoToSticker, stickerToImage, primerFrameVideo, loadSharp, loadFfmpeg, stickerListo, spackPorNombre, SPACK_PENDIENTES, mandarPackReal, sendAlbumVideos, enviarMenuVisual, elegirSimbolos, estilizarLetra, jidCore, jidVariantSet, jidANumero, numeroLimpioSub, pinSearchCooldown, iniciarSubBot, detenerSubBot, SUBBOTS, PEDIGO_CODIGO, PREFIJOS_BASE } from "../../lib/legacy-bridge.js"

export default {
  command: ["facebook","fb"],
  category: "descargas",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Migrado de index-legacy.js (facebook, fb)",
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
    const command = "facebook"
    const quoted = m.quoted
    const mentioned = m.mentioned
    const prefix = m.prefix || ctx.prefix
    const db = ctx.db
    const saveDB = ctx.guardarDB
    const getGroupMeta = (s, j) => obtenerMetaGrupo(s, j || from)

if (!text) {
  await reply("Uso: #facebook <link>")
  return
}
try {
  await reply("Descargando de Facebook...")
  const { customApiInfo, customApiDownloadUrl, zetaCoreFacebook } = await import("../../youtube.js")
  let fbApiFile = null
  try {
    fbApiFile = await zetaCoreFacebook(text, `zenith_facebook_${Date.now()}`)
  } catch (fbZetaError) {
    console.log("ZETA-CORE facebook falló:", fbZetaError?.message || fbZetaError)
  }
  if (!fbApiFile && customApiInfo()) {
    try {
      fbApiFile = await customApiDownloadUrl(text, "video", `zenith_facebook_${Date.now()}`)
    } catch (fbApiError) {
      console.log("API propia facebook falló:", fbApiError?.message || fbApiError)
    }
  }
  if (fbApiFile) {
    const fbBuffer = fs.readFileSync(fbApiFile)
    await sock.sendMessage(from, { video: fbBuffer, mimetype: "video/mp4" }, { quoted: msg })
    removeFile(fbApiFile)
    reaccionar(sock, from, msg, ["✅"]).catch(() => {})
    return
  }
  await reply("No se pudo descargar el video de Facebook (probá con otro link)")
  reaccionar(sock, from, msg, ["❌"]).catch(() => {})
} catch (e) {
  await reply("Error al descargar de Facebook")
}
  }
}
