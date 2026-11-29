import { panel } from "../../lib/handler.js"

export default {
  command: ["hidetag", "tag", "tagall", "tagsay"],
  category: "grupos",
  group: true,
  admin: true,
  botAdmin: false,
  owner: false,
  description: "Menciona a todo el grupo sin mostrar las etiquetas",
  async execute(sock, m, args, ctx) {
    const meta = await ctx.obtenerMeta(m.chat)
    const participantes = (meta?.participants || []).map((p) => p.id).filter(Boolean)
    if (!participantes.length) {
      await m.reply(panel("SIN PARTICIPANTES", "> No pude leer los participantes del grupo"))
      return
    }
    const texto = String(args.join(" ") || "").trim() || "📢 Mención para todos"
    try {
      await sock.sendMessage(m.chat, { text: texto, mentions: participantes })
    } catch (error) {
      await m.reply(panel("ERROR", `> No pude mencionar al grupo: ${String(error?.message || error).slice(0, 200)}`))
    }
  }
}
