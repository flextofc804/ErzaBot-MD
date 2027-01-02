import { panel, downloadMediaMessage, pino } from "../../lib/legacy-bridge.js"
import { CLAVE_PACK_PUBLISHER, cambiarMetaSticker, desenvolver } from "./_exif.js"
import { enviarStickerEditado } from "./_sonido.js"

export default {
  command: ["description", "descripcion"],
  category: "stickers",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Cambia la descripción (publicador) de un sticker respondido",
  async execute(sock, m, args, ctx) {
    const msg = m.mensaje || { key: m.key, message: {} }
    const from = m.chat
    const reply = (texto, extra) => m.reply(texto, extra)
    const prefix = m.prefix || ctx?.prefix || "."
    const contenido = desenvolver(m.quoted)
    if (!contenido || !contenido.stickerMessage) {
      await reply(
        panel(
          "DESCRIPCIÓN DEL STICKER",
          `> Uso de comando: respondé a un sticker con ${prefix}description <descripción>\n> Ejemplo: *${prefix}description HOLAAAAAAAAA*\n> Sin texto: borra la descripción`
        )
      )
      return
    }
    const descripcion = String((args || []).join(" ")).trim()
    try {
      const buffer = await downloadMediaMessage({ message: contenido }, "buffer", {}, { logger: pino({ level: "silent" }) })
      const salida = cambiarMetaSticker(buffer, CLAVE_PACK_PUBLISHER, descripcion)
      await enviarStickerEditado(sock, m, msg, from, salida, contenido, pino({ level: "silent" }))
    } catch (e) {
      await reply(`No pude cambiar la descripción del sticker (${String(e?.message || e).slice(0, 80)})`)
    }
  }
}
