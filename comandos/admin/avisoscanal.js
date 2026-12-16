import { estadoAvisoCanal, activarAvisosCanal, desactivarAvisosCanal } from "../../lib/avisos-canal.js"

export default {
  command: ["avisoscanal", "avisos-canal"],
  category: "admin",
  group: false,
  admin: false,
  botAdmin: false,
  owner: true,
  description: "Activa o desactiva los avisos del bot en el canal oficial",
  async execute(sock, m, args, ctx) {
    const opcion = String(args[0] || "").toLowerCase()
    const prefijo = m.prefix || ctx.prefix || "."
    if (opcion === "on" || opcion === "activar" || opcion === "encender") {
      const ok = await activarAvisosCanal(sock, { subbots: ctx.subbotManager })
      if (!ok) {
        await m.reply(
          "❌ No pude publicar en el canal oficial.\nRevisá que el bot tenga admin en el canal."
        )
        return
      }
      await m.reply(
        "✅ Avisos del canal activados.\nAhora el canal recibe cada subbot conectado y el estado del servidor cada 24h."
      )
      return
    }
    if (opcion === "off" || opcion === "desactivar" || opcion === "apagar") {
      desactivarAvisosCanal()
      await m.reply("🛑 Avisos del canal desactivados.")
      return
    }
    const estado = estadoAvisoCanal()
    await m.reply(
      [
        `Avisos del canal: ${estado.activo ? "ACTIVADOS ✅" : "DESACTIVADOS 🛑"}`,
        "",
        `Usá: ${prefijo}avisoscanal on`,
        `o: ${prefijo}avisoscanal off`
      ].join("\n")
    )
  }
}
