import { panel, downloadMediaMessage, pino } from "../../lib/legacy-bridge.js"
import { CLAVE_PACK_PUBLISHER, cambiarMetaSticker, cambiarNombreSticker, desenvolver, limpiarNombreAutor, numeroSinCodigoPais } from "./_exif.js"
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
    const msg = (m && m.mensaje && m.mensaje.key) ? m.mensaje : { key: { remoteJid: m?.chat, id: m?.id, fromMe: false }, message: {} }
    if (!msg.key.remoteJid) msg.key.remoteJid = m?.chat
    const from = msg.key.remoteJid || m?.chat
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
    // Autor: nombre del usuario limpio; si queda vacío, su número sin código de país.
    const pushName = String(m?.pushName || "").trim()
    let autor = limpiarNombreAutor(pushName)
    if (!autor) autor = numeroSinCodigoPais(m?.senderNumber || "")
    if (!autor) autor = String(m?.senderNumber || "").replace(/\D/g, "")
    try {
      const ctxDescarga = { logger: pino({ level: "silent" }) }
      if (typeof sock?.updateMediaMessage === "function") ctxDescarga.reuploadRequest = sock.updateMediaMessage
      const buffer = await downloadMediaMessage({ key: msg.key, message: contenido }, "buffer", {}, ctxDescarga)
      let salida = cambiarNombreSticker(buffer, nombre)
      salida = cambiarMetaSticker(salida, CLAVE_PACK_PUBLISHER, autor)
      await enviarStickerEditado(sock, m, msg, from, salida, contenido, pino({ level: "silent" }))
    } catch (e) {
      console.error("[namesticker]", e)
      await reply("No pude cambiar el nombre del sticker. Intentá de nuevo")
    }
  }
}
