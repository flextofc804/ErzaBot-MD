import { panel } from "../../lib/handler.js"
import { ajustesGrupo } from "../../lib/db.js"

export default {
  command: ["antilink", "antienlace", "antilinks"],
  category: "grupos",
  group: true,
  admin: true,
  botAdmin: false,
  owner: false,
  description: "Activa o desactiva el borrado automático de enlaces",
  async execute(sock, m, args, ctx) {
    const ajustes = ajustesGrupo(m.chat)
    const accion = String(args[0] || "").toLowerCase()

    if (["on", "activar", "encender", "1"].includes(accion)) ajustes.antilink = true
    else if (["off", "desactivar", "apagar", "0"].includes(accion)) ajustes.antilink = false
    else ajustes.antilink = !ajustes.antilink

    ctx.guardarDB()

    const estado = ajustes.antilink ? "ACTIVADO ✅" : "DESACTIVADO ❌"
    await m.reply(
      panel(
        "ANTI-LINK",
        [
          `> Estado actual: *${estado}*`,
          ajustes.antilink
            ? "> Los enlaces enviados por usuarios que no son admin se borran automáticamente 🔗🚫"
            : "> Los enlaces están permitidos en este grupo 🔗✅",
          "",
          `> Cambiar: *${ctx.prefix}antilink on* / *${ctx.prefix}antilink off*`
        ].join("\n")
      )
    )
  }
}
