import { panel } from "../../lib/handler.js"
import { obtenerDB } from "../../lib/db.js"

function fechaHoy() {
  return new Date().toISOString().slice(0, 10)
}

function diasAtras(n) {
  const d = new Date()
  d.setDate(d.getDate() - n)
  return d.toISOString().slice(0, 10)
}

export default {
  command: ["topcount", "topmessages", "topmsgcount", "topmensajes"],
  category: "grupos",
  group: true,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Top de mensajes del grupo en los últimos 7 días",
  async execute(sock, m, args, ctx) {
    const from = m.chat
    if (!m.isGroup) {
      await m.reply("Este comando solo funciona en grupos")
      return
    }
    const db = obtenerDB()
    const counts = db.msgCounts?.[from] || {}
    const fechasValidas = new Set()
    for (let i = 0; i < 7; i++) fechasValidas.add(diasAtras(i))

    const agg = {}
    for (const [fecha, porUsuario] of Object.entries(counts)) {
      if (!fechasValidas.has(fecha)) continue
      for (const [uid, v] of Object.entries(porUsuario || {})) {
        if (!agg[uid]) agg[uid] = { m: 0, c: 0 }
        agg[uid].m += Number(v?.m || 0)
        agg[uid].c += Number(v?.c || 0)
      }
    }

    const lista = Object.entries(agg)
      .map(([uid, v]) => ({ uid, m: v.m, c: v.c }))
      .sort((a, b) => b.m - a.m)
      .slice(0, 10)

    if (!lista.length) {
      await m.reply(panel("TOP DEL CHAT", ["> Todavía no hay mensajes registrados en los últimos 7 días.", "> Hablá un rato en el grupo y volvé a probar."].join("\n")))
      return
    }

    const top = lista[0].m || 1
    const totalMsgs = Object.values(agg).reduce((a, v) => a + v.m, 0)
    const totalPersonas = Object.keys(agg).length

    const lineas = ["ʚ 🏆 TOP DEL CHAT · ÚLTIMOS 7 DÍAS ɞ", "──────────────────────────", ""]
    lista.forEach((u, i) => {
      const medalla = i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : "  "
      const llenos = Math.round((u.m / top) * 12)
      const barra = "▰".repeat(llenos) + "▱".repeat(12 - llenos)
      const pct = Math.round((u.m / top) * 100)
      lineas.push(`${medalla} ${u.uid}`)
      lineas.push(`   💬 ${u.m.toLocaleString()} mensajes · ⚡ ${u.c} comandos`)
      lineas.push(`   ${barra} ${pct}%`)
      lineas.push("")
    })
    lineas.push("──────────────────────────")
    lineas.push(`👥 ${totalPersonas} personas activas · 💬 ${totalMsgs.toLocaleString()} mensajes`)

    await m.reply(lineas.join("\n"))
  }
}
