import { panel } from "../../lib/handler.js"

export default {
  command: ["kick", "expulsar", "ban"],
  category: "grupos",
  group: true,
  admin: true,
  botAdmin: true,
  owner: false,
  description: "Expulsa a los usuarios mencionados del grupo",
  async execute(sock, m, args, ctx) {
    const objetivo = [...m.mentioned]
    const citado = m.quoted?.contextInfo?.participant || m.quoted?.participant || null
    if (citado) objetivo.push(citado)
    const mencionTexto = String(args.find((arg) => /^\d{8,15}$/.test(arg)) || "")
    if (mencionTexto) objetivo.push(`${mencionTexto}@s.whatsapp.net`)

    const participantes = [...new Set(objetivo.filter(Boolean))]
    if (!participantes.length) {
      await m.reply(
        panel(
          "USO DEL COMANDO",
          [
            `> Etiquetá a quien querés expulsar:`,
            `> *${ctx.prefix}kick @usuario*`,
            "> También podés responder a su mensaje con el comando"
          ].join("\n")
        )
      )
      return
    }

    if (participantes.some((jid) => jid === m.sender)) {
      await m.reply(panel("NO PUEDO", "> No puedo expulsarte a vos mismo 😅"))
      return
    }

    try {
      const resultado = await sock.groupParticipantsUpdate(m.chat, participantes, "remove")
      const expulsados = (resultado || []).filter((r) => String(r.status).includes("200")).length
      await m.reply(
        panel(
          "USUARIOS EXPULSADOS",
          [
            `> 👢 Solicitados: ${participantes.length}`,
            `> ✅ Expulsados: ${expulsados || participantes.length}`,
            `> 🛡️ Por: @${m.senderNumber}`
          ].join("\n")
        ),
        { mentions: [m.sender] }
      )
    } catch (error) {
      await m.reply(panel("ERROR AL EXPULSAR", `> No pude expulsar: ${String(error?.message || error).slice(0, 240)}\n> Verificá que yo sea admin y que el usuario siga en el grupo`))
    }
  }
}
