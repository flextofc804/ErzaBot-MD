import { estadoInstancia } from "../../lib/db.js"

const TOP = "┌─💙 𝗝𝗨𝗩𝗜𝗔𝗕𝗢𝗧-𝗠𝗗"
const BOTTOM = "└─⬇️ 𝗝𝗨𝗩𝗜𝗔𝗕𝗢𝗧-𝗠𝗗"

const GRUPOS = [
  { clave: "conectado", titulo: "✅ 𝗖𝗢𝗡𝗘𝗖𝗧𝗔𝗗𝗢𝗦" },
  { clave: "reconectando", titulo: "🔄 𝗥𝗘𝗖𝗢𝗡𝗘𝗖𝗧𝗔𝗡𝗗𝗢" },
  { clave: "conectando", titulo: "⏳ 𝗖𝗢𝗡𝗘𝗖𝗧𝗔𝗡𝗗𝗢" },
  { clave: "conflicto", titulo: "⚠️ 𝗖𝗢𝗡𝗙𝗟𝗜𝗖𝗧𝗢" },
  { clave: "sesion_muerta", titulo: "❌ 𝗦𝗘𝗦𝗜𝗢́𝗡 𝗠𝗨𝗘𝗥𝗧𝗔" },
  { clave: "pausado", titulo: "⏸️ 𝗣𝗔𝗨𝗦𝗔𝗗𝗢𝗦" },
  { clave: "desconectado", titulo: "⚫ 𝗗𝗘𝗦𝗖𝗢𝗡𝗘𝗖𝗧𝗔𝗗𝗢𝗦" }
]

function duracion(segundos) {
  const total = Math.max(0, Math.floor(Number(segundos) || 0))
  const horas = Math.floor(total / 3600)
  const minutos = Math.floor((total % 3600) / 60)
  const segundosRestantes = total % 60
  if (horas > 0) return `${horas}h ${minutos}m`
  if (minutos > 0) return `${minutos}m ${segundosRestantes}s`
  return `${segundosRestantes}s`
}

function hace(ms) {
  if (!ms) return "nunca"
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000))
  if (s < 60) return `hace ${s} s`
  const m = Math.round(s / 60)
  if (m < 60) return `hace ${m} min`
  const h = Math.round(m / 60)
  if (h < 48) return `hace ${h} h`
  return `hace ${Math.round(h / 24)} días`
}

function textoError(ultimoError) {
  if (!ultimoError) return "sin errores"
  const cod = ultimoError.codigo !== null && ultimoError.codigo !== undefined ? `código ${ultimoError.codigo}` : "sin código"
  const hora = ultimoError.t ? hace(ultimoError.t) : `hora ${ultimoError.hora || "?"}`
  return `${hora} (${cod}${ultimoError.motivo ? ` · ${ultimoError.motivo}` : ""})`
}

function grupoDe(e) {
  const estado = String(e?.estado || "").toLowerCase()
  if (e?.pausado) return "pausado"
  if (e?.cerrada || estado === "cerrada" || estado === "sesion_muerta") return "sesion_muerta"
  if (e?.conectado || estado === "conectado" || estado === "abierto") return "conectado"
  if (estado === "reconectando") return "reconectando"
  if (estado === "conectando") return "conectando"
  if (estado === "conflicto") return "conflicto"
  return "desconectado"
}

function emojiPrincipal(principal) {
  if (principal?.conectado) return "✅"
  const estado = String(principal?.estado || "").toLowerCase()
  if (estado === "reconectando") return "🔄"
  if (estado === "conectando") return "⏳"
  if (estado === "conflicto") return "⚠️"
  if (estado === "sesion_muerta" || estado === "cerrada" || estado === "cerrado") return "❌"
  return "⚫"
}

function detalleCorto(clave, e) {
  if (clave === "conectado") return `· ${duracion(e.conectadoDesde ? (Date.now() - e.conectadoDesde) / 1000 : 0)}`
  if (clave === "reconectando") {
    const tiempo = `hace ${e.estadoDesde ? duracion((Date.now() - e.estadoDesde) / 1000) : "0s"}`
    const reintentos = Number(e.intentos) || 0
    return reintentos > 0 ? `· ${tiempo} · ${reintentos} ${reintentos === 1 ? "reintento" : "reintentos"}` : `· ${tiempo}`
  }
  if (clave === "conectando") return `· hace ${e.estadoDesde ? duracion((Date.now() - e.estadoDesde) / 1000) : "0s"}`
  if (clave === "sesion_muerta") return `· ${e.codigoCierre ?? "sin código"}`
  if (clave === "conflicto") return `· ${e.codigoCierre ?? 440}`
  if (clave === "pausado") return "· pausado"
  return "· sin conexión"
}

// Solo dueño: estado de cada sub-bot (conectado, último mensaje, última
// respuesta, reconexiones, último error y en cuántos grupos está apagado).
export default {
  command: ["estadobots", "subbotsestado", "estadosubbots", "botsestado"],
  category: "subbots",
  group: false,
  admin: false,
  botAdmin: false,
  owner: true,
  soloPrincipal: true,
  description: "Muestra el estado de cada sub-bot: conectado, últimos mensajes y grupos",
  async execute(sock, m, args, ctx) {
    const mgr = ctx.subbotManager
    const prefix = ctx.prefix || "."
    if (!mgr?.listarTodos || !mgr?.estadoDetallado) {
      await m.reply([TOP, "├ 🤖 𝗦𝗨𝗕-𝗕𝗢𝗧𝗦 · 𝗗𝗘𝗧𝗔𝗟𝗟𝗘", "├", "├ El gestor de sub-bots no está disponible en esta instancia", BOTTOM].join("\n"))
      return
    }
    const lista = mgr.listarTodos()
    const principal = typeof mgr.estadoPrincipal === "function" ? mgr.estadoPrincipal() : null
    const lineas = [TOP, "├ 🤖 𝗦𝗨𝗕-𝗕𝗢𝗧𝗦 · 𝗗𝗘𝗧𝗔𝗟𝗟𝗘", "├"]
    if (principal) {
      const numeroP = principal.numero || "desconocido"
      const tiempoP = principal.conectado ? ` ${duracion(principal.segundos)}` : ""
      lineas.push(`├ 👑 Principal: +${numeroP} ${emojiPrincipal(principal)}${tiempoP}`)
    }
    if (!lista.length) {
      lineas.push("├")
      lineas.push("├ ✨ No hay sub-bots vinculados todavía")
      lineas.push(`├ 💡 Vinculá uno con ${prefix}code <número>`)
      lineas.push(BOTTOM)
      await m.reply(lineas.join("\n"))
      return
    }
    const detallados = []
    for (const item of lista) {
      const e = await mgr.estadoDetallado(item.numero)
      detallados.push(e)
    }
    const conectados = detallados.filter((e) => grupoDe(e) === "conectado").length
    lineas.push(`├ 📊 Conectados: ${conectados}/${detallados.length}`)

    let numero = 0
    for (const grupo of GRUPOS) {
      const items = detallados.filter((e) => grupoDe(e) === grupo.clave)
      if (!items.length) continue
      lineas.push("├")
      lineas.push(`├ ${grupo.titulo}`)
      for (const e of items) {
        numero += 1
        lineas.push(`├ ${numero}. +${e.numero} ${detalleCorto(grupo.clave, e)}`)
        if (grupo.clave === "sesion_muerta") {
          if (e.motivoMuerta === "sesion_danada") {
            lineas.push(e.ultimoError ? `├     Sesión dañada tras varios intentos · último error: ${textoError(e.ultimoError)}` : `├     Sesión dañada tras varios intentos · código ${e.codigoCierre ?? 500}`)
          } else {
            lineas.push(e.ultimoError ? `├     Último error: ${textoError(e.ultimoError)}` : `├     Sesión cerrada por WhatsApp (código ${e.codigoCierre ?? 401})`)
          }
          continue
        }
        if (grupo.clave === "pausado") continue
        lineas.push(`├     Último mensaje: ${hace(e.ultimoMensaje)} · Última respuesta: ${hace(e.ultimaRespuesta)}`)
        lineas.push(`├     Sesión guardada: ${hace(e.sesionGuardada)} · ↻ reconexiones: ${e.reconexiones || 0} · último error: ${textoError(e.ultimoError)}`)
        const est = estadoInstancia(e.numero)
        const apagados = Object.keys(est.gruposOff || {}).length
        const comandosOff = Array.isArray(est.comandosOff) ? est.comandosOff.length : 0
        const nombres = e.grupos.slice(0, 3).map((g) => g.subject || g.id).join(", ")
        lineas.push(`├     Grupos: ${e.grupos.length} (apagado en ${apagados}) · comandos apagados: ${comandosOff}${nombres ? ` — ${nombres}${e.grupos.length > 3 ? ", ..." : ""}` : ""}`)
      }
    }
    lineas.push("├")
    lineas.push(`├ 💡 Revincular: ${prefix}code <número>`)
    lineas.push(`├ 🗑️ Borrar: ${prefix}delbot <número>`)
    lineas.push(`├ 🔁 Reiniciar uno: ${prefix}reiniciarbot <número>`)
    lineas.push(BOTTOM)
    await m.reply(lineas.join("\n"))
  }
}
