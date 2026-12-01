import { panel, obtenerMetaGrupo, getGroupSettings, getUserEconomy, getUserProfile, getUserGacha, getWarns, addXP, formatCoins, getRarityColor, reaccionar, startTyping, stopTyping, sleep, tempFile, removeFile, searchHistory, ttSearchCooldown, gachaCharacters, config, downloadMediaMessage, getContentType, fs, path, pino, axios, crypto, enviarPortada, decorarPortada, fmtDuracion, fmtVisitas, isNsfwText, normalizeText, menuCategorias, contarUsuariosBot, formatearUptime, fechaHoraArgentina, imageToSticker, videoToSticker, stickerToImage, primerFrameVideo, loadSharp, loadFfmpeg, stickerListo, spackPorNombre, SPACK_PENDIENTES, mandarPackReal, sendAlbumVideos, enviarMenuVisual, elegirSimbolos, estilizarLetra, jidCore, jidVariantSet, jidANumero, numeroLimpioSub, pinSearchCooldown, iniciarSubBot, detenerSubBot, SUBBOTS, PEDIGO_CODIGO, PREFIJOS_BASE } from "../../lib/legacy-bridge.js"

export default {
  command: ["twitter","x"],
  category: "descargas",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Migrado de index-legacy.js (twitter, x)",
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
    const command = "twitter"
    const quoted = m.quoted
    const mentioned = m.mentioned
    const prefix = m.prefix || ctx.prefix
    const db = ctx.db
    const saveDB = ctx.guardarDB
    const getGroupMeta = (s, j) => obtenerMetaGrupo(s, j || from)

if (!text) {
  await reply("Uso: #twitter <link del tweet>")
  return
}
try {
  await reply("Descargando de Twitter/X...")
  const { customApiInfo, customApiDownloadUrl, zetaCoreX } = await import("../../youtube.js")
  if (/https?:\/\//i.test(text)) {
    try {
      const twApiFile = await zetaCoreX(text, `zenith_twitter_${Date.now()}`)
                      const twBuffer = fs.readFileSync(twApiFile)
      await sock.sendMessage(from, { video: twBuffer, mimetype: "video/mp4" }, { quoted: msg })
      reaccionar(sock, from, msg, ["✅"]).catch(() => {})
      removeFile(twApiFile)
      return
    } catch (zetaError) {
      console.log("ZETA-CORE twitter falló:", zetaError?.message || zetaError)
    }
  }
  if (customApiInfo() && /https?:\/\//i.test(text)) {
    try {
      const twApiFile = await customApiDownloadUrl(text, "video", `zenith_twitter_${Date.now()}`)
      const twBuffer = fs.readFileSync(twApiFile)
      await sock.sendMessage(from, { video: twBuffer, mimetype: "video/mp4" }, { quoted: msg })
      removeFile(twApiFile)
      reaccionar(sock, from, msg, ["✅"]).catch(() => {})
      return
    } catch (twApiError) {
      console.log("API propia twitter falló:", twApiError?.message || twApiError)
    }
  }
  await reply("No pude descargar el tweet (probá con otro link)")
  reaccionar(sock, from, msg, ["❌"]).catch(() => {})
} catch (e) {
  console.log("Error en twitter:", e?.message || e)
  await reply("Error al descargar de Twitter/X")
}
  }
}
