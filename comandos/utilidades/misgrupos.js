import { panel } from "../../lib/handler.js"

export default {
  command: ["misgrupos", "listargrupos", "gruposbot"],
  category: "utilidades",
  group: false,
  admin: false,
  botAdmin: false,
  owner: true,
  soloPrincipal: true,
  description: "Lista los grupos donde esta el bot oficial (solo owner, bot principal)",
  async execute(sock, m, args, ctx) {
    try {
      const groups = await sock.groupFetchAllParticipating()
      const lista = Object.values(groups || {})
      if (!lista.length) {
        await m.reply(panel("MIS GRUPOS", "> No se encontraron grupos."))
        return
      }
      const lineas = lista
        .sort((a, b) => String(a.subject || "").localeCompare(String(b.subject || "")))
        .map((g) => `> ${g.subject || "Sin nombre"} » ${g.id}`)
      await m.reply(panel("MIS GRUPOS", `${lista.length} grupo(s):\n${lineas.join("\n")}`))
    } catch (error) {
      await m.reply(panel("ERROR", `> ${String(error?.message || error).slice(0, 200)}`))
    }
  }
}
