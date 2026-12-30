import { panel } from "../../lib/handler.js"
import { soloDigitos } from "../../lib/subbotManager.js"
import { pausarInstancia } from "../../lib/panelState.js"

// Pausa TOTAL de una instancia sin perder la sesión:
//   .pausarbot            -> pausa el bot que lo recibe (principal o su sub-bot)
//   .pausarbot <numero>   -> el dueño global pausa ese sub-bot
// La carpeta sessions/subbots/<numero> NO se toca: al encenderlo vuelve a
// responder con la misma sesión, sin QR ni código de vinculación.
export default {
  command: ["pausarbot", "dormirbot"],
  category: "subbots",
  group: false,
  admin: false,
  botAdmin: false,
  owner: true,
  soloPrincipal: true,
  description: "Pausa un bot sin borrar su sesión (se enciende con .prenderbot)",
  async execute(sock, m, args, ctx) {
    const propio = soloDigitos(ctx.numeroBot || "")
    const pedido = soloDigitos(args[0] || "")
    const objetivo = pedido || propio
    const prefix = ctx.prefix || m.prefix || "."

    // Bot Principal: solo el dueño global (el plugin ya es owner:true).
    if (!objetivo) {
      pausarInstancia("principal", true)
      await m.reply(
        panel(
          "BOT PRINCIPAL PAUSADO",
          [
            "> El Bot Principal queda en silencio total ⏸️",
            "> La sesión NO se borra: no hace falta escanear nada.",
            `> Volver a encenderlo: ${prefix}prenderbot`
          ].join("\n")
        )
      )
      return
    }

    // Un sub-bot solo puede pausarse a sí mismo.
    if (propio && objetivo !== propio) {
      await m.reply(panel("PAUSAR SUB-BOT", `> Desde este sub-bot solo podés pausar el tuyo (+${propio}) 🔒`))
      return
    }

    if (!propio && pedido) {
      // Dueño global pausando un sub-bot desde el bot principal.
      if (!ctx.subbotManager?.pausar) {
        await m.reply(panel("PAUSAR SUB-BOT", "> El gestor de sub-bots no está disponible en esta instancia"))
        return
      }
      try {
        await ctx.subbotManager.pausar(pedido)
        await m.reply(
          panel(
            "SUB-BOT PAUSADO",
            [
              `> +${pedido} quedó pausado ⏸️`,
              "> Su sesión sigue guardada: no hay que vincular de nuevo.",
              `> Encenderlo: ${prefix}prenderbot ${pedido}`
            ].join("\n")
          )
        )
      } catch (error) {
        await m.reply(panel("NO SE PUDO PAUSAR", `> ${String(error?.message || error)}`))
      }
      return
    }

    // El sub-bot se pausa a sí mismo: primero se guarda la pausa y se responde,
    // después el gestor apaga el worker (la sesión queda en disco intacta).
    pausarInstancia(objetivo, true)
    await m.reply(
      panel(
        "SUB-BOT PAUSADO",
        [
          `> +${objetivo} queda en silencio ⏸️`,
          "> La sesión sigue guardada: no hay que vincular de nuevo.",
          `> Volver a encenderlo: ${prefix}prenderbot`
        ].join("\n")
      )
    )
    setTimeout(async () => {
      try {
        await ctx.subbotManager?.pausar?.(objetivo)
      } catch {}
    }, 700)
  }
}
