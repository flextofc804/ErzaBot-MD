import { resumenGrupo, DIAS_TOP } from "../../lib/msgcount.js"

// .topcount / .topmessages / .topmensajes
// Muestra el top de personas que más hablaron en el grupo en los últimos 7 días,
// con un diseño de podio y barras.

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

function barra(parte, total) {
  const bloques = 12
  const llenos = total > 0 ? Math.max(1, Math.round((Number(parte) || 0) / total * bloques)) : 0
  return "▰".repeat(Math.min(bloques, llenos)) + "▱".repeat(Math.max(0, bloques - llenos))
}

// Usa el JID real del participante del grupo para que la mención funcione
// aunque WhatsApp mande a la persona como @lid.
function mencionDe(participantes, jidGuardado) {
  const buscado = digitos(jidGuardado)
  const hallado = participantes.find((p) =>
    [p?.id, p?.lid, p?.phoneNumber, p?.jid, p?.userJid].some((valor) => valor && digitos(valor) === buscado)
  ) || null
  const jid = hallado?.id || jidGuardado
  return { jid, etiqueta: digitos(jid) || buscado }
}

const MEDALLAS = ["🥇", "🥈", "🥉"]

export default {
  command: ["topcount", "topmessages", "topmsgcount", "topmensajes"],
  category: "grupos",
  group: true,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Top de mensajes del grupo en los últimos 7 días",
  async execute(sock, m, args, ctx) {
    const from = m.chat
    let meta = null
    try {
      meta = await ctx.obtenerMeta(from)
    } catch {}
    const participantes = Array.isArray(meta?.participants) ? meta.participants : []
    const resumen = resumenGrupo(from, DIAS_TOP, ctx.db)
    const top = resumen.porUsuario.slice(0, 10)

    if (!top.length) {
      await m.reply(
        [
          `ʚ 🏆 TOP DEL CHAT · ÚLTIMOS ${DIAS_TOP} DÍAS ɞ`,
          "──────────────────────────",
          "",
          "📭 Todavía no hay mensajes contados en este grupo.",
          "El contador arranca desde ahora: hablen un poco y vuelvan a probar."
        ].join("\n")
      )
      return
    }

    const maximo = Math.max(1, Number(top[0].mensajes) || 1)
    const lineas = [
      `ʚ 🏆 TOP DEL CHAT · ÚLTIMOS ${DIAS_TOP} DÍAS ɞ`,
      "──────────────────────────",
      ""
    ]
    const menciones = []
    top.forEach((usuario, indice) => {
      const { jid, etiqueta } = mencionDe(participantes, usuario.jid)
      menciones.push(jid)
      const medalla = MEDALLAS[indice] || `#${indice + 1}`
      const porcentaje = Math.round((Number(usuario.mensajes) || 0) / maximo * 100)
      lineas.push(`${medalla} @${etiqueta}`)
      lineas.push(`   💬 ${mensajesTexto(usuario.mensajes)} · ⚡ ${comandosTexto(usuario.comandos)}`)
      lineas.push(`   ${barra(usuario.mensajes, maximo)} ${porcentaje}%`)
      lineas.push("")
    })
    lineas.push("──────────────────────────")
    lineas.push(`👥 ${resumen.porUsuario.length} personas activas · 💬 ${mensajesTexto(resumen.total)}`)

    await m.reply(lineas.join("\n").trim(), { mentions: menciones })
  }
}
