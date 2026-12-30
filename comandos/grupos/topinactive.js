import { panel, obtenerMetaGrupo } from "../../lib/handler.js"
import { obtenerDB } from "../../lib/db.js"

function diasAtras(n) {
  const d = new Date()
  d.setDate(d.getDate() - n)
  return d.toISOString().slice(0, 10)
}

function uidDeJid(jid) {
  return String(jid || "").split("@")[0].split(":")[0].replace(/[^0-9]/g, "")
}

function numeroDeParticipante(p) {
  if (p?.phoneNumber) return uidDeJid(p.phoneNumber)
  return uidDeJid(p?.id || p?.lid)
}

export default {
  command: ["topinactive", "topinactivos", "topinactiveusers"],
  category: "grupos",
  group: true,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Miembros menos activos del grupo en los últimos 7 días",
  async execute(sock, m, args, ctx) {
    const from = m.chat
    if (!m.isGroup) {
      await m.reply("Este comando solo funciona en grupos")
      return
    }
    const meta = await obtenerMetaGrupo(sock, from).catch(() => null)
    const participantes = Array.isArray(meta?.participants) ? meta.participants : []
    if (!participantes.length) {
      await m.reply(panel("TOP INACTIVOS", ["> No pude obtener los miembros del grupo."].join("\n")))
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

    const lista = participantes
      .map((p) => {
        const uid = numeroDeParticipante(p)
        const v = agg[uid] || { m: 0, c: 0 }
        return { uid, m: v.m, c: v.c }
      })
      .filter((x) => x.uid)
      .sort((a, b) => a.m - b.m)
      .slice(0, 10)

    if (!lista.length) {
      await m.reply(panel("TOP INACTIVOS", ["> No hay miembros para mostrar."].join("\n")))
      return
    }

    const lineas = ["ʚ 😴 TOP INACTIVOS · ÚLTIMOS 7 DÍAS ɞ", "──────────────────────────", ""]
    lista.forEach((u) => {
      lineas.push(`${u.uid}`)
      lineas.push(`   💬 ${u.m} mensajes · ⚡ ${u.c} comandos`)
      lineas.push("")
    })
    lineas.push("──────────────────────────")
    lineas.push(`👥 ${participantes.length} miembros en el grupo`)

    await m.reply(lineas.join("\n"))
  }
}
