import { panel, obtenerMetaGrupo, getGroupSettings, getUserEconomy, getUserProfile, getUserGacha, getWarns, addXP, formatCoins, getRarityColor, reaccionar, startTyping, stopTyping, sleep, tempFile, removeFile, searchHistory, ttSearchCooldown, gachaCharacters, config, downloadMediaMessage, getContentType, fs, path, pino, axios, crypto, enviarPortada, decorarPortada, fmtDuracion, fmtVisitas, isNsfwText, normalizeText, menuCategorias, contarUsuariosBot, formatearUptime, fechaHoraArgentina, imageToSticker, videoToSticker, stickerToImage, primerFrameVideo, loadSharp, loadFfmpeg, stickerListo, spackPorNombre, SPACK_PENDIENTES, mandarPackReal, sendAlbumVideos, enviarMenuVisual, elegirSimbolos, estilizarLetra, jidCore, jidVariantSet, jidANumero, numeroLimpioSub, pinSearchCooldown, iniciarSubBot, detenerSubBot, SUBBOTS, PEDIGO_CODIGO, PREFIJOS_BASE } from "../../lib/legacy-bridge.js"
import { buscarTt } from "../../lib/ttsearch-core.js"

const UA_TIKTOK_SEARCH = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"

// tikwm: respaldo de descarga, igual que en .tt. El CDN de ZETA-CORE responde 403
// y sin la clave /dl de zeta-core.txt no hay forma de bajar el archivo por ahí.
async function tikwmTtsearch(enlace) {
  const respuesta = await axios.get("https://www.tikwm.com/api/", {
    params: { url: enlace, hd: 1 },
    timeout: 15000,
    headers: {
      "user-agent": UA_TIKTOK_SEARCH,
      accept: "application/json",
      referer: "https://www.tikwm.com/"
    }
  })
  const datos = respuesta?.data?.data
  if (!datos || typeof datos !== "object") return null
  const esUrl = (url) => typeof url === "string" && /^https?:\/\//.test(url)
  return { videos: [datos.hdplay, datos.play, datos.wmplay].filter(esUrl) }
}

async function descargarTikwmTtsearch(url, extension, minimo) {
  const respuesta = await axios.get(url, {
    responseType: "arraybuffer",
    timeout: 90000,
    headers: { "user-agent": UA_TIKTOK_SEARCH, referer: "https://www.tiktok.com/", accept: "*/*" }
  })
  if (respuesta.status !== 200) throw new Error(`HTTP ${respuesta.status}`)
  const contenido = Buffer.from(respuesta.data)
  if (contenido.length < minimo) throw new Error("archivo vacío")
  // 0x3c es "<" y 0x7b es "{": pagina de error o JSON, no media
  if (contenido[0] === 0x3c || contenido[0] === 0x7b) throw new Error("la respuesta no es media válida")
  const destino = path.join(process.cwd(), `erzabot_ttsearch_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${extension}`)
  fs.writeFileSync(destino, contenido)
  return destino
}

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
const { customApiInfo, customApiDownloadUrl, zetaCoreTiktok } = await import("../../youtube.js")
await reply(`🔍 Buscando en TikTok: "${query}"...`)
try {
  let results = null
  let motivoZeta = ""
  // La busqueda de la API es intermitente: se prueba la consulta tal cual y, si
  // falla, un par de variantes que siguen siendo el mismo tema buscado.
  for (const intento of [query, `${query} tiktok`, `${query} video`]) {
    try {
      const encontrados = await buscarTt(intento, 5)
      if (encontrados && encontrados.length) {
        results = encontrados
        break
      }
    } catch (zetaError) {
      motivoZeta = String(zetaError?.message || zetaError)
      console.log(`ttsearch: ZETA-CORE falló con "${intento}" →`, motivoZeta)
    }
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
  results = results.filter((r) => !isNsfwText(r.title) && !isNsfwText(r.author))
  // Solo videos, sin repetidos y con url valida: asi ningun lugar del album queda vacio.
  const candidatos = []
  const vistos = new Set()
  for (const r of results) {
    if (!r || !/^https?:\/\//.test(String(r.url || ""))) continue
    if (r.type && r.type !== "video") continue
    const clave = String(r.videoId || r.url)
    if (vistos.has(clave)) continue
    vistos.add(clave)
    candidatos.push(r)
  }
  if (!candidatos.length) {
    await reply(`😐 No encontré videos de TikTok para "${query}". Probá con otras palabras.`)
    return
  }
  const { tiktokDownload } = await import("../../downloader.js")
  const META_VIDEOS = 5

  // Baja un video probando todas las fuentes. Devuelve null si no pudo.
  const bajarVideo = async (r, i) => {
    // tikwm primero, igual que .tt: sus enlaces sí se pueden descargar.
    try {
      const info = await tikwmTtsearch(r.url)
      for (const directo of info?.videos || []) {
        try {
          return await descargarTikwmTtsearch(directo, "mp4", 10240)
        } catch {}
      }
    } catch (tikwmError) {
      console.log("ttsearch: tikwm falló para", r.url, "→", tikwmError?.message || tikwmError)
    }
    try {
      return await zetaCoreTiktok(r.url, `zenith_ttsearch_${Date.now()}_${i}`)
    } catch (zetaError) {
      console.log("ttsearch: ZETA-CORE falló para", r.url, "→", zetaError?.message || zetaError)
    }
    try {
      return await customApiDownloadUrl(r.url, "video", `zenith_ttsearch_${Date.now()}_${i}`)
    } catch (apiError) {
      console.log("ttsearch: API propia falló para", r.url, "→", apiError?.message || apiError)
    }
    try {
      const scraped = await tiktokDownload(r.url)
      if (scraped.type === "video") return scraped.file
      if (Array.isArray(scraped.files) && scraped.files.length) return scraped.files[0]
    } catch (scrapeError) {
      console.log("ttsearch: scraping falló para", r.url, "→", scrapeError?.message || scrapeError)
    }
    return null
  }

  await reply(`⬇️ Encontré ${candidatos.length} videos. Los descargo y te los mando juntos (puede tardar un poco)...`)
  const bajados = []
  let pendientes = candidatos
  // Se insiste hasta juntar los 5 videos: si una descarga falla, ese mismo video
  // se reintenta en otra pasada en lugar de mandar el album incompleto.
  for (let pasada = 1; pasada <= 3 && bajados.length < META_VIDEOS; pasada++) {
    if (pasada > 1) {
      await sleep(1200)
      // Si no quedan candidatos para probar, se busca de nuevo (variante del
      // mismo tema) para seguir intentando llegar a los 5.
      if (!pendientes.length) {
        try {
          const extra = await buscarTt(`${query} ${pasada === 2 ? "tiktok" : "video"}`, 5)
          pendientes = (extra || []).filter((r) => {
            if (!r || !/^https?:\/\//.test(String(r.url || ""))) return false
            if (r.type && r.type !== "video") return false
            const clave = String(r.videoId || r.url)
            if (vistos.has(clave)) return false
            vistos.add(clave)
            return true
          })
        } catch {}
      }
    }
    if (!pendientes.length) break
    const fallidos = []
    for (let i = 0; i < pendientes.length; i++) {
      if (bajados.length >= META_VIDEOS) {
        fallidos.push(...pendientes.slice(i))
        break
      }
      const r = pendientes[i]
      const file = await bajarVideo(r, i)
      if (file) {
        bajados.push({ kind: "video", file, caption: "" })
      } else {
        console.log(`ttsearch: ${r.url} sin fuente descargable (pasada ${pasada})`)
        fallidos.push(r)
      }
    }
    pendientes = fallidos
  }
  if (!bajados.length) {
    await reply(`⚠️ No pude descargar ninguno de los ${candidatos.length} videos. Probá de nuevo en un rato o descargalos con #tiktok <enlace>.`)
    return
  }
  if (bajados.length < META_VIDEOS) {
    console.log(`ttsearch: solo ${bajados.length}/${META_VIDEOS} videos descargados para "${query}"`)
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
