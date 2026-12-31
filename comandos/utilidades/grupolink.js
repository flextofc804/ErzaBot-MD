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
    if (process.env.SUBBOT_NUM) return
    if (!m.esOwner) return

    if (!GRUPO_ID || !GRUPO_ID.endsWith("@g.us")) {
      await m.reply(panel("GRUPO", "> Falta configurar GRUPO_ID en config.js"))
      return
    }
    try {
      // Codigo fresco cada vez (no cacheado).
      const code = await sock.groupInviteCode(GRUPO_ID)

      // Verificar que el codigo pertenece a este grupo.
      let info = null
      try {
        info = await sock.groupGetInviteInfo(code)
      } catch (e) {
        console.warn("[grupolink] groupGetInviteInfo fallo:", String(e?.message || e))
      }
      const infoId = info?.id || "(desconocido)"
      const infoName = info?.subject || "(desconocido)"
      console.log(
        "[grupolink] verificacion codigo -> grupo:",
        infoId, "| nombre:", infoName
      )

      if (info && info.id && info.id !== GRUPO_ID) {
        await m.reply(panel("GRUPO", `> El codigo no pertenece al grupo. codigo->${infoId} (${infoName}) != ${GRUPO_ID}`))
        return
      }

      let subject = GRUPO_ID
      try {
        const meta = await sock.groupMetadata(GRUPO_ID)
        if (meta?.subject) subject = meta.subject
      } catch {}

      const inviteExpiration = Math.floor(Date.now() / 1000) + 3 * 24 * 60 * 60

      const codeMasked = code
        ? code.slice(0, Math.ceil(code.length / 2)) + "***" + code.slice(-2)
        : "(vacio)"
      console.log(
        "[grupolink] groupJid:", GRUPO_ID,
        "| inviteCode:", codeMasked,
        "| inviteExpiration:", inviteExpiration,
        "| ahora (s):", Math.floor(Date.now() / 1000),
        "| subject:", subject,
        "| infoId:", infoId,
        "| infoName:", infoName
      )

      await sock.sendMessage(
        m.chat,
        {
          groupInvite: {
            jid: GRUPO_ID,
            inviteCode: code,
            inviteExpiration,
            subject,
            text: ""
          }
        },
        {
          getProfilePicUrl: async (jid) => {
            try { return await sock.profilePictureUrl(jid, "image") } catch { return null }
          }
        }
      )
    } catch (error) {
      const msg = String(error?.message || error)
      console.warn("[grupolink] No se pudo generar la invitacion:", msg)
      await m.reply(panel("GRUPO", `> No se pudo generar la invitacion: ${msg.slice(0, 200)}`))
    }
  }
}
