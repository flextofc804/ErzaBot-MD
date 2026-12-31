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
      // 1) Codigo fresco del grupo.
      const code = await sock.groupInviteCode(GRUPO_ID)

      // 2) Verificar que el codigo pertenece a este grupo.
      let info = null
      try {
        info = await sock.groupGetInviteInfo(code)
      } catch (e) {
        console.warn("[grupolink] groupGetInviteInfo fallo:", String(e?.message || e))
      }
      const infoId = info?.id || "(desconocido)"
      const infoName = info?.subject || "(desconocido)"
      const infoSize = (info?.participants?.length ?? info?.size ?? "(desconocido)")
      console.log(
        "[grupolink] verificacion -> id:", infoId,
        "| nombre:", infoName,
        "| participantes:", infoSize
      )

      if (info && info.id && info.id !== GRUPO_ID) {
        await m.reply(panel("GRUPO", `> El codigo no pertenece al grupo. codigo->${infoId} (${infoName}) != ${GRUPO_ID}`))
        return
      }

      // Enviar al owner por privado el link completo para probarlo.
      try {
        await sock.sendMessage(m.sender, {
          text: `⋆｡°✩ 𝐉𝐮𝐯𝐢𝐚𝐁𝐨𝐭-𝐌𝐃 ✩°｡⋆\n\nLink de prueba del grupo:\nhttps://chat.whatsapp.com/${code}\n\nGrupo: ${infoName} (${infoId})\nParticipantes: ${infoSize}`
        })
      } catch (e) {
        console.warn("[grupolink] no se pudo enviar DM al owner:", String(e?.message || e))
      }

      let subject = infoName !== "(desconocido)" ? infoName : GRUPO_ID
      try {
        const meta = await sock.groupMetadata(GRUPO_ID)
        if (meta?.subject) subject = meta.subject
      } catch {}

      const inviteExpiration = Math.floor(Date.now() / 1000) + 3 * 24 * 60 * 60

      // 4) Foto del grupo en bytes (probar 'image', luego 'preview').
      let photoBytes = null
      for (const calidad of ["image", "preview"]) {
        if (photoBytes) break
        try {
          const url = await sock.profilePictureUrl(GRUPO_ID, calidad)
          if (!url) continue
          const res = await fetch(url)
          if (res.ok) {
            photoBytes = Buffer.from(await res.arrayBuffer())
            console.log("[grupolink] foto obtenida con calidad:", calidad, "| bytes:", photoBytes.length)
          }
        } catch (e) {
          console.warn("[grupolink] foto calidad", calidad, "fallo:", String(e?.message || e))
        }
      }

      const codeMasked = code
        ? code.slice(0, Math.ceil(code.length / 2)) + "***" + code.slice(-2)
        : "(vacio)"

      // Objeto exacto que se envia (codigo tapado).
      const objetoEnviado = {
        groupInvite: {
          jid: GRUPO_ID,
          inviteCode: codeMasked,
          inviteExpiration,
          subject,
          text: "",
          jpegThumbnail: photoBytes ? `<Buffer ${photoBytes.length} bytes>` : null
        }
      }
      console.log("[grupolink] objeto enviado:", JSON.stringify(objetoEnviado))
      console.log(
        "[grupolink] groupJid:", GRUPO_ID,
        "| inviteCode:", codeMasked,
        "| inviteExpiration:", inviteExpiration,
        "| ahora (s):", Math.floor(Date.now() / 1000)
      )

      // 5) Envio limpio: sin quoted ni contextInfo. Inyectar foto en bytes.
      // Usamos data URI para que Baileys ponga los bytes en jpegThumbnail.
      const dataUri = photoBytes
        ? "data:image/jpeg;base64," + photoBytes.toString("base64")
        : null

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
          quoted: undefined,
          getProfilePicUrl: async () => dataUri
        }
      )
    } catch (error) {
      const msg = String(error?.message || error)
      console.warn("[grupolink] No se pudo generar la invitacion:", msg)
      await m.reply(panel("GRUPO", `> No se pudo generar la invitacion: ${msg.slice(0, 200)}`))
    }
  }
}
