import { downloadMediaMessage } from "@whiskeysockets/baileys"
import pino from "pino"
import { panel } from "../../lib/handler.js"

const LOGGER_SILENT = pino({ level: "silent" })

const TIPOS_MEDIA = {
  imageMessage: "image",
  videoMessage: "video",
  audioMessage: "audio",
  stickerMessage: "sticker",
  documentMessage: "document"
}

// Abre sobres (vista unica, temporal, documento con texto, editado)
function desenrollar(mm) {
  let actual = mm
  let vueltas = 0
  while (actual && vueltas < 6) {
    vueltas++
    const siguiente =
      actual.viewOnceMessage?.message ||
      actual.viewOnceMessageV2?.message ||
      actual.viewOnceMessageV2Extension?.message ||
      actual.ephemeralMessage?.message ||
      actual.documentWithCaptionMessage?.message ||
      actual.editedMessage?.message ||
      actual.deviceSentMessage?.message
    if (!siguiente) break
    actual = siguiente
  }
  return actual
}

function contextoDe(message) {
  if (!message || typeof message !== "object") return null
  for (const clave of ["extendedTextMessage", "imageMessage", "videoMessage", "audioMessage", "documentMessage", "stickerMessage"]) {
    const ci = message[clave]?.contextInfo
    if (ci) return ci
  }
  return null
}

function textoDe(message) {
  if (!message) return ""
  return String(
    message.conversation ||
    message.extendedTextMessage?.text ||
    message.imageMessage?.caption ||
    message.videoMessage?.caption ||
    message.documentMessage?.caption ||
    message.audioMessage?.caption ||
    ""
  )
}

function mediaDescargable(media) {
  return Boolean(media && typeof media === "object" && media.mediaKey?.length && (media.url || media.directPath))
}

function buscarEnCache(ctx, id) {
  try {
    const mapa = ctx.vistaUnicaMap
    if (!mapa || typeof mapa.forEach !== "function" || !id) return null
    let hallado = null
    mapa.forEach((registro) => {
      if (hallado || !registro || Date.now() > registro.vence) return
      if (registro.key?.id !== id) return
      if (mediaDescargable(registro.videoMessage)) hallado = { tipo: "video", media: registro.videoMessage, key: registro.key }
      else if (mediaDescargable(registro.documentMessage)) hallado = { tipo: "document", media: registro.documentMessage, key: registro.key }
    })
    return hallado
  } catch {}
  return null
}

export default {
  command: ["hidetag", "tag", "tagall", "tagsay"],
  category: "grupos",
  group: true,
  admin: true,
  botAdmin: false,
  owner: false,
  description: "Menciona a todo el grupo sin mostrar las etiquetas (tambien responde a audio, sticker, texto, foto o video)",
  async execute(sock, m, args, ctx) {
    const meta = await ctx.obtenerMeta(m.chat)
    const participantes = (meta?.participants || []).map((p) => p.id).filter(Boolean)
    if (!participantes.length) {
      await m.reply(panel("SIN PARTICIPANTES", "> No pude leer los participantes del grupo"))
      return
    }
    const textoArgs = String(args.join(" ") || "").trim()
    const mensaje = desenrollar(m.mensaje?.message || {})
    const ci = contextoDe(mensaje)
    const citadoCrudo = ci?.quotedMessage || null
    const citado = citadoCrudo ? desenrollar(citadoCrudo) : null
    const keyCitado = ci?.stanzaId
      ? { id: ci.stanzaId, participant: ci.participant, remoteJid: ci.remoteJid || m.chat }
      : null

    try {
      // Sin cita: se comporta igual que antes (texto para todos)
      if (!citado) {
        const texto = textoArgs || "📢 Mención para todos"
        await sock.sendMessage(m.chat, { text: texto, mentions: participantes })
        return
      }

      // Buscar que tipo de contenido trae el citado
      const tipoKey = Object.keys(TIPOS_MEDIA).find((k) => citado[k])
      const tipo = tipoKey ? TIPOS_MEDIA[tipoKey] : null
      const captionCitado = textoDe(citado)

      // Cita de solo texto
      if (!tipoKey) {
        const texto = textoArgs || captionCitado
        if (!texto) {
          await m.reply(panel("NADA QUE ENVIAR", "> El mensaje citado no tiene texto ni multimedia"))
          return
        }
        await sock.sendMessage(m.chat, { text: texto, mentions: participantes })
        return
      }

      // Cita con multimedia: resolver fuente (o recuperar del cache si es stub)
      let media = citado[tipoKey]
      let keyMedia = keyCitado || m.key
      if (!mediaDescargable(media) && ci?.stanzaId) {
        const cache = buscarEnCache(ctx, ci.stanzaId)
        if (cache) {
          media = cache.media
          keyMedia = cache.key
        }
      }

      const buffer = await downloadMediaMessage(
        { key: keyMedia, message: { [tipoKey]: media } },
        "buffer",
        {},
        {
          logger: LOGGER_SILENT,
          reuploadRequest: async (mm) => {
            try {
              const nuevo = await sock.updateMediaMessage(mm)
              return nuevo || mm
            } catch {
              return mm
            }
          }
        }
      )
      if (!buffer?.length) {
        await m.reply(panel("ERROR", "> No pude descargar el archivo citado"))
        return
      }

      const caption = textoArgs || captionCitado
      if (tipo === "image") {
        await sock.sendMessage(m.chat, { image: buffer, caption, mentions: participantes })
      } else if (tipo === "video") {
        await sock.sendMessage(m.chat, { video: buffer, caption, mentions: participantes })
      } else if (tipo === "audio") {
        await sock.sendMessage(m.chat, {
          audio: buffer,
          mimetype: media?.mimetype || "audio/mpeg",
          ptt: Boolean(media?.ptt),
          mentions: participantes
        })
      } else if (tipo === "sticker") {
        await sock.sendMessage(m.chat, { sticker: buffer, mentions: participantes })
        if (caption) await sock.sendMessage(m.chat, { text: caption, mentions: participantes })
      } else {
        await sock.sendMessage(m.chat, {
          document: buffer,
          mimetype: media?.mimetype || "application/octet-stream",
          fileName: media?.fileName || "archivo",
          caption,
          mentions: participantes
        })
      }
    } catch (error) {
      await m.reply(panel("ERROR", `> No pude mencionar al grupo: ${String(error?.message || error).slice(0, 200)}`))
    }
  }
}
