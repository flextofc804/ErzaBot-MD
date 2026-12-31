import { panel } from "../../lib/legacy-bridge.js"

export default {
  command: ["economyinfo", "einfo", "infoeconomia"],
  category: "economia",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Cómo funcionan las coins, el banco y el XP",
  async execute(sock, m, args, ctx) {
    const reply = (texto, extra) => m.reply(texto, extra)
    await reply(panel("INFO ECONOMÍA", [
      "> 💰 Ganancias: .minar (10 min), .trabajar (30 min), .pescar y .cazar (15 min)",
      "> 📅 .diario cada 24 h con racha y bonus · .semanal cada 7 días",
      "> 🏦 .balance, .depositar, .retirar y .transferir",
      "> 🕵️ .robar (1 h) y .apostar (máx 5000 coins)",
      "> 🛒 .tienda, .comprar, .inventario y .vender",
      "> ✨ Todo lo que da coins también da XP",
      "> 🏅 Nivel 1 pide 100 XP; cada nivel pide 100 XP más",
      "> 💬 También ganás XP por hablar en el grupo (con límite)"
    ].join("\n")))
  }
}
