import { numeroBotOficial } from "../../lib/handler.js"

function duracion(segundos) {
  const total = Math.max(0, Math.floor(segundos))
  const horas = Math.floor(total / 3600)
  const minutos = Math.floor((total % 3600) / 60)
  const segundosRestantes = total % 60
  if (horas > 0) return `${horas}h ${minutos}m`
  if (minutos > 0) return `${minutos}m ${segundosRestantes}s`
  return `${segundosRestantes}s`
}

function soloDigitos(valor) {
  return String(valor || "").split(":")[0].split("@")[0].replace(/[^0-9]/g, "")
}

export default {
  command: ["listbots", "bots", "sockets"],
  category: "subbots",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Muestra los sub-bots activos en tiempo real",
  async execute(sock, m, args, ctx) {
    if (!ctx.subbotManager) {
      await m.reply(
        [
          "✦ ˚₊‧ 𝓑𝓞𝓣𝓢 𝓐𝓒𝓣𝓘𝓥𝓞𝓢 ‧₊˚ ✦",
          "─── ⋆⋅☆⋅⋆ ───",
          "",
          "✦ El gestor de sub-bots no está disponible en esta instancia",
          "",
          "✦ ˚₊‧ ErzaBot-MD ‧₊˚ ✦"
        ].join("\n")
      )
      return
    }

    // El número principal sale de la sesión del bot oficial. Así el +57 sigue
    // arriba como BOT PRINCIPAL aunque el comando lo escriba un sub-bot.
    const numeroPrincipal =
      numeroBotOficial() || soloDigitos(sock.user?.id) || "desconocido"
    const lista = ctx.subbotManager
      .listar()
      .filter((sub) => String(sub.numero) !== numeroPrincipal)

    const lineas = []
    lineas.push("✦ ˚₊‧ 𝓑𝓞𝓣𝓢 𝓐𝓒𝓣𝓘𝓥𝓞𝓢 ‧₊˚ ✦")
    lineas.push("─── ⋆⋅☆⋅⋆ ───")
    lineas.push("")
    lineas.push("⋆ 🤖 BOT PRINCIPAL ⋆")
    lineas.push(`✦ +${numeroPrincipal} — ✅ En línea`)
    lineas.push("")

    if (!lista.length) {
      lineas.push("⋆ 👥 SUB-BOTS ⋆")
      lineas.push("✦ No hay sub-bots vinculados")
      lineas.push(`✦ Conectá uno con ${ctx.prefix}code`)
    } else {
      const conectados = lista.filter((sub) => sub.conectado).length
      lineas.push("⋆ 👥 SUB-BOTS ⋆")
      lineas.push(`✦ Activos: ${conectados} de ${lista.length}`)
      lineas.push("")
      lista.forEach((sub, indice) => {
        if (sub.pausado) {
          lineas.push(`✦ ${indice + 1}. +${sub.numero} — ⏸ En pausa (encendé con ${ctx.prefix}prenderbot ${sub.numero} o borrá con ${ctx.prefix}delbot ${sub.numero})`)
          return
        }
        const estado = sub.conectado ? "✅ Conectado" : "⏳ Reconectando"
        lineas.push(`✦ ${indice + 1}. +${sub.numero} — ${estado} (${duracion(sub.segundos)})`)
        // El código NUNCA se muestra acá: cualquiera que escriba .bots lo
        // vería y podría robar la vinculación del sub-bot con otro celular.
        if (!sub.conectado && sub.codigo) {
          lineas.push("✦ 🔒 Vinculación en curso (el código se envió por mensaje privado)")
        }
      })
    }

    lineas.push("")
    lineas.push("─── ⋆⋅☆⋅⋆ ───")
    lineas.push(`✦ 🧹 Borrar uno: ${ctx.prefix}delbot <número>`)
    lineas.push("✦ ˚₊‧ ErzaBot-MD ‧₊˚ ✦")
    await m.reply(lineas.join("\n"))
  }
}
