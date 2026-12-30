import { panel } from "../../lib/handler.js"

// Solo dueño: reinicia UN sub-bot por número, sin tocar al principal ni a los demás.
export default {
  command: ["reiniciarbot", "reiniciarsubbot", "restartbot"],
  category: "subbots",
  group: false,
  admin: false,
  botAdmin: false,
  owner: true,
  soloPrincipal: true,
  description: "Reinicia un solo sub-bot por número, sin reiniciar todo",
  async execute(sock, m, args, ctx) {
    const mgr = ctx.subbotManager
    if (!mgr?.reiniciar) {
      await m.reply(panel("REINICIAR SUB-BOT", "> El gestor de sub-bots no está disponible en esta instancia"))
      return
    }
    const numero = String(args[0] || "").replace(/[^0-9]/g, "")
    if (!/^\d{10,15}$/.test(numero)) {
      await m.reply(
        panel(
          "REINICIAR SUB-BOT",
          ["> Decime el número del sub-bot (con código de país y sin +):", `> ${ctx.prefix}reiniciarbot 5491127289595`].join("\n")
        )
      )
      return
    }
    try {
      await mgr.reiniciar(numero)
      await m.reply(
        panel(
          "SUB-BOT REINICIADO",
          [
            `> 🔄 +${numero}: reinicio pedido`,
            "> Se reconecta con su misma sesión guardada",
            "> El bot principal y los demás sub-bots no se tocaron",
            `> Mirá cómo quedó con: ${ctx.prefix}estadobots`
          ].join("\n")
        )
      )
    } catch (error) {
      await m.reply(panel("NO SE PUDO REINICIAR", `> ${String(error?.message || error).slice(0, 300)}`))
    }
  }
}
