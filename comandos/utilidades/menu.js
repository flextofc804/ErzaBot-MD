import { panel } from "../../lib/handler.js"

const ICONOS = {
  subbots: "🤖",
  descargas: "📥",
  grupos: "👥",
  utilidades: "🧰",
  admin: "🛡️",
  economia: "💰",
  stickers: "🎨",
  anime: "🌸",
  gacha: "🎴",
  perfil: "🙋",
  reacciones: "😄",
  secreto: "🔐",
  uno: "🃏",
  general: "📦"
}

function uptime() {
  const total = Math.floor(process.uptime())
  const dias = Math.floor(total / 86400)
  const horas = Math.floor((total % 86400) / 3600)
  const minutos = Math.floor((total % 3600) / 60)
  if (dias > 0) return `${dias}d ${horas}h ${minutos}m`
  if (horas > 0) return `${horas}h ${minutos}m`
  return `${minutos}m`
}

export default {
  command: ["menu", "menú", "help", "ayuda", "comandos"],
  category: "utilidades",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Muestra el menú con todas las categorías cargadas",
  async execute(sock, m, args, ctx) {
    const categorias = ctx.listarCategorias()
    const totalComandos = categorias.reduce((acumulado, grupo) => acumulado + grupo.comandos.length, 0)
    const lineas = [
      "⋆ ୲୳ ⋆ *EʀᴢᴀBᴏᴛ-MD/OFC* ⋆ ୲୳ ⋆",
      "",
      `> 👤 Usuario: @${m.senderNumber}`,
      `> 🧩 Instancia: ${ctx.instancia}`,
      `> 🔣 Prefijo: ${ctx.prefix}`,
      `> ⏱️ Activo hace: ${uptime()}`,
      `> 📚 Comandos: ${totalComandos}`,
      ""
    ]

    if (!categorias.length) {
      lineas.push("> No hay comandos cargados todavía")
    } else {
      for (const grupo of categorias) {
        const icono = ICONOS[grupo.categoria] || ICONOS.general
        lineas.push(`⦿ ${icono} *${grupo.categoria.toUpperCase()}* (${grupo.comandos.length})`)
        const filas = []
        for (let indice = 0; indice < grupo.comandos.length; indice += 6) {
          filas.push(grupo.comandos.slice(indice, indice + 6).map((comando) => `${ctx.prefix}${comando}`).join(" · "))
        }
        for (const fila of filas) lineas.push(`> ${fila}`)
        lineas.push("")
      }
    }

    lineas.push("> 🕐 " + new Date().toLocaleString("es-AR"))
    await sock.sendMessage(m.chat, { text: panel("MENÚ PRINCIPAL", lineas.join("\n")), mentions: [m.sender] }, { quoted: m.mensaje || undefined })
  }
}
