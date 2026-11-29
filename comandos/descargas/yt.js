import { panel, obtenerMetaGrupo, getGroupSettings, getUserEconomy, getUserProfile, getUserGacha, getWarns, addXP, formatCoins, getRarityColor, reaccionar, startTyping, stopTyping, sleep, tempFile, removeFile, searchHistory, ttSearchCooldown, gachaCharacters, config, downloadMediaMessage, getContentType, fs, path, pino, axios, crypto, enviarPortada, decorarPortada, fmtDuracion, fmtVisitas, isNsfwText, normalizeText, menuCategorias, contarUsuariosBot, formatearUptime, fechaHoraArgentina, imageToSticker, videoToSticker, stickerToImage, primerFrameVideo, loadSharp, loadFfmpeg, stickerListo, spackPorNombre, SPACK_PENDIENTES, mandarPackReal, sendAlbumVideos, enviarMenuVisual, elegirSimbolos, estilizarLetra, jidCore, jidVariantSet, jidANumero, numeroLimpioSub, pinSearchCooldown, iniciarSubBot, detenerSubBot, SUBBOTS, PEDIGO_CODIGO, PREFIJOS_BASE } from "../../lib/legacy-bridge.js"

export default {
  command: ["yt","audio"],
  category: "descargas",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Migrado de index-legacy.js (yt, ytaudio, playaudio, audio, song)",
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
    const command = "yt"
    const quoted = m.quoted
    const mentioned = m.mentioned
    const prefix = m.prefix || ctx.prefix
    const db = ctx.db
    const saveDB = ctx.guardarDB
    const getGroupMeta = (s, j) => obtenerMetaGrupo(s, j || from)

if (!text) {
  await reply("Uso: #play <nombre o link de YouTube>")
  return
}
try {
  reaccionar(sock, from, msg, ["\u23f3"]).catch(() => {})
  let audioQuery = text
  if (/^\d+$/.test(text.trim()) && searchHistory.has(from)) {
    const picked = searchHistory.get(from)[Number(text.trim()) - 1]
    if (picked) audioQuery = `https://www.youtube.com/watch?v=${picked.id}`
  }
  const { zetaCorePlayMeta, zetaCorePlayDl } = await import("../../youtube.js")
  const audioMeta = await zetaCorePlayMeta(audioQuery, "audio")
  if (!audioMeta.videoId && !audioMeta.link) {
    await reply("No se encontró el video")
    return
  }
  if (audioMeta.videoId) await enviarPortada(sock, from, msg, audioMeta, "audio")
  const audioBuffer = await zetaCorePlayDl(audioMeta, "audio")
  const isVoice = command === "ytaudio" || command === "playaudio"
  if (audioBuffer.length > 20 * 1024 * 1024) {
    await sock.sendMessage(
      from,
      { document: audioBuffer, mimetype: "audio/mpeg", fileName: `erzabot_audio.mp3`, caption: "୲୳ EʀᴢᴀBᴏᴛ-MD/OFC - Audio largo enviado como documento" },
      { quoted: msg }
    )
  } else {
    await sock.sendMessage(
      from,
      { audio: audioBuffer, mimetype: "audio/mpeg", ptt: isVoice },
      { quoted: msg }
    )
  }
  reaccionar(sock, from, msg, ["✅"]).catch(() => {})
} catch (e) {
  const reason = String(e?.message || e)
  console.error("Error en play:", reason, e?.stack || "")
  if (reason.includes("Vercel bloqueó") || reason.includes("respondió HTML") || /HTTP 40[13]/.test(reason)) {
    await reply("⚠️ Tu API de Vercel le está bloqueando el paso al bot.\n\nArreglalo en Vercel: Settings → Deployment Protection → poner Disabled → Save → Redeploy.")
  } else if (reason.includes("falta la clave") || reason.toLowerCase().includes("clave invalida")) {
    await reply("⚠️ Falta la clave de descarga en el servidor.\n\nEn el archivo zeta-core.txt de la carpeta del bot tiene que estar la clave en la línea 3.")
  } else if (reason.includes("IP_BLOQUEADA")) {
    await reply("⚠️ El servidor de descargas tiene la IP temporal bloqueada por YouTube.\n\nProbá de nuevo en 1-2 minutos.")
  } else if (/restriccion de edad|inicio de sesion|anti-bot/i.test(reason)) {
    await reply("⚠️ Ese video tiene restriccón de edad o verificación anti-bot de YouTube.\n\nIntenté varias veces. Probá con otro video o de nuevo en unos minutos.")
  } else if (/401|DL_KEY/i.test(reason)) {
    await reply("🔑 La clave de descarga del API está desactualizada.\n\nEl dueño debe actualizar la DL_KEY en Vercel o la línea 3 de zeta-core.txt en el host.")
  } else if (reason.includes("aborted due to timeout") || /timeout of \d+ms/i.test(reason)) {
    await reply("⏳ La API tardó demasiado en procesar el video (60 segundos).\n\nProbá de nuevo en unos minutos.")
  } else {
    await reply("Error al descargar el audio, intentá con otro video en unos minutos.")
  }
}
  }
}
