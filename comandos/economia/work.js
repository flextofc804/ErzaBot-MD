import { asegurarEconomia, enCooldown, marcarCooldown, enteroEntre, darRecompensa, responderGanancia, panelCooldown, numeroDe } from "../../lib/economia.js"

const TRABAJOS = ["Programador", "Diseñador", "Camarero", "Conductor", "Abogado", "Médico", "Ingeniero", "Arquitecto", "Profesor", "Policía"]

export default {
  command: ["trabajar", "work", "w"],
  category: "economia",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Trabajar para ganar más coins y XP (cooldown 30 min)",
  async execute(sock, m, args, ctx) {
    const reply = (texto, extra) => m.reply(texto, extra)
    const sender = m.sender
    const numero = m.senderNumber || numeroDe(sender)
    const saveDB = ctx.guardarDB
    const econ = asegurarEconomia(sender)
    const ahora = Date.now()
    const cd = enCooldown(econ, "trabajar", ahora)
    if (cd.bloqueado) {
      await reply(panelCooldown("TRABAJAR", numero, cd.restante), { mentions: [sender] })
      return
    }
    const trabajo = TRABAJOS[enteroEntre(0, TRABAJOS.length - 1)]
    const coins = enteroEntre(350, 700)
    const xp = enteroEntre(35, 70)
    marcarCooldown(econ, "trabajar", ahora)
    const r = darRecompensa(sender, coins, xp)
    saveDB()
    await responderGanancia(reply, sender, numero, "TRABAJAR", [`💼 Trabajaste como ${trabajo}`], r)
  }
}
