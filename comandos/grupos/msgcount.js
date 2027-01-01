import { panel } from "../../lib/handler.js"
import { obtenerDB } from "../../lib/db.js"

function diasAtras(n) {
  const d = new Date()
  d.setDate(d.getDate() - n)
  return d.toISOString().slice(0, 10)
}

function uidDeJid(jid) {
  return String(jid || "").split("@")[0].split(":")[0].replace(/[^0-9]/g, "")
}

export default {
  command: ["msgcount", "count", "messages", "mensajes"],
  category: "grupos",
  group: true,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Cuenta los mensajes y comandos de una persona",
  async execute(sock, m, args, ctx) {
    const from = m.chat
    if (!m.isGroup) {
      await m.reply("Este comando solo funciona en grupos")
      return
    }

    let target = null
    if (Array.isArray(m.mentioned) && m.mentioned.length) target = m.mentioned[0]
    else if (m.quoted?.sender) target = m.quoted.sender
    else if (args[0]) {
      const num = uidDeJid(args[0])
      if (num) target = num + "@s.whatsapp.net"
    }
    if (!target) target = m.sender

    const uid = uidDeJid(target)
    const db = obtenerDB()
    const counts = db.msgCounts?.[from] || {}
    const fechasValidas = new Set()
    for (let i = 0; i < 7; i++) fechasValidas.add(diasAtras(i))

    let msgs = 0
    let cmds = 0
    let dias = 0
    for (const [fecha, porUsuario] of Object.entries(counts)) {
      if (!fechasValidas.has(fecha)) continue
      const v = porUsuario?.[uid]
      if (!v) continue
      msgs += Number(v.m || 0)
      cmds += Number(v.c || 0)
      dias += 1
    }

    if (msgs === 0 && cmds === 0) {
      await m.reply(panel("CONTADOR DE MENSAJES", [`> @${uid} no tiene mensajes registrados en los últimos 7 días.`].join("\n")))
      return
    }

    await m.reply(panel("CONTADOR DE MENSAJES", [
      `> 👤 ${uid}`,
      `> 💬 ${msgs.toLocaleString()} mensajes`,
      `> ⚡ ${cmds} comandos`,
      `> 📅 Activo en ${dias} de los últimos 7 días`
    ].join("\n")))
  }
}
