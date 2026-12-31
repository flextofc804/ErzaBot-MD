import { panel } from "../../lib/legacy-bridge.js"
import { asegurarEconomia, enCooldown, marcarCooldown, enteroEntre, darRecompensa, responderGanancia, panelCooldown, numeroDe } from "../../lib/economia.js"

const MINERALES = ["hierro", "carbón", "cuarzo", "plata", "oro", "zafiro"]

export default {
  command: ["minar", "mine"],
  category: "economia",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Minar minerales para ganar coins y XP (cooldown 10 min)",
  async execute(sock, m, args, ctx) {
    const reply = (texto, extra) => m.reply(texto, extra)
    const sender = m.sender
    const numero = m.senderNumber || numeroDe(sender)
    const saveDB = ctx.guardarDB
    const econ = asegurarEconomia(sender)
    const ahora = Date.now()
    const cd = enCooldown(econ, "minar", ahora)
    if (cd.bloqueado) {
      await reply(panelCooldown("MINAR", numero, cd.restante), { mentions: [sender] })
      return
    }
    const mineral = MINERALES[enteroEntre(0, MINERALES.length - 1)]
    const coins = enteroEntre(80, 220)
    const xp = enteroEntre(8, 22)
    marcarCooldown(econ, "minar", ahora)
    const r = darRecompensa(sender, coins, xp)
    saveDB()
    await responderGanancia(reply, sender, numero, "MINAR", [`⛏️ Encontraste ${mineral}`], r)
  }
}
