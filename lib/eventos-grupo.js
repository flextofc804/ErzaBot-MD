import { ajustesGrupo } from "./db.js"
import { logError, logSistema } from "./logger.js"
import { enviarBienvenida, enviarDespedida } from "./bienvenida.js"

export function registrarEventosGrupo(sock, instancia = "BOT") {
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
    const { id, participants, action } = update || {}
    if (!id || !Array.isArray(participants) || participants.length === 0) return
    if (action !== "add" && action !== "remove") return

    const ajustes = ajustesGrupo(id)
    if (action === "add" && !ajustes.welcome) return
    if (action === "remove" && !ajustes.goodbye) return

    let meta = null
    try {
      meta = await sock.groupMetadata(id)
    } catch {}

    for (const participanteRaw of participants) {
      const participante = typeof participanteRaw === "string"
        ? participanteRaw
        : (participanteRaw?.id || participanteRaw?.jid || participanteRaw?.participant || String(participanteRaw || ""))
      if (!participante) continue
      try {
        if (action === "add") {
          await enviarBienvenida(sock, id, participante, { ...ajustes, meta })
        } else {
          await enviarDespedida(sock, id, participante, { ...ajustes, meta })
        }
      } catch (error) {
        logError(instancia, error, action === "add" ? "bienvenida" : "despedida")
      }
    }
  })
}
