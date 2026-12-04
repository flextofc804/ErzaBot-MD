import { ajustesGrupo } from "./db.js"
import { logError, logSistema } from "./logger.js"
import { enviarBienvenida, enviarDespedida } from "./bienvenida.js"
import { procesarMensaje } from "./handler.js"

export function registrarEventosGrupo(sock, instancia = "BOT") {
  // MENSAJES PROPIOS: lo que escribis desde otro dispositivo de la MISMA
  // cuenta (tu celular mandandole un comando al bot) llega a Baileys como
  // messages.upsert con type "append", no "notify". El listener de index.js
  // descarta todo lo que no sea "notify", asi que el mensaje se ve en el chat
  // con doble tilde pero el bot nunca lo procesa. Aca se procesan esos
  // mensajes propios (fromMe). El anti-duplicado de handler.js evita que se
  // conteste dos veces si el mismo mensaje llegara por los dos caminos.
  sock.ev.on("messages.upsert", (evento) => {
    const tipo = evento?.type
    try {
      logSistema(`upsert: tipo=${tipo} mensajes=${(evento?.messages || []).length}`)
    } catch {}
    if (tipo !== "append") return
    for (const mensaje of evento.messages || []) {
      if (!mensaje?.key?.fromMe) continue
      procesarMensaje(sock, mensaje, { instancia }).catch((error) => {
        try {
          logError(instancia, error, "messages.append")
        } catch {}
      })
    }
  })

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
