import { panel } from "../../lib/handler.js"

export default {
  command: ["idgrupo", "idg", "groupid"],
  category: "utilidades",
  group: true,
  admin: false,
  botAdmin: false,
  owner: true,
  soloPrincipal: true,
  description: "Muestra la ID del grupo actual (solo owner, bot principal)",
  async execute(sock, m, args, ctx) {
    if (!m.isGroup) {
      await m.reply(panel("ID GRUPO", "> Este comando solo funciona dentro de un grupo."))
      return
    }
    await m.reply(panel("ID GRUPO", `> ID: ${m.chat}\n> Copiala en config.js -> GRUPO_ID`))
  }
}
