import { panel, obtenerMetaGrupo, getGroupSettings, getUserEconomy, getUserProfile, getUserGacha, getWarns, addXP, formatCoins, getRarityColor, reaccionar, startTyping, stopTyping, sleep, tempFile, removeFile, searchHistory, ttSearchCooldown, gachaCharacters, config, downloadMediaMessage, getContentType, fs, path, pino, axios, crypto, enviarPortada, decorarPortada, fmtDuracion, fmtVisitas, isNsfwText, normalizeText, menuCategorias, contarUsuariosBot, formatearUptime, fechaHoraArgentina, imageToSticker, videoToSticker, stickerToImage, primerFrameVideo, loadSharp, loadFfmpeg, stickerListo, spackPorNombre, SPACK_PENDIENTES, mandarPackReal, sendAlbumVideos, enviarMenuVisual, elegirSimbolos, estilizarLetra, jidCore, jidVariantSet, jidANumero, numeroLimpioSub, pinSearchCooldown, iniciarSubBot, detenerSubBot, SUBBOTS, PEDIGO_CODIGO, PREFIJOS_BASE } from "../../lib/legacy-bridge.js"

export default {
  command: ["instagram","reel","ig"],
  category: "descargas",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Descarga de Instagram (API ZETA-CORE)",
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
    const command = "instagram"
    const quoted = m.quoted
    const mentioned = m.mentioned
    const prefix = m.prefix || ctx.prefix
    const db = ctx.db
    const saveDB = ctx.guardarDB
    const getGroupMeta = (s, j) => obtenerMetaGrupo(s, j || from)

if (!text) {
  await reply("Uso: #instagram <link>  (o varios links separados por espacio)")
  return
}
const urlsIg = String(text).split(/\s+/).filter((u) => /^https?:\/\//i.test(u))
if (urlsIg.length > 1) {
  try {
    await reply(`Descargando ${urlsIg.length} publicaciones de Instagram... 📥`)
    const { zetaCoreInstagram } = await import("../../youtube.js")
    const itemsIg = []
    for (const urlIg of urlsIg.slice(0, 10)) {
      let itemIg = null
      try {
        const zIg = await zetaCoreInstagram(urlIg, `zenith_ig_${Date.now()}`)
        if (zIg?.tipo === "video" && zIg.file) itemIg = { tipo: "video", file: zIg.file }
        else if (zIg?.tipo === "album" && zIg.items?.length) {
          const primeroIg = zIg.items.find((it) => it.tipo === "video") || zIg.items[0]
          itemIg = { tipo: primeroIg.tipo, file: primeroIg.file }
          for (const itIg of zIg.items) if (itIg !== primeroIg) removeFile(itIg.file)
        } else if (zIg?.tipo === "imagen" && zIg.files?.length) {
          itemIg = { tipo: "image", file: zIg.files[0] }
          for (const fIg of zIg.files) if (fIg !== itemIg.file) removeFile(fIg)
        }
      } catch (eZeta) {
        console.log("ig multiple ZETA-CORE falló:", urlIg, eZeta?.message || eZeta)
      }
      if (itemIg) itemsIg.push(itemIg)
    }
    if (!itemsIg.length) throw new Error("sin media descargable")
    for (const [i, itemIg2] of itemsIg.entries()) {
      const bufferIg = fs.readFileSync(itemIg2.file)
      if (itemIg2.tipo === "video") {
        await sock.sendMessage(from, { video: bufferIg, mimetype: "video/mp4" }, { quoted: msg })
      } else {
        await sock.sendMessage(from, { image: bufferIg }, { quoted: msg })
      }
      removeFile(itemIg2.file)
    }
    reaccionar(sock, from, msg, ["✅"]).catch(() => {})
  } catch (eMulti) {
    console.log("Error en ig múltiple:", eMulti?.message || eMulti)
    await reply("No pude descargar los links 😿 probá de nuevo")
  }
  return
}
try {
  const { zetaCoreInstagram } = await import("../../youtube.js")
  const { customApiInfo, customApiDownloadUrl } = await import("../../youtube.js")
  let igResultado = null
  try {
    igResultado = await zetaCoreInstagram(text, `zenith_instagram_${Date.now()}`)
  } catch (igZetaError) {
    console.log("ZETA-CORE instagram falló:", igZetaError?.message || igZetaError)
  }
  if (igResultado?.tipo === "album" && Array.isArray(igResultado.items)) {
    for (const [i, itemAlbum] of igResultado.items.entries()) {
      const bufferAlbum = fs.readFileSync(itemAlbum.file)
      if (itemAlbum.tipo === "video") {
        await sock.sendMessage(from, { video: bufferAlbum, mimetype: "video/mp4" }, { quoted: msg })
      } else {
        await sock.sendMessage(from, { image: bufferAlbum }, { quoted: msg })
      }
      removeFile(itemAlbum.file)
    }
    reaccionar(sock, from, msg, ["✅"]).catch(() => {})
    return
  }
  if (igResultado?.tipo === "video" && igResultado.file) {
    const igBuffer = fs.readFileSync(igResultado.file)
    await sock.sendMessage(from, { video: igBuffer, mimetype: "video/mp4", caption: "௲௳ E𝖱ZABoT-MD/OFC - Instagram" }, { quoted: msg })
    removeFile(igResultado.file)
    reaccionar(sock, from, msg, ["✅"]).catch(() => {})
    return
  }
  if (igResultado?.tipo === "imagen" && Array.isArray(igResultado.files) && igResultado.files.length) {
    for (const archivoIg of igResultado.files.slice(0, 5)) {
      await sock.sendMessage(from, { image: fs.readFileSync(archivoIg) }, { quoted: msg })
      removeFile(archivoIg)
    }
    reaccionar(sock, from, msg, ["✅"]).catch(() => {})
    return
  }
  let igApiFile = null
  try {
    igApiFile = await customApiDownloadUrl(text, "video", `zenith_instagram_${Date.now()}`)
  } catch (igApiError) {
    console.log("API propia instagram falló:", igApiError?.message || igApiError)
  }
  if (igApiFile) {
    const igBuffer = fs.readFileSync(igApiFile)
    await sock.sendMessage(from, { video: igBuffer, mimetype: "video/mp4", caption: "୲୳ EʀᴢᴀBᴏᴛ-MD/OFC - Instagram" }, { quoted: msg })
    removeFile(igApiFile)
    reaccionar(sock, from, msg, ["✅"]).catch(() => {})
    return
  }
  throw new Error("sin media descargable")
} catch (e) {
  console.log("Error en instagram:", e?.message || e)
  await reply("Error al descargar de Instagram (el post puede ser privado)")
}
  }
}
