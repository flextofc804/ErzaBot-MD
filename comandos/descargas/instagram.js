import { panel, obtenerMetaGrupo, getGroupSettings, getUserEconomy, getUserProfile, getUserGacha, getWarns, addXP, formatCoins, getRarityColor, reaccionar, startTyping, stopTyping, sleep, tempFile, removeFile, searchHistory, ttSearchCooldown, gachaCharacters, config, downloadMediaMessage, getContentType, fs, path, pino, axios, crypto, enviarPortada, decorarPortada, fmtDuracion, fmtVisitas, isNsfwText, normalizeText, menuCategorias, contarUsuariosBot, formatearUptime, fechaHoraArgentina, imageToSticker, videoToSticker, stickerToImage, primerFrameVideo, loadSharp, loadFfmpeg, stickerListo, spackPorNombre, SPACK_PENDIENTES, mandarPackReal, sendAlbumVideos, enviarMenuVisual, elegirSimbolos, estilizarLetra, jidCore, jidVariantSet, jidANumero, numeroLimpioSub, pinSearchCooldown, iniciarSubBot, detenerSubBot, SUBBOTS, PEDIGO_CODIGO, PREFIJOS_BASE } from "../../lib/legacy-bridge.js"

const ES_URL_IMAGEN_IG = /\.(jpe?g|png|webp|gif|heic)(\?|#|$)/i
const ZETA_CORE_DEFAULT_IG = "https://zeta-core-api.vercel.app"

function zetaCfgIg() {
  try {
    const file = path.join(process.cwd(), "zeta-core.txt")
    if (fs.existsSync(file)) {
      const lines = fs.readFileSync(file, "utf8").split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
      const base = lines[0] && /^https?:\/\//.test(lines[0]) ? lines[0].replace(/\/+$/, "") : ZETA_CORE_DEFAULT_IG
      const segunda = lines[1] || ""
      const tercera = lines[2] || ""
      const pareceBypass = /^[a-zA-Z0-9]{25,}$/.test(segunda)
      return { base, bypass: pareceBypass ? segunda : null, dlKey: tercera || (!pareceBypass && segunda ? segunda : null) }
    }
  } catch {}
  return { base: ZETA_CORE_DEFAULT_IG, bypass: null, dlKey: null }
}

function extFromTypeIg(ct, kind) {
  const t = String(ct || "").toLowerCase()
  if (/jpeg|jpg/.test(t)) return ".jpg"
  if (/png/.test(t)) return ".png"
  if (/webp/.test(t)) return ".webp"
  if (/gif/.test(t)) return ".gif"
  if (/mp4/.test(t)) return ".mp4"
  if (/webm/.test(t)) return ".webm"
  if (/mpeg|mp3/.test(t)) return ".mp3"
  return kind === "imagen" ? ".jpg" : ".mp4"
}

function candidatosMediaIg(data) {
  const vistos = new Set()
  const salida = []
  const empujar = (u) => {
    const cand = String(u || "")
    if (/^https?:\/\//.test(cand) && !vistos.has(cand)) { vistos.add(cand); salida.push(cand) }
  }
  empujar(data?.descarga_directa); empujar(data?.link); empujar(data?.url); empujar(data?.imagen); empujar(data?.image)
  for (const lista of [data?.links, data?.media, data?.images, data?.imagenes, data?.files]) {
    if (Array.isArray(lista)) for (const item of lista) empujar(typeof item === "string" ? item : item?.url || item?.imagen || item?.image)
  }
  if (!salida.length && (data?.result || data?.data)) return candidatosMediaIg(data?.result || data?.data)
  return salida
}

async function igDescargarArchivo(directUrl, prefix, kind) {
  if (!directUrl || typeof directUrl !== "string") throw new Error("la API no devolvió enlace de descarga")
  const cfg = zetaCfgIg()
  const headers = { "User-Agent": "zenith-bot/1.0", "bypass-tunnel-reminder": "true" }
  if (cfg.bypass) headers["x-vercel-protection-bypass"] = cfg.bypass
  const r = await axios.get(directUrl, { responseType: "arraybuffer", timeout: 90000, headers })
  if (r.status !== 200) throw new Error(`HTTP ${r.status}`)
  const ct = r.headers?.["content-type"] || ""
  if (/json/i.test(ct)) throw new Error("la respuesta no es media")
  const disp = r.headers?.["content-disposition"] || ""
  const nameMatch = disp.match(/filename="?([^";]+)"?/i)
  let ext = ""
  if (nameMatch && /\.[a-z0-9]{2,4}$/i.test(nameMatch[1])) ext = path.extname(nameMatch[1]).toLowerCase()
  else ext = extFromTypeIg(ct, kind)
  const output = path.join(process.cwd(), `${prefix}.part`)
  const finalPath = output.replace(/\.part$/, ext || (kind === "imagen" ? ".jpg" : ".mp4"))
  const buf = Buffer.from(r.data)
  if (buf.length < 10240) throw new Error("archivo vacío")
  if (buf[0] === 0x3c || buf[0] === 0x7b) throw new Error("la respuesta no es media válida")
  fs.writeFileSync(finalPath, buf)
  if (!fs.existsSync(finalPath) || fs.statSync(finalPath).size < 10240) {
    try { fs.unlinkSync(finalPath) } catch {}
    throw new Error("archivo vacío de ZETA-CORE")
  }
  return finalPath
}

async function igDescargarUno(url, prefix) {
  let candidatos = []
  try {
    const cfg = zetaCfgIg()
    const headers = { "User-Agent": "zenith-bot/1.0", Accept: "application/json" }
    if (cfg.bypass) headers["x-vercel-protection-bypass"] = cfg.bypass
    const res = await axios.get(`${cfg.base}/instagram`, { params: { query: url }, headers, timeout: 60000 })
    const data = res.data
    if (data && data.ok === true) candidatos = candidatosMediaIg(data)
  } catch (e) {
    console.log("ig /instagram falló:", e?.message || e)
  }
  if (candidatos.length >= 2) {
    const delAlbum = []
    for (const directo of candidatos) {
      if (delAlbum.length >= 10) break
      const tipoCand = ES_URL_IMAGEN_IG.test(directo) ? "imagen" : "video"
      try {
        const file = await igDescargarArchivo(directo, `${prefix}_alb${delAlbum.length}`, tipoCand)
        delAlbum.push({ file, tipo: tipoCand })
      } catch {
        try {
          const file = await igDescargarArchivo(directo, `${prefix}_alb${delAlbum.length}`, tipoCand === "video" ? "imagen" : "video")
          delAlbum.push({ file, tipo: tipoCand === "video" ? "imagen" : "video" })
        } catch {}
      }
    }
    if (delAlbum.length >= 2) return { tipo: "album", items: delAlbum }
    for (const b of delAlbum) removeFile(b.file)
  }
  if (!candidatos.length) throw new Error("el post no tiene media descargable")
  const bajados = []
  for (const directo of candidatos) {
    if (bajados.length >= 5) break
    const tipoCand = ES_URL_IMAGEN_IG.test(directo) ? "imagen" : "video"
    try {
      const file = await igDescargarArchivo(directo, `${prefix}_${bajados.length}`, tipoCand)
      bajados.push({ file, tipo: tipoCand })
    } catch {
      try {
        const file = await igDescargarArchivo(directo, `${prefix}_${bajados.length}`, tipoCand === "video" ? "imagen" : "video")
        bajados.push({ file, tipo: tipoCand === "video" ? "imagen" : "video" })
      } catch {}
    }
  }
  if (!bajados.length) throw new Error("el post no tiene media descargable")
  const video = bajados.find((b) => b.tipo === "video")
  if (video) {
    for (const b of bajados) if (b !== video) removeFile(b.file)
    return { file: video.file, tipo: "video" }
  }
  return { tipo: "imagen", files: bajados.filter((b) => b.tipo === "imagen").map((b) => b.file) }
}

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
    const itemsIg = []
    for (const urlIg of urlsIg.slice(0, 10)) {
      let itemIg = null
      try {
        const zIg = await igDescargarUno(urlIg, `zenith_ig_${Date.now()}`)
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
  let igResultado = null
  try {
    igResultado = await igDescargarUno(text, `zenith_instagram_${Date.now()}`)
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
  // Fallback: API propia (custom) como video
  const { customApiDownloadUrl } = await import("../../youtube.js")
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
