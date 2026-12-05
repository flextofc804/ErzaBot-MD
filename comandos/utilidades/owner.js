import { OWNER_NUMERO, OWNER_NUMERO_JID } from "../../config.js"
import { panel } from "../../lib/handler.js"

export default {
  command: ["owner", "dueno", "dueño", "propietario"],
  category: "utilidades",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Manda el contacto del dueño del bot",
  async execute(sock, m, args, ctx) {
    const numero = String(OWNER_NUMERO).replace(/[^0-9]/g, "")
    if (!numero) {
      await m.reply("No hay un número de dueño configurado")
      return
    }

    const lindo = numero.replace(/^(\d{2})(\d)(\d{2})(\d{4})(\d{4})$/, "+$1 $2 $3-$4-$5")
    const instancia = ctx?.instancia ? String(ctx.instancia) : "principal"

    const cuerpo = [
      "> 👑 Acá tenés al dueño de *ErzaBot-MD*.",
      "> Es quien mantiene el bot prendido,",
      "> arregla los comandos y te da una mano",
      "> cuando algo se rompe 😅",
      "",
      `> 📱 Número: *${lindo !== numero ? lindo : "+" + numero}*`,
      `> 🆔 wa.me/${numero}`,
      `> 🧩 Instancia: *${instancia}*`,
      "",
      "> 📇 Abajo te dejo su tarjeta,",
      "> tocala y guardalo en tus contactos",
      "> para escribirle directo.",
      "",
      "> 💡 Se aceptan sugerencias, no dramas."
    ].join("\n")

    try {
      await sock.sendMessage(
        m.chat,
        { text: panel("CONTACTO DEL OWNER", cuerpo), mentions: [OWNER_NUMERO_JID] },
        { quoted: m.mensaje || undefined }
      )
    } catch {}

    const displayName = "👑 Owner | ErzaBot-MD"
    const vcard = [
      "BEGIN:VCARD",
      "VERSION:3.0",
      `FN:${displayName}`,
      "N:Owner;ErzaBot-MD;;;",
      "ORG:ErzaBot-MD",
      "TITLE:Dueño y creador del bot",
      `TEL;type=CELL;type=VOICE;waid=${numero}:+${numero}`,
      "END:VCARD"
    ].join("\n")

    await sock.sendMessage(
      m.chat,
      {
        contacts: {
          displayName,
          contacts: [{ vcard }]
        }
      },
      { quoted: m.mensaje || undefined }
    )
  }
}
