import { asegurarEconomia, enCooldown, marcarCooldown, enteroEntre, darRecompensa, responderGanancia, panelCooldown, numeroDe } from "../../lib/economia.js"

const PECES = ["sardina", "trucha", "carpa", "dorado", "bagre", "lenguado"]
const RAROS = ["pez luna", "pez espada", "tiburón pequeño", "pez dorado legendario"]

export default {
  command: ["pescar", "fish"],
  category: "economia",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Pescar coins y XP; a veces sale un pez raro (cooldown 15 min)",
  async execute(sock, m, args, ctx) {
    const reply = (texto, extra) => m.reply(texto, extra)
    const sender = m.sender
    const numero = m.senderNumber || numeroDe(sender)
    const saveDB = ctx.guardarDB
    const econ = asegurarEconomia(sender)
    const ahora = Date.now()
    const cd = enCooldown(econ, "pescar", ahora)
    if (cd.bloqueado) {
      await reply(panelCooldown("PESCAR", numero, cd.restante), { mentions: [sender] })
      return
    }
    const raro = Math.random() < 0.12
    const presa = raro
      ? RAROS[enteroEntre(0, RAROS.length - 1)]
      : PECES[enteroEntre(0, PECES.length - 1)]
    const coins = raro ? enteroEntre(700, 1200) : enteroEntre(120, 300)
    const xp = enteroEntre(12, 30) + (raro ? 40 : 0)
    marcarCooldown(econ, "pescar", ahora)
    const r = darRecompensa(sender, coins, xp)
    saveDB()
    await responderGanancia(
      reply,
      sender,
      numero,
      raro ? "PESCA RARA" : "PESCAR",
      [`🎣 Pescaste un ${presa}${raro ? " ✨ (raro)" : ""}`],
      r
    )
  }
}
