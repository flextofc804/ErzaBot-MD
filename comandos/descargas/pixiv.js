import { panel, obtenerMetaGrupo, getGroupSettings, getUserEconomy, getUserProfile, getUserGacha, getWarns, addXP, formatCoins, getRarityColor, reaccionar, startTyping, stopTyping, sleep, tempFile, removeFile, searchHistory, ttSearchCooldown, gachaCharacters, config, downloadMediaMessage, getContentType, fs, path, pino, axios, crypto, enviarPortada, decorarPortada, fmtDuracion, fmtVisitas, isNsfwText, normalizeText, menuCategorias, contarUsuariosBot, formatearUptime, fechaHoraArgentina, imageToSticker, videoToSticker, stickerToImage, primerFrameVideo, loadSharp, loadFfmpeg, stickerListo, spackPorNombre, SPACK_PENDIENTES, mandarPackReal, sendAlbumVideos, enviarMenuVisual, elegirSimbolos, estilizarLetra, jidCore, jidVariantSet, jidANumero, numeroLimpioSub, pinSearchCooldown, iniciarSubBot, detenerSubBot, SUBBOTS, PEDIGO_CODIGO, PREFIJOS_BASE } from "../../lib/legacy-bridge.js"

export default {
  command: ["pixiv","px","pixivpdf"],
  category: "descargas",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Migrado de index-legacy.js (pixiv, px, pixivpdf)",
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
    const command = "pixiv"
    const quoted = m.quoted
    const mentioned = m.mentioned
    const prefix = m.prefix || ctx.prefix
    const db = ctx.db
    const saveDB = ctx.guardarDB
    const getGroupMeta = (s, j) => obtenerMetaGrupo(s, j || from)

if (!text) {
  await reply(panel("¿QUÉ ILUSTRACIÓN BAJAMOS?", `> Uso de comando: #pixiv <enlace | id>`))
  return
}
try {
  await reply("Buscando en Pixiv...")
  const illustId = (text.match(/artworks\/(\d+)/) || [])[1] || (text.match(/^\d+$/) || [])[0]
  if (!illustId) {
    await reply("No pude leer el ID. Pasá el link o el número del artwork.")
    return
  }
  const illust = await axios.get(`https://www.pixiv.net/ajax/illust/${illustId}`, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      Referer: `https://www.pixiv.net/artworks/${illustId}`,
      "Accept-Language": "es-ES,es;q=0.9"
    },
    timeout: 20000
  })
  const imageUrl = illust.data?.body?.urls?.original
  if (!imageUrl) {
    await reply("No se pudo obtener la imagen de Pixiv")
    return
  }
  const pixivImg = await axios.get(imageUrl, {
    responseType: "arraybuffer",
    headers: { Referer: `https://www.pixiv.net/artworks/${illustId}` },
    timeout: 60000
  })
  await sock.sendMessage(from, { image: Buffer.from(pixivImg.data), caption: illust.data?.body?.title || "Pixiv" }, { quoted: msg })
} catch (e) {
  console.log("Error en pixiv:", e?.message || e)
  await reply("Error al descargar de Pixiv")
}
  }
}
