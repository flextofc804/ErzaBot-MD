import { panel, formatCoins } from "../../lib/legacy-bridge.js"
import { asegurarEconomia, TIENDA, precioVenta, numeroDe } from "../../lib/economia.js"

export default {
  command: ["inventario", "inventory", "inv"],
  category: "economia",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Ver los ítems que tenés",
  async execute(sock, m, args, ctx) {
    const reply = (texto, extra) => m.reply(texto, extra)
    const sender = m.sender
    const numero = m.senderNumber || numeroDe(sender)
    const econ = asegurarEconomia(sender)
    const lineas = [`> 👤 Usuario: @${numero}`]
    let total = 0
    for (const [id, cantidad] of Object.entries(econ.inventory || {})) {
      const n = Math.max(0, Number(cantidad) || 0)
      if (!n) continue
      const item = TIENDA[id] || { nombre: id, precio: 0 }
      total += n
      lineas.push(`> 🎒 ${item.nombre} ×${n} · venta: ${formatCoins(precioVenta(item))} coins c/u`)
    }
    if (!total) lineas.push("> 🎒 No tenés ítems todavía")
    lineas.push(`> 📦 Total de ítems: ${total}`)
    await reply(panel("INVENTARIO", lineas.join("\n")), { mentions: [sender] })
  }
}
