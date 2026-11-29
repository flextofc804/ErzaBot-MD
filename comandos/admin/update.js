import { panel, obtenerMetaGrupo, getGroupSettings, getUserEconomy, getUserProfile, getUserGacha, getWarns, addXP, formatCoins, getRarityColor, reaccionar, startTyping, stopTyping, sleep, tempFile, removeFile, searchHistory, ttSearchCooldown, gachaCharacters, config, downloadMediaMessage, getContentType, fs, path, pino, axios, crypto, enviarPortada, decorarPortada, fmtDuracion, fmtVisitas, isNsfwText, normalizeText, menuCategorias, contarUsuariosBot, formatearUptime, fechaHoraArgentina, imageToSticker, videoToSticker, stickerToImage, primerFrameVideo, loadSharp, loadFfmpeg, stickerListo, spackPorNombre, SPACK_PENDIENTES, mandarPackReal, sendAlbumVideos, enviarMenuVisual, elegirSimbolos, estilizarLetra, jidCore, jidVariantSet, jidANumero, numeroLimpioSub, pinSearchCooldown, iniciarSubBot, detenerSubBot, SUBBOTS, PEDIGO_CODIGO, PREFIJOS_BASE } from "../../lib/legacy-bridge.js"
import { numerosOwner } from "../../lib/db.js"
import { exec } from "node:child_process"
import { promisify } from "node:util"
import { fileURLToPath } from "node:url"

const execAsync = promisify(exec)

export default {
  command: ["update","pull","git"],
  category: "admin",
  group: false,
  admin: false,
  botAdmin: false,
  owner: true,
  description: "Migrado de index-legacy.js (update, pull, git)",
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
    const command = String(m.texto || "").trim().split(/\s+/)[0].replace(/^[^a-zA-Z0-9]+/, "").toLowerCase() || "update"
    const quoted = m.quoted
    const mentioned = m.mentioned
    const prefix = m.prefix || ctx.prefix
    const db = ctx.db
    const saveDB = ctx.guardarDB
    const getGroupMeta = (s, j) => obtenerMetaGrupo(s, j || from)

if (!isOwner || !numerosOwner().has(String(senderNumber || "").replace(/\D/g, ""))) {
  await reply(panel("SOLO EL DUEÑO", "> Este comando es exclusivo del dueño del bot 🔒"))
  return
}
if (command === "git" && text.trim().toLowerCase() !== "pull") {
  await reply("Usa .git pull (o .update / .pull)")
  return
}
await reply("⏳ Ejecutando git pull...")
const cwdBot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")
try {
  await execAsync("git stash push -q -- database.json || true", { cwd: cwdBot, timeout: 30000 })
  const { stdout, stderr } = await execAsync("git pull", { cwd: cwdBot, timeout: 60000 })
  await execAsync("git stash pop -q || true", { cwd: cwdBot, timeout: 30000 }).catch(() => {})
  const salida = String(stdout || stderr || "").trim()
  await reply(panel("UPDATE", `> git pull OK${salida ? `\n> ${salida.slice(0, 500).replace(/\n/g, "\n> ")}` : "\n> sin cambios"}`))
} catch (e) {
  await execAsync("git stash pop -q || true", { cwd: cwdBot, timeout: 30000 }).catch(() => {})
  await reply(`❌ git pull fallo:\n${String(e?.stderr || e?.stdout || e?.message || e).slice(0, 500)}`)
}
  }
}
