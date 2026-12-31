import { panel, formatCoins, getUserEconomy } from "../../lib/legacy-bridge.js"
import { numeroDe } from "../../lib/economia.js"

export default {
  command: ["balance", "bal", "coins"],
  category: "economia",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Ver coins en mano y en el banco",
  async execute(sock, m, args, ctx) {
    const reply = (texto, extra) => m.reply(texto, extra)
    const sender = m.sender
    const mentioned = m.mentioned || []
    const objetivo = mentioned.length > 0 ? mentioned[0] : sender
    const econ = getUserEconomy(objetivo)
    const propio = objetivo === sender
    const numero = numeroDe(objetivo)
    const cuerpo = [
      `> 👤 Usuario: @${numero}`,
      `> 💰 En mano: ${formatCoins(econ.coins)} coins`,
      `> 🏦 En banco: ${formatCoins(econ.bank)} coins`,
      `> 📊 Total: ${formatCoins((Number(econ.coins) || 0) + (Number(econ.bank) || 0))} coins`
    ].join("\n")
    await reply(panel(propio ? "MI BALANCE" : "BALANCE", cuerpo), { mentions: [objetivo] })
  }
}
