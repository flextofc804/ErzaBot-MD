import { panel, variantesJid, digitosJid } from "../../lib/handler.js"
import { ajustesGrupo, numerosOwner } from "../../lib/db.js"

function digitos(valor) {
  return String(valor ?? "")
    .split("@")[0]
    .split(":")[0]
    .replace(/[^0-9]/g, "")
}

// Solo el dueño real del bot (config.js + settings.owners) puede prender o
// apagar los sub-bots del grupo: ni los admins del grupo ni quien vinculó un
// sub-bot cuentan acá, aunque el handler los trate como dueños del sub-bot.
function esDuenoDelBot(m) {
  const duenos = numerosOwner()
  if (!duenos.size) return false
  if (duenos.has(digitosJid(m.senderNumber))) return true
  const clave = m.mensaje?.key || {}
  return [...variantesJid([m.sender, clave.participant, clave.participantPn, clave.senderPn, clave.participantAlt])]
    .map(digitosJid)
    .some((jid) => duenos.has(jid))
}

// Sub-bots activos en el bot y cuáles de ellos están en este grupo, para avisar
// si activás el modo y no hay ninguno (así no te quedás sin respuestas).
function subbotsEnGrupo(ctx, meta) {
  try {
    const gestor = ctx?.subbotManager
    const lista = typeof gestor?.listar === "function" ? gestor.listar() : []
    const activos = lista
      .map((s) => ({ numero: digitos(s?.numero), conectado: Boolean(s?.conectado) }))
      .filter((s) => s.numero)
    const participantes = (meta?.participants || [])
      .flatMap((p) => [p?.id, p?.phoneNumber, p?.lid])
      .map(digitos)
      .filter(Boolean)
    return {
      activos,
      enGrupo: activos.filter((s) => participantes.includes(s.numero))
    }
  } catch {
    return { activos: [], enGrupo: [] }
  }
}

export default {
  command: ["subbots", "subbot"],
  category: "grupos",
  group: true,
  admin: false,
  botAdmin: false,
  owner: true,
  description: "Deja responder a los sub-bots del grupo o solo al bot oficial",
  async execute(sock, m, args, ctx) {
    if (!esDuenoDelBot(m)) {
      await m.reply(
        panel(
          "SOLO EL DUEÑO",
          [
            "> Prender y apagar los sub-bots del grupo",
            "> lo maneja únicamente el dueño del bot 🔒",
            "> Ni los admins ni quien vinculó un sub-bot",
            "> pueden cambiarlo.",
            "",
            `> Ver el modo actual: *${ctx.prefix}subbots*`
          ].join("\n")
        )
      )
      return
    }
    const ajustes = ajustesGrupo(m.chat)
    const accion = String(args[0] || "").toLowerCase().trim()
    const meta = await ctx.obtenerMeta(m.chat).catch(() => null)
    const { activos, enGrupo } = subbotsEnGrupo(ctx, meta)
    const describir = (lista) =>
      lista.map((s) => `> 🤖 +${s.numero} ${s.conectado ? "✅ en línea" : "⚠️ sin conexión"}`).join("\n")
    const listaTexto = enGrupo.length
      ? describir(enGrupo)
      : activos.length
        ? `${describir(activos)}\n> ⚠️ Activos en el bot, pero no los pude confirmar en este grupo`
        : "> ⚠️ No hay ningún sub-bot activo ahora mismo"

    if (["on", "activar", "prender", "1"].includes(accion)) {
      ajustes.subbots = "on"
      ctx.guardarDB()
      await m.reply(
        panel(
          "SUB-BOTS ACTIVADOS",
          [
            "> Desde ahora responden los sub-bots 🤖",
            "> y el bot oficial también sigue contestando 👑",
            "> O sea: los dos responden en este grupo.",
            "",
            "> 📋 Sub-bots en el grupo:",
            listaTexto,
            "",
            `> Que conteste solo el oficial: *${ctx.prefix}subbots off*`
          ].join("\n")
        )
      )
      return
    }

    if (["off", "desactivar", "apagar", "0"].includes(accion)) {
      ajustes.subbots = "off"
      ctx.guardarDB()
      await m.reply(
        panel(
          "SUB-BOTS DESACTIVADOS",
          [
            "> En este grupo responde solamente",
            "> el bot oficial 👑",
            "> Los sub-bots no contestan nada, ni",
            "> siquiera si el oficial no está.",
            "",
            "> 📋 Sub-bots en el grupo:",
            listaTexto,
            "",
            `> Volver a activarlos: *${ctx.prefix}subbots on*`
          ].join("\n")
        )
      )
      return
    }

    if (["auto", "reset", "default", "automatico", "automático"].includes(accion)) {
      ajustes.subbots = ""
      ctx.guardarDB()
      await m.reply(
        panel(
          "MODO AUTOMÁTICO",
          [
            "> Vuelve el comportamiento de siempre ⚙️",
            "> Si el bot oficial está en el grupo,",
            "> los sub-bots se quedan callados.",
            "> Si el oficial no está, responden ellos.",
            "",
            `> Activar: *${ctx.prefix}subbots on*`,
            `> Desactivar: *${ctx.prefix}subbots off*`
          ].join("\n")
        )
      )
      return
    }

    const estado =
      ajustes.subbots === "on"
        ? "Sub-bots + oficial 🤖👑"
        : ajustes.subbots === "off"
          ? "Solo bot oficial 👑"
          : "Automático ⚙️"

    await m.reply(
      panel(
        "MODO SUB-BOTS",
        [
          `> Grupo: ${m.groupName || "este grupo"}`,
          `> Modo: *${estado}*`,
          "",
          "> 📋 Sub-bots detectados:",
          listaTexto,
          "",
          `> Activar: *${ctx.prefix}subbots on*`,
          `> Desactivar: *${ctx.prefix}subbots off*`,
          `> Automático: *${ctx.prefix}subbots auto*`
        ].join("\n")
      )
    )
  }
}
