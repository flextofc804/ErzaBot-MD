import { panel } from "../../lib/handler.js"
import { ajustesGrupo, estadoInstancia, apagarGrupoInstancia } from "../../lib/db.js"

export default {
  command: ["bot", "grupo"],
  category: "grupos",
  group: true,
  admin: true,
  botAdmin: false,
  owner: false,
  description: "Prende o apaga el bot dentro del grupo",
  async execute(sock, m, args, ctx) {
    // Cada instancia ("principal" o el número del sub-bot) tiene su propio
    // interruptor de grupo: apagarlo acá NO afecta al bot principal ni a los
    // demás sub-bots que estén en el mismo grupo.
    const numeroBot = ctx && ctx.numeroBot ? String(ctx.numeroBot) : ""
    const apagado = estadoInstancia(numeroBot).gruposOff[m.chat] === true
    const ajustes = ajustesGrupo(m.chat)
    const accion = String(args[0] || "").toLowerCase()

    if (["on", "activar", "encender", "1"].includes(accion)) {
      if (!apagado) {
        await m.reply(panel("BOT ENCENDIDO", "> El bot ya estaba activo en este grupo ✅"))
        return
      }
      apagarGrupoInstancia(numeroBot, m.chat, false)
      ctx.guardarDB()
      await m.reply(panel("BOT ENCENDIDO", "> El bot vuelve a responder comandos en este grupo ✅"))
      return
    }

    if (["off", "desactivar", "apagar", "0"].includes(accion)) {
      if (apagado) {
        await m.reply(panel("BOT APAGADO", "> El bot ya estaba apagado en este grupo ⏸️"))
        return
      }
      apagarGrupoInstancia(numeroBot, m.chat, true)
      ctx.guardarDB()
      await m.reply(
        panel(
          "BOT APAGADO",
          [
            "> El bot no responderá comandos en este grupo ⏸️",
            `> Volver a prenderlo: *${ctx.prefix}bot on* (solo admins)`
          ].join("\n")
        )
      )
      return
    }

    await m.reply(
      panel(
        "ESTADO DEL BOT",
        [
          `> Grupo: ${m.groupName}`,
          `> Estado: ${apagado ? "*APAGADO* ⏸️" : "*ENCENDIDO* ✅"}`,
          `> Anti-link: ${ajustes.antilink ? "*ACTIVADO* 🔗🚫" : "*DESACTIVADO* 🔗✅"}`,
          `> Solo admins: ${ajustes.onlyadmin ? "*ACTIVADO* 🛡️" : "*DESACTIVADO* ✅"}`,
          "",
          `> Prender: *${ctx.prefix}bot on*`,
          `> Apagar: *${ctx.prefix}bot off*`,
          "> Este interruptor solo afecta a esta instancia."
        ].join("\n")
      )
    )
  }
}
