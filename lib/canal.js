import { CANAL_CODIGO } from "../config.js"

// La ID y el nombre del canal se resuelven al arrancar con el codigo de
// invitacion (CANAL_CODIGO) y quedan solo en memoria. No se usa una ID fija.
let canalJid = ""
let canalNombre = ""
let resolviendo = null

export function datosCanal() {
  return { jid: canalJid, nombre: canalNombre }
}

/**
 * Devuelve el contextInfo con la referencia al canal oficial, conservando
 * las menciones y cualquier otro dato que el mensaje ya traiga.
 */
export function contextoConCanal(contexto = {}) {
  const base = contexto && typeof contexto === "object" ? contexto : {}
  if (!canalJid) return { ...base }
  return {
    ...base,
    isForwarded: true,
    forwardingScore: 1,
    forwardedNewsletterMessageInfo: {
      newsletterJid: canalJid,
      newsletterName: canalNombre || "Canal Oficial",
      serverMessageId: 100
    }
  }
}

/**
 * Resuelve el codigo de invitacion (CANAL_CODIGO) a la ID @newsletter y al
 * nombre del canal. Si WhatsApp no responde o la version de Baileys no tiene
 * newsletterMetadata, no se inventa ninguna ID: el canal queda sin usar.
 */
export async function resolverCanal(sock) {
  if (canalJid) return datosCanal()
  if (!CANAL_CODIGO) return datosCanal()
  if (typeof sock?.newsletterMetadata !== "function") {
    console.warn("[canal] Esta version de Baileys no tiene newsletterMetadata: no se agrega el canal")
    return datosCanal()
  }
  if (!resolviendo) {
    resolviendo = (async () => {
      try {
        const info = await sock.newsletterMetadata("invite", CANAL_CODIGO)
        const idBruto = String(info?.id || info?.thread_metadata?.id || "")
        const nombre = info?.name || info?.thread_metadata?.name?.text || ""
        if (idBruto) {
          canalJid = idBruto.endsWith("@newsletter") ? idBruto : `${idBruto}@newsletter`
          canalNombre = nombre || "Canal Oficial"
          console.log(`[canal] Canal resuelto con ${CANAL_CODIGO}: ${canalNombre} (${canalJid})`)
        } else {
          console.warn(`[canal] newsletterMetadata no devolvio ID para ${CANAL_CODIGO}`)
        }
      } catch (error) {
        console.warn(`[canal] No se pudo resolver el canal ${CANAL_CODIGO}: ${String(error?.message || error)}`)
      } finally {
        resolviendo = null
      }
      return datosCanal()
    })()
  }
  return resolviendo
}

/**
 * Agrega la referencia al canal oficial a los mensajes salientes del socket.
 * Se aplica a los mensajes de texto, imagen, video y documento. No se aplica
 * a stickers, audios, reacciones, eliminaciones, ediciones, ni cuando el
 * envio trae `{ sinCanal: true }` (errores de uso, QR, codigo de sub-bot).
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
    if (!sinCanal && !canalJid && CANAL_CODIGO) {
      try { await resolverCanal(sock) } catch {}
    }
    if (
      !sinCanal &&
      canalJid &&
      payload &&
      typeof payload === "object" &&
      !payload.react &&
      !payload.delete &&
      !payload.edit &&
      !payload.sticker &&
      !payload.audio &&
      (payload.text || payload.image || payload.video || payload.document)
    ) {
      payload = {
        ...payload,
        contextInfo: contextoConCanal(payload.contextInfo)
      }
    }
    const respuesta = await enviarOriginal(jid, payload, extraLimpio)
    try {
      if (alEnviar) alEnviar(respuesta)
    } catch {}
    return respuesta
  }
}
