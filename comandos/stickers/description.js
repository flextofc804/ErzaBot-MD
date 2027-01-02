import { panel, downloadMediaMessage, pino } from "../../lib/legacy-bridge.js"
import { CLAVE_DESCRIPCION, cambiarMetaSticker, desenvolver } from "./_exif.js"

export default {
  command: ["description", "descripcion"],
  category: "stickers",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Cambia la descripción de un sticker respondido",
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
          `> Uso de comando: respondé a un sticker con ${prefix}description <descripción>\n> Ejemplo: *${prefix}description flext 929272627 flext*\n> Sin texto: borra la descripción`
        )
      )
      return
    }
    const descripcion = String((args || []).join(" ")).trim()
    try {
      const buffer = await downloadMediaMessage({ message: contenido }, "buffer", {}, { logger: pino({ level: "silent" }) })
      const salida = cambiarMetaSticker(buffer, CLAVE_DESCRIPCION, descripcion)
      await sock.sendMessage(from, { sticker: salida }, { quoted: msg })
    } catch (e) {
      await reply(`No pude cambiar la descripción del sticker (${String(e?.message || e).slice(0, 80)})`)
    }
  }
}
