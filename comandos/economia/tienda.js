import { panel, formatCoins } from "../../lib/legacy-bridge.js"
import { TIENDA, precioVenta } from "../../lib/economia.js"

export default {
  command: ["tienda", "shop", "store"],
  category: "economia",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Lista de ítems comprables con su precio",
  async execute(sock, m, args, ctx) {
    const reply = (texto, extra) => m.reply(texto, extra)
    const lineas = Object.entries(TIENDA).map(
      ([id, item]) => `> 🛒 ${id} · ${item.nombre}\n>    💰 ${formatCoins(item.precio)} coins · ${item.desc}`
    )
    lineas.push("> ")
    lineas.push("> Comprá con .comprar <ítem>")
    lineas.push("> Vendé con .vender <ítem> (60% del precio)")
    await reply(panel("TIENDA JUVIA", lineas.join("\n")), { mentions: [m.sender] })
  }
}
