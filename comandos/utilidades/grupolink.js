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
      // Codigo fresco cada vez (no cacheado).
      const code = await sock.groupInviteCode(GRUPO_ID)
      let subject = GRUPO_ID
      try {
        const meta = await sock.groupMetadata(GRUPO_ID)
        if (meta?.subject) subject = meta.subject
      } catch {}

      // Expiracion en segundos (3 dias), no en milisegundos ni 0.
      const inviteExpiration = Math.floor(Date.now() / 1000) + 3 * 24 * 60 * 60

      // Log de valores exactos para diagnostico (codigo tapado a la mitad).
      const codeMasked = code
        ? code.slice(0, Math.ceil(code.length / 2)) + "***" + code.slice(-2)
        : "(vacio)"
      console.log(
        "[grupolink] groupJid:", GRUPO_ID,
        "| inviteCode:", codeMasked,
        "| inviteExpiration:", inviteExpiration,
        "| ahora (s):", Math.floor(Date.now() / 1000),
        "| subject:", subject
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
          // Sin cita del mensaje .grupolink.
          // Foto del grupo en buena calidad: pedimos 'image' en vez del 'preview' chico.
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
