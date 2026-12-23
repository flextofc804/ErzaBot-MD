import { panel } from "../../lib/handler.js"

function uptime() {
  const total = Math.floor(process.uptime())
  const dias = Math.floor(total / 86400)
  const horas = Math.floor((total % 86400) / 3600)
  const minutos = Math.floor((total % 3600) / 60)
  const segundos = total % 60
  if (dias > 0) return `${dias}d:${String(horas).padStart(2, "0")}:${String(minutos).padStart(2, "0")}`
  if (horas > 0) return `${horas}h ${minutos}m ${segundos}s`
  if (minutos > 0) return `${minutos}m ${segundos}s`
  return `${segundos}s`
}

export default {
  command: ["ping", "p", "latencia"],
  category: "utilidades",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Mide la latencia del bot o del sub-bot",
  async execute(sock, m, args, ctx) {
    const inicio = Date.now()
    const enviado = await sock.sendMessage(m.chat, { text: "🏓 Calculando latencia..." }, { quoted: m.mensaje || undefined })
    const latencia = Date.now() - inicio
    const memoria = (process.memoryUsage().heapUsed / 1024 / 1024).toFixed(2)
    const cuerpo = [
      `> ⚡ Latencia: *${latencia} ms*`,
      `> 🧩 Instancia: *${ctx.instancia}*`,
      `> ⏱️ Activo hace: *${uptime()}*`,
      `> 💾 Memoria: *${memoria} MB*`,
      `> 🟢 Estado: *En línea*`
    ].join("\n")
    const texto = panel("PING", cuerpo)
    if (enviado?.key) {
      try {
        await sock.sendMessage(m.chat, { text: texto, edit: enviado.key })
        return
      } catch {}
    }
    await m.reply(texto)
  }
}
