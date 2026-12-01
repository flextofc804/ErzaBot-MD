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
    const esImgFb = fbBuffer.length > 3 && (fbBuffer[0] === 0xff && fbBuffer[1] === 0xd8 || fbBuffer[0] === 0x89 && fbBuffer[1] === 0x50 || (fbBuffer.subarray(0, 4).toString("latin1") === "RIFF" && fbBuffer.subarray(8, 12).toString("latin1") === "WEBP") || fbBuffer.subarray(0, 3).toString("latin1") === "GIF")
    if (esImgFb) {
      await sock.sendMessage(from, { image: fbBuffer }, { quoted: msg })
    } else {
      await sock.sendMessage(from, { video: fbBuffer, mimetype: "video/mp4" }, { quoted: msg })
    }
    removeFile(fbApiFile)
    reaccionar(sock, from, msg, ["✅"]).catch(() => {})
    return
  }
  const fbRes = await axios.get(text, { headers: { "User-Agent": "Mozilla/5.0" }, timeout: 20000 })
  const videoMatch = fbRes.data.match(/"video":{"url":"([^"]+)"/) || fbRes.data.match(/"video_url":"([^"]+)"/)
  const fbImageMatch = !videoMatch && (fbRes.data.match(/property="og:image" content="([^"]+)"/) || fbRes.data.match(/"image":\{"uri":"([^"]+)"/))
  if (videoMatch) {
    const cleanUrl = videoMatch[1].replace(/\\u0026/g, "&").replace(/\u0026/g, "&")
    const fbVideo = await axios.get(cleanUrl, { responseType: "arraybuffer", timeout: 60000 })
    const buf = Buffer.from(fbVideo.data)
    const c = buf.subarray(0, 12)
    const esVideoReal =
      buf.length > 12 &&
      (c.subarray(4, 8).toString("latin1") === "ftyp" ||
        c.subarray(0, 3).toString("latin1").toLowerCase() === "flv" ||
        (c[0] === 0x1a && c[1] === 0x45 && c[2] === 0xdf && c[3] === 0xa3))
    const esImgReal = buf.length > 3 && (buf[0] === 0xff && buf[1] === 0xd8 || buf[0] === 0x89 && buf[1] === 0x50 || (buf.subarray(0, 4).toString("latin1") === "RIFF" && buf.subarray(8, 12).toString("latin1") === "WEBP") || buf.subarray(0, 3).toString("latin1") === "GIF")
    if (esVideoReal) {
      await sock.sendMessage(from, { video: buf, mimetype: "video/mp4" }, { quoted: msg })
      reaccionar(sock, from, msg, ["✅"]).catch(() => {})
    } else if (esImgReal) {
      await sock.sendMessage(from, { image: buf }, { quoted: msg })
      reaccionar(sock, from, msg, ["✅"]).catch(() => {})
    } else {
      await reply("No se pudo descargar el contenido de Facebook")
    }
  } else if (fbImageMatch) {
    try {
      const imgUrl = fbImageMatch[1].replace(/\\u0026/g, "&").replace(/\u0026/g, "&")
      const fbImg = await axios.get(imgUrl, { responseType: "arraybuffer", timeout: 60000 })
      await sock.sendMessage(from, { image: Buffer.from(fbImg.data) }, { quoted: msg })
      reaccionar(sock, from, msg, ["✅"]).catch(() => {})
    } catch {
      await reply("No se pudo descargar la imagen de Facebook")
    }
  } else {
    await reply("No se pudo descargar el contenido de Facebook")
  }
} catch (e) {
  await reply("Error al descargar de Facebook")
}
  }
}
