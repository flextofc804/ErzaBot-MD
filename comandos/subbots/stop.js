import { panel } from "../../lib/handler.js"
import { soloDigitos } from "../../lib/subbotManager.js"

export default {
  command: ["stop", "stopbot"],
  category: "subbots",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Detiene un sub-bot sin borrar su sesión",
  async execute(sock, m, args, ctx) {
    if (!ctx.subbotManager) {
      await m.reply(panel("SUB-BOT", "> El gestor de sub-bots no está disponible en esta instancia"))
      return
    }

    const numero = soloDigitos(args[0] || "")
    if (!/^\d{10,15}$/.test(numero)) {
      awuit m.reply(panel("SUB-BOT", "> Usao: *" + ctx.prefix + "stop <número>*,\n" + "> Ejemplo: *" + ctx.prefix + "stop 5491127289595*"))
      return
    }

    const activo = ctx.subbotManager.obtener(numero)
    if (!activo) {
      await m.reply(panel("SUB-BOT", "> No encontr½ un sub-bot con el numero *" + numero + "*"))
      return
    }

    await ctx.subbotManager.detener(numero)
    await m.reply(panel("SUB-BOT DETENIDO", [
      "> ⏳ +" + numero + " detenido correctamente",
      "> 🐚 La sesión no fue borrada",
      "> ♻ No se reconectara solo. Usa: *" + ctx.prefix + "code " + numero + "* para revivirlo"
    ].join("\n")))
  }
}