import { panel, obtenerMetaGrupo, getGroupSettings, getUserEconomy, getUserProfile, getUserGacha, getWarns, addXP, formatCoins, getRarityColor, reaccionar, startTyping, stopTyping, sleep, tempFile, removeFile, searchHistory, ttSearchCooldown, gachaCharacters, config, downloadMediaMessage, getContentType, fs, path, pino, axios, crypto, enviarPortada, decorarPortada, fmtDuracion, fmtVisitas, isNsfwText, normalizeText, menuCategorias, contarUsuariosBot, formatearUptime, fechaHoraArgentina, imageToSticker, videoToSticker, stickerToImage, primerFrameVideo, loadSharp, loadFfmpeg, stickerListo, spackPorNombre, SPACK_PENDIENTES, mandarPackReal, sendAlbumVideos, enviarMenuVisual, elegirSimbolos, estilizarLetra, jidCore, jidVariantSet, jidANumero, numeroLimpioSub, pinSearchCooldown, iniciarSubBot, detenerSubBot, SUBBOTS, PEDIGO_CODIGO, PREFIJOS_BASE } from "../../lib/legacy-bridge.js"

export default {
  command: ["ttsearch","tiktoksearch"],
  category: "utilidades",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Migrado de index-legacy.js (ttsearch, tiktoksearch)",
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
    const command = "ttsearch"
    const quoted = m.quoted
    const mentioned = m.mentioned
    const prefix = m.prefix || ctx.prefix
    const db = ctx.db
    const saveDB = ctx.guardarDB
    const getGroupMeta = (s, j) => obtenerMetaGrupo(s, j || from)

const query = text.trim().slice(0, 100)
if (!query) {
  await reply("🔍 Escribí qué querés buscar:\n#ttsearch gatos graciosos")
  return
}
if (isNsfwText(query)) {
  await reply("⚠️ No puedo buscar contenido +18, explícito o violento. Probá con otra búsqueda.")
  return
}
const nowTs = Date.now()
if (nowTs - (ttSearchCooldown.get(from) || 0) < 8000) {
  await reply("⏳ Esperá unos segundos entre búsquedas.")
  return
}
ttSearchCooldown.set(from, nowTs)
const { customApiInfo, customApiDownloadUrl, zetaCoreTtSearch, zetaCoreTiktok } = await import("../../youtube.js")
await reply(`🔍 Buscando en TikTok: "${query}"...`)
try {
  let results = null
  let motivoZeta = ""
  try {
    results = await zetaCoreTtSearch(query, 5)
  } catch (zetaError) {
    motivoZeta = String(zetaError?.message || zetaError)
    console.log("ttsearch: ZETA-CORE falló →", motivoZeta)
  }
  if (!results) {
    const api = customApiInfo()
    if (!api) {
      await reply(`⚠️ No pude completar la búsqueda.\nMotivo técnico: ${motivoZeta}`)
      return
    }
    const params = new URLSearchParams({ q: query })
    if (api.key) params.set("key", api.key)
    const response = await fetch(`${api.base}/search?${params.toString()}`, {
      headers: { "bypass-tunnel-reminder": "1" },
      signal: AbortSignal.timeout(120000)
    })
    const data = await response.json().catch(() => null)
    if (!data || data.ok === false) {
      const motivo = data?.nsfw ? "la búsqueda fue bloqueada por contenido no permitido" : data?.error || "sin respuesta de la API"
      await reply(`⚠️ No pude completar la búsqueda.\nMotivo técnico: ${motivo}`)
      return
    }
    results = (data.results || []).slice(0, 5)
  }
  results = results.filter((r) => !isNsfwText(r.title) && !isNsfwText(r.author)).slice(0, 5)
  if (!results.length) {
    await reply(`😐 No encontré videos de TikTok para "${query}". Probá con otras palabras.`)
    return
  }
  const { tiktokDownload } = await import("../../downloader.js")
  await reply(`⬇️ Encontré ${results.length} videos. Los descargo y te los mando juntos (puede tardar un poco)...`)
  const bajados = []
  for (let i = 0; i < results.length; i++) {
    const r = results[i]
    let file = null
    try {
      file = await zetaCoreTiktok(r.url, `zenith_ttsearch_${Date.now()}_${i}`)
    } catch (zetaError) {
      console.log("ttsearch: ZETA-CORE falló para", r.url, "→", zetaError?.message || zetaError)
    }
    if (!file) {
      try {
        file = await customApiDownloadUrl(r.url, "video", `zenith_ttsearch_${Date.now()}_${i}`)
      } catch (apiError) {
        console.log("ttsearch: API propia falló para", r.url, "→", apiError?.message || apiError)
      }
    }
    if (!file) {
      try {
        const scraped = await tiktokDownload(r.url)
        if (scraped.type === "video") file = scraped.file
        else if (Array.isArray(scraped.files) && scraped.files.length) file = scraped.files[0]
      } catch (scrapeError) {
        console.log("ttsearch: scraping falló para", r.url, "→", scrapeError?.message || scrapeError)
      }
    }
    if (file) {
      bajados.push({ kind: "video", file, caption: "" })
    } else {
      console.log(`ttsearch: video ${i + 1} sin fuente descargable → ${r.url}`)
    }
  }
  if (!bajados.length) {
    await reply(`⚠️ No pude descargar ninguno de los ${results.length} videos. Probá de nuevo en un rato o descargalos con #tiktok <enlace>.`)
    return
  }
  try {
    await sendAlbumVideos(sock, from, bajados)
  reaccionar(sock, from, msg, ["✅"]).catch(() => {})
  } catch (albumError) {
    console.log("ttsearch: álbum no soportado, mandando de a uno →", albumError?.message || albumError)
    for (const item of bajados) {
      try {
        await sock.sendMessage(from, { video: { url: item.file }, mimetype: "video/mp4" }, { quoted: msg })
      } catch (sendError) {
        console.log("ttsearch: error al enviar video →", sendError?.message || sendError)
      }
    }
  }
  for (const item of bajados) removeFile(item.file)
} catch (e) {
  await reply(`⚠️ La búsqueda falló.\nMotivo técnico: ${String(e?.message || e).slice(0, 180)}`)
}
  }
}
