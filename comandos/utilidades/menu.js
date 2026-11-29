import { enviarMenuVisual } from "../../lib/legacy-bridge.js"

export default {
  command: ["menu", "menú", "help", "ayuda", "comandos"],
  category: "utilidades",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Muestra el menú con video, imagen y botón de categorías",
  async execute(sock, m, args, ctx) {
    await enviarMenuVisual(sock, m.chat, m.mensaje || { key: m.key, message: {} }, String(args.join(" ") || ""))
  }
}
