import { resumenGrupo, DIAS_TOP } from "../../lib/msgcount.js"

// .topinactive / .topinactivos
// Muestra a los miembros del grupo que menos hablaron en los últimos 7 días.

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

export default {
  command: ["topinactive", "topinactivos", "topinactiveusers"],
  category: "grupos",
  group: true,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Muestra a los miembros del grupo que menos hablaron en los últimos 7 días",
  async execute(sock, m, args, ctx) {
    const from = m.chat
    let meta = null
    try {
      meta = await ctx.obtenerMeta(from)
    } catch {}
    const participantes = Array.isArray(meta?.participants) ? meta.participants : []
    if (!participantes.length) {
      await m.reply("> No pude leer los miembros del grupo 😕")
      return
    }

    const resumen = resumenGrupo(from, DIAS_TOP, ctx.db)
    const porDigitos = new Map()
    for (const usuario of resumen.porUsuario) {
      const clave = digitos(usuario.jid)
      if (!clave) continue
      const previo = porDigitos.get(clave)
      if (previo) {
        previo.mensajes += usuario.mensajes
        previo.comandos += usuario.comandos
      } else {
        porDigitos.set(clave, { ...usuario })
      }
    }

    const lista = []
    const vistos = new Set()
    for (const p of participantes) {
      const jid = p?.id
      if (!jid) continue
      const clave = digitos(jid)
      if (!clave || vistos.has(clave)) continue
      vistos.add(clave)
      // El contador puede estar guardado con el teléfono o con el @lid.
      const variantes = [p?.id, p?.lid, p?.phoneNumber, p?.jid, p?.userJid].map(digitos).filter(Boolean)
      const registro = variantes.map((v) => porDigitos.get(v)).find(Boolean) || { mensajes: 0, comandos: 0 }
      lista.push({
        jid,
        etiqueta: clave,
        mensajes: Number(registro.mensajes) || 0,
        comandos: Number(registro.comandos) || 0
      })
    }
    lista.sort((a, b) => a.mensajes - b.mensajes || a.comandos - b.comandos || a.etiqueta.localeCompare(b.etiqueta))
    const bottom = lista.slice(0, 10)
    if (!bottom.length) {
      await m.reply("> No encontré miembros para mostrar 😕")
      return
    }

    const lineas = [
      `ʚ 🌙 TOP INACTIVOS · ÚLTIMOS ${DIAS_TOP} DÍAS ɞ`,
      "──────────────────────────",
      ""
    ]
    bottom.forEach((usuario, indice) => {
      lineas.push(`#${indice + 1} @${usuario.etiqueta}`)
      lineas.push(
        usuario.mensajes === 0
          ? "   💤 Sin mensajes en este tiempo"
          : `   💬 ${mensajesTexto(usuario.mensajes)} · ⚡ ${comandosTexto(usuario.comandos)}`
      )
      lineas.push("")
    })
    lineas.push("──────────────────────────")
    lineas.push(`👥 ${lista.length} miembros en el grupo`)

    await m.reply(lineas.join("\n").trim(), { mentions: bottom.map((u) => u.jid) })
  }
}
