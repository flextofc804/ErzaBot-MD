import { panel, obtenerMetaGrupo, getGroupSettings, getUserEconomy, getUserProfile, getUserGacha, getWarns, addXP, formatCoins, getRarityColor, reaccionar, startTyping, stopTyping, sleep, tempFile, removeFile, searchHistory, ttSearchCooldown, gachaCharacters, config, downloadMediaMessage, getContentType, fs, path, pino, axios, crypto, enviarPortada, decorarPortada, fmtDuracion, fmtVisitas, isNsfwText, normalizeText, menuCategorias, contarUsuariosBot, formatearUptime, fechaHoraArgentina, imageToSticker, videoToSticker, stickerToImage, primerFrameVideo, loadSharp, loadFfmpeg, stickerListo, spackPorNombre, SPACK_PENDIENTES, mandarPackReal, sendAlbumVideos, enviarMenuVisual, elegirSimbolos, estilizarLetra, jidCore, jidVariantSet, jidANumero, numeroLimpioSub, pinSearchCooldown, iniciarSubBot, detenerSubBot, SUBBOTS, PEDIGO_CODIGO, PREFIJOS_BASE } from "../../lib/legacy-bridge.js"

export default {
  command: ["baltop", "balancetop", "topbal"],
  category: "economia",
  group: true,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Top de coins del grupo",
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
    const command = "baltop"
    const quoted = m.quoted
    const mentioned = m.mentioned
    const prefix = m.prefix || ctx.prefix
    const db = ctx.db
    const saveDB = ctx.guardarDB
    const getGroupMeta = (s, j) => obtenerMetaGrupo(s, j || from)

    if (!isGroup) {
      await reply(panel("SOLO GRUPOS", "> Este comando funciona únicamente dentro de un grupo 👥"))
      return
    }

    const meta = await obtenerMetaGrupo(sock, from).catch(() => null)
    const participantes = new Set()
    const lidToPn = db?.settings?.mapLid || {}
    for (const p of meta?.participants || []) {
      const tel = jidANumero(p?.phoneNumber || p?.id || "")
      if (tel) participantes.add(tel)
      const lid = String(p?.id || "").split("@")[0].split(":")[0]
      if (lid) participantes.add(lid)
      if (p?.phoneNumber) {
        const pn = jidANumero(p.phoneNumber)
        if (pn && lid) lidToPn[lid] = pn
      }
    }

    const enGrupo = (id) => {
      const lid = String(id || "").split("@")[0].split(":")[0]
      if (participantes.has(lid)) return true
      const num = jidANumero(id)
      if (num && participantes.has(num)) return true
      const mapped = lidToPn[lid]
      if (mapped && participantes.has(mapped)) return true
      return false
    }

    const pageSize = 10
    let page = 1
    if (/^\d+$/.test(text)) page = Number(text)
    if (m.quoted) {
      const qtext = String(m.quoted?.conversation || m.quoted?.extendedTextMessage?.text || "")
      if (/baltop/i.test(qtext) && /^\d+$/.test(text)) page = Number(text)
    }

    const sorted = Object.entries(db.economy || {})
      .filter(([id]) => enGrupo(id))
      .map(([id, data]) => ({ id, total: (data?.coins || 0) + (data?.bank || 0) }))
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
      body += `> ${medal} @${entry.id.split("@")[0]}: ${formatCoins(entry.total)} coins\\n`
    })
    if (!body) body = "> Todavía no hay datos en este grupo\\n"
    body += `\\n> Página ${page}/${totalPages} (${sorted.length} usuarios)\\n`
    body += "> Respondé a este mensaje con un número para ir a otra página"

    await reply(panel(`TOP COINS DEL GRUPO`, body), { mentions })
  }
}
