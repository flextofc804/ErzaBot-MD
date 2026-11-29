import fs from "fs"
import os from "os"
import path from "path"
import crypto from "crypto"
import axios from "axios"
import pino from "pino"
import { downloadMediaMessage, getContentType } from "@whiskeysockets/baileys"
import { panel, obtenerMetaGrupo } from "./handler.js"
import { obtenerDB, guardarDB, ajustesGrupo } from "./db.js"
import { OWNER_NUMERO, PREFIJO, CANAL_JID } from "../config.js"
import { menuCategories } from "../menus.js"
import { personajesGacha } from "../plugins/gacha/personajes.js"

const gachaCharacters = Array.isArray(personajesGacha) ? personajesGacha : []
const searchHistory = new Map()
const ttSearchCooldown = new Map()

const config = {
  botName: "⋆ ୲୳ ⋆ EʀᴢᴀBᴏᴛ-MD/OFC ⋆ ୲୳ ⋆",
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
    actual.profiles[clave] = { xp: 0, level: 0, description: "", birthday: "", genre: "", favourite: "", marriedTo: "", marryDate: 0, history: [] }
  }
  return actual.profiles[clave]
}

function getUserGacha(userId) {
  const actual = obtenerDB()
  const clave = String(userId || "")
  if (!actual.gacha[clave] || typeof actual.gacha[clave] !== "object") {
    actual.gacha[clave] = { lastRoll: 0, harem: [], coins: 0 }
  }
  const usuario = actual.gacha[clave]
  if (typeof usuario.lastRoll !== "number") usuario.lastRoll = 0
  if (!Array.isArray(usuario.harem)) usuario.harem = []
  if (typeof usuario.coins !== "number") usuario.coins = 0
  return usuario
}

function getWarns(groupId, userId) {
  const actual = obtenerDB()
  if (!actual.warns[groupId] || typeof actual.warns[groupId] !== "object") actual.warns[groupId] = {}
  if (!Array.isArray(actual.warns[groupId][userId])) actual.warns[groupId][userId] = []
  return actual.warns[groupId][userId]
}

function addXP(userId, amount) {
  const perfil = getUserProfile(userId)
  perfil.xp = (Number(perfil.xp) || 0) + Number(amount || 0)
  const nuevoNivel = Math.floor(perfil.xp / 100)
  const subio = nuevoNivel > (Number(perfil.level) || 0)
  perfil.level = nuevoNivel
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

function tempFile(ext = "bin") {
  return path.join(os.tmpdir(), `zenith_${crypto.randomBytes(6).toString("hex")}.${ext}`)
}

function removeFile(archivo) {
  try {
    if (archivo && fs.existsSync(archivo)) fs.unlinkSync(archivo)
  } catch {}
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
  const numero = Number(valor) || 0
  if (numero >= 1000000) return `${(numero / 1000000).toFixed(1)}M`
  if (numero >= 1000) return `${(numero / 1000).toFixed(1)}K`
  return String(numero)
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

async function enviarPortada(sock, from, msg, meta, tipo) {
  try {
    const url = meta?.miniatura || meta?.thumbnail || (meta?.videoId ? `https://i.ytimg.com/vi/${meta.videoId}/hqdefault.jpg` : "")
    if (!url) return null
    return await sock.sendMessage(from, { image: { url }, caption: decorarPortada(meta, tipo) }, { quoted: msg })
  } catch {
    return null
  }
}

function contarUsuariosBot() {
  const actual = obtenerDB()
  const claves = new Set([...Object.keys(actual.economy || {}), ...Object.keys(actual.profiles || {})])
  return claves.size
}

function formatearUptime() {
  const total = Math.floor(process.uptime())
  const dias = Math.floor(total / 86400)
  const horas = Math.floor((total % 86400) / 3600)
  const minutos = Math.floor((total % 3600) / 60)
  if (dias > 0) return `${dias}d ${horas}h ${minutos}m`
  if (horas > 0) return `${horas}h ${minutos}m`
  return `${minutos}m`
}

function fechaHoraArgentina() {
  try {
    return new Date().toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires" })
  } catch {
    return new Date().toLocaleString("es-AR")
  }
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
  decorarPortada,
  enviarPortada,
  contarUsuariosBot,
  formatearUptime,
  fechaHoraArgentina
}
