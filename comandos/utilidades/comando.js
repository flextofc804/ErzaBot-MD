import { panel } from "../../lib/handler.js"
import { ajustesGrupo } from "../../lib/db.js"

const ACCIONES_OFF = ["off", "desactivar", "apagar", "0"]
const ACCIONES_ON = ["on", "activar", "encender", "1"]

function limpiar(valor) {
  return String(valor || "").toLowerCase().replace(/^[#$%/&.!?;]+/, "").trim()
}

export default {
  command: ["comando", "cmd"],
  category: "utilidades",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Activa o desactiva comandos de forma global o por grupo",
  async execute(sock, m, args, ctx) {
    const accion = String(args[0] || "").toLowerCase()
    const objetivo = limpiar(args[1])
    const globales = Array.isArray(ctx.db.settings.comandosOff) ? ctx.db.settings.comandosOff : []
    const locales = m.isGroup ? ajustesGrupo(m.chat).comandosOff || [] : []

    if (["lista", "listar", "estado"].includes(accion)) {
      await m.reply(
        panel(
          "COMANDOS DESACTIVADOS",
          [
            `> 🌐 Globales: ${globales.length ? globales.map((c) => ctx.prefix + c).join(", ") : "ninguno"}`,
            m.isGroup ? `> 👥 En este grupo: ${locales.length ? locales.map((c) => ctx.prefix + c).join(", ") : "ninguno"}` : "",
            "",
            `> Desactivar: ${ctx.prefix}comando off sticker`,
            `> Reactivar: ${ctx.prefix}comando on sticker`
          ]
            .filter(Boolean)
            .join("\n")
        )
      )
      return
    }

    if (!ACCIONES_OFF.includes(accion) && !ACCIONES_ON.includes(accion)) {
      await m.reply(
        panel(
          "COMANDOS",
          [
            `> ${ctx.prefix}comando off <comando> ▸ desactivarlo`,
            `> ${ctx.prefix}comando on <comando> ▸ volver a activarlo`,
            `> ${ctx.prefix}comando lista ▸ ver los desactivados`,
            "",
            "> El dueño desactiva en todos los grupos; un admin solo en el suyo."
          ].join("\n")
        )
      )
      return
    }

    if (!objetivo) {
      await m.reply(panel("¿QUÉ COMANDO GESTIONAMOS?", `> Uso de comando: \`${ctx.prefix}comando\` off/on + nombre\n> Ejemplo: *${ctx.prefix}comando* off ${ctx.comandos[0] || "menu"}`))
      return
    }

    if (!ctx.comandos.includes(objetivo)) {
      await m.reply(panel("NO EXISTE", `> El comando ${objetivo} no está cargado en este bot`))
      return
    }

    if (objetivo === "comando" || objetivo === "cmd") {
      await m.reply(panel("NO PERMITIDO", "> No puedo desactivar el comando que administra a los demás 🔒"))
      return
    }

    if (!m.esOwner && !m.esAdmin) {
      await m.reply(panel("SOLO ADMINS", "> Necesitás ser admin para cambiar los comandos 🔒"))
      return
    }

    const apagar = ACCIONES_OFF.includes(accion)

    if (m.esOwner) {
      const conjunto = new Set(globales)
      if (apagar) conjunto.add(objetivo)
      else conjunto.delete(objetivo)
      ctx.db.settings.comandosOff = [...conjunto]
      ctx.guardarDB()
      await m.reply(
        panel(
          apagar ? "COMANDO DESACTIVADO" : "COMANDO ACTIVADO",
          `> ${ctx.prefix}${objetivo} ${apagar ? "queda desactivado en TODOS los grupos" : "vuelve a funcionar en todos los grupos"}`
        )
      )
      return
    }

    if (!m.isGroup) {
      await m.reply(panel("SOLO EN GRUPOS", "> Un admin solo puede cambiar comandos dentro de su grupo 🚫"))
      return
    }

    const ajustes = ajustesGrupo(m.chat)
    const conjuntoLocal = new Set(ajustes.comandosOff || [])
    if (apagar) conjuntoLocal.add(objetivo)
    else conjuntoLocal.delete(objetivo)
    ajustes.comandosOff = [...conjuntoLocal]
    ctx.guardarDB()
    await m.reply(
      panel(
        apagar ? "COMANDO DESACTIVADO" : "COMANDO ACTIVADO",
        `> ${ctx.prefix}${objetivo} ${apagar ? "queda desactivado en ESTE grupo" : "vuelve a funcionar en ESTE grupo"}`
      )
    )
  }
}
