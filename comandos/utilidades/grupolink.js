import { panel } from "../../lib/handler.js"
import { GRUPO_ID } from "../../config.js"

export default {
  command: ["grupolink"],
  category: "utilidades",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Prueba: envia la invitacion al grupo oficial con boton Unirme al grupo",
  async execute(sock, m, args, ctx) {
    // Silencio total en sub-bots: solo el bot oficial responde.
    if (process.env.SUBBOT_NUM) return
    // Silencio total para no owners.
    if (!m.esOwner) return

    if (!GRUPO_ID || !GRUPO_ID.endsWith("@g.us")) {
      await m.reply(panel("GRUPO", "> Falta configurar GRUPO_ID en config.js"))
      return
    }
    try {
      const code = await sock.groupInviteCode(GRUPO_ID)
      let subject = GRUPO_ID
      try {
        const meta = await sock.groupMetadata(GRUPO_ID)
        if (meta?.subject) subject = meta.subject
      } catch {}

      await sock.sendMessage(
        m.chat,
        {
          groupInvite: {
            jid: GRUPO_ID,
            inviteCode: code,
            inviteExpiration: 0,
            subject,
            text: "⋆｡°✩ 𝐉𝐮𝐯𝐢𝐚𝐁𝐨𝐭-𝐌𝐃 ✩°｡⋆"
          }
        },
        m.isGroup ? { quoted: m.mensaje } : {}
      )
      console.log("[grupolink] Invitacion enviada. codigo:", code, "grupo:", subject)
    } catch (error) {
      const msg = String(error?.message || error)
      console.warn("[grupolink] No se pudo generar la invitacion:", msg)
      await m.reply(panel("GRUPO", `> No se pudo generar la invitacion: ${msg.slice(0, 200)}`))
    }
  }
}
