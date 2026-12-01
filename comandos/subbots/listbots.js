import { panel } from "../../lib/handler.js"

function duracion(segundos) {
  const total = Math.max(0, Math.floor(segundos))
  const horas = Math.floor(total / 3600)
  const minutos = Math.floor((total % 3600) / 60)
  const segundosRestantes = total % 60
  if (horas > 0) return `${horas}h ${minutos}m`
  if (minutos > 0) return `${minutos}m ${segundosRestantes}s`
  return `${segundosRestantes}s`
}

export default {
  command: ["listbots", "bots", "sockets", "subbots"],
  category: "subbots",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Muestra los sub-bots activos en tiempo real",
  async execute(sock, m, args, ctx) {
    if (!ctx.subbotManager) {
      await m.reply(panel("SUB-BOT", "> El gestor de sub-bots no está disponible en esta instancia"))
      return
    }

    const numeroPrincipal = String(sock.user?.id || "").split(":")[0].split("@")[0] || "desconocido"
    const lista = ctx.subbotManager.listar()
    const lineas = ["⦿ *BOT PRINCIPAL*", `> +${numeroPrincipal} · ✅ En línea`, ""]

    if (!lista.length) {
      lineas.push("⦿ *SUB-BOTS*")
      lineas.push("> No hay sub-bots vinculados")
      lineas.push(`> Conectá uno con *${ctx.prefix}code*`)
    } else {
      const conectados = lista.filter((sub) => sub.conectado).length
      lineas.push(`⦿ *SUB-BOTS* (${conectados}/${lista.length} conectados)`)
      lista.forEach((sub, indice) => {
        const estado = sub.conectado ? "✅ Conectado" : "⏳ Reconectando"
        lineas.push(`> ${indice + 1}. +${sub.numero}`)
        lineas.push(`>    Estado: ${estado}`)
        lineas.push(`>    Tiempo: ${duracion(sub.segundos)}`)
        // El código NUNCA se muestra acá: cualquiera que escriba .bots lo
        // vería y podría robar la vinculación del sub-bot con otro celular.
        if (!sub.conectado && sub.codigo) lineas.push(">    🔒 Vinculación en curso (el código se envió por mensaje privado)")
      })
    }

    lineas.push("")
    lineas.push(`> 🧹 Borrar uno: *${ctx.prefix}delbot <número>*`)
    await m.reply(panel("BOTS ACTIVOS", lineas.join("\n")))
  }
}
