import { panel } from "../../lib/handler.js"
import { ajustesGrupo } from "../../lib/db.js"

export default {
  command: ["onlyadmin", "onlyadmins"],
  category: "grupos",
  group: true,
  admin: true,
  botAdmin: false,
  owner: false,
  description: "Activa o desactiva que solo los admins puedan escribir en el grupo",
  async execute(sock, m, args, ctx) {
    const ajustes = ajustesGrupo(m.chat)
    const accion = String(args?.[0] || "").toLowerCase().trim()

    const ACCIONES_ON = ["on", "activar", "encender", "1", "true", "si", "sí", "enable", "enabled"]
    const ACCIONES_OFF = ["off", "desactivar", "apagar", "0", "false", "no", "disable", "disabled"]

    if (ACCIONES_ON.includes(accion)) ajustes.onlyadmin = true
    else if (ACCIONES_OFF.includes(accion)) ajustes.onlyadmin = false
    else if (accion === "" ) ajustes.onlyadmin = !ajustes.onlyadmin
    else {
      await m.reply(
        panel(
          "SOLO ADMINS",
          [
            `> Estado actual: ${ajustes.onlyadmin ? "ACTIVADO ✅" : "DESACTIVADO ❌"}`,
            "",
            `> Activar: ${ctx.prefix}onlyadmin on`,
            `> Desactivar: ${ctx.prefix}onlyadmin off`,
            `> Alternar: ${ctx.prefix}onlyadmin`
          ].join("\n")
        )
      )
      return
    }

    ctx.guardarDB()

    await m.reply(
      panel(
        "SOLO ADMINS",
        [
          `> Estado actual: ${ajustes.onlyadmin ? "ACTIVADO ✅" : "DESACTIVADO ❌"}`,
          ajustes.onlyadmin
            ? "> Solo los admins pueden escribir en el grupo 🛡️"
            : "> Todos los miembros pueden escribir en el grupo ✅",
          "",
          `> Cambiar: ${ctx.prefix}onlyadmin on / ${ctx.prefix}onlyadmin off`
        ].join("\n")
      )
    )
  }
}