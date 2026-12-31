import { panel, obtenerMetaGrupo, getGroupSettings, getUserEconomy, getUserProfile, getUserGacha, getWarns, addXP, formatCoins, getRarityColor, reaccionar, startTyping, stopTyping, sleep, tempFile, removeFile, searchHistory, ttSearchCooldown, gachaCharacters, config, downloadMediaMessage, getContentType, fs, path, pino, axios, crypto, enviarPortada, decorarPortada, fmtDuracion, fmtVisitas, isNsfwText, normalizeText, menuCategorias, contarUsuariosBot, formatearUptime, fechaHoraArgentina, imageToSticker, videoToSticker, stickerToImage, primerFrameVideo, loadSharp, loadFfmpeg, stickerListo, spackPorNombre, SPACK_PENDIENTES, mandarPackReal, sendAlbumVideos, enviarMenuVisual, elegirSimbolos, estilizarLetra, jidCore, jidVariantSet, jidANumero, numeroLimpioSub, pinSearchCooldown, iniciarSubBot, detenerSubBot, SUBBOTS, PEDIGO_CODIGO, PREFIJOS_BASE } from "../../lib/legacy-bridge.js"
import { numerosOwner } from "../../lib/db.js"
import { exec } from "node:child_process"
import { promisify } from "node:util"
import { fileURLToPath } from "node:url"

const execAsync = promisify(exec)

export default {
  command: ["update", "actualizar", "pull", "git"],
  category: "admin",
  group: false,
  admin: false,
  botAdmin: false,
  owner: true,
  description: "Actualiza el bot descargando los últimos cambios desde GitHub",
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
      await reply("🔒 Este comando es exclusivo del dueño del bot.")
      return
    }
    if (command === "git" && text.trim().toLowerCase() !== "pull") {
      await reply("Usa .git pull (o .update / .pull / .actualizar)")
      return
    }

    await reply("🔄 Conectando con GitHub y descargando actualizaciones...")

    try {
      const token = process.env.ACCESS_TOKEN || ""
      const repoUrl = token
        ? `https://flextofc804:${token}@github.com/flextofc804/JuviaBot-MD.git`
        : "https://github.com/flextofc804/JuviaBot-MD.git"

      const comandoGit = [
        `if [ ! -d .git ]; then git init && git remote add origin "${repoUrl}"; else git remote set-url origin "${repoUrl}"; fi`,
        `git fetch origin main`,
        `git reset --hard origin/main`,
        `git log -1 --pretty=format:"%h - %s (%cr)"`
      ].join(" && ")

      const cwdBot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")
      const { stdout } = await execAsync(comandoGit, { cwd: cwdBot, timeout: 120000 })
      const version = stdout.trim().split(/\s+/)[0] || "actualizada"
      await reply(`✅ *Actualización descargada con éxito*\n\n📌 *Versión:* ${version}\n\n⚡ Reiniciando bot para aplicar cambios...`)

      setTimeout(() => {
        process.exit(0)
      }, 1500)
    } catch (err) {
      const detalle = String(err?.stderr || err?.message || err)
        .replace(/ghp_[a-zA-Z0-9]+/g, "***TOKEN***")
        .replace(/github_pat_[a-zA-Z0-9_]+/g, "***TOKEN***")
      await reply(`❌ *Error al actualizar desde GitHub*\n\n${detalle.slice(0, 300)}`)
    }
  }
}
