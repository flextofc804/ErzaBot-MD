export default {
  command: ["tickle"],
  category: "reacciones",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Reacción: hace cosquillas a",
  async execute(sock, m, args, ctx) {
    const emojis = ["🪶", "🤣"]
    m.reaccionar(emojis).catch(() => {})
    const objetivo = (m.mentioned && m.mentioned[0]) || (m.key && m.key.participant) || ""
    const propio = String(m.sender || "").split("@")[0].split(":")[0]
    const ajeno = String(objetivo || "").split("@")[0].split(":")[0]
    const menciones = ajeno && ajeno !== propio ? [objetivo] : []
    const sufijo = menciones.length ? ` a @${ajeno}` : ""
    await m.reply(`${emojis[0]} *@${m.senderNumber}* hace cosquillas a${sufijo}`, menciones.length ? { mentions: menciones } : undefined)
  }
}
