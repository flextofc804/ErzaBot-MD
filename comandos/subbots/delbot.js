import { panel } from "../../lib/handler.js"
import { soloDigitos } from "../../lib/subbotManager.js"

export default {
  command: ["delbot", "delsub", "stopbot"],
  category: "subbots",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  soloPrincipal: true,
  description: "Cierra la sesión de un sub-bot y borra sus datos",
  async execute(sock, m, args, ctx) {
    if (!ctx.subbotManager) {
      await m.reply(panel("SUB-BOT", "> El gestor de sub-bots no está disponible en esta instancia"))
      return
    }

    const propio = m.senderEsLid ? soloDigitos(m.numeroReal || "") : soloDigitos(m.senderNumber || "")
    const numero = soloDigitos(args[0] || "") || propio

    if (!/^\d{8,13}$/.test(numero)) {
      await m.reply(
        panel(
          "USO DEL COMANDO",
          [
            "> Borra la sesión de un sub-bot:",
            "> *" + ctx.prefix + "delbot 5491127289595*",
            "> También podés escribir solo *" + ctx.prefix + "delbot* desde el número del sub-bot"
          ].join("\n")
        )
      )
      return
    }

    if (!m.esOwner && numero !== propio) {
      await m.reply(panel("SIN PERMISO", "> Solo el dueño del bot o el propio sub-bot pueden borrar esa sesión 🔒"))
      return
    }

    const activo = ctx.subbotManager.obtener(numero)
    if (!activo && !ctx.subbotManager.existeSesion(numero)) {
      await m.reply(panel("SIN SESIÓN", `> El número +${numero} no tiene ninguna sesión guardada`))
      return
    }

    try {
      const resultado = await ctx.subbotManager.eliminar(numero)
      await m.reply(
        panel(
          "SUB-BOT ELIMINADO",
          [
            `> 📴 +${numero} fue desconectado`,
            resultado.borrado ? "> 🧹 Su carpeta de sesión se borró del servidor" : "> ⚠️ No se pudo borrar la carpeta de sesión",
            "> ✅ El bot principal y los demás sub-bots siguen funcionando",
            `> 🔗 Para volver a vincularlo: ${ctx.prefix}code ${numero}`
          ].join("\n")
        )
      )
    } catch (error) {
      await m.reply(panel("ERROR", `> No se pudo eliminar +${numero}\n> ${String(error?.message || error).slice(0, 300)}`))
    }
  }
}
