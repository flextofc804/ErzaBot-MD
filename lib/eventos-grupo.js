import { ajustesGrupo } from "./db.js"
import { logError, logSistema } from "./logger.js"
import { enviarBienvenida, enviarDespedida } from "./bienvenida.js"

export function registrarEventosGrupo(sock, instancia = "BOT") {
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

    for (const participante of participants) {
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
