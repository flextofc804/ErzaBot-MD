import { panel, obtenerMetaGrupo, getGroupSettings, getUserEconomy, getUserProfile, getUserGacha, getWarns, addXP, formatCoins, getRarityColor, reaccionar, startTyping, stopTyping, sleep, tempFile, removeFile, searchHistory, ttSearchCooldown, gachaCharacters, config, downloadMediaMessage, getContentType, fs, path, pino, axios, crypto, enviarPortada, decorarPortada, fmtDuracion, fmtVisitas, isNsfwText, normalizeText, menuCategorias, contarUsuariosBot, formatearUptime, fechaHoraArgentina, imageToSticker, videoToSticker, stickerToImage, primerFrameVideo, loadSharp, loadFfmpeg, stickerListo, spackPorNombre, SPACK_PENDIENTES, mandarPackReal, sendAlbumVideos, enviarMenuVisual, elegirSimbolos, estilizarLetra, jidCore, jidVariantSet, jidANumero, numeroLimpioSub, pinSearchCooldown, iniciarSubBot, detenerSubBot, SUBBOTS, PEDIGO_CODIGO, PREFIJOS_BASE } from "../../lib/legacy-bridge.js"

export default {
  command: ["instagram","reel","ig"],
  category: "descargas",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Migrado de index-legacy.js (instagram, reel, ig)",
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
// VARIOS LINKS de una vez: .ig <link1> <link2> ... -> baja cada uno y los manda TODOS como album
const urlsIg = String(text).split(/\s+/).filter((u) => /^https?:\/\//i.test(u))
if (urlsIg.length > 1) {
  try {
    await reply(`Descargando ${urlsIg.length} publicaciones de Instagram... \ud83d\udce5`)
    const { instagramDownload } = await import("../../downloader.js")
    const { zetaCoreInstagram } = await import("../../youtube.js")
    const itemsIg = []
    for (const urlIg of urlsIg.slice(0, 10)) {
      let itemIg = null
      try {
        const rIg = await instagramDownload(urlIg)
        if (rIg?.type === "video" && rIg.file) itemIg = { tipo: "video", file: rIg.file }
        else if (rIg?.type === "album" && rIg.files?.length) {
          const primeroIg = rIg.videos?.[0] || rIg.files[0]
          itemIg = { tipo: rIg.videos?.includes(primeroIg) ? "video" : "image", file: primeroIg }
          for (const fIg of rIg.files) if (fIg !== primeroIg) removeFile(fIg)
        } else if (rIg?.type === "images" && rIg.files?.length) {
          itemIg = { tipo: "image", file: rIg.files[0] }
          for (const fIg of rIg.files) if (fIg !== itemIg.file) removeFile(fIg)
        }
      } catch (eScrape) {
        console.log("ig multiple scraping fall\u00f3:", urlIg, eScrape?.message || eScrape)
      }
      if (!itemIg) {
        try {
          const zIg = await zetaCoreInstagram(urlIg, `zenith_ig_${Date.now()}`)
          if (zIg?.tipo === "video" && zIg.file) itemIg = { tipo: "video", file: zIg.file }
          else if (zIg?.tipo === "imagen" && zIg.files?.length) itemIg = { tipo: "image", file: zIg.files[0] }
          else if (zIg?.tipo === "album" && zIg.items?.length) {
            const primeroIg = zIg.items.find((it) => it.tipo === "video") || zIg.items[0]
            itemIg = { tipo: primeroIg.tipo, file: primeroIg.file }
            for (const itIg of zIg.items) if (itIg !== primeroIg) removeFile(itIg.file)
          }
        } catch (eZeta) {
          console.log("ig multiple ZETA-CORE fall\u00f3:", urlIg, eZeta?.message || eZeta)
        }
      }
      if (itemIg) itemsIg.push(itemIg)
    }
    if (!itemsIg.length) throw new Error("sin media descargable")
    for (const [i, itemIg2] of itemsIg.entries()) {
      const captionIg = i === 0 ? "\u0299\u028f E\u0280\u1d22\u1d00B\u1d0f\u1d1b-MD/OFC - Instagram" : undefined
      const bufferIg = fs.readFileSync(itemIg2.file)
      if (itemIg2.tipo === "video") {
        await sock.sendMessage(from, { video: bufferIg, mimetype: "video/mp4" }, { quoted: msg })
      } else {
        await sock.sendMessage(from, { image: bufferIg }, { quoted: msg })
      }
      removeFile(itemIg2.file)
    }
    reaccionar(sock, from, msg, ["\u2705"]).catch(() => {})
  } catch (eMulti) {
    console.log("Error en ig m\u00faltiple:", eMulti?.message || eMulti)
    await reply("No pude descargar los links \ud83d\ude3f prob\u00e1 de nuevo")
  }
  return
}
try {
  const { instagramDownload } = await import("../../downloader.js")
  const { customApiInfo, customApiDownloadUrl, zetaCoreInstagram } = await import("../../youtube.js")
  // 1) scraping local: es el que ve el CARRUSEL completo con los videos
  //    de un album ("1/8"); la API suele dar solo miniaturas en esos posts
  let igResult = null
  try {
    igResult = await instagramDownload(text)
  } catch (scrapeError) {
    console.log("scraping instagram falló:", scrapeError?.message || scrapeError)
  }
  // ALBUM: carrusel con varios videos/fotos ("1/8") -> mandar TODO junto
  if (igResult?.type === "album" && Array.isArray(igResult.files)) {
    for (const [i, archivoAlbum] of igResult.files.entries()) {
      const captionAlbum = i === 0 ? "ʙʏ E𝖱ZABoT-MD/OFC - Instagram" : undefined
      const bufferAlbum = fs.readFileSync(archivoAlbum)
      if (igResult.videos?.includes(archivoAlbum)) {
        await sock.sendMessage(
          from,
          { video: bufferAlbum, mimetype: "video/mp4" },
          { quoted: msg }
        )
      } else {
        await sock.sendMessage(
          from,
          { image: bufferAlbum },
          { quoted: msg }
        )
      }
      removeFile(archivoAlbum)
    }
    reaccionar(sock, from, msg, ["✅"]).catch(() => {})
    return
  }
  if (igResult?.type === "video") {
    const igBuffer = fs.readFileSync(igResult.file)
    await sock.sendMessage(
      from,
      { video: igBuffer, mimetype: "video/mp4", caption: "௲௳ E𝖱ZABoT-MD/OFC - Instagram" },
      { quoted: msg }
    )
    removeFile(igResult.file)
    reaccionar(sock, from, msg, ["✅"]).catch(() => {})
    return
  }
  if (igResult?.type === "images") {
    for (const igImage of igResult.files.slice(0, 5)) {
      await sock.sendMessage(from, { image: fs.readFileSync(igImage), caption: "ʙʏ E𝖱ZABoT-MD/OFC - Instagram" }, { quoted: msg })
      removeFile(igImage)
    }
    reaccionar(sock, from, msg, ["✅"]).catch(() => {})
    return
  }
  // 2) ZETA-CORE: video unico en mejor calidad / fotos (fallback)
  let igResultado = null
  try {
    igResultado = await zetaCoreInstagram(text, `zenith_instagram_${Date.now()}`)
  } catch (igZetaError) {
    console.log("ZETA-CORE instagram falló:", igZetaError?.message || igZetaError)
  }
  if (igResultado?.tipo === "album" && Array.isArray(igResultado.items)) {
    for (const [i, itemAlbum] of igResultado.items.entries()) {
      const captionAlbum = i === 0 ? "\u0299\u028f E\u0280\u1d22\u1d00B\u1d0f\u1d1b-MD/OFC - Instagram" : undefined
      const bufferAlbum = fs.readFileSync(itemAlbum.file)
      if (itemAlbum.tipo === "video") {
        await sock.sendMessage(
          from,
          { video: bufferAlbum, mimetype: "video/mp4" },
          { quoted: msg }
        )
      } else {
        await sock.sendMessage(
          from,
          { image: bufferAlbum },
          { quoted: msg }
        )
      }
      removeFile(itemAlbum.file)
    }
    reaccionar(sock, from, msg, ["\u2705"]).catch(() => {})
    return
  }
  if (igResultado?.tipo === "imagen") {
    const archivosIg = (igResultado.files || []).slice(0, 5)
    for (const archivoIg of archivosIg) {
      await sock.sendMessage(from, { image: fs.readFileSync(archivoIg) }, { quoted: msg })
      removeFile(archivoIg)
    }
    reaccionar(sock, from, msg, ["✅"]).catch(() => {})
    return
  }
  let igApiFile = igResultado?.file || null
  if (!igApiFile && customApiInfo()) {
    try {
      igApiFile = await customApiDownloadUrl(text, "video", `zenith_instagram_${Date.now()}`)
    } catch (igApiError) {
      console.log("API propia instagram falló:", igApiError?.message || igApiError)
    }
  }
  if (igApiFile) {
    const igBuffer = fs.readFileSync(igApiFile)
    const esImgIg = igBuffer.length > 3 && (igBuffer[0] === 0xff && igBuffer[1] === 0xd8 || igBuffer[0] === 0x89 && igBuffer[1] === 0x50 || (igBuffer.subarray(0, 4).toString("latin1") === "RIFF" && igBuffer.subarray(8, 12).toString("latin1") === "WEBP") || igBuffer.subarray(0, 3).toString("latin1") === "GIF")
    if (esImgIg) {
      await sock.sendMessage(from, { image: igBuffer, caption: "ʙʏ EʀᴢᴀBᴏᴛ-MD/OFC - Instagram" }, { quoted: msg })
    } else {
      await sock.sendMessage(from, { video: igBuffer, mimetype: "video/mp4", caption: "୲୳ EʀᴢᴀBᴏᴛ-MD/OFC - Instagram" }, { quoted: msg })
    }
    reaccionar(sock, from, msg, ["✅"]).catch(() => {})
    removeFile(igApiFile)
    return
  }
  // nada funcionó
  throw new Error("sin media descargable")
} catch (e) {
  console.log("Error en instagram:", e?.message || e)
  const detalleIg = String(e?.message || e)
  if (/sesion|cookies de Instagram|no expone/i.test(detalleIg)) {
    await reply("❌ Ese reel no se pudo bajar: Instagram no deja ver el video sin sesion iniciada.\n> La API necesita cookies de Instagram (config del lado del servidor de la API)")
  } else {
    await reply("Error al descargar de Instagram (el post puede ser privado)")
  }
}
  }
}
