import { panel, obtenerMetaGrupo, getGroupSettings, getUserEconomy, getUserProfile, getUserGacha, getWarns, addXP, formatCoins, getRarityColor, reaccionar, startTyping, stopTyping, sleep, tempFile, removeFile, searchHistory, ttSearchCooldown, gachaCharacters, config, downloadMediaMessage, getContentType, fs, path, pino, axios, crypto, enviarPortada, decorarPortada, fmtDuracion, fmtVisitas, isNsfwText, normalizeText, menuCategorias, contarUsuariosBot, formatearUptime, fechaHoraArgentina, imageToSticker, videoToSticker, stickerToImage, primerFrameVideo, loadSharp, loadFfmpeg, stickerListo, spackPorNombre, SPACK_PENDIENTES, mandarPackReal, sendAlbumVideos, enviarMenuVisual, elegirSimbolos, estilizarLetra, jidCore, jidVariantSet, jidANumero, numeroLimpioSub, pinSearchCooldown, iniciarSubBot, detenerSubBot, SUBBOTS, PEDIGO_CODIGO, PREFIJOS_BASE } from "../../lib/legacy-bridge.js"

// Cada pin existe en varios tamaños; se prueban todos hasta que uno responda.
function variantesPin(url) {
  const base = String(url || "").replace(/\/(?:originals|736x|564x|474x)\//, "/TAMANO/")
  if (!base.includes("/TAMANO/")) return [String(url || "")]
  return ["736x", "564x", "474x", "originals"].map((tamano) => base.replace("/TAMANO/", `/${tamano}/`))
}

function clavePin(url) {
  return String(url || "").split("/").pop()
}

export default {
  command: ["pinterest","pin"],
  category: "descargas",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Migrado de index-legacy.js (pinterest, pin)",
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

const pinQuery = text.trim().slice(0, 100)
if (!pinQuery) {
  await reply("📌 Escribí qué querés buscar:\n#pin gatos graciosos")
  return
}
if (isNsfwText(pinQuery)) {
  await reply("⚠️ No puedo buscar contenido +18, explícito o violento. Probá con otra búsqueda.")
  return
}
const pinTs = Date.now()
if (pinTs - (pinSearchCooldown.get(from) || 0) < 8000) {
  await reply("⏳ Esperá unos segundos entre búsquedas.")
  return
}
pinSearchCooldown.set(from, pinTs)
const { zetaCorePin } = await import("../../youtube.js")
const [sPin1, sPin2] = elegirSimbolos(2)
await reply(`${sPin1} \u0f3a ݁⋆ ۶ৎ ݁˖ . ݁ ᥫ᭡ ⋆࣪ ִֶָ ݁. ♱ \u0f3b\n\n${estilizarLetra("Descargando imagenes...")} \u27e1 ݁⋆\n\n${sPin2} \u300c ${pinQuery} \u300d \u02da \u0d18\u29cb\u22c6`)
try {
  let imagenes = []
  try {
    const resultados = await zetaCorePin(pinQuery, 5)
    imagenes = resultados.filter((r) => !isNsfwText(r.titulo)).map((r) => r.imagen)
  } catch (zetaError) {
    console.log("pin: ZETA-CORE falló →", zetaError?.message || zetaError)
  }
  if (!imagenes.length) {
    const pinRes = await fetch(`https://www.pinterest.com/search/pins/?q=${encodeURIComponent(pinQuery)}`, {
      headers: { "User-Agent": "Mozilla/5.0 (Linux; Android 10; SM-G975F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36" },
      signal: AbortSignal.timeout(20000)
    })
    if (!pinRes.ok) throw new Error(`Pinterest respondió HTTP ${pinRes.status}`)
    const html = await pinRes.text()
    const marker = '<script id="__PWS_INITIAL_PROPS__" type="application/json">'
    const markerIdx = html.indexOf(marker)
    const fuente = markerIdx >= 0 ? html.slice(markerIdx + marker.length, html.indexOf("</script>", markerIdx)) : html
    try {
      const pinJson = JSON.parse(fuente)
      const pins = pinJson?.initialReduxState?.pins || {}
      for (const p of Object.values(pins)) {
        const img = String(p?.images?.["736x"]?.url || p?.images?.orig?.url || "")
        if (!/^https:\/\/i\.pinimg\.com\//.test(img)) continue
        if (isNsfwText(String(p?.description || p?.gridTitle || p?.title || ""))) continue
        imagenes.push(img)
        if (imagenes.length >= 5) break
      }
    } catch (pinJsonError) {
      console.log("pin: JSON embebido no usable →", pinJsonError?.message || pinJsonError)
    }
    if (!imagenes.length) {
      const pinRegex = /https:\/\/i\.pinimg\.com\/(?:originals|736x|564x|474x)\/[0-9a-f/]+\.(?:jpg|png|jpeg|webp)/g
      const vistos = new Set()
      imagenes = []
      for (const encontrada of fuente.match(pinRegex) || []) {
        // 474x, 564x y 736x del mismo pin son la misma imagen: se cuenta una sola vez.
        const clave = clavePin(encontrada)
        if (vistos.has(clave)) continue
        vistos.add(clave)
        imagenes.push(encontrada)
        if (imagenes.length >= 5) break
      }
    }
  }
  const unicas = new Set()
  imagenes = imagenes.filter((url) => {
    const clave = clavePin(url)
    if (!clave || unicas.has(clave)) return false
    unicas.add(clave)
    return true
  }).slice(0, 5)
  if (!imagenes.length) {
    await reply(`😐 No encontré imágenes de Pinterest para "${pinQuery}". Probá con otras palabras.`)
    return
  }
  const pinBajados = []
  for (let i = 0; i < imagenes.length; i++) {
    const candidatas = variantesPin(imagenes[i])
    for (const candidata of candidatas) {
      try {
        const pinResp = await fetch(candidata, {
          headers: { "User-Agent": "Mozilla/5.0 (Linux; Android 10; SM-G975F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36" },
          signal: AbortSignal.timeout(20000)
        })
        const tipo = pinResp.headers.get("content-type") || ""
        if (!pinResp.ok || !tipo.startsWith("image/")) throw new Error(`HTTP ${pinResp.status} ${tipo}`)
        const buf = Buffer.from(await pinResp.arrayBuffer())
        if (buf.length < 5120) throw new Error("imagen vacía")
        const extension = tipo.includes("webp") ? "webp" : tipo.includes("png") ? "png" : "jpg"
        const pinFile = tempFile(extension)
        fs.writeFileSync(pinFile, buf)
        pinBajados.push({ kind: "image", file: pinFile, caption: "" })
        // Antes había un return acá: cortaba el comando y nunca se enviaban las fotos.
        break
      } catch (imgError) {
        console.log(`pin: imagen ${i + 1} falló (${candidata.slice(28, 60)}) →`, imgError?.message || imgError)
      }
    }
  }
  if (!pinBajados.length) {
    await reply("⚠️ No pude descargar las imágenes. Probá de nuevo en un rato.")
    return
  }
  try {
    await sendAlbumVideos(sock, from, pinBajados)
    reaccionar(sock, from, msg, ["✅"]).catch(() => {})
  } catch (albumError) {
    console.log("pin: álbum no soportado, mandando de a uno →", albumError?.message || albumError)
    for (const item of pinBajados) {
      try {
        await sock.sendMessage(from, { image: { url: item.file } }, { quoted: msg })
      } catch (sendError) {
        console.log("pin: error al enviar imagen →", sendError?.message || sendError)
      }
    }
  }
  for (const item of pinBajados) removeFile(item.file)
} catch (e) {
  await reply(`⚠️ La búsqueda falló.\nMotivo técnico: ${String(e?.message || e).slice(0, 150)}`)
}
  }
}
