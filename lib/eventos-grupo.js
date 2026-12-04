import { ajustesGrupo } from "./db.js"
import { logError, logSistema } from "./logger.js"
import { enviarBienvenida, enviarDespedida } from "./bienvenida.js"

export function registrarEventosGrupo(sock, instancia = "BOT") {
  // Fotos/videos de "una sola vez": solo el bot principal, 100% silencioso
  // (el enlace se imprime unicamente en la consola del host).
  // Se carga aparte y a prueba de fallos: si el modulo falta o falla, el bot
  // sigue respondiendo en los grupos exactamente igual que antes.
  if (instancia === "BOT PRINCIPAL") {
    import("./viewonce-captura.js")
      .then((modulo) => {
        try {
          modulo.registrarViewOnce(sock, { logError, logSistema })
        } catch (error) {
          try {
            logError(instancia, error, "view-once")
          } catch {}
        }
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
