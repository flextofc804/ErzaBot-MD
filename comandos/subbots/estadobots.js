import { panel } from "../../lib/handler.js"
import { estadoInstancia } from "../../lib/db.js"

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
    if (!mgr?.listarTodos || !mgr?.estadoDetallado) {
      await m.reply(panel("SUB-BOTS", "> El gestor de sub-bots no está disponible en esta instancia"))
      return
    }
    const lista = mgr.listarTodos()
    if (!lista.length) {
      await m.reply(panel("SUB-BOTS · ESTADO", "> No hay ningún sub-bot vinculado"))
      return
    }
    const lineas = []
    for (const item of lista) {
      const num = item.numero
      const e = await mgr.estadoDetallado(num)
      if (e.cerrada) {
        lineas.push(`> ❌ +${num} · SESIÓN CERRADA por WhatsApp${e.codigoCierre ? ` (código ${e.codigoCierre})` : ""}`)
        lineas.push(`>    Hay que vincular de nuevo con: ${ctx.prefix}code ${num} · o borrar con ${ctx.prefix}delbot ${num}`)
        continue
      }
      if (e.pausado) {
        lineas.push(`> ⏸️ +${num} · pausado (encendelo con ${ctx.prefix}prenderbot ${num})`)
        continue
      }
      if (e.conectado) lineas.push(`> ✅ +${num} · conectado${e.presenciaOk === false ? " (presencia con error)" : ""}`)
      else if (e.estado === "conflicto") lineas.push(`> ❌ +${num} · conflicto: sesión abierta en otro lado (código ${e.codigoCierre || 440})`)
      else if (e.codigo) lineas.push(`> 🔑 +${num} · esperando vinculación (código pedido)`)
      else if (e.estado === "reconectando") lineas.push(`> 🔄 +${num} · reconectando${e.codigoCierre ? ` (código ${e.codigoCierre})` : ""}`)
      else if (e.estado === "cerrado") lineas.push(`> ❌ +${num} · cerrado${e.codigoCierre ? ` (código ${e.codigoCierre})` : ""}`)
      else if (e.conProceso) lineas.push(`> 🟡 +${num} · conectando...`)
      else lineas.push(`> ❌ +${num} · desconectado (sin proceso activo)`)
      lineas.push(`>    Último mensaje: ${hace(e.ultimoMensaje)} · Última respuesta: ${hace(e.ultimaRespuesta)}`)
      lineas.push(`>    Sesión guardada: ${hace(e.sesionGuardada)} · ↻ reconexiones: ${e.reconexiones || 0} · último error: ${textoError(e.ultimoError)}`)
      const est = estadoInstancia(num)
      const apagados = Object.keys(est.gruposOff || {}).length
      const comandosOff = Array.isArray(est.comandosOff) ? est.comandosOff.length : 0
      const nombres = e.grupos.slice(0, 3).map((g) => g.subject || g.id).join(", ")
      lineas.push(`>    Grupos: ${e.grupos.length} (apagado en ${apagados}) · comandos apagados: ${comandosOff}${nombres ? ` — ${nombres}${e.grupos.length > 3 ? ", ..." : ""}` : ""}`)
    }
    lineas.push(`> Reiniciar uno: ${ctx.prefix}reiniciarbot <número>`)
    await m.reply(panel("SUB-BOTS · ESTADO", lineas.join("\n")))
  }
}
