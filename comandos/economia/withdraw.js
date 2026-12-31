import { panel, formatCoins } from "../../lib/legacy-bridge.js"
import { asegurarEconomia, numeroDe } from "../../lib/economia.js"

export default {
  command: ["retirar", "withdraw", "with"],
  category: "economia",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Sacar coins del banco a la cartera (<cantidad|all>)",
  async execute(sock, m, args, ctx) {
    const reply = (texto, extra) => m.reply(texto, extra)
    const sender = m.sender
    const numero = m.senderNumber || numeroDe(sender)
    const saveDB = ctx.guardarDB
    const econ = asegurarEconomia(sender)
    const entrada = String(args[0] ?? "").toLowerCase()
    const banco = Math.max(0, Number(econ.bank) || 0)
    let cantidad = 0
    if (entrada === "all" || entrada === "todo") cantidad = banco
    else if (/^\d+$/.test(entrada)) cantidad = Number(entrada)
    if (!Number.isFinite(cantidad) || cantidad < 1) {
      await reply(panel("¿CUÁNTO RETIRAMOS?", "> Uso: .retirar <cantidad|all>"), { mentions: [sender] })
      return
    }
    if (banco < cantidad) {
      await reply(panel("SALDO INSUFICIENTE", `> No tienes suficientes coins en el banco\n> 🏦 Banco: ${formatCoins(banco)} coins`), { mentions: [sender] })
      return
    }
    econ.bank = banco - cantidad
    econ.coins = Math.max(0, Number(econ.coins) || 0) + cantidad
    saveDB()
    await reply(panel("RETIRO", [
      `> 👤 Usuario: @${numero}`,
      `> 💳 Retiraste: ${formatCoins(cantidad)} coins`,
      `> 💳 Cartera: ${formatCoins(econ.coins)} coins`,
      `> 🏦 Banco: ${formatCoins(econ.bank)} coins`
    ].join("\n")), { mentions: [sender] })
  }
}
