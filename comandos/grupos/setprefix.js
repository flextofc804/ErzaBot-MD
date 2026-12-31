import { panel, obtenerMetaGrupo, getGroupSettings, getUserEconomy, getUserProfile, getUserGacha, getWarns, addXP, formatCoins, getRarityColor, reaccionar, startTyping, stopTyping, sleep, tempFile, removeFile, searchHistory, ttSearchCooldown, gachaCharacters, config, downloadMediaMessage, getContentType, fs, path, pino, axios, crypto, enviarPortada, decorarPortada, fmtDuracion, fmtVisitas, isNsfwText, normalizeText, menuCategorias, contarUsuariosBot, formatearUptime, fechaHoraArgentina, imageToSticker, videoToSticker, stickerToImage, primerFrameVideo, loadSharp, loadFfmpeg, stickerListo, spackPorNombre, SPACK_PENDIENTES, mandarPackReal, sendAlbumVideos, enviarMenuVisual, elegirSimbolos, estilizarLetra, jidCore, jidVariantSet, jidANumero, numeroLimpioSub, pinSearchCooldown, iniciarSubBot, detenerSubBot, SUBBOTS, PEDIGO_CODIGO, PREFIJOS_BASE } from "../../lib/legacy-bridge.js"

export default {
  command: ["setprefix"],
  category: "owner",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Migrado de index-legacy.js (setprefix)",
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
    const command = "setprefix"
    const quoted = m.quoted
    const mentioned = m.mentioned
    const prefix = m.prefix || ctx.prefix
    const db = ctx.db
    const saveDB = ctx.guardarDB
    const getGroupMeta = (s, j) => obtenerMetaGrupo(s, j || from)

if (!isOwner) {
  await reply("Solo el owner puede cambiar los prefijos")
  return
}
const esSubBot = /^SUB-BOT/i.test(String(ctx.instancia || ""))
const numero = esSubBot ? String(sock.user?.id || "").split(":")[0].replace(/[^0-9]/g, "") : ""
const BASE = ["#", "$", "%", "&", "/", ".", "!", "?", ";"]
// Nueva semantica: si hay extras, SOLO esos prefijos estan activos (los
// prefijos por defecto se borran). Si no hay extras, vuelven los de BASE.
const prefijosActuales = () => {
  let extras = []
  if (esSubBot) {
    if (!db.subbots) db.subbots = {}
    if (!db.subbots[numero]) db.subbots[numero] = {}
    extras = Array.isArray(db.subbots[numero].prefijosExtra) ? db.subbots[numero].prefijosExtra : []
  } else {
    db.settings = db.settings || {}
    extras = Array.isArray(db.settings.prefijosExtra) ? db.settings.prefijosExtra : []
  }
  if (extras.length) return [...new Set(extras)]
  return [...BASE]
}
if (esSubBot && !numero) {
  await reply("No pude identificar el número de este sub-bot 😕")
  return
}
const sub = String(args[0] || "").toLowerCase()
if (sub === "off" || sub === "reset" || sub === "default") {
  if (esSubBot) db.subbots[numero].prefijosExtra = []
  else db.settings.prefijosExtra = []
  saveDB()
  await reply(`Prefijos restablecidos a los originales\nPrefijos: ${BASE.join(" ")}`)
  return
}
if (sub !== "add" && sub !== "del") {
  await reply(`⋆｡°✩ 𝐉𝐮𝐯𝐢𝐚𝐁𝐨𝐭-𝐌𝐃 ✩°｡⋆
ʚ ¿QUÉ PREFIJO CAMBIAMOS? ɞ
> Prefijos actuales: ${prefijosActuales().join(" ")}
> Uso de comando: ${config.prefix}setprefix add <caracter> | ${config.prefix}setprefix del <caracter> | ${config.prefix}setprefix off
> Ejemplo: ${config.prefix}setprefix add >`)
  return
}
const nuevo = String(args[1] || "")
if (nuevo.length !== 1) {
  await reply("Manda un solo caracter, ej: #setprefix add >")
  return
}
if (esSubBot) {
  if (!db.subbots) db.subbots = {}
  if (!db.subbots[numero]) db.subbots[numero] = {}
  db.settings = db.settings || {}
}
const extras = esSubBot
  ? (Array.isArray(db.subbots[numero].prefijosExtra) ? [...db.subbots[numero].prefijosExtra] : [])
  : (Array.isArray(db.settings.prefijosExtra) ? [...db.settings.prefijosExtra] : [])
if (sub === "add") {
  if (extras.includes(nuevo)) {
    await reply(`Ese prefijo ya esta activo. Actuales: ${prefijosActuales().join(" ")}`)
    return
  }
  extras.push(nuevo)
  if (esSubBot) db.subbots[numero].prefijosExtra = extras
  else db.settings.prefijosExtra = extras
  saveDB()
  await reply(`Prefijo *${nuevo}* agregado\nPrefijos: ${prefijosActuales().join(" ")}`)
} else {
  const actuales = prefijosActuales()
  if (!actuales.includes(nuevo)) {
    await reply(`El prefijo *${nuevo}* no esta activo. Actuales: ${actuales.join(" ")}`)
    return
  }
  if (extras.length === 0) {
    await reply("El prefijo base no se puede quitar")
    return
  }
  const nuevosExtras = extras.filter((c) => c !== nuevo)
  if (esSubBot) db.subbots[numero].prefijosExtra = nuevosExtras
  else db.settings.prefijosExtra = nuevosExtras
  saveDB()
  const mostrados = nuevosExtras.length ? nuevosExtras : BASE
  await reply(`Prefijo *${nuevo}* quitado\nPrefijos: ${[...new Set(mostrados)].join(" ")}`)
}
  }
}
