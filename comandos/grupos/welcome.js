import { panel, obtenerMetaGrupo, getGroupSettings, getUserEconomy, getUserProfile, getUserGacha, getWarns, addXP, formatCoins, getRarityColor, reaccionar, startTyping, stopTyping, sleep, tempFile, removeFile, searchHistory, ttSearchCooldown, gachaCharacters, config, downloadMediaMessage, getContentType, fs, path, pino, axios, crypto, enviarPortada, decorarPortada, fmtDuracion, fmtVisitas, isNsfwText, normalizeText, menuCategorias, contarUsuariosBot, formatearUptime, fechaHoraArgentina, imageToSticker, videoToSticker, stickerToImage, primerFrameVideo, loadSharp, loadFfmpeg, stickerListo, spackPorNombre, SPACK_PENDIENTES, mandarPackReal, sendAlbumVideos, enviarMenuVisual, elegirSimbolos, estilizarLetra, jidCore, jidVariantSet, jidANumero, numeroLimpioSub, pinSearchCooldown, iniciarSubBot, detenerSubBot, SUBBOTS, PEDIGO_CODIGO, PREFIJOS_BASE } from "../../lib/legacy-bridge.js"
import { enviarBienvenida } from "../../lib/bienvenida.js"

export default {
  command: ["welcome","bienvenida"],
  category: "grupos",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Migrado de index-legacy.js (welcome, bienvenida)",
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
    const command = "welcome"
    const quoted = m.quoted
    const mentioned = m.mentioned
    const prefix = m.prefix || ctx.prefix
    const db = ctx.db
    const saveDB = ctx.guardarDB
    const getGroupMeta = (s, j) => obtenerMetaGrupo(s, j || from)

if (!isGroup) {
  await reply("Este comando solo funciona en grupos")
  return
}
if (!(await isAdmin())) { await reply("Solo admins pueden usar este comando"); return }

const welcomeSettings = getGroupSettings(from)
const accion = String(args[0] || "").toLowerCase()
const objetivo = mentioned[0] || quoted?.contextInfo?.participant || quoted?.participant || quoted?.key?.participant || null

if (["on", "activar", "activada", "enable"].includes(accion)) {
  welcomeSettings.welcome = true
  saveDB()
  await reply("Bienvenida: Activada ✅\nCuando entre alguien mando la foto de Juvia, la bienvenida y el menú.")
  return
}
if (["off", "desactivar", "desactivada", "disable"].includes(accion)) {
  welcomeSettings.welcome = false
  saveDB()
  await reply("Bienvenida: Desactivada ❌")
  return
}

if (accion === "probar" || accion === "test" || objetivo) {
  const destino = objetivo || sender
  let meta = null
  try { meta = await sock.groupMetadata(from) } catch {}
  const nombreDestino = destino === sender ? (m.pushName || "") : ""
  await enviarBienvenida(sock, from, destino, { ...welcomeSettings, meta, nombre: nombreDestino })
  return
}

if (accion) {
  await reply(panel("¿ENVIAMOS LA BIENVENIDA?", `> Uso de comando: ${prefix}welcome on/off\n> Ejemplo: ${prefix}welcome on`))
  return
}

welcomeSettings.welcome = true
saveDB()
let metaDemo = null
try { metaDemo = await sock.groupMetadata(from) } catch {}
await enviarBienvenida(sock, from, sender, { ...welcomeSettings, meta: metaDemo, nombre: m.pushName || "" })
  }
}
