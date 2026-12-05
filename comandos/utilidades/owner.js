import { OWNER_NUMERO } from "../../config.js"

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
    const displayName = "👑 Owner"
    const vcard = [
      "BEGIN:VCARD",
      "VERSION:3.0",
      `FN:${displayName}`,
      "N:Owner;;;;",
      "ORG:ErzaBot-MD",
      "TITLE:Dueño del bot",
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
