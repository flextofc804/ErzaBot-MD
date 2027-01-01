import { panel, obtenerMetaGrupo, getGroupSettings, getUserEconomy, getUserProfile, getUserGacha, getWarns, addXP, formatCoins, getRarityColor, reaccionar, startTyping, stopTyping, sleep, tempFile, removeFile, searchHistory, ttSearchCooldown, gachaCharacters, config, downloadMediaMessage, getContentType, fs, path, pino, axios, crypto, enviarPortada, decorarPortada, fmtDuracion, fmtVisitas, isNsfwText, normalizeText, menuCategorias, contarUsuariosBot, formatearUptime, fechaHoraArgentina, imageToSticker, videoToSticker, stickerToImage, primerFrameVideo, loadSharp, loadFfmpeg, stickerListo, spackPorNombre, SPACK_PENDIENTES, mandarPackReal, sendAlbumVideos, enviarMenuVisual, elegirSimbolos, estilizarLetra, jidCore, jidVariantSet, jidANumero, numeroLimpioSub, pinSearchCooldown, iniciarSubBot, detenerSubBot, SUBBOTS, PEDIGO_CODIGO, PREFIJOS_BASE } from "../../lib/legacy-bridge.js"

export default {
  command: ["rollwaifu","rw","wr","roll"],
  category: "gacha",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Migrado de index-legacy.js (rollwaifu, rw, wr, roll)",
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
    const command = "rollwaifu"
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
          const gachaSettings = getGroupSettings(from)
          if (!gachaSettings.gacha) {
            await reply("El gacha está desactivado en este grupo")
            return
          }
          const gachaUser = getUserGacha(sender)
          const rollNow = Date.now()
          const rollCooldown = 60 * 60 * 1000
          if (rollNow - gachaUser.lastRoll < rollCooldown) {
            const remaining = rollCooldown - (rollNow - gachaUser.lastRoll)
            const minutes = Math.floor(remaining / 60000)
            await reply(`${panel(`GACHA`, `> Debes esperar\n> Vuelve en: ${minutes} minutos`)}`)
            return
          }
          const rand = Math.random()
          let rarity
          if (rand < 0.05) rarity = "Legendario"
          else if (rand < 0.15) rarity = "Epico"
          else if (rand < 0.40) rarity = "Raro"
          else rarity = "Comun"
          let rarityAlias = rarity
          if (rarity === "Legendario") rarityAlias = "SSR"
          else if (rarity === "Epico") rarityAlias = "SR"
          else if (rarity === "Raro" || rarity === "Comun") rarityAlias = "R"
          const chars = gachaCharacters.filter(c => c.rarity === rarity || c.rarity === rarityAlias)
          if (chars.length === 0) {
            await reply(`${panel(`GACHA`, `> No hay personajes de rareza ${rarity}\n> Probá de nuevo`)}`)
            return
          }
          const character = chars[Math.floor(Math.random() * chars.length)]
          const claimId = Date.now().toString()
          if (!db.settings.pendingClaims) db.settings.pendingClaims = {}
          db.settings.pendingClaims[from] = { character, claimId, timestamp: rollNow, for: sender, by: sender }
          gachaUser.lastRoll = rollNow
          saveDB()
          const rollCaption = `✧﹒˚﹒﹒˚﹒✧
🎴 ¡Salio un personaje para reclamar!
> 👤 Nombre: ${character.nombre || character.name}
> ⭐ Rareza: ${character.rareza || character.rarity}
> ⚡ Poder: ${character.poder || "???"}
> 💥 Daño: ${character.dano ?? character.value ?? "?"}
> 🪙 Costo: ${character.costo ?? character.value ?? "?"} monedas
> 🎲 Probabilidad: ${character.probabilidad || "??"}
✍️ Para reclamarlo escribí *.c*
✧﹒˚﹒﹒˚﹒✧`
          await sock.sendMessage(from, { image: { url: character.foto }, caption: rollCaption }, { quoted: msg })
  }
}
