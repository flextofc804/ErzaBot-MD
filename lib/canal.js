import fs from "fs"
import path from "path"
import { GRUPO_ID } from "../config.js"

// Cache del link de invitacion del grupo (se obtiene una sola vez).
let linkGrupoCache = undefined
let linkGrupoFalloAt = 0
let linkGrupoPromise = null
function idGrupoValida() {
  const id = String(GRUPO_ID || "").trim()
  if (!id) return false
  if (!id.endsWith("@g.us")) return false
  return true
}
async function obtenerLinkGrupo(sock) {
  if (!idGrupoValida()) {
    // Aviso una sola vez por proceso para no spamear el log.
    if (!globalThis.__avisoIdGrupo) {
      globalThis.__avisoIdGrupo = true
      console.warn("[canal] Falta la ID real del grupo en config.js (GRUPO_ID). Se envian mensajes normales sin tarjeta.")
    }
    return null
  }
  if (linkGrupoCache !== undefined) return linkGrupoCache
  // Si fallo recientemente, no reintentar hasta pasados 60s.
  if (linkGrupoFalloAt && Date.now() - linkGrupoFalloAt < 60000) return null
  if (linkGrupoPromise) return linkGrupoPromise
  linkGrupoPromise = (async () => {
    try {
      const codigo = await sock.groupInviteCode(GRUPO_ID)
      if (codigo) {
        linkGrupoCache = `https://chat.whatsapp.com/${codigo}`
        console.log("[canal] Link de invitacion del grupo:", linkGrupoCache)
        return linkGrupoCache
      }
    } catch (e) {
      console.warn("[canal] No se pudo obtener el link de invitacion del grupo (verifica que el bot sea admin):", String(e?.message || e))
    }
    // No cachear el fallo: permitir reintento despues.
    linkGrupoFalloAt = Date.now()
    return null
  })()
  const res = await linkGrupoPromise
  linkGrupoPromise = null
  return res
}

// Cache de la miniatura por defecto.
let thumbnailCache = undefined
function obtenerThumbnail() {
  if (thumbnailCache !== undefined) return thumbnailCache
  const candidatas = [
    path.join(process.cwd(), "media", "default-avatar.jpg"),
    path.resolve(path.dirname(new URL(import.meta.url).pathname), "..", "media", "default-avatar.jpg")
  ]
  for (const ruta of candidatas) {
    try {
      thumbnailCache = fs.readFileSync(ruta)
      return thumbnailCache
    } catch {}
  }
  thumbnailCache = null
  return null
}

/**
 * Envuelve sock.sendMessage para agregar la referencia al grupo en las
 * respuestas del bot. Se aplica por defecto a todos los envios con
 * contenido (texto, imagen, video, documento), salvo los excluidos:
 * stickers, audios, reacciones, borrados, ediciones y los marcados con
 * { sinGrupo: true } / { sinCanal: true } (QR/codigo de sub-bot).
 *
 * No duplica codigo: un solo lugar central.
 */
export function envolverEnvioCanal(sock, { alEnviar } = {}) {
  if (!sock?.sendMessage) return
  const enviarOriginal = sock.sendMessage.bind(sock)
  sock.sendMessage = async (jid, contenido, extra) => {
    let payload = contenido
    let extraLimpio = extra
    if (extra && typeof extra === "object" && ("conCanal" in extra || "sinGrupo" in extra || "sinCanal" in extra)) {
      const { conCanal: _conCanal, sinGrupo: _sinGrupo, sinCanal: _sinCanal, ...resto } = extra
      extraLimpio = resto
    }
    const sinGrupo = Boolean(extra?.sinGrupo || extra?.sinCanal)
    const esSticker = Boolean(payload?.sticker)
    const esAudio = Boolean(payload?.audio)
    const esReaccion = Boolean(payload?.react)
    const esDelete = Boolean(payload?.delete)
    const esEdit = Boolean(payload?.edit)
    const tieneContenido = Boolean(
      payload && typeof payload === "object" &&
      (payload.text || payload.image || payload.video || payload.audio || payload.document)
    )

    if (
      !sinGrupo &&
      !esSticker &&
      !esAudio &&
      !esReaccion &&
      !esDelete &&
      !esEdit &&
      tieneContenido
    ) {
      const linkGrupo = await obtenerLinkGrupo(sock).catch(() => null)
      if (linkGrupo) {
        const thumb = obtenerThumbnail()
        payload = {
          ...payload,
          contextInfo: {
            ...(payload.contextInfo || {}),
            externalAdReply: {
              title: "Ver grupo",
              body: "JuviaBot-MD • Grupo oficial",
              mediaType: thumb ? 1 : 0,
              ...(thumb ? { thumbnail: thumb } : {}),
              sourceUrl: linkGrupo,
              mediaUrl: linkGrupo,
              showAdAttribution: false
            }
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
