import { panel, obtenerMetaGrupo, getGroupSettings, getUserEconomy, getUserProfile, getUserGacha, getWarns, addXP, formatCoins, getRarityColor, reaccionar, startTyping, stopTyping, sleep, tempFile, removeFile, searchHistory, ttSearchCooldown, gachaCharacters, config, downloadMediaMessage, getContentType, fs, path, pino, axios, crypto, enviarPortada, decorarPortada, fmtDuracion, fmtVisitas, isNsfwText, normalizeText, menuCategorias, contarUsuariosBot, formatearUptime, fechaHoraArgentina, imageToSticker, videoToSticker, stickerToImage, primerFrameVideo, loadSharp, loadFfmpeg, stickerListo, spackPorNombre, SPACK_PENDIENTES, mandarPackReal, sendAlbumVideos, enviarMenuVisual, elegirSimbolos, estilizarLetra, jidCore, jidVariantSet, jidANumero, numeroLimpioSub, pinSearchCooldown, iniciarSubBot, detenerSubBot, SUBBOTS, PEDIGO_CODIGO, PREFIJOS_BASE } from "../../lib/legacy-bridge.js"
import { buscarPinterest, mediaDeLinkPinterest, bajarItemPinterest, esLinkPinterest } from "../../lib/pinterest-media.js"
import { verificarVideo } from "../../lib/media-valida.js"

// Cuantos resultados se mandan como maximo (WhatsApp acepta hasta 10 por album).
const MAX_ITEMS = 5

export default {
  command: ["pinterest","pin"],
  category: "descargas",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Busca y descarga fotos y videos de Pinterest",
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
    const command = "pinterest"
    const quoted = m.quoted
    const mentioned = m.mentioned
    const prefix = m.prefix || ctx.prefix
    const db = ctx.db
    const saveDB = ctx.guardarDB
    const getGroupMeta = (s, j) => obtenerMetaGrupo(s, j || from)

const pinQuery = text.trim().slice(0, 200)
if (!pinQuery) {
  await reply("📌 Escribí qué querés buscar:\n#pin gatos graciosos\n\nTambién sirve un link de Pinterest:\n#pin https://www.pinterest.com/pin/123456789/")
  return
}
const esLink = esLinkPinterest(pinQuery)
if (!esLink && isNsfwText(pinQuery)) {
  await reply("⚠️ No puedo buscar contenido +18, explícito o violento. Probá con otra búsqueda.")
  return
}
const pinTs = Date.now()
if (pinTs - (pinSearchCooldown.get(from) || 0) < 8000) {
  await reply("⏳ Esperá unos segundos entre búsquedas.")
  return
}
pinSearchCooldown.set(from, pinTs)
const [sPin1, sPin2] = elegirSimbolos(2)
await reply(`${sPin1} \u0f3a ݁⋆ ۶ৎ ݁˖ . ݁ ᥫ᭡ ⋆࣪ ִֶָ ݁. ♱ \u0f3b\n\n${estilizarLetra(esLink ? "Descargando de Pinterest..." : "Buscando fotos y videos...")} \u27e1 ݁⋆\n\n${sPin2} \u300c ${pinQuery.slice(0, 80)} \u300d \u02da \u0d18\u29cb\u22c6`)

try {
  let items = []
  // 1) Busqueda en Pinterest (trae fotos y videos) o el link puntual.
  try {
    items = esLink ? await mediaDeLinkPinterest(pinQuery, MAX_ITEMS) : await buscarPinterest(pinQuery, MAX_ITEMS)
  } catch (pinError) {
    console.log("pin: Pinterest no respondió →", pinError?.message || pinError)
  }
  // 2) Si Pinterest no devolvió nada, se usan las imágenes de la API ZETA-CORE.
  if (!items.length && !esLink) {
    try {
      const { zetaCorePin } = await import("../../youtube.js")
      const resultados = await zetaCorePin(pinQuery, MAX_ITEMS)
      items = resultados
        .filter((r) => !isNsfwText(r.titulo))
        .map((r) => ({ tipo: "imagen", url: r.imagen, titulo: r.titulo }))
    } catch (zetaError) {
      console.log("pin: ZETA-CORE falló →", zetaError?.message || zetaError)
    }
  }
  items = items.filter((i) => i?.url && !isNsfwText(i.titulo)).slice(0, MAX_ITEMS)
  if (!items.length) {
    await reply(
      esLink
        ? "😐 No pude leer ese pin. Copiá el link desde Pinterest o buscá por palabras: #pin gatos"
        : `😐 No encontré fotos ni videos de Pinterest para "${pinQuery}". Probá con otras palabras.`
    )
    return
  }

  // 3) Descarga. Los videos se revisan antes de mandarlos (WhatsApp rechaza
  // archivos cortados o que no son video).
  const bajados = []
  const fallidos = []
  for (const item of items) {
    try {
      const bajado = await bajarItemPinterest(item)
      if (bajado.kind === "video") {
        try {
          await verificarVideo(bajado.file)
        } catch (videoError) {
          removeFile(bajado.file)
          throw videoError
        }
      }
      bajados.push({ ...bajado, caption: "" })
    } catch (itemError) {
      fallidos.push(item.tipo)
      console.log(`pin: ${item.tipo} no se pudo bajar (${String(item.url).slice(0, 60)}) →`, itemError?.message || itemError)
    }
  }
  if (!bajados.length) {
    await reply("⚠️ No pude descargar el contenido. Probá de nuevo en un rato.")
    return
  }

  // 4) Envío: álbum (fotos y videos juntos) y, si falla, de a uno.
  let enviados = 0
  try {
    await sendAlbumVideos(sock, from, bajados)
    enviados = bajados.length
  } catch (albumError) {
    console.log("pin: álbum no soportado, mandando de a uno →", albumError?.message || albumError)
    for (const item of bajados) {
      try {
        const contenido = item.kind === "video"
          ? { video: { url: item.file }, mimetype: "video/mp4" }
          : { image: { url: item.file } }
        await sock.sendMessage(from, contenido, { quoted: msg })
        enviados++
      } catch (sendError) {
        console.log("pin: error al enviar →", sendError?.message || sendError)
      }
    }
  }
  for (const item of bajados) removeFile(item.file)

  if (enviados) {
    reaccionar(sock, from, msg, ["✅"]).catch(() => {})
  }
  if (!enviados) {
    await reply("⚠️ Pinterest dio el contenido pero WhatsApp no lo pudo enviar. Probá otra búsqueda.")
  } else if (fallidos.length) {
    await reply(`ℹ️ Mandé ${enviados} de ${items.length}. ${fallidos.length} no se pudo descargar.`)
  }
} catch (e) {
  await reply(`⚠️ La búsqueda falló.\nMotivo técnico: ${String(e?.message || e).slice(0, 150)}`)
}
  }
}
