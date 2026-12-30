import { enviarGifReaccion } from "../../lib/reacciones-gif.js"
export default {
  command: ["kisscheek"],
  category: "reacciones",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Reacción: besa la mejilla de",
  async execute(sock, m, args, ctx) {
    const emojis = ["😚", "💋"]
    await m.reaccionar(emojis).catch(() => {})
    const objetivo = (m.mentioned && m.mentioned[0]) || (m.key && m.key.participant) || ""
    const jidPropio = String((m.key && m.key.participant) || m.sender || "")
    const propio = jidPropio.split("@")[0].split(":")[0]
    const ajeno = String(objetivo || "").split("@")[0].split(":")[0]
    const menciones = []
    if (jidPropio.includes("@")) menciones.push(jidPropio)
    if (ajeno && ajeno !== propio) menciones.push(objetivo)
    const sufijo = ajeno && ajeno !== propio ? ` de @${ajeno}` : ""
    const texto = `${emojis[0]} @${propio} besa la mejilla de${sufijo}`
    const opciones = menciones.length ? { mentions: menciones } : {}
    const enviado = await enviarGifReaccion(sock, m, "kisscheek", texto, opciones)
    if (!enviado) await m.reply(texto, menciones.length ? { mentions: menciones } : undefined)
  }
}
