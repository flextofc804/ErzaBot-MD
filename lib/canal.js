import { CANAL_JID, CANAL_NOMBRE } from "../config.js"

/**
 * Agrega la referencia al canal oficial a los mensajes salientes del socket.
 * Se aplica a todos los mensajes (texto, imagen, video, audio, documento)
 * salvo que se indique `{ sinCanal: true }` en el extra, o el envio sea
 * una reaccion, eliminacion, edicion o sticker.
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
    let extraLimpio = extra
    if (extra && typeof extra === "object" && ("conCanal" in extra || "sinCanal" in extra || "sinGrupo" in extra)) {
      const { conCanal: _conCanal, sinCanal: _sinCanal, sinGrupo: _sinGrupo, ...resto } = extra
      extraLimpio = resto
    }
    const sinCanal = Boolean(extra?.sinCanal)
    if (
      !sinCanal &&
      CANAL_JID &&
      payload &&
      typeof payload === "object" &&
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
    const respuesta = await enviarOriginal(jid, payload, extraLimpio)
    try {
      if (alEnviar) alEnviar(respuesta)
    } catch {}
    return respuesta
  }
}