import { asegurarEconomia, enCooldown, marcarCooldown, enteroEntre, darRecompensa, responderGanancia, panelCooldown, numeroDe } from "../../lib/economia.js"

const PRESAS = ["conejo", "jabalí", "ciervo", "faisán", "zorro", "perdiz"]
const RARAS = ["lobo plateado", "oso pardo", "águila real", "ciervo blanco legendario"]

export default {
  command: ["cazar", "hunt"],
  category: "economia",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Cazar coins y XP; a veces sale una presa rara (cooldown 15 min)",
  async execute(sock, m, args, ctx) {
    const reply = (texto, extra) => m.reply(texto, extra)
    const sender = m.sender
    const numero = m.senderNumber || numeroDe(sender)
    const saveDB = ctx.guardarDB
    const econ = asegurarEconomia(sender)
    const ahora = Date.now()
    const cd = enCooldown(econ, "cazar", ahora)
    if (cd.bloqueado) {
      await reply(panelCooldown("CAZAR", numero, cd.restante), { mentions: [sender] })
      return
    }
    const rara = Math.random() < 0.12
    const presa = rara
      ? RARAS[enteroEntre(0, RARAS.length - 1)]
      : PRESAS[enteroEntre(0, PRESAS.length - 1)]
    const coins = rara ? enteroEntre(800, 1400) : enteroEntre(150, 350)
    const xp = enteroEntre(15, 35) + (rara ? 45 : 0)
    marcarCooldown(econ, "cazar", ahora)
    const r = darRecompensa(sender, coins, xp)
    saveDB()
    await responderGanancia(
      reply,
      sender,
      numero,
      rara ? "CAZA RARA" : "CAZAR",
      [`🏹 Cazaste un ${presa}${rara ? " ✨ (rara)" : ""}`],
      r
    )
  }
}
