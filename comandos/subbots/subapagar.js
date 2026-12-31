import { panel, variantesJid, digitosJid, numeroBotOficial } from "../../lib/handler.js"
import { estadoInstancia, apagarGrupoInstancia, numerosOwner } from "../../lib/db.js"
import { soloDigitos } from "../../lib/subbotManager.js"

// Apaga UN solo sub-bot dentro de UN grupo, sin tocar a los demás.
//   .suboff <numero>  -> ese sub-bot deja de responder en este grupo
//   .suboff           -> muestra el estado de los sub-bots en este grupo
// Si en el grupo hay dos sub-bots, solo cambia el que se indica por número:
// el otro sigue respondiendo normal.

function esDuenoGlobal(m) {
  const duenos = numerosOwner()
  if (!duenos.size) return false
  if (duenos.has(digitosJid(m.senderNumber))) return true
  const clave = m.mensaje?.key || {}
  return [...variantesJid([m.sender, clave.participant, clave.participantPn, clave.senderPn, clave.participantAlt, clave.senderLid])]
    .map(digitosJid)
    .some((jid) => duenos.has(jid))
}

function oficialEnGrupo(meta) {
  const oficial = soloDigitos(numeroBotOficial() || "")
  if (!oficial) return false
  return (meta?.participants || [])
    .flatMap((p) => [p?.id, p?.phoneNumber, p?.lid])
    .map(soloDigitos)
    .filter(Boolean)
    .includes(oficial)
}

export default {
  command: ["suboff", "subapagar", "apagarsub"],
  category: "subbots",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  soloPrincipal: true,
  description: "Apaga un sub-bot solo en este grupo (.suboff <numero>)",
  async execute(sock, m, args, ctx) {
    const prefix = ctx.prefix || m.prefix || "."
    const propio = soloDigitos(ctx.numeroBot || "")
    const pedido = soloDigitos(args[0] || "")

    if (!m.isGroup) {
      if (!propio) {
        await m.reply(
          panel(
            "¿QUÉ SUB-BOT APAGAMOS?",
            [
              "> Este comando funciona dentro de un grupo 👥",
              `> Uso de comando: \`${prefix}suboff\` + número`,
              `> Ejemplo: *${prefix}suboff* 54xxxxxxx`
            ].join("\n")
          )
        )
      }
      return
    }

    // Si hay dos sub-bots en el grupo, solo actúa el sub-bot indicado.
    if (propio) {
      const meta = await ctx.obtenerMeta(m.chat).catch(() => null)
      if (oficialEnGrupo(meta)) return
      if (pedido && pedido !== propio) return
    }

    const permitido = esDuenoGlobal(m) || Boolean(propio && m.esOwner)
    if (!permitido) {
      await m.reply(
        panel(
          "SOLO EL DUEÑO",
          [
            "> Apagar sub-bots en este grupo",
            "> lo maneja únicamente el dueño 🔒",
            `> Ver estado: ${prefix}subbots`
          ].join("\n")
        )
      )
      return
    }

    const gestor = ctx.subbotManager
    let lista = []
    try {
      lista = typeof gestor?.listar === "function" ? gestor.listar() : []
    } catch {
      lista = []
    }
    const subbots = lista
      .map((s) => ({ numero: soloDigitos(s?.numero || ""), conectado: Boolean(s?.conectado) }))
      .filter((s) => s.numero)

    // Desde el bot oficial, sin número: mostrar estado de los sub-bots.
    if (!pedido && !propio) {
      const lineas = ["> Estado de los sub-bots en este grupo:"]
      if (!subbots.length) {
        lineas.push("> ⚠️ No hay sub-bots activos ahora mismo")
      } else {
        for (const s of subbots) {
          const apagadoAca = estadoInstancia(s.numero).gruposOff[m.chat] === true
          lineas.push(`> 🤖 +${s.numero} — ${apagadoAca ? "⏸ APAGADO en este grupo" : "✅ RESPONDE en este grupo"}`)
        }
      }
      lineas.push("")
      lineas.push(`> Apagar uno: ${prefix}suboff <numero>`)
      lineas.push(`> Prenderlo: ${prefix}subon <numero>`)
      await m.reply(panel("SUB-BOTS EN ESTE GRUPO", lineas.join("\n")))
      return
    }

    const objetivo = pedido || propio
    if (!propio && gestor && typeof gestor.listar === "function" && !subbots.some((s) => s.numero === objetivo)) {
      await m.reply(
        panel(
          "NO ENCONTRÉ ESE SUB-BOT",
          [
            `> No hay ningún sub-bot activo con el número +${objetivo}`,
            `> Ver la lista: ${prefix}bots`
          ].join("\n")
        )
      )
      return
    }

    const apagadoAca = estadoInstancia(objetivo).gruposOff[m.chat] === true
    if (apagadoAca) {
      await m.reply(
        panel(
          "SUB-BOT YA APAGADO",
          [
            `> +${objetivo} ya no responde en este grupo ⏸️`,
            `> Prenderlo: ${prefix}subon ${objetivo}`
          ].join("\n")
        )
      )
      return
    }

    apagarGrupoInstancia(objetivo, m.chat, true)
    try {
      ctx.guardarDB?.()
    } catch {}

    await m.reply(
      panel(
        "SUB-BOT APAGADO EN ESTE GRUPO",
        [
          `> +${objetivo} deja de responder en este grupo ⏸️`,
          "> Los demás bots del grupo siguen respondiendo ✅",
          "> La sesión NO se borra: solo queda callado acá.",
          `> Volver a prenderlo: ${prefix}subon ${objetivo}`
        ].join("\n")
      )
    )
  }
}
