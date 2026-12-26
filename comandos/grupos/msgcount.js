import { resumenGrupo, DIAS_TOP } from "../../lib/msgcount.js"

// .msgcount / .count / .mensajes
// Cuenta los mensajes y comandos de una persona en el grupo (últimos 7 días).
// Sin argumentos cuenta a quien escribe; también acepta @mención, responder
// a su mensaje o escribir su número.

function digitos(valor) {
  return String(valor ?? "").replace(/[^0-9]/g, "")
}

function numeroBonito(valor) {
  try {
    return Number(valor || 0).toLocaleString("es-AR")
  } catch {
    return String(Number(valor) || 0)
  }
}

function mensajesTexto(valor) {
  const numero = Number(valor) || 0
  return `${numeroBonito(numero)} ${numero === 1 ? "mensaje" : "mensajes"}`
}

function comandosTexto(valor) {
  const numero = Number(valor) || 0
  return `${numeroBonito(numero)} ${numero === 1 ? "comando" : "comandos"}`
}

function mencionDe(participantes, jidGuardado) {
  const buscado = digitos(jidGuardado)
  const hallado = participantes.find((p) =>
    [p?.id, p?.lid, p?.phoneNumber, p?.jid, p?.userJid].some((valor) => valor && digitos(valor) === buscado)
  ) || null
  const jid = hallado?.id || jidGuardado
  return { jid, etiqueta: digitos(jid) || buscado }
}

export default {
  command: ["msgcount", "count", "messages", "mensajes"],
  category: "grupos",
  group: true,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Cuenta los mensajes de una persona en el grupo (últimos 7 días)",
  async execute(sock, m, args, ctx) {
    const from = m.chat
    const prefix = m.prefix || ctx.prefix || "."
    let meta = null
    try {
      meta = await ctx.obtenerMeta(from)
    } catch {}
    const participantes = Array.isArray(meta?.participants) ? meta.participants : []

    // De quién queremos el conteo: mención, respuesta, número o uno mismo.
    let objetivo = m.sender
    let etiquetaFija = ""
    if (Array.isArray(m.mentioned) && m.mentioned.length) {
      objetivo = m.mentioned[0]
    } else if (m.citado) {
      objetivo = m.citado
    } else if (String(args?.[0] || "").trim()) {
      const buscado = digitos(args[0])
      if (buscado.length >= 8 && buscado.length <= 15) {
        const hallado = participantes.find((p) =>
          [p?.id, p?.lid, p?.phoneNumber, p?.jid, p?.userJid].some((valor) => valor && digitos(valor) === buscado)
        )
        objetivo = hallado?.id || `${buscado}@s.whatsapp.net`
        etiquetaFija = buscado
      } else {
        await m.reply(
          `> Uso: *${prefix}msgcount* (tu conteo), *${prefix}msgcount @persona* o responde a su mensaje`
        )
        return
      }
    }

    const buscado = digitos(objetivo)
    const resumen = resumenGrupo(from, DIAS_TOP, ctx.db)
    const registro = resumen.porUsuario.find((u) => digitos(u.jid) === buscado) || null
    const puesto = registro ? resumen.porUsuario.indexOf(registro) + 1 : 0
    const { jid, etiqueta } = etiquetaFija
      ? { jid: objetivo, etiqueta: etiquetaFija }
      : mencionDe(participantes, objetivo)

    const lineas = [
      "ʚ 📊 CONTADOR DE MENSAJES ɞ",
      "──────────────────────────",
      `👤 @${etiqueta}`,
      `📅 Últimos ${DIAS_TOP} días`,
      `💬 ${mensajesTexto(registro?.mensajes || 0)}`,
      `⚡ ${comandosTexto(registro?.comandos || 0)}`,
      puesto ? `📈 Puesto #${puesto} de ${resumen.porUsuario.length} activos` : "📈 Sin puesto todavía",
      "──────────────────────────",
      `💬 En el grupo hubo ${mensajesTexto(resumen.total)} en total`
    ]

    await m.reply(lineas.join("\n"), { mentions: [jid] })
  }
}
