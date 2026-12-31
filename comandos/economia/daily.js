import { asegurarEconomia, enCooldown, marcarCooldown, enteroEntre, darRecompensa, responderGanancia, panelCooldown, numeroDe, diaArgentina, formatCoins } from "../../lib/economia.js"

function diasEntre(fechaA, fechaB) {
  const a = Date.parse(`${fechaA}T00:00:00Z`)
  const b = Date.parse(`${fechaB}T00:00:00Z`)
  if (!Number.isFinite(a) || !Number.isFinite(b)) return -1
  return Math.round((b - a) / 86400000)
}

export default {
  command: ["daily", "diario"],
  category: "economia",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Recompensa diaria con racha y bonus (cada 24 h)",
  async execute(sock, m, args, ctx) {
    const reply = (texto, extra) => m.reply(texto, extra)
    const sender = m.sender
    const numero = m.senderNumber || numeroDe(sender)
    const saveDB = ctx.guardarDB
    const econ = asegurarEconomia(sender)
    const ahora = Date.now()
    const cd = enCooldown(econ, "daily", ahora)
    if (cd.bloqueado) {
      await reply(panelCooldown("DIARIO", numero, cd.restante), { mentions: [sender] })
      return
    }
    const hoy = diaArgentina(ahora)
    const anterior = String(econ.dailyLastDay || "")
    const diferencia = anterior ? diasEntre(anterior, hoy) : -1
    const racha = diferencia === 1 ? Math.min(7, Math.max(1, Number(econ.dailyStreak) || 1) + 1) : 1
    const bonus = racha > 1 ? Math.min(racha, 7) * 150 : 0
    const base = enteroEntre(1000, 2000)
    const coins = base + bonus
    const xp = enteroEntre(100, 200) + bonus
    econ.dailyStreak = racha
    econ.dailyLastDay = hoy
    marcarCooldown(econ, "daily", ahora)
    const r = darRecompensa(sender, coins, xp)
    saveDB()
    const lineas = [
      `📅 Recompensa diaria: +${formatCoins(base)} coins`,
      `🔥 Racha: ${racha} día${racha === 1 ? "" : "s"}`,
      `✨ Bonus de racha: +${formatCoins(bonus)} coins`
    ]
    await responderGanancia(reply, sender, numero, "DIARIO", lineas, r)
  }
}
