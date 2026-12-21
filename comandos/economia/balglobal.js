import { panel, obtenerMetaGrupo, getGroupSettings, getUserEconomy, getUserProfile, getUserGacha, getWarns, addXP, formatCoins, getRarityColor, reaccionar, startTyping, stopTyping, sleep, tempFile, removeFile, searchHistory, ttSearchCooldown, gachaCharacters, config, downloadMediaMessage, getContentType, fs, path, pino, axios, crypto, enviarPortada, decorarPortada, fmtDuracion, fmtVisitas, isNsfwText, normalizeText, menuCategorias, contarUsuariosBot, formatearUptime, fechaHoraArgentina, imageToSticker, videoToSticker, stickerToImage, primerFrameVideo, loadSharp, loadFfmpeg, stickerListo, spackPorNombre, SPACK_PENDIENTES, mandarPackReal, sendAlbumVideos, enviarMenuVisual, elegirSimbolos, estilizarLetra, jidCore, jidVariantSet, jidANumero, numeroLimpioSub, pinSearchCooldown, iniciarSubBot, detenerSubBot, SUBBOTS, PEDIGO_CODIGO, PREFIJOS_BASE } from "../../lib/legacy-bridge.js"

export default {
  command: ["balglobal", "balancetopglobal", "globalbal", "baltopglobal"],
  category: "economia",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Top global de coins con paginas",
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
    const text = args.join(" ").trim()
    const command = "balglobal"
    const quoted = m.quoted
    const mentioned = m.mentioned
    const prefix = m.prefix || ctx.prefix
    const db = ctx.db
    const saveDB = ctx.guardarDB
    const getGroupMeta = (s, j) => obtenerMetaGrupo(s, j || from)

    const pageSize = 10
    let page = 1
    if (/^\d+$/.test(text)) page = Number(text)

    if (m.quoted) {
      const qtext = String(m.quoted?.conversation || m.quoted?.extendedTextMessage?.text || "")
      if (/balglobal|balance global|top global/i.test(qtext) && /^\d+$/.test(text)) {
        page = Number(text)
      }
    }

    const agregado = new Map()
    for (const [id, data] of Object.entries(db.economy || {})) {
      const base = jidCore(id) || id
      const total = (data?.coins || 0) + (data?.bank || 0)
      const prev = agregado.get(base) || 0
      agregado.set(base, prev + total)
    }

    const sorted = [...agregado.entries()]
      .map(([id, total]) => ({ id, total }))
      .sort((a, b) => b.total - a.total)

    const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize))
    if (page < 1) page = 1
    if (page > totalPages) page = totalPages
    const start = (page - 1) * pageSize
    const slice = sorted.slice(start, start + pageSize)

    const mentions = slice.map((e) => e.id)
    let body = ""
    slice.forEach((entry, i) => {
      const pos = start + i + 1
      const medal = pos === 1 ? "🥇" : pos === 2 ? "🥈" : pos === 3 ? "🥉" : `${pos}.`
      body += "> " + medal + " @" + entry.id.split("@")[0] + ": " + formatCoins(entry.total) + " coins\n"
    })
    if (!body) body = "> Todavia no hay datos\n"
    body += "\n> Pagina " + page + "/" + totalPages + " (" + sorted.length + " usuarios)\n"
    body += "> Responde a este mensaje con un numero para ir a otra pagina"

    await reply(panel("BALANCE GLOBAL TOP", body), { mentions })
  }
}
