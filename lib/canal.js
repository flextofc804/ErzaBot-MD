import fs from "fs"
import path from "path"
import { GRUPO_ID } from "../config.js"

// Cache del link de invitacion del grupo (se obtiene una sola vez).
let linkGrupoCache = undefined
let linkGrupoCacheAt = 0
let linkGrupoPromise = null
async function obtenerLinkGrupo(sock) {
  if (linkGrupoCache !== undefined && (linkGrupoCache !== null || Date.now() - linkGrupoCacheAt < 300000)) {
    return linkGrupoCache
  }
  if (linkGrupoPromise) return linkGrupoPromise
  linkGrupoPromise = (async () => {
    try {
      const codigo = await sock.groupInviteCode(GRUPO_ID)
      if (codigo) {
        linkGrupoCache = `https://chat.whatsapp.com/${codigo}`
        linkGrupoCacheAt = Date.now()
        return linkGrupoCache
      }
    } catch {}
    linkGrupoCache = null
    linkGrupoCacheAt = Date.now()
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
      const thumb = obtenerThumbnail()
      payload = {
        ...payload,
        contextInfo: {
          ...(payload.contextInfo || {}),
          forwardedNewsletterMessageInfo: {
            newsletterJid: GRUPO_ID
          },
          externalAdReply: {
            title: "Ver grupo",
            body: "",
            mediaType: thumb ? 1 : 0,
            ...(thumb ? { thumbnail: thumb } : {}),
            ...(linkGrupo ? { sourceUrl: linkGrupo, mediaUrl: linkGrupo } : {}),
            showAdAttribution: false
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
