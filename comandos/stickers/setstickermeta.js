import { panel, downloadMediaMessage, pino } from "../../lib/legacy-bridge.js"
import { CLAVE_PACK_PUBLISHER, CLAVE_PACK_NOMBRE, cambiarMetaSticker, cambiarNombreSticker, desenvolver } from "./_exif.js"
import { enviarStickerEditado } from "./_sonido.js"

export default {
  command: ["setstickermeta", "setmeta"],
  category: "stickers",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Cambia la metadata (autor y pack) de un sticker respondido",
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
          "METADATA DEL STICKER",
          `> Uso: respondé a un sticker con ${prefix}setstickermeta <autor> <pack>\\n> Ejemplo: *${prefix}setstickermeta Enzo MiPack*`
        )
      )
      return
    }
    const autor = String((args || [])[0] || "").trim()
    const pack = String((args || []).slice(1).join(" ")).trim()
    if (!autor || !pack) {
      await reply(`> Uso: ${prefix}setstickermeta <autor> <pack>`)
      return
    }
    try {
      const ctxDescarga = { logger: pino({ level: "silent" }) }
      if (typeof sock?.updateMediaMessage === "function") ctxDescarga.reuploadRequest = sock.updateMediaMessage
      const buffer = await downloadMediaMessage({ key: msg.key, message: contenido }, "buffer", {}, ctxDescarga)
      let salida = cambiarMetaSticker(buffer, CLAVE_PACK_PUBLISHER, autor)
      salida = cambiarNombreSticker(salida, pack)
      await enviarStickerEditado(sock, m, msg, from, salida, contenido, pino({ level: "silent" }))
    } catch (e) {
      console.error("[setstickermeta]", e)
      await reply("No pude cambiar la metadata del sticker. Intentá de nuevo")
    }
  }
}
