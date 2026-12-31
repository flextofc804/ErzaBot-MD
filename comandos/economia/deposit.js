import { panel, formatCoins } from "../../lib/legacy-bridge.js"
import { asegurarEconomia, numeroDe } from "../../lib/economia.js"

export default {
  command: ["depositar", "deposit", "dep", "d"],
  category: "economia",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Pasar coins de la cartera al banco (<cantidad|all>)",
  async execute(sock, m, args, ctx) {
    const reply = (texto, extra) => m.reply(texto, extra)
    const sender = m.sender
    const numero = m.senderNumber || numeroDe(sender)
    const saveDB = ctx.guardarDB
    const econ = asegurarEconomia(sender)
    const entrada = String(args[0] ?? "").toLowerCase()
    const cartera = Math.max(0, Number(econ.coins) || 0)
    let cantidad = 0
    if (entrada === "all" || entrada === "todo") cantidad = cartera
    else if (/^\d+$/.test(entrada)) cantidad = Number(entrada)
    if (!Number.isFinite(cantidad) || cantidad < 1) {
      await reply(panel("¿CUÁNTO DEPOSITAMOS?", "> Uso: .depositar <cantidad|all>"), { mentions: [sender] })
      return
    }
    if (cartera < cantidad) {
      await reply(panel("SALDO INSUFICIENTE", `> No tienes suficientes coins en mano\n> 💳 Cartera: ${formatCoins(cartera)} coins`), { mentions: [sender] })
      return
    }
    econ.coins = cartera - cantidad
    econ.bank = Math.max(0, Number(econ.bank) || 0) + cantidad
    saveDB()
    await reply(panel("DEPÓSITO", [
      `> 👤 Usuario: @${numero}`,
      `> 🏦 Depositaste: ${formatCoins(cantidad)} coins`,
      `> 💳 Cartera: ${formatCoins(econ.coins)} coins`,
      `> 🏦 Banco: ${formatCoins(econ.bank)} coins`
    ].join("\n")), { mentions: [sender] })
  }
}
