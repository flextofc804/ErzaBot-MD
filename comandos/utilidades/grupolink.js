import { panel } from "../../lib/handler.js"
import { GRUPO_ID, GRUPO_CODIGO } from "../../config.js"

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

    const codigo = GRUPO_CODIGO
    if (!codigo) {
      await m.reply(panel("GRUPO", "> Falta configurar GRUPO_CODIGO en config.js"))
      return
    }

    try {
      // Verificar el codigo contra WhatsApp.
      let info = null
      try {
        info = await sock.groupGetInviteInfo(codigo)
      } catch (e) {
        console.warn("[grupolink] groupGetInviteInfo fallo:", String(e?.message || e))
      }
      const infoId = info?.id || GRUPO_ID
      const infoName = info?.subject || "(desconocido)"
      const infoSize = (info?.participants?.length ?? info?.size ?? "(desconocido)")
      console.log(
        "[grupolink] groupGetInviteInfo -> id:", infoId,
        "| nombre:", infoName,
        "| participantes:", infoSize
      )

      // Si la ID devuelta no coincide con la guardada, usar la devuelta.
      const groupJid = info?.id && info.id.endsWith("@g.us") ? info.id : GRUPO_ID
      if (info?.id && info.id !== GRUPO_ID) {
        console.warn("[grupolink] ID guardada no coincide. Guardada:", GRUPO_ID, "| real:", info.id)
      }

      // Enviar al owner por privado el link completo.
      try {
        await sock.sendMessage(m.sender, {
          text: `⋆｡°✩ 𝐉𝐮𝐯𝐢𝐚𝐁𝐨𝐭-𝐌𝐃 ✩°｡⋆\n\nLink de prueba del grupo:\nhttps://chat.whatsapp.com/${codigo}\n\nGrupo: ${infoName} (${groupJid})\nParticipantes: ${infoSize}\nID guardada: ${GRUPO_ID}\nID real: ${groupJid}`
        })
      } catch (e) {
        console.warn("[grupolink] no se pudo enviar DM al owner:", String(e?.message || e))
      }

      let subject = infoName !== "(desconocido)" ? infoName : groupJid
      try {
        const meta = await sock.groupMetadata(groupJid)
        if (meta?.subject) subject = meta.subject
      } catch {}

      const inviteExpiration = Math.floor(Date.now() / 1000) + 3 * 24 * 60 * 60

      // Foto del grupo en bytes.
      let photoBytes = null
      for (const calidad of ["image", "preview"]) {
        if (photoBytes) break
        try {
          const url = await sock.profilePictureUrl(groupJid, calidad)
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

      const codeMasked = codigo.slice(0, Math.ceil(codigo.length / 2)) + "***" + codigo.slice(-2)
      const objetoEnviado = {
        groupInvite: {
          jid: groupJid,
          inviteCode: codeMasked,
          inviteExpiration,
          groupName: subject,
          jpegThumbnail: photoBytes ? `<Buffer ${photoBytes.length} bytes>` : null,
          caption: ""
        }
      }
      console.log("[grupolink] objeto enviado:", JSON.stringify(objetoEnviado))
      console.log(
        "[grupolink] groupJid:", groupJid,
        "| inviteCode:", codeMasked,
        "| inviteExpiration:", inviteExpiration,
        "| ahora (s):", Math.floor(Date.now() / 1000)
      )

      const dataUri = photoBytes
        ? "data:image/jpeg;base64," + photoBytes.toString("base64")
        : null

      await sock.sendMessage(
        m.chat,
        {
          groupInvite: {
            jid: groupJid,
            inviteCode: codigo,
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
