import { ajustesGrupo, registrarMapaLid, grupoApagadoEnInstancia } from "./db.js"
import { logError, logSistema } from "./logger.js"
import { enviarBienvenida, enviarDespedida } from "./bienvenida.js"
import { resolverParticipante } from "./participante.js"

function jidDe(participanteRaw) {
  return typeof participanteRaw === "string"
    ? participanteRaw
    : (participanteRaw?.id || participanteRaw?.jid || participanteRaw?.participant || String(participanteRaw || ""))
}

// Aviso de ascenso y descenso de admin. Va SIEMPRE activo: no hay ajuste para
// apagarlo, se manda en todos los grupos.
async function avisarCambioAdmin(sock, grupo, autorRaw, participantesRaw, accion, meta) {
  const subio = accion === "promote"
  const [perfiles, perfilAutor] = await Promise.all([
    Promise.all(
      participantesRaw.map((p) =>
        resolverParticipante(sock, grupo, p, meta).catch(() => null)
      )
    ),
    autorRaw ? resolverParticipante(sock, grupo, autorRaw, meta).catch(() => null) : Promise.resolve(null)
  ])
  const validos = perfiles.filter((perfil) => perfil?.etiquetaMencion)
  if (!validos.length) return
  const menciones = []
  const sumarMenciones = (perfil) => {
    if (!perfil) return
    for (const jid of perfil.menciones || [perfil.jidMencion]) {
      if (jid && !menciones.includes(jid)) menciones.push(jid)
    }
  }
  validos.forEach(sumarMenciones)
  sumarMenciones(perfilAutor)
  const lineas = []
  lineas.push(subio ? "╭─〔 👑 *NUEVO ADMIN* 〕" : "╭─〔 🚫 *ADMIN QUITADO* 〕")
  for (const perfil of validos) {
    lineas.push(`│ 👤 @${perfil.etiquetaMencion} ${subio ? "ahora es *admin* 👑" : "ya *no es admin* 🚫"}`)
  }
  const etiquetaAutor = perfilAutor?.etiquetaMencion || (autorRaw ? jidDe(autorRaw).split("@")[0].split(":")[0] : "")
  lineas.push(`│ 🛠️ Lo hizo » ${etiquetaAutor ? `@${etiquetaAutor}` : "el dueño del grupo"}`)
  lineas.push("╰───────────────⟮ ⚠️ ⟕")
  try {
    await sock.sendMessage(grupo, { text: lineas.join("\n"), mentions: menciones })
  } catch (error) {
    logError("GRUPO", error, "aviso-admin")
  }
}

function idInstanciaDe(instancia) {
  const m = String(instancia || "").match(/^SUB-BOT\s*\+(\d+)/i)
  return m ? m[1] : "principal"
}


const despedidasRecientes = new Map()

function claveDespedida(grupo, participante) {
  return `${String(grupo || "")}|${String(participante || "").replace(/[^0-9]/g, "")}`
}

export function marcarDespedidaEnviada(grupo, participante) {
  despedidasRecientes.set(claveDespedida(grupo, participante), Date.now())
  // Limpieza suave.
  const ahora = Date.now()
  for (const [k, ts] of despedidasRecientes) {
    if (ahora - ts > 30000) despedidasRecientes.delete(k)
  }
}

export function despedidaYaEnviada(grupo, participante) {
  const clave = claveDespedida(grupo, participante)
  const ts = despedidasRecientes.get(clave)
  if (!ts) return false
  if (Date.now() - ts > 30000) {
    despedidasRecientes.delete(clave)
    return false
  }
  return true
}

export function registrarEventosGrupo(sock, instancia = "BOT") {
  // Cuando WhatsApp comparte el teléfono de una cuenta @lid (nombre de usuario),
  // se guarda la relación LID -> teléfono para resolver el número real después.
  try {
    sock.ev.on("chats.phoneNumberShare", (datos) => {
      try {
        if (datos?.lid && datos?.jid) registrarMapaLid(datos.lid, datos.jid)
      } catch {}
    })
  } catch {}

  // Fotos/videos de "una sola vez": solo el bot principal, 100% silencioso.
  // Se carga de forma dinámica para no romper el arranque si el archivo falta.
  if (instancia === "BOT PRINCIPAL") {
    import("./viewonce-captura.js")
      .then(({ registrarViewOnce }) => {
        try {
          registrarViewOnce?.(sock, { logError, logSistema })
        } catch {}
      })
      .catch(() => {})
  }

  sock.ev.on("group-participants.update", async (update) => {
    const { id, participants, action, author } = update || {}
    if (!id || !Array.isArray(participants) || participants.length === 0) return

    // Si el bot esta apagado en ese grupo, no manda nada automatico ahi:
    // ni bienvenida, ni despedida, ni avisos de admin.
    if (grupoApagadoEnInstancia(idInstanciaDe(instancia), id)) return

    // Ascensos y bajadas de admin: aviso obligatorio, sin ajuste que lo apague.
    if (action === "promote" || action === "demote") {
      try {
        logSistema(`[${instancia}] ${action === "promote" ? "ascenso" : "descenso"} de admin en ${id}`)
        let metaAdmin = null
        try {
          metaAdmin = await sock.groupMetadata(id)
        } catch {}
        await avisarCambioAdmin(sock, id, author, participants, action, metaAdmin)
      } catch (error) {
        logError(instancia, error, "aviso-admin")
      }
      return
    }

    if (action !== "add" && action !== "remove") return

    // Solo el bot oficial manda bienvenida/despedida para evitar spam de los
    // sub-bots en los grupos.
    if (instancia !== "BOT PRINCIPAL") return

    const ajustes = ajustesGrupo(id)
    if (action === "add" && ajustes.welcome === false) return
    if (action === "remove" && !ajustes.goodbye) {
      console.log("[eventos-grupo] despedida desactivada en", id)
      return
    }

    let meta = null
    try {
      meta = await sock.groupMetadata(id)
    } catch {}

    const botDigitos = String(sock?.user?.id || "").replace(/[^0-9]/g, "")
    for (const participanteRaw of participants) {
      if (!jidDe(participanteRaw)) continue
      // El bot no se despide a si mismo.
      if (action === "remove" && botDigitos && String(jidDe(participanteRaw) || "").replace(/[^0-9]/g, "") === botDigitos) continue
      if (action === "remove" && despedidaYaEnviada(id, jidDe(participanteRaw))) continue
      const nombre = typeof participanteRaw === "object"
        ? (participanteRaw?.name || participanteRaw?.notify || participanteRaw?.verifiedName || "")
        : ""
      try {
        if (action === "add") {
          await enviarBienvenida(sock, id, participanteRaw, { ...ajustes, meta, nombre })
        } else {
          if (despedidaYaEnviada(id, jidDe(participanteRaw))) continue
          marcarDespedidaEnviada(id, jidDe(participanteRaw))
          await enviarDespedida(sock, id, participanteRaw, { ...ajustes, meta, nombre, expulsado: Boolean(author) })
        }
      } catch (error) {
        logError(instancia, error, action === "add" ? "bienvenida" : "despedida")
      }
    }
  })
}
