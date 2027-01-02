import { panel, downloadMediaMessage, pino } from "../../lib/legacy-bridge.js"
import { cambiarNombreSticker, desenvolver } from "./_exif.js"
import { enviarStickerEditado } from "./_sonido.js"

export default {
  command: ["namesticker", "nombresticker"],
  category: "stickers",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Cambia el nombre de un sticker respondido",
  async execute(sock, m, args, ctx) {
    const msg = m.mensaje || { key: m.key, message: {} }
    const from = m.chat
    const reply = (texto, extra) => m.reply(texto, extra)
    const prefix = m.prefix || ctx?.prefix || "."
    const contenido = desenvolver(m.quoted)
    if (!contenido || !contenido.stickerMessage) {
      await reply(
        panel(
          "NOMBRE DEL STICKER",
          `> Uso de comando: respondé a un sticker con ${prefix}namesticker <nombre>\n> Ejemplo: *${prefix}namesticker Enzo*\n> Sin texto: borra el nombre`
        )
      )
      return
    }
    const nombre = String((args || []).join(" ")).trim()
    try {
      const buffer = await downloadMediaMessage({ message: contenido }, "buffer", {}, { logger: pino({ level: "silent" }) })
      const salida = cambiarNombreSticker(buffer, nombre)
      await enviarStickerEditado(sock, m, msg, from, salida, contenido, pino({ level: "silent" }))
    } catch (e) {
      await reply(`No pude cambiar el nombre del sticker (${String(e?.message || e).slice(0, 80)})`)
    }
  }
}
