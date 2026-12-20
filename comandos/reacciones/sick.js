import { enviarGifReaccion } from "../../lib/reacciones-gif.js"
export default {
  command: ["sick"],
  category: "reacciones",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Reacción: se siente mal",
  async execute(sock, m, args, ctx) {
    const emojis = ["🤒", "🤢"]
    await m.reaccionar(emojis).catch(() => {})
    const objetivo = (m.mentioned && m.mentioned[0]) || (m.key && m.key.participant) || ""
    const jidPropio = String((m.key && m.key.participant) || m.sender || "")
    const propio = jidPropio.split("@")[0].split(":")[0]
    const ajeno = String(objetivo || "").split("@")[0].split(":")[0]
    const menciones = []
    if (jidPropio.includes("@")) menciones.push(jidPropio)
    if (ajeno && ajeno !== propio) menciones.push(objetivo)
    const sufijo = ajeno && ajeno !== propio ? ` a @${ajeno}` : ""
    const texto = `${emojis[0]} @${propio} se siente mal${sufijo}`
    const opciones = menciones.length ? { mentions: menciones } : {}
    const enviado = await enviarGifReaccion(sock, m, "sick", texto, opciones)
    if (!enviado) await m.reply(texto, menciones.length ? { mentions: menciones } : undefined)
  }
}
