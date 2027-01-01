import fs from "fs"
import path from "path"
import crypto from "crypto"
import axios from "axios"
import pino from "pino"
import { downloadMediaMessage, getContentType } from "@whiskeysockets/baileys"
import { panel, obtenerMetaGrupo, jidBase, variantesJid, listarComandos } from "./handler.js"
import * as subbotManager from "./subbotManager.js"
import { soloDigitos } from "./subbotManager.js"
import {
  imageToSticker,
  videoToSticker,
  stickerToImage,
  primerFrameVideo,
  loadSharp,
  loadFfmpeg,
  tempFile,
  removeFile
} from "./media-tools.js"
import { stickerListo, spackPorNombre, SPACK_PENDIENTES, mandarPackReal } from "./sticker-pack.js"
import { sendAlbumVideos } from "./album-tools.js"
import { enviarMenuVisual as enviarMenuVisualReal } from "./menu-visual.js"
import { obtenerDB, guardarDB, ajustesGrupo, usuariosRegistrados } from "./db.js"
import { OWNER_NUMERO, PREFIJO, CANAL_JID } from "../config.js"
import { menuCategories } from "../menus.js"
import { personajesGacha } from "../plugins/gacha/personajes.js"

const PANEL_TOP = ""
const PANEL_FOOTER = ""
function panelStart(title, body) {
  const etiqueta = String(title || "").trim().toUpperCase() || "USO DEL COMANDO"
  const lineas = String(body || "")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
    .map((l) => l.replace(/^>\s*/, ""))
  const salida = ["⋆｡°✩ 𝐉𝐮𝐯𝐢𝐚𝐁𝐨𝐭-𝐌𝐃 ✩°｡⋆", `┌ ʚ ${etiqueta} ɞ`]
  if (lineas.length === 1) salida.push(`└ > ${lineas[0]}`)
  else if (lineas.length > 1) {
    for (let i = 0; i < lineas.length - 1; i++) salida.push(`│ > ${lineas[i]}`)
    salida.push(`└ > ${lineas[lineas.length - 1]}`)
  }
  return salida.join("\n")
}
const gachaCharacters = Array.isArray(personajesGacha) ? personajesGacha : []
const searchHistory = new Map()
const ttSearchCooldown = new Map()

const config = {
  botName: "⋆ ୲୳ ⋆ ᴇʀᴢᴀʙᴏᴛ-ᴍᴅ/OFC ⋆ ୲୳ ⋆",
  prefix: PREFIJO,
  owner: `+${OWNER_NUMERO}`,
  ownerNumber: `${OWNER_NUMERO}@s.whatsapp.net`,
  canal: CANAL_JID
}

function db() {
  return obtenerDB()
}

function saveDB() {
  return guardarDB()
}

function getGroupSettings(groupId) {
  return ajustesGrupo(groupId)
}

function getUserEconomy(userId) {
  const actual = obtenerDB()
  const clave = String(userId || "")
  if (!actual.economy[clave] || typeof actual.economy[clave] !== "object") {
    actual.economy[clave] = { coins: 0, bank: 0, lastDaily: 0, lastWork: 0, lastCrime: 0, lastSlut: 0, inventory: {} }
  }
  const usuario = actual.economy[clave]
  if (typeof usuario.coins !== "number") usuario.coins = 0
  if (typeof usuario.bank !== "number") usuario.bank = 0
  if (typeof usuario.lastDaily !== "number") usuario.lastDaily = 0
  if (typeof usuario.lastWork !== "number") usuario.lastWork = 0
  if (typeof usuario.lastCrime !== "number") usuario.lastCrime = 0
  if (typeof usuario.lastSlut !== "number") usuario.lastSlut = 0
  if (!usuario.inventory || typeof usuario.inventory !== "object") usuario.inventory = {}
  return usuario
}

function getUserProfile(userId) {
  const actual = obtenerDB()
  const clave = String(userId || "")
  if (!actual.profiles[clave] || typeof actual.profiles[clave] !== "object") {
    actual.profiles[clave] = { xp: 0, level: 1, description: "", birthday: "", genre: "", favourite: "", married: null, marryHistory: [], lastXp: 0 }
  }
  const perfil = actual.profiles[clave]
  // Los perfiles viejos guardan marriedTo/history; los comandos usan
  // married/marryHistory. Se mantienen los dos nombres con el mismo dato.
  if (perfil.married === undefined) perfil.married = perfil.marriedTo || null
  if (!Array.isArray(perfil.marryHistory)) perfil.marryHistory = Array.isArray(perfil.history) ? perfil.history : []
  // El nivel arranca en 1: con nivel 0 el XP necesario (nivel * 100) daba 0/0.
  perfil.level = Math.max(1, Math.floor(Number(perfil.level) || 1))
  perfil.xp = Math.max(0, Number(perfil.xp) || 0)
  if (typeof perfil.lastXp !== "number") perfil.lastXp = 0
  return perfil
}

function getUserGacha(userId) {
  const actual = obtenerDB()
  const clave = String(userId || "")
  if (!actual.gacha[clave] || typeof actual.gacha[clave] !== "object") {
    actual.gacha[clave] = { lastRoll: 0, harem: [], coins: 0, claims: 0, favorites: [] }
  }
  const usuario = actual.gacha[clave]
  if (typeof usuario.lastRoll !== "number") usuario.lastRoll = 0
  if (!Array.isArray(usuario.harem)) usuario.harem = []
  if (typeof usuario.coins !== "number") usuario.coins = 0
  if (typeof usuario.claims !== "number") usuario.claims = usuario.harem.length
  if (!Array.isArray(usuario.favorites)) usuario.favorites = []
  // Los comandos migrados usan "characters"; el harem real vive en "harem".
  // Se expone como alias no enumerable para no duplicarlo en database.json.
  if (!Object.getOwnPropertyDescriptor(usuario, "characters")) {
    Object.defineProperty(usuario, "characters", {
      get: () => usuario.harem,
      set: (valor) => {
        usuario.harem = Array.isArray(valor) ? valor : []
      },
      enumerable: false,
      configurable: true
    })
  }
  return usuario
}

function getWarns(groupId, userId) {
  const actual = obtenerDB()
  if (!actual.warns[groupId] || typeof actual.warns[groupId] !== "object") actual.warns[groupId] = {}
  const guardado = actual.warns[groupId][userId]
  let datos = guardado
  if (Array.isArray(guardado)) datos = { count: guardado.length, reasons: guardado }
  if (!datos || typeof datos !== "object" || Array.isArray(datos)) datos = { count: 0, reasons: [] }
  if (typeof datos.count !== "number") datos.count = Array.isArray(datos.reasons) ? datos.reasons.length : 0
  if (!Array.isArray(datos.reasons)) datos.reasons = []
  actual.warns[groupId][userId] = datos
  return datos
}

function addXP(userId, amount) {
  const perfil = getUserProfile(userId)
  perfil.xp = (Number(perfil.xp) || 0) + Math.max(0, Number(amount) || 0)
  let subio = false
  while (perfil.xp >= perfil.level * 100) {
    perfil.xp -= perfil.level * 100
    perfil.level += 1
    subio = true
  }
  return subio
}

function formatCoins(amount) {
  const numero = Number(amount) || 0
  return numero.toLocaleString("es-AR")
}

function getRarityColor(rarity) {
  const mapa = {
    Legendario: "🟡",
    SSR: "🟡",
    Epico: "🟣",
    SR: "🟣",
    Raro: "🔵",
    R: "🔵",
    Comun: "⚪"
  }
  return mapa[rarity] || "⚪"
}

async function reaccionar(sock, from, msg, pool) {
  try {
    const lista = Array.isArray(pool) ? pool : [pool]
    const elegido = lista[Math.floor(Math.random() * lista.length)]
    if (!elegido) return
    await sock.sendMessage(from, { react: { text: elegido, key: msg.key } })
  } catch {}
}

async function startTyping(sock, from) {
  try {
    await sock.sendPresenceUpdate("composing", from)
  } catch {}
}

async function stopTyping(sock, from) {
  try {
    await sock.sendPresenceUpdate("paused", from)
  } catch {}
}

function sleep(ms) {
  return new Promise((resolver) => setTimeout(resolver, ms))
}

const menuCategorias = menuCategories
const PATRON_NSFW = /\b(nsfw|porno|xxx|hentai|desnud[oa]s?)\b/i

function normalizeText(valor) {
  return String(valor || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
}

function isNsfwText(valor) {
  return PATRON_NSFW.test(normalizeText(valor))
}

function fmtDuracion(segundos) {
  const total = Number(segundos) || 0
  if (!total) return ""
  const horas = Math.floor(total / 3600)
  const minutos = Math.floor((total % 3600) / 60)
  const segundosRestantes = total % 60
  const dos = (n) => String(n).padStart(2, "0")
  return horas > 0 ? `${horas}:${dos(minutos)}:${dos(segundosRestantes)}` : `${minutos}:${dos(segundosRestantes)}`
}

function fmtVisitas(valor) {
  if (typeof valor === "string") {
    const texto = valor.trim()
    if (!texto) return ""
    if (/^[\d.,]+\s*[kKmMbB]$/.test(texto)) return texto.replace(/\s+/g, "").toUpperCase()
  }
  const numero = Number(valor) || 0
  if (numero >= 1000000000) return `${(numero / 1000000000).toFixed(1)}B`
  if (numero >= 1000000) return `${(numero / 1000000).toFixed(1)}M`
  if (numero >= 1000) return `${(numero / 1000).toFixed(1)}K`
  return String(numero)
}

function fmtMinutos(segundos) {
  const total = Math.max(0, Math.floor(Number(segundos) || 0))
  if (!total) return ""
  const horas = Math.floor(total / 3600)
  const minutos = Math.floor((total % 3600) / 60)
  const resto = total % 60
  if (horas > 0) return `${horas} h ${minutos} min ${resto} s`
  return `${minutos} min ${resto} s`
}

function decorarPortada(meta, tipo) {
  const titulo = meta?.titulo || meta?.title || ""
  const canal = meta?.canal || meta?.channel || ""
  const visitas = meta?.visitas ? `${fmtVisitas(meta.visitas)} vistas` : ""
  const duracion = meta?.duracion ? fmtDuracion(meta.duracion) : ""
  const detalles = [canal, visitas, duracion].filter(Boolean).join(" · ")
  const etiqueta = tipo === "audio" ? "🎧 Audio" : "🎬 Video"
  return [etiqueta, titulo, detalles].filter(Boolean).join("\n")
}

const FICHA_LINEAS = [
  { etiqueta: "𝐓𝐢𝐭𝐮𝐥𝐨", claves: ["titulo", "title"], emoji: "💧" },
  { etiqueta: "𝐂𝐚𝐧𝐚𝐥", claves: ["canal", "channel", "creador", "author"], emoji: "🦢" },
  { etiqueta: "𝐃𝐮𝐫𝐚𝐜𝐢𝐨𝐧", claves: ["duracion", "duration"], formatear: (v) => fmtMinutos(v), emoji: "⏳" },
  { etiqueta: "𝐕𝐢𝐬𝐢𝐭𝐚𝐬", claves: ["visitas", "views"], formatear: (v) => fmtVisitas(v), emoji: "🌊" },
  { etiqueta: "𝐋𝐢𝐧𝐤", claves: ["link", "url"], emoji: "🔗" },
  { etiqueta: "𝐋𝐢𝐤𝐞𝐬", claves: ["likes"], formatear: (v) => fmtVisitas(v), emoji: "⭐" },
  { etiqueta: "𝐏𝐮𝐛𝐥𝐢𝐜𝐚𝐝𝐨", claves: ["publicacion", "publishDate"], emoji: "📅" },
  { etiqueta: "𝐂𝐚𝐥𝐢𝐝𝐚𝐝", claves: ["calidad"], emoji: "🎬" },
  { etiqueta: "𝐄𝐧 𝐯𝐢𝐯𝐨", claves: ["enVivo"], emoji: "🔴" },
  { etiqueta: "𝐃𝐞𝐬𝐜𝐫𝐢𝐩𝐜𝐢𝐨𝐧", claves: ["descripcion"], emoji: "📝" }
]

// Ficha con los datos del video para #play, #play2, #mp4 y #tiktok.
// Usa el diseño de descarga de JuviaBot y devuelve "" si no hay nada que mostrar.
const FICHA_BASICA = new Set(["𝐓𝐢𝐭𝐮𝐥𝐨", "𝐂𝐚𝐧𝐚𝐥", "𝐃𝐮𝐫𝐚𝐜𝐢𝐨𝐧", "𝐕𝐢𝐬𝐢𝐭𝐚𝐬", "𝐋𝐢𝐧𝐤"])

function captionFicha(meta, tipo = "video") {
  try {
    const datos = meta && typeof meta === "object" ? meta : {}
    const esTiktok = tipo === "tiktok"
    const encabezado = esTiktok ? "𝐓𝐈𝐊𝐓𝐎𝐊" : tipo === "audio" ? "𝐌𝐏𝟑" : "𝐌𝐏𝟒"
    const enlace = String(datos.link || datos.url || "").trim()
    const idVideo =
      String(datos.videoId || "").trim() ||
      (enlace.match(/(?:v=|youtu\.be\/|shorts\/|embed\/|live\/)([A-Za-z0-9_-]{11})/) || [])[1] ||
      ""
    const lineas = []
    for (const fila of FICHA_LINEAS) {
      if (!esTiktok && !FICHA_BASICA.has(fila.etiqueta)) continue
      let bruto = fila.claves.map((clave) => datos[clave]).find((valor) => valor !== undefined && valor !== null && valor !== "")
      if (fila.etiqueta === "𝐋𝐢𝐧𝐤" && !esTiktok && idVideo) bruto = `https://www.youtube.com/watch?v=${idVideo}`
      if (bruto === undefined || bruto === null || bruto === "") continue
      let valor = fila.formatear ? fila.formatear(bruto) : String(bruto)
      if (valor === undefined || valor === null || valor === 0 || valor === "0") continue
      valor = String(valor).replace(/\s+/g, " ").trim()
      if (!valor || /^(undefined|null|NaN)$/i.test(valor)) continue
      if (fila.etiqueta === "𝐓𝐢𝐭𝐮𝐥𝐨" && /^https?:\/\//i.test(valor)) continue
      const limite = fila.etiqueta === "𝐓𝐢𝐭𝐮𝐥𝐨" ? 110 : 160
      if (valor.length > limite) valor = valor.slice(0, limite - 1) + "…"
      const etiqueta = esTiktok && fila.etiqueta === "𝐂𝐚𝐧𝐚𝐥" ? "𝐂𝐫𝐞𝐚𝐝𝐨𝐫" : fila.etiqueta
      const emoji = fila.emoji || "💧"
      lineas.push(`*꒰ ${emoji} ꒱ ${etiqueta}:* ${valor}`)
    }
    if (!lineas.length) return ""
    return [`🫧 *${encabezado} 𝐃𝐨𝐰𝐧𝐥𝐨𝐚𝐝* 🫧`, "", ...lineas, "", "*— ⋆｡°✩ 𝐉𝐮𝐯𝐢𝐚𝐁𝐨𝐭-𝐌𝐃 💙*"].join("\n")
  } catch {
    return ""
  }
}

// hqdefault/sddefault de YouTube vienen en 4:3 con barras negras. Se busca la
// miniatura 16:9 original (maxresdefault, hq720 y, si no hay, mqdefault).
const miniaturasCache = new Map()

async function miniaturaLimpia(url, videoId) {
  const texto = String(url || "")
  const id =
    String(videoId || "") ||
    (texto.match(/(?:vi\/|vi_webp\/|v=)([A-Za-z0-9_-]{11})/) || [])[1] ||
    ""
  const esYt = /i\.ytimg\.com/i.test(texto) || !texto
  if (!id || !esYt) return texto
  if (miniaturasCache.has(id)) return miniaturasCache.get(id)
  for (const nombre of ["maxresdefault", "hq720", "mqdefault"]) {
    const candidato = `https://i.ytimg.com/vi/${id}/${nombre}.jpg`
    try {
      const r = await fetch(candidato, { method: "HEAD", signal: AbortSignal.timeout(3000) })
      if (r.ok) {
        miniaturasCache.set(id, candidato)
        return candidato
      }
    } catch {}
  }
  const respaldo = texto || `https://i.ytimg.com/vi/${id}/mqdefault.jpg`
  miniaturasCache.set(id, respaldo)
  return respaldo
}

async function enviarPortada(sock, from, msg, meta, tipo, leyenda) {
  try {
    let url = meta?.miniatura || meta?.thumbnail || (meta?.videoId ? `https://i.ytimg.com/vi/${meta.videoId}/maxresdefault.jpg` : "")
    if (!url) return null
    url = await miniaturaLimpia(url, meta?.videoId)
    return await sock.sendMessage(from, { image: { url }, caption: leyenda || decorarPortada(meta, tipo) }, { quoted: msg })
  } catch {
    return null
  }
}

function contarUsuariosBot() {
  const actual = obtenerDB()
  const claves = new Set([...Object.keys(actual.economy || {}), ...Object.keys(actual.profiles || {})])
  for (const numero of usuariosRegistrados()) {
    if (numero) claves.add(String(numero).split("@")[0].split(":")[0])
  }
  claves.delete("")
  return claves.size
}

function formatearUptime() {
  const total = Math.floor(process.uptime())
  const dias = Math.floor(total / 86400)
  const horas = Math.floor((total % 86400) / 3600)
  const minutos = Math.floor((total % 3600) / 60)
  const segundos = total % 60
  if (dias > 0) return `${dias}d:${String(horas).padStart(2, "0")}:${String(minutos).padStart(2, "0")}`
  if (horas > 0) return `${horas}h ${minutos}m ${segundos}s`
  if (minutos > 0) return `${minutos}m ${segundos}s`
  return `${segundos}s`
}

function fechaHoraArgentina() {
  try {
    return new Date().toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires" })
  } catch {
    return new Date().toLocaleString("es-AR")
  }
}

const PREFIJOS_BASE = ["#", "$", "%", "&", "/", ".", "!", "?", "¡"]
const SIMBOLOS = ["⋆", "୨୧", "۶ৎ", "ᥫ᭡", "♱", "𑣲", "✧", "❥", "♡", "༄", "༅", "❦", "⋆࣪", "𖥔", "⌗", "๑", "⁺", "˖"]
const ESTILOS_LETRA = [
  { letras: 0x1d5d4, digitos: 0x1d7ec },
  { letras: 0x1d471, digitos: 0x1d7ce },
  { letras: 0x1d4d0, digitos: 0 },
  { letras: 0x1d538, digitos: 0x1d7d8 }
]
const pinSearchCooldown = new Map()

function elegirSimbolos(cantidad) {
  const bolsa = [...SIMBOLOS]
  const salida = []
  for (let i = 0; i < cantidad && bolsa.length; i += 1) {
    salida.push(bolsa.splice(Math.floor(Math.random() * bolsa.length), 1)[0])
  }
  return salida
}

function estilizarLetra(texto) {
  const estilo = ESTILOS_LETRA[Math.floor(Math.random() * ESTILOS_LETRA.length)]
  return [...String(texto)]
    .map((caracter) => {
      const codigo = caracter.codePointAt(0)
      if (codigo >= 0x41 && codigo <= 0x5a) return String.fromCodePoint(estilo.letras + (codigo - 0x41))
      if (codigo >= 0x61 && codigo <= 0x7a) return String.fromCodePoint(estilo.letras + 26 + (codigo - 0x61))
      if (estilo.digitos && codigo >= 0x30 && codigo <= 0x39) {
        return String.fromCodePoint(estilo.digitos + (codigo - 0x30))
      }
      return caracter
    })
    .join("")
}

const jidCore = (jid) => jidBase(jid)
const jidVariantSet = (jids) => variantesJid(jids)

function numeroLimpioSub(valor) {
  return soloDigitos(valor)
}

function jidANumero(jid) {
  return numeroLimpioSub(String(jid || "").replace(/^@/, "").split("@")[0].split(":")[0])
}

const SUBBOTS = {
  has(numero) {
    return Boolean(subbotManager.obtener(soloDigitos(numero)))
  },
  get(numero) {
    return subbotManager.obtener(soloDigitos(numero))
  },
  get size() {
    return subbotManager.total()
  }
}

const PEDIGO_CODIGO = {
  get(numero) {
    const entrada = subbotManager.obtener(soloDigitos(numero))
    if (!entrada?.codigo) return undefined
    return { codigo: entrada.codigo, vence: entrada.venceCodigo || 0 }
  }
}

async function iniciarSubBot(numero, respuestaJid, respuestaSock, extra = {}) {
  const modoQr = Boolean(extra.modoQr)
  const resultado = await subbotManager.crear(numero, { sock: respuestaSock, jid: respuestaJid, modoQr })
  if (modoQr && resultado.qr) {
    const { default: QRCode } = await import("qrcode")
    const imagen = await QRCode.toBuffer(resultado.qr, { width: 512, margin: 2 })
    await respuestaSock.sendMessage(respuestaJid, {
      image: imagen,
      caption: "📲 Escaneá este QR desde WhatsApp > Dispositivos vinculados > Vincular un dispositivo"
    })
  }
  return resultado
}

async function detenerSubBot(numero, borrarSesion = false) {
  return borrarSesion ? subbotManager.eliminar(numero) : subbotManager.detener(numero)
}

async function enviarMenuVisual(sock, from, msg, categoria = null, usuario = null) {
  return enviarMenuVisualReal(sock, from, msg, categoria, usuario)
}

export {
  fs,
  path,
  crypto,
  axios,
  pino,
  downloadMediaMessage,
  getContentType,
  panel,
  panelStart,
  PANEL_FOOTER,
  obtenerMetaGrupo,
  db,
  saveDB,
  getGroupSettings,
  getUserEconomy,
  getUserProfile,
  getUserGacha,
  getWarns,
  addXP,
  formatCoins,
  getRarityColor,
  reaccionar,
  startTyping,
  stopTyping,
  sleep,
  tempFile,
  removeFile,
  searchHistory,
  ttSearchCooldown,
  gachaCharacters,
  config,
  menuCategorias,
  normalizeText,
  isNsfwText,
  fmtDuracion,
  fmtVisitas,
  fmtMinutos,
  captionFicha,
  decorarPortada,
  enviarPortada,
  contarUsuariosBot,
  formatearUptime,
  fechaHoraArgentina,
  imageToSticker,
  videoToSticker,
  stickerToImage,
  primerFrameVideo,
  loadSharp,
  loadFfmpeg,
  stickerListo,
  spackPorNombre,
  SPACK_PENDIENTES,
  mandarPackReal,
  sendAlbumVideos,
  enviarMenuVisual,
  elegirSimbolos,
  estilizarLetra,
  jidCore,
  jidVariantSet,
  jidANumero,
  numeroLimpioSub,
  pinSearchCooldown,
  iniciarSubBot,
  detenerSubBot,
  SUBBOTS,
  PEDIGO_CODIGO,
  PREFIJOS_BASE
}
