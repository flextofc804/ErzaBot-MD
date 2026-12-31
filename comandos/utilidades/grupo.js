import { panel } from "../../lib/handler.js"
import { GRUPO_ID, GRUPO_CODIGO } from "../../config.js"

export default {
  command: ["grupo", "invitargrupo", "joingroup", "vergrupo"],
  category: "utilidades",
  group: false,
  admin: false,
  botAdmin: false,
  owner: true,
  soloPrincipal: true,
  description: "Invitacion al grupo oficial con boton Unirme al grupo",
  async execute(sock, m, args, ctx) {
    if (!GRUPO_ID || !GRUPO_ID.endsWith("@g.us")) {
      await m.reply(panel("GRUPO", "> Falta configurar GRUPO_ID en config.js"))
      return
    }
    try {
      let code = GRUPO_CODIGO || ""
      try {
        code = (await sock.groupInviteCode(GRUPO_ID)) || code
      } catch {}
      if (!code) throw new Error("no se pudo obtener el codigo de invitacion")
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
      console.log("[grupo] Invitacion enviada. codigo:", code, "grupo:", subject)
    } catch (error) {
      console.warn("[grupo] No se pudo generar la invitacion:", String(error?.message || error))
      await m.reply(panel("GRUPO", `> No se pudo generar la invitacion: ${String(error?.message || error).slice(0, 200)}`))
    }
  }
}
