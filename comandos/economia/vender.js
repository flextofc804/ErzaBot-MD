import { panel, formatCoins } from "../../lib/legacy-bridge.js"
import { asegurarEconomia, buscarItem, precioVenta, numeroDe } from "../../lib/economia.js"

export default {
  command: ["vender", "sellitem"],
  category: "economia",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Vender un ítem del inventario por menos de lo que costó",
  async execute(sock, m, args, ctx) {
    const reply = (texto, extra) => m.reply(texto, extra)
    const sender = m.sender
    const numero = m.senderNumber || numeroDe(sender)
    const saveDB = ctx.guardarDB
    const econ = asegurarEconomia(sender)
    const item = buscarItem(args.join(" "))
    if (!item) {
      await reply(panel("ÍTEM NO ENCONTRADO", "> Uso: .vender <ítem>\n> Mirá tu inventario con .inventario"), { mentions: [sender] })
      return
    }
    const cantidad = Math.max(0, Number(econ.inventory[item.id]) || 0)
    if (cantidad < 1) {
      await reply(panel("NO LO TENÉS", `> No tenés ${item.nombre} en el inventario`), { mentions: [sender] })
      return
    }
    const precio = precioVenta(item)
    econ.inventory[item.id] = cantidad - 1
    if (econ.inventory[item.id] <= 0) delete econ.inventory[item.id]
    econ.coins = Math.max(0, Number(econ.coins) || 0) + precio
    saveDB()
    await reply(panel("VENTA REALIZADA", [
      `> 👤 Usuario: @${numero}`,
      `> 🎒 Vendiste: ${item.nombre}`,
      `> 💰 Recibiste: ${formatCoins(precio)} coins`,
      `> 💳 Cartera: ${formatCoins(econ.coins)} coins`
    ].join("\n")), { mentions: [sender] })
  }
}
