// ============================================================
// JuviaBot - .s2 : STICKER CON SONIDO (sound sticker de WhatsApp)
// Uso de comando: responde a un video con .s2 -> sticker animado CON el
// audio de ese video escuchable al tocarlo (funcion liberada por
// WhatsApp el 24/11/2026).
//
// Protocolo real (WAProto nuevo):
//   Message.audioStickerMessage = campo 134 (FutureProofMessage)
//     -> message -> Message.stickerMessage (campo 26)
//       -> StickerMessage con oneof audio { AudioMessage = 26 } (el sonido)
//
// Baileys 6.7 es anterior a la funcion (no trae esos campos), asi que el
// plugin inyecta los campos nuevos parcheando los encoders protobuf en
// runtime - SIN agregar ni cambiar ninguna dependencia.
// .s sigue como siempre (case "s" en index.js); este es el nuevo con sonido
// ============================================================
import crypto from "crypto"
import { videoAStickerSonido, LOGGER_SILENT } from "./s2-media.js"

// ============================================================
// Parche del protocolo: agrega los campos nuevos del sound sticker a
// los encoders protobuf de Baileys 6.7 en runtime (idempotente)
// ============================================================
let patchS2Listo = false

function concatU8(a, b) {
  const out = new Uint8Array(a.length + b.length)
  out.set(a, 0)
  out.set(b, a.length)
  return out
}

function varint(n) {
  const out = []
  let v = n
  while (true) {
    let byte = v % 128
    v = Math.floor(v / 128)
    if (v) byte += 128
    out.push(byte)
    if (!v) break
  }
  return Uint8Array.from(out)
}

// campo len-delimited de protobuf: (numero<<3)|2 + largo + payload
function campoProto(numero, payload) {
  return concatU8(concatU8(varint((numero << 3) | 2), varint(payload.length)), payload)
}

// enmarca una cola del parche: { tag (ya con wire bits), bytes = payload crudo }
// -> varint(tag) + varint(largo) + payload
function campoProtoTag(c) {
  return concatU8(concatU8(varint(c.tag), varint(c.bytes.length)), c.bytes)
}

async function listoProtoS2() {
  if (patchS2Listo) return true
  const baileys = await import("@whiskeysockets/baileys")
  const proto = baileys.proto
  const stickerCtor = proto?.Message?.StickerMessage
  if (!proto?.Message?.encode || !stickerCtor?.encode) return false
  // Baileys llama SIEMPRE encode(m).finish() con un solo argumento, asi que
  // el parche devuelve bytes finales con los campos nuevos APENDADOS al final
  // (protobuf valido: los campos pueden aparecer en cualquier orden)
  const patcheaEncoder = (ctor, claveCola) => {
    if (ctor.encode.__juviaS2) return
    const original = ctor.encode
    // Internamente protobufjs llama encode(obj, writer) cuando anida (fork/ldelim):
    // hay que respetar el writer externo o el contenido anidado se pierde/vacia
    ctor.encode = function patched(m, writer) {
      const colas = m && m[claveCola]
      const lista = Array.isArray(colas) ? colas : colas && colas.bytes ? [colas] : null
      if (!lista) return original(m, writer)
      if (writer) {
        const w = original(m, writer)
        for (const c of lista) {
          w.uint32(c.tag)
          w.bytes(c.bytes)
        }
        return w
      }
      let full = Uint8Array.from(original(m).finish())
      for (const c of lista) full = concatU8(full, campoProtoTag(c))
      return { finish: () => full }
    }
    ctor.encode.__juviaS2 = true
  }
  patcheaEncoder(stickerCtor, "__juviaAudio")
  patcheaEncoder(proto.Message, "__juviaAudioStickerTail")
  patchS2Listo = true
  return true
}

// ============================================================
// Arma y manda el sticker con sonido por relayMessage
// ============================================================
async function mandarS2(ctx, webp, ogg, msgOrigen) {
  await listoProtoS2()
  const { prepareWAMessageMedia, proto } = await import("@whiskeysockets/baileys")
  const loggerSilent = LOGGER_SILENT
  const upload = ctx.sock.waUploadToServer

  // subo las dos medias al server de WhatsApp (webp y ogg por separado)
  const prepSticker = await prepareWAMessageMedia({ sticker: webp }, { upload, logger: loggerSilent })
  const prepAudio = await prepareWAMessageMedia({ audio: ogg }, { upload, logger: loggerSilent })
  const stickerMsg = prepSticker.stickerMessage
  const audioMsg = prepAudio.audioMessage
  stickerMsg.mimetype = "image/webp"
  stickerMsg.isAnimated = true
  audioMsg.mimetype = "audio/ogg; codecs=opus"
  audioMsg.ptt = false

  // citar el video de origen (si existe): se agrega como campo 17 APENDADO a los
  // bytes finales del sticker (protobuf permite campos en cualquier orden), para
  // no meter el contextInfo dentro del objeto antes de codificar
  const colasSticker = []
  try {
    const keyOrigen = msgOrigen?.key || ctx.msg?.key
    if (keyOrigen?.id) {
      const contenidoCitado = msgOrigen?.videoMessage
        ? { videoMessage: msgOrigen.videoMessage }
        : msgOrigen?.documentMessage
          ? { documentMessage: msgOrigen.documentMessage }
          : null
      const ciObj = {
        stanzaId: keyOrigen.id,
        participant: keyOrigen.participant || ctx.sender || undefined,
        ...(contenidoCitado ? { quotedMessage: contenidoCitado } : {})
      }
      if (proto.ContextInfo?.encode) {
        const ciBytes = proto.ContextInfo.encode(ciObj).finish()
        colasSticker.push({ tag: (17 << 3) | 2, bytes: Uint8Array.from(ciBytes) })
      }
    }
  } catch {}

  // bytes del audio (campo 26 del StickerMessage - el sonido nuevo)
  const audioBytes = proto.Message.AudioMessage.encode(audioMsg).finish()
  colasSticker.push({ tag: (26 << 3) | 2, bytes: Uint8Array.from(audioBytes) })
  stickerMsg.__juviaAudio = colasSticker

  // bytes del sticker completo
  const stickerBytes = proto.Message.StickerMessage.encode(stickerMsg).finish()

  // audioStickerMessage (134) -> FutureProofMessage{message(1) -> Message{stickerMessage(26)}}
  const innerBytes = campoProto(26, Uint8Array.from(stickerBytes))
  const fpmBytes = campoProto(1, innerBytes)
  const outer = proto.Message.create({})
  // CRITICO: el server de WhatsApp DROPEA el stanza de media cuando el nodo enc
  // no lleva el atributo mediatype. Baileys saca el mediatype mirando SOLO las
  // keys del nivel superior del Message, asi que el sticker tambien va como field
  // 26 top-level: mediatype=sticker y el mensaje viaja.
  outer.stickerMessage = stickerMsg
  outer.__juviaAudioStickerTail = { tag: (134 << 3) | 2, bytes: fpmBytes }

  const msgId = "3EB0" + crypto.randomBytes(10).toString("hex").toUpperCase()
  await ctx.sock.relayMessage(ctx.from, outer, { messageId: msgId })
  return msgId
}

// ============================================================
// Fuente del video: respuesta a un video/documento de video, video
// directo (renombrado a txt), o link: .s2 <link>
// ============================================================
// Los sobres que WhatsApp usa para mandar el media: vista unica, temporal y
// documento con texto. Hay que abrirlos antes de buscar el video.
function desenrollarVistaUnica(mm) {
  let actual = mm
  let guardia = 0
  while (actual && guardia < 6) {
    guardia++
    const siguiente =
      actual.viewOnceMessage?.message ||
      actual.viewOnceMessageV2?.message ||
      actual.viewOnceMessageV2Extension?.message ||
      actual.ephemeralMessage?.message ||
      actual.documentWithCaptionMessage?.message ||
      actual.deviceSentMessage?.message ||
      actual.editedMessage?.message
    if (!siguiente) break
    actual = siguiente
  }
  return actual
}

// contextInfo del mensaje, venga en el tipo de contenido que venga
function contextoDe(m) {
  if (!m || typeof m !== "object") return null
  const claves = [
    "extendedTextMessage",
    "imageMessage",
    "videoMessage",
    "audioMessage",
    "documentMessage",
    "stickerMessage"
  ]
  for (const clave of claves) {
    const ci = m[clave]?.contextInfo
    if (ci) return ci
  }
  return null
}

function videoDeCtx(ctx) {
  const m = desenrollarVistaUnica(ctx.msg?.message || {})
  const ci = contextoDe(m)
  const qRaw = ci?.quotedMessage || null
  const q = qRaw ? desenrollarVistaUnica(qRaw) : null
  const d = q || m
  const keyOrigen = ci?.stanzaId
    ? { id: ci.stanzaId, participant: ci.participant, remoteJid: ci.remoteJid || ctx.from }
    : ctx.msg?.key
  if (d?.videoMessage) return { tipo: "video", media: d.videoMessage, key: keyOrigen }
  if (d?.documentMessage) {
    // videos mandados como documento: "video/..." directo, con extension de video,
    // o renombrados a .txt (truco tipico para saltarse la restriccion de WhatsApp)
    const dm = d.documentMessage
    const mimeOk = String(dm.mimetype || "").startsWith("video/")
    const nombre = String(dm.fileName || "").toLowerCase()
    const nombreOk = /\.(mp4|mkv|webm|avi|mov|m4v|3gp|txt)$/.test(nombre)
    if (mimeOk || nombreOk) return { tipo: "document", media: dm, key: keyOrigen }
  }
  return null
}

const ES_URL = /^https?:\/\/\S+$/i

// un media sirve para descargar si trae con que (mediaKey/url/directPath)
function mediaDescargable(media) {
  return Boolean(media && typeof media === "object" && media.mediaKey?.length && (media.url || media.directPath))
}

// Busca en el cache del manejador el video citado por su id (stanzaId).
// WhatsApp puede mandar el citado vacio (sin mediaKey/url): ahi se recupera
// el video original que el bot ya vio en el chat.
function fuenteDeCachePorId(ctx, id) {
  try {
    const mapa = ctx.vistaUnicaMap
    if (!mapa || typeof mapa.forEach !== "function" || !id) return null
    let hallado = null
    mapa.forEach((registro) => {
      if (hallado || !registro || Date.now() > registro.vence) return
      if (registro.key?.id !== id) return
      const vm = registro.videoMessage
      const dm = registro.documentMessage
      if (mediaDescargable(vm)) hallado = { tipo: "video", media: vm, key: registro.key }
      else if (mediaDescargable(dm)) hallado = { tipo: "document", media: dm, key: registro.key }
    })
    return hallado
  } catch {}
  return null
}

// fallback vista unica: el video citado llega como stub SIN mediaKey
// ("Cannot derive from empty media key") -> usamos el video completo
// cacheado en el manejador cuando paso por el chat
function fuenteDeCacheVistaUnica(ctx) {
  try {
    const mapa = ctx.vistaUnicaMap
    if (!mapa || typeof mapa.get !== "function") return null
    const clfave = `${ctx.from}|${ctx.senderNumber || ctx.sender}`
    const c = mapa.get(clfave) || mapa.get(`${ctx.from}|${ctx.sender}`)
    if (!c || Date.now() > c.vence) return null
    if (!c.videoMessage?.mediaKey || !c.videoMessage.mediaKey.length) return null
    return { tipo: "video", media: c.videoMessage, key: c.key || ctx.msg?.key }
  } catch {}
  return null
}

// Descarga el video con respaldos. Nunca tira por un solo camino:
//  1) downloadMediaMessage con la key real (permite pedir reupload al telefono
//     si el link del media vencio, sin romper).
//  2) descarga directa por downloadContentFromMessage (acepta directPath aunque
//     falte url).
async function descargarVideoS2(ctx, fuente) {
  const { downloadMediaMessage, downloadContentFromMessage } = await import("@whiskeysockets/baileys")
  const media = fuente.media
  const keyMedia = fuente.tipo === "document" ? "documentMessage" : "videoMessage"
  const tipoMedia = fuente.tipo === "document" ? "document" : "video"
  const key = fuente.key?.id ? fuente.key : ctx.msg?.key
  const errores = []
  try {
    const fake = { key, message: { [keyMedia]: media } }
    const buffer = await downloadMediaMessage(fake, "buffer", {}, {
      logger: LOGGER_SILENT,
      reuploadRequest: async (m) => {
        try {
          const nuevo = await ctx.sock.updateMediaMessage(m)
          return nuevo || m
        } catch {
          return m
        }
      }
    })
    if (buffer?.length) return buffer
    errores.push("video vacio")
  } catch (e) {
    errores.push(String(e?.message || e))
  }
  try {
    if (media?.mediaKey?.length && (media.url || media.directPath)) {
      const stream = await downloadContentFromMessage(media, tipoMedia)
      const partes = []
      for await (const trozo of stream) partes.push(Buffer.from(trozo))
      const buffer = Buffer.concat(partes)
      if (buffer.length) return buffer
    }
    errores.push("sin mediaKey/url")
  } catch (e) {
    errores.push(String(e?.message || e))
  }
  throw new Error(errores.filter(Boolean).join(" | ") || "no se pudo descargar el video")
}

export default {
  comandos: ["s2"],
  ayuda: "s2 - sticker CON SONIDO (responde a un video; el audio se escucha al tocar el sticker)",
  secreto: false,
  // El manejador corta cada comando a los 3 minutos. Este sticker puede tardar
  // mas (bajar el video + dos pasadas de ffmpeg), asi que el trabajo sigue solo
  // y el sticker llega al chat cuando esta listo.
  ejecutar: async (ctx) => {
    trabajoS2(ctx).catch(async (e) => {
      console.log(`[S2] fallo: ${String(e?.message || e)}`)
      try {
        await ctx.reply("⚠️ No se pudo crear el sticker con sonido 😿 probá con otro video, o mandame el video al chat y respondelo con *.s2*")
      } catch {}
    })
  }
}

async function trabajoS2(ctx) {
  try {
    let fuente = videoDeCtx(ctx)
    // citado vacio (stub sin contenido): recuperar el video original por stanzaId
    if (!fuente) {
      const ci = contextoDe(desenrollarVistaUnica(ctx.msg?.message || {}))
      if (ci?.stanzaId) fuente = fuenteDeCachePorId(ctx, ci.stanzaId)
    }
    // sin fuente directa: probamos el cache (el usuario mando un video de
    // una sola vista y escribio .s2 sin responder al mensaje)
    if (!fuente) fuente = fuenteDeCacheVistaUnica(ctx)
    // con fuente pero SIN media descargable (stub citado): reponemos desde el cache
    if (fuente && !mediaDescargable(fuente.media)) {
      const cacheId = fuente.key?.id ? fuenteDeCachePorId(ctx, fuente.key.id) : null
      const cacheVU = cacheId || fuenteDeCacheVistaUnica(ctx)
      if (cacheVU && mediaDescargable(cacheVU.media)) {
        fuente = { tipo: cacheVU.tipo, media: cacheVU.media, key: cacheVU.key || fuente.key }
      }
    }
    let bufferVideo = null
    let msgOrigen = null
    let linkSocial = null
    if (fuente) {
      bufferVideo = await descargarVideoS2(ctx, fuente)
      msgOrigen = {
        videoMessage: fuente.tipo === "video" ? fuente.media : undefined,
        documentMessage: fuente.tipo === "document" ? fuente.media : undefined,
        key: fuente.key
      }
    } else if (ctx.text && ES_URL.test(ctx.text.trim())) {
      // TikTok/IG/FB/X/YouTube: el trabajo esta en s2-link.js
      const { videoDeLink } = await import("./s2-link.js")
      const r = await videoDeLink(ctx, ctx.text.trim())
      bufferVideo = r.buffer
      linkSocial = r.linkSocial
    }
    if (!bufferVideo) {
      if (linkSocial) {
        await ctx.reply("⚠️ No pude descargar el video de ese link 😿 probá de nuevo en un rato, o mandame el video al chat y respondelo con *.s2*")
      } else {
        await ctx.reply("Responde a un *video* con *.s2* para crear un sticker con sonido 🔊\n(también podés mandar un link con .s2 <link>)")
      }
      return
    }
    try { await ctx.reaccionar?.("🔊") } catch {}
    const { webp, ogg } = await videoAStickerSonido(bufferVideo)
    if (!webp?.length) {
      await ctx.reply("No pude convertir el video a sticker 😿 (probá con un video más corto)")
      return
    }
    if (!ogg?.length) {
      // sin pista de sonido en el video: sticker animado clásico (como .s) + aviso
      await ctx.sock.sendMessage(ctx.from, { sticker: webp }, { quoted: ctx.msg })
      await ctx.reply("⚠️ El video no tenía pista de sonido: salió sticker animado normal (sin 🔊)")
      return
    }
    try {
      await mandarS2(ctx, webp, ogg, msgOrigen)
    } catch (e) {
      console.log(`[S2] fallo el envio con sonido: ${String(e?.message || e)}`)
      await ctx.reply("⚠️ El sticker con sonido falló 😿 te mando el sticker normal...")
      await ctx.sock.sendMessage(ctx.from, { sticker: webp }, { quoted: ctx.msg })
    }
  } catch (e) {
    console.log(`[S2] fallo: ${String(e?.message || e)}`)
    try {
      await ctx.reply("⚠️ No se pudo crear el sticker con sonido 😿 probá con otro video, o mandame el video al chat y respondelo con *.s2*")
    } catch {}
  }
}
