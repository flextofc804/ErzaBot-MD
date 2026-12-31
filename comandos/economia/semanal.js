import { asegurarEconomia, enCooldown, marcarCooldown, enteroEntre, darRecompensa, responderGanancia, panelCooldown, numeroDe } from "../../lib/economia.js"

export default {
  command: ["semanal", "weekly"],
  category: "economia",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Recompensa grande cada 7 días",
  async execute(sock, m, args, ctx) {
    const reply = (texto, extra) => m.reply(texto, extra)
    const sender = m.sender
    const numero = m.senderNumber || numeroDe(sender)
    const saveDB = ctx.guardarDB
    const econ = asegurarEconomia(sender)
    const ahora = Date.now()
    const cd = enCooldown(econ, "semanal", ahora)
    if (cd.bloqueado) {
      await reply(panelCooldown("SEMANAL", numero, cd.restante), { mentions: [sender] })
      return
    }
    const coins = enteroEntre(5000, 8000)
    const xp = enteroEntre(500, 800)
    marcarCooldown(econ, "semanal", ahora)
    const r = darRecompensa(sender, coins, xp)
    saveDB()
    await responderGanancia(reply, sender, numero, "SEMANAL", ["🗓️ Recompensa semanal reclamada"], r)
  }
}
