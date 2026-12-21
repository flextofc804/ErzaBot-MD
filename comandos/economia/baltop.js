import { panel, obtenerMetaGrupo, getGroupSettings, getUserEconomy, getUserProfile, getUserGacha, getWarns, addXP, formatCoins, getRarityColor, reaccionar, startTyping, stopTyping, sleep, tempFile, removeFile, searchHistory, ttSearchCooldown, gachaCharacters, config, downloadMediaMessage, getContentType, fs, path, pino, axios, crypto, enviarPortada, decorarPortada, fmtDuracion, fmtVisitas, isNsfwText, normalizeText, menuCategorias, contarUsuariosBot, formatearUptime, fechaHoraArgentina, imageToSticker, videoToSticker, stickerToImage, primerFrameVideo, loadSharp, loadFfmpeg, stickerListo, spackPorNombre, SPACK_PENDIENTES, mandarPackReal, sendAlbumVideos, enviarMenuVisual, elegirSimbolos, estilizarLetra, jidCore, jidVariantSet, jidANumero, numeroLimpioSub, pinSearchCooldown, iniciarSubBot, detenerSubBot, SUBBOTS, PEDIGO_CODIGO, PREFIJOS_BASE } from "../../lib/legacy-bridge.js"

function digitosJid(jid) {
  return String(jid ?? "").split("@")[0].split(":")[0].replace(/[^0-9]/g, "")
}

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

    if (!db.settings) db.settings = {}
    if (!db.settings.mapLid) db.settings.mapLid = {}

    const meta = await obtenerMetaGrupo(sock, from).catch(() => null)
    const participantesDigitos = new Set()

    for (const p of meta?.participants || []) {
      for (const campo of [p?.id, p?.lid, p?.phoneNumber, p?.jid, p?.userJid]) {
        const d = digitosJid(campo)
        if (d) participantesDigitos.add(d)
      }
      const id = String(p?.id || "")
      if (id.endsWith("@lid")) {
        const lidNum = digitosJid(id)
        if (lidNum && !db.settings.mapLid[lidNum]) {
          try {
            const res = await sock.onWhatsApp(id)
            const hallado = Array.isArray(res) ? res.find((r) => r?.exists && String(r.jid).endsWith("@s.whatsapp.net")) : null
            if (hallado) {
              const pn = digitosJid(hallado.jid)
              if (pn) {
                db.settings.mapLid[lidNum] = pn
                participantesDigitos.add(pn)
              }
            }
          } catch {}
        }
      }
      const mapped = db.settings.mapLid[digitosJid(id)]
      if (mapped) participantesDigitos.add(mapped)
    }

    try { saveDB() } catch {}

    const enGrupoMeta = (id) => {
      const lid = digitosJid(id)
      if (lid && participantesDigitos.has(lid)) return true
      const mapped = db.settings.mapLid[lid]
      if (mapped && participantesDigitos.has(mapped)) return true
      const num = jidANumero(id)
      if (num && participantesDigitos.has(num)) return true
      return false
    }

    const miembrosGrupo = Array.isArray(db?.settings?.miembrosGrupo?.[from]) ? db.settings.miembrosGrupo[from] : []
    const miembrosBase = new Set(miembrosGrupo.map((id) => jidCore(id)).filter(Boolean))

    const enGrupoFinal = (id) => {
      const base = jidCore(id)
      if (base && miembrosBase.has(base)) return true
      if (enGrupoMeta(id)) return true
      return false
    }

    const pageSize = 10
    let page = 1
    if (/^\d+$/.test(text)) page = Number(text)
    if (m.quoted) {
      const qtext = String(m.quoted?.conversation || m.quoted?.extendedTextMessage?.text || "")
      if (/baltop/i.test(qtext) && /^\d+$/.test(text)) page = Number(text)
    }

    const agregado = new Map()
    for (const [id, data] of Object.entries(db.economy || {})) {
      if (!enGrupoFinal(id)) continue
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
    if (!body) body = "> Todavia no hay datos en este grupo. Usa .daily para empezar\n"
    body += "\n> Pagina " + page + "/" + totalPages + " (" + sorted.length + " usuarios)\n"
    body += "> Responde a este mensaje con un numero para ir a otra pagina"

    await reply(panel("TOP COINS DEL GRUPO", body), { mentions })
  }
}
