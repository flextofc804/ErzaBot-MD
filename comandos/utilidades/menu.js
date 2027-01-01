import { enviarMenuVisual } from "../../lib/legacy-bridge.js"
import { registrarUsuarioMenu } from "../../lib/db.js"

export default {
  command: ["menu", "menú", "help", "ayuda", "comandos"],
  category: "utilidades",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Muestra el menú con video, imagen y botón de categorías",
  async execute(sock, m, args, ctx) {
    // Cuenta a quien usa .menu (bot oficial o sub-bot) como usuario del bot.
    try {
      registrarUsuarioMenu(m.senderNumber || m.sender)
    } catch {}
    await enviarMenuVisual(sock, m.chat, m.mensaje || { key: m.key, message: {} }, String(args.join(" ") || ""), {
      jid: m.sender,
      nombre: m.pushName,
      numero: m.senderNumber
    })
  }
}
