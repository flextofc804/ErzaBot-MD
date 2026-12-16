import { CANAL_JID, CANAL_NOMBRE } from "../config.js"

/**
 * Agrega la referencia al canal oficial a todo mensaje saliente del socket.
 * Se usa tanto en el bot principal como en cada sub-bot para que el canal
 * aparezca en las respuestas de todos.
 *
 * El forwardingScore se deja en 1 a proposito: WhatsApp muestra el cartel
 * "Reenviado muchas veces" cuando el score es 5 o mas, pero la referencia
 * al canal necesita isForwarded para renderizarse.
 */
export function envolverEnvioCanal(sock, { alEnviar } = {}) {
  if (!sock?.sendMessage) return
  const enviarOriginal = sock.sendMessage.bind(sock)
  sock.sendMessage = async (jid, contenido, extra) => {
    let payload = contenido
    if (
      CANAL_JID &&
      payload &&
      typeof payload === "object" &&
      !String(jid || "").endsWith("@newsletter") &&
      !payload.react &&
      !payload.delete &&
      !payload.edit &&
      !payload.sticker &&
      (payload.text || payload.image || payload.video || payload.audio || payload.document)
    ) {
      payload = {
        ...payload,
        contextInfo: {
          ...(payload.contextInfo || {}),
          isForwarded: true,
          forwardingScore: 1,
          forwardedNewsletterMessageInfo: {
            newsletterJid: CANAL_JID,
            newsletterName: CANAL_NOMBRE || "Canal Oficial",
            serverMessageId: 100
          }
        }
      }
    }
    const respuesta = await enviarOriginal(jid, payload, extra)
    try {
      if (alEnviar) alEnviar(respuesta)
    } catch {}
    return respuesta
  }
}
