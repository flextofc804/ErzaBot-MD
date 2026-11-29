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
  const fbRes = await axios.get(text, { headers: { "User-Agent": "Mozilla/5.0" }, timeout: 20000 })
  const videoMatch = fbRes.data.match(/"video":{"url":"([^"]+)"/) || fbRes.data.match(/"video_url":"([^"]+)"/)
  if (videoMatch) {
    const cleanUrl = videoMatch[1].replace(/\\u0026/g, "&").replace(/\u0026/g, "&")
    const fbVideo = await axios.get(cleanUrl, { responseType: "arraybuffer", timeout: 60000 })
    // solo mandar si de verdad es video: si mandamos HTML/una pagina de
    // login, WhatsApp responde "something is wrong with the video file"
    const buf = Buffer.from(fbVideo.data)
    const c = buf.subarray(0, 12)
    const esVideoReal =
      buf.length > 12 &&
      (c.subarray(4, 8).toString("latin1") === "ftyp" ||
        c.subarray(0, 3).toString("latin1").toLowerCase() === "flv" ||
        (c[0] === 0x1a && c[1] === 0x45 && c[2] === 0xdf && c[3] === 0xa3))
    if (esVideoReal) {
      await sock.sendMessage(from, { video: buf, mimetype: "video/mp4" }, { quoted: msg })
      reaccionar(sock, from, msg, ["✅"]).catch(() => {})
    } else {
      await reply("No se pudo descargar el video de Facebook")
    }
  } else {
    await reply("No se pudo descargar el video de Facebook")
  }
} catch (e) {
  await reply("Error al descargar de Facebook")
}
  }
}
