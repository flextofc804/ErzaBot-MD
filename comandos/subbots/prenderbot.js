import { panel } from "../../lib/handler.js"
import { soloDigitos } from "../../lib/subbotManager.js"
import { pausarInstancia } from "../../lib/panelState.js"

// Enciende una instancia pausada reutilizando su MISMA sesión guardada:
//   .prenderbot            -> enciende el bot que lo recibe
//   .prenderbot <numero>   -> el dueño global enciende ese sub-bot
export default {
  command: ["prenderbot", "despertarbot", "encenderbot"],
  category: "subbots",
  group: false,
  admin: false,
  botAdmin: false,
  owner: true,
  soloPrincipal: true,
  description: "Enciende un bot pausado sin volver a vincular la sesión",
  async execute(sock, m, args, ctx) {
    const propio = soloDigitos(ctx.numeroBot || "")
    const pedido = soloDigitos(args[0] || "")
    const objetivo = pedido || propio
    const prefix = ctx.prefix || m.prefix || "."

    if (!objetivo) {
      pausarInstancia("principal", false)
      await m.reply(
        panel(
          "BOT PRINCIPAL ENCENDIDO",
          ["> El Bot Principal vuelve a responder ✅", "> Misma sesión: no hay que vincular nada."].join("\n")
        )
      )
      return
    }

    if (propio && objetivo !== propio) {
      await m.reply(panel("ENCENDER SUB-BOT", `> Desde este sub-bot solo podés encender el tuyo (+${propio}) 🔒`))
      return
    }

    if (!ctx.subbotManager?.prender) {
      await m.reply(panel("ENCENDER SUB-BOT", "> El gestor de sub-bots no está disponible en esta instancia"))
      return
    }

    try {
      const resultado = await ctx.subbotManager.prender(objetivo, { sock, jid: m.chat })
      await m.reply(
        panel(
          "SUB-BOT ENCENDIDO",
          [
            `> +${objetivo} vuelve a responder ✅`,
            "> Se reutilizó la sesión guardada (sin vincular de nuevo).",
            resultado?.conectado ? "> Estado: *CONECTADO* 🟢" : "> Estado: conectando... 🟡",
            "> Si la sesión ya no sirve, te aviso por aquí y lo vinculás con *" + prefix + "code " + objetivo + "*",
            `> Pausarlo otra vez: ${prefix}pausarbot`
          ].join("\n")
        )
      )
    } catch (error) {
      await m.reply(panel("NO SE PUDO ENCENDER", `> ${String(error?.message || error)}`))
    }
  }
}
