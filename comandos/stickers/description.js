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
    const msg = (m && m.mensaje && m.mensaje.key) ? m.mensaje : { key: { remoteJid: m?.chat, id: m?.id, fromMe: false }, message: {} }
    if (!msg.key.remoteJid) msg.key.remoteJid = m?.chat
    const from = msg.key.remoteJid || m?.chat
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
      const ctxDescarga = { logger: pino({ level: "silent" }) }
      if (typeof sock?.updateMediaMessage === "function") ctxDescarga.reuploadRequest = sock.updateMediaMessage
      const buffer = await downloadMediaMessage({ key: msg.key, message: contenido }, "buffer", {}, ctxDescarga)
      const salida = cambiarMetaSticker(buffer, CLAVE_PACK_PUBLISHER, descripcion)
      await enviarStickerEditado(sock, m, msg, from, salida, contenido, pino({ level: "silent" }))
    } catch (e) {
      console.error("[description]", e)
      await reply("No pude cambiar la descripción del sticker. Intentá de nuevo")
    }
  }
}
