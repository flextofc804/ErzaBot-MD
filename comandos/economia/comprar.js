import { panel, formatCoins } from "../../lib/legacy-bridge.js"
import { asegurarEconomia, buscarItem, numeroDe } from "../../lib/economia.js"

export default {
  command: ["comprar", "buy"],
  category: "economia",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Comprar un ítem de la tienda con coins",
  async execute(sock, m, args, ctx) {
    const reply = (texto, extra) => m.reply(texto, extra)
    const sender = m.sender
    const numero = m.senderNumber || numeroDe(sender)
    const saveDB = ctx.guardarDB
    const econ = asegurarEconomia(sender)
    const item = buscarItem(args.join(" "))
    if (!item) {
      await reply(panel("ÍTEM NO ENCONTRADO", "> Uso: .comprar <ítem>\n> Mirá la lista con .tienda"), { mentions: [sender] })
      return
    }
    if ((Number(econ.coins) || 0) < item.precio) {
      await reply(panel("SALDO INSUFICIENTE", [
        `> 👤 Usuario: @${numero}`,
        `> 🛒 ${item.nombre}: ${formatCoins(item.precio)} coins`,
        `> 💳 Cartera: ${formatCoins(econ.coins)} coins`
      ].join("\n")), { mentions: [sender] })
      return
    }
    econ.coins = Math.max(0, econ.coins - item.precio)
    econ.inventory[item.id] = (Number(econ.inventory[item.id]) || 0) + 1
    saveDB()
    await reply(panel("COMPRA REALIZADA", [
      `> 👤 Usuario: @${numero}`,
      `> 🛒 Compraste: ${item.nombre}`,
      `> 💰 Pagaste: ${formatCoins(item.precio)} coins`,
      `> 💳 Cartera: ${formatCoins(econ.coins)} coins`,
      `> 🎒 Tenés: ${econ.inventory[item.id]}`
    ].join("\n")), { mentions: [sender] })
  }
}
