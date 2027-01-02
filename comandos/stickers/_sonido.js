// Soporte para stickers con sonido de WhatsApp (Baileys 6.7 no los conoce).
// Un sticker con sonido es un WebP normal (con su EXIF) mas un AudioMessage
// adjunto en StickerMessage.audioMessage (campo 26) y todo envuelto en
// Message.audioStickerMessage (campo 134 -> FutureProofMessage).
// Aca se parchea el proto en runtime para leer y mandar ese formato sin
// cambiar dependencias: el EXIF se edita igual que en un sticker normal y el
// audio original se vuelve a adjuntar tal cual.
import crypto from "crypto"
import { proto as protoBaileys, prepareWAMessageMedia } from "@whiskeysockets/baileys"
import { downloadMediaMessage } from "../../lib/legacy-bridge.js"
import { buscarAudioSonido, recordarSonidoEntrada, stanzaIdDe } from "../../lib/sonido-cache.js"

const LOGGER = { debug() {}, info() {}, warn() {}, error() {} }

const NOMBRES_CONTEXTO = {
  3: "imageMessage",
  6: "extendedTextMessage",
  7: "documentMessage",
  8: "audioMessage",
  9: "videoMessage",
  26: "stickerMessage"
}
const ENVOLTORIOS = {
  37: "viewOnceMessage",
  40: "ephemeralMessage",
  53: "documentWithCaptionMessage",
  55: "viewOnceMessageV2",
  58: "editedMessage",
  59: "viewOnceMessageV2Extension",
  31: "deviceSentMessage"
}

// deviceSentMessage guarda el Message en el campo 2; los demas en el 1.
function innerDeEnvoltorio(numero, datos) {
  return primero(datos, numero === 31 ? 2 : 1)
}

function leerVarint(buf, pos) {
  let valor = 0
  let multiplicador = 1
  let leidos = 0
  while (pos < buf.length && leidos < 10) {
    const byte = buf[pos++]
    leidos++
    valor += (byte & 0x7f) * multiplicador
    multiplicador *= 128
    if (!(byte & 0x80)) return { valor, pos }
  }
  return null
}

function campos(buf) {
  const lista = []
  let pos = 0
  while (pos < buf.length) {
    const tag = leerVarint(buf, pos)
    if (!tag) break
    pos = tag.pos
    const numero = Math.floor(tag.valor / 8)
    const wire = tag.valor % 8
    if (wire === 0) {
      const v = leerVarint(buf, pos)
      if (!v) break
      lista.push({ numero, wire, varint: v.valor })
      pos = v.pos
    } else if (wire === 1) {
      if (pos + 8 > buf.length) break
      lista.push({ numero, wire, datos: buf.subarray(pos, pos + 8) })
      pos += 8
    } else if (wire === 2) {
      const l = leerVarint(buf, pos)
      if (!l || l.pos + l.valor > buf.length) break
      lista.push({ numero, wire, datos: buf.subarray(l.pos, l.pos + l.valor) })
      pos = l.pos + l.valor
    } else if (wire === 5) {
      if (pos + 4 > buf.length) break
      lista.push({ numero, wire, datos: buf.subarray(pos, pos + 4) })
      pos += 4
    } else break
  }
  return lista
}

function primero(buf, numero) {
  if (!buf) return null
  const c = campos(buf).find((x) => x.numero === numero && x.datos)
  return c ? c.datos : null
}

// Busca los bytes del AudioMessage de un sticker con sonido dentro de un
// Message crudo, abriendo los envoltorios posibles.
function audioCrudoDeMensaje(bytes, profundidad = 0) {
  if (!bytes || profundidad > 4) return null
  for (const c of campos(bytes)) {
    if (c.wire !== 2 || !c.datos) continue
    if (c.numero === 134) {
      const inner = primero(c.datos, 1)
      const audio = audioCrudoDeMensaje(inner, profundidad + 1)
      if (audio) return audio
    } else if (ENVOLTORIOS[c.numero]) {
      const inner = innerDeEnvoltorio(c.numero, c.datos)
      const audio = audioCrudoDeMensaje(inner, profundidad + 1)
      if (audio) return audio
    } else if (c.numero === 26) {
      const audio = primero(c.datos, 26)
      if (audio) return audio
    }
  }
  return null
}

// Vuelve a meter audioStickerMessage y StickerMessage.audioMessage en el
// mensaje ya decodificado por Baileys 6.7 (que los descarta por desconocidos).
function repararMensaje(decodificado, bytes, decodificarBase) {
  if (!decodificado || !bytes) return
  for (const c of campos(bytes)) {
    if (c.wire !== 2 || !c.datos) continue
    if (c.numero === 134) {
      const innerBytes = primero(c.datos, 1)
      if (!innerBytes) continue
      try {
        const inner = decodificarBase(innerBytes)
        repararMensaje(inner, innerBytes, decodificarBase)
        decodificado.audioStickerMessage = { message: inner }
      } catch {}
      continue
    }
    const nombreEnvoltorio = ENVOLTORIOS[c.numero]
    if (nombreEnvoltorio && decodificado[nombreEnvoltorio]?.message) {
      repararMensaje(decodificado[nombreEnvoltorio].message, innerDeEnvoltorio(c.numero, c.datos), decodificarBase)
      continue
    }
    if (c.numero === 26 && decodificado.stickerMessage) {
      const audioBytes = primero(c.datos, 26)
      if (audioBytes) {
        try {
          decodificado.stickerMessage.audioMessage = protoBaileys.Message.AudioMessage.decode(audioBytes)
        } catch {}
      }
    }
    const nombreContexto = NOMBRES_CONTEXTO[c.numero]
    if (!nombreContexto) continue
    const nodo = decodificado[nombreContexto]
    const ciBytes = primero(c.datos, 17)
    if (!nodo || !ciBytes) continue
    const quotedBytes = primero(ciBytes, 3)
    if (!quotedBytes) continue
    const audioBytes = audioCrudoDeMensaje(quotedBytes)
    if (!audioBytes) continue
    try {
      if (nodo.contextInfo?.quotedMessage?.stickerMessage) {
        nodo.contextInfo.quotedMessage.stickerMessage.audioMessage = protoBaileys.Message.AudioMessage.decode(audioBytes)
      } else {
        const decQuoted = decodificarBase(quotedBytes)
        repararMensaje(decQuoted, quotedBytes, decodificarBase)
        if (nodo.contextInfo) nodo.contextInfo.quotedMessage = decQuoted
      }
    } catch {}
  }
}

// ---------- patch de encoders (mismo que usa .s2, idempotente) ----------
function concatU8(a, b) {
  const out = new Uint8Array(a.length + b.length)
  out.set(a, 0)
  out.set(b, a.length)
  return out
}

function varintProto(n) {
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

function campoProto(numero, payload) {
  return concatU8(concatU8(varintProto((numero << 3) | 2), varintProto(payload.length)), payload)
}

function campoProtoTag(c) {
  return concatU8(concatU8(varintProto(c.tag), varintProto(c.bytes.length)), c.bytes)
}

let protocoloListo = false

// Baileys 7.x ya conoce los stickers con sonido en su proto (audioStickerMessage
// y StickerMessage.audioMessage). En ese caso no hace falta parchear nada.
function soporteSonidoNativo() {
  try {
    const prueba = protoBaileys?.Message?.StickerMessage?.create?.({ audioMessage: { seconds: 1 } })
    return Boolean(prueba?.audioMessage)
  } catch {
    return false
  }
}

function parchearProtocolo() {
  if (protocoloListo) return
  if (soporteSonidoNativo()) {
    protocoloListo = true
    return
  }
  const proto = protoBaileys
  const stickerCtor = proto?.Message?.StickerMessage
  if (!proto?.Message?.encode || !stickerCtor?.encode) return

  const patcheaEncoder = (ctor, claveCola) => {
    if (ctor.encode.__juviaS2) return
    const original = ctor.encode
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

  const originalDecode = proto.Message.decode
  if (!originalDecode.__juviaSonido) {
    const decodificar = function (lector, largo) {
      const esBuffer = lector instanceof Uint8Array
      const salida = originalDecode.call(this, lector, largo)
      if (esBuffer) {
        try {
          const bytes = Buffer.from(lector.buffer, lector.byteOffset, lector.byteLength)
          repararMensaje(salida, bytes, (b) => originalDecode.call(proto.Message, b))
        } catch {}
      }
      return salida
    }
    decodificar.__juviaSonido = true
    proto.Message.decode = decodificar
  }
  protocoloListo = true
}

parchearProtocolo()

// ---------- envio ----------
async function enviarConSonido(sock, from, webp, ogg, audioInfo, stickerInfo, msg) {
  const upload = sock.waUploadToServer
  const prepSticker = await prepareWAMessageMedia({ sticker: webp }, { upload, logger: LOGGER })
  const opcionesAudio = {
    audio: ogg,
    mimetype: audioInfo.mimetype || "audio/ogg; codecs=opus",
    ptt: false
  }
  const segundos = Number(audioInfo.seconds)
  if (segundos > 0) opcionesAudio.seconds = segundos
  const prepAudio = await prepareWAMessageMedia(opcionesAudio, { upload, logger: LOGGER })

  const stickerMsg = prepSticker.stickerMessage
  const audioMsg = prepAudio.audioMessage
  stickerMsg.mimetype = "image/webp"
  stickerMsg.isAnimated = stickerInfo?.isAnimated !== undefined ? Boolean(stickerInfo.isAnimated) : true
  audioMsg.mimetype = opcionesAudio.mimetype
  audioMsg.ptt = false
  if (segundos > 0) audioMsg.seconds = segundos

  // Camino nativo de Baileys 7.x: los campos ya existen en el proto y se
  // codifican solos. Se mantiene el mismo resultado: sticker editado + audio
  // original + contextInfo de la cita.
  if (soporteSonidoNativo()) {
    stickerMsg.audioMessage = audioMsg
    try {
      const key = msg?.key
      if (key?.id) {
        const ci = { ...(stickerMsg.contextInfo || {}), stanzaId: key.id, remoteJid: key.remoteJid || from }
        if (key.participant) ci.participant = key.participant
        stickerMsg.contextInfo = ci
      }
    } catch {}
    const outerNativo = protoBaileys.Message.create({
      stickerMessage: stickerMsg,
      audioStickerMessage: { message: { stickerMessage: stickerMsg } }
    })
    const msgIdNativo = "3EB0" + crypto.randomBytes(10).toString("hex").toUpperCase()
    await sock.relayMessage(from, outerNativo, { messageId: msgIdNativo })
    recordarSonidoEntrada({ id: msgIdNativo, audio: audioMsg, sticker: stickerMsg })
    return msgIdNativo
  }

  const colasSticker = []
  try {
    const key = msg?.key
    if (key?.id && protoBaileys.ContextInfo?.encode) {
      const ci = { stanzaId: key.id }
      if (key.participant) ci.participant = key.participant
      if (key.remoteJid || from) ci.remoteJid = key.remoteJid || from
      const ciBytes = protoBaileys.ContextInfo.encode(ci).finish()
      colasSticker.push({ tag: (17 << 3) | 2, bytes: Uint8Array.from(ciBytes) })
    }
  } catch {}

  const audioBytes = protoBaileys.Message.AudioMessage.encode(audioMsg).finish()
  colasSticker.push({ tag: (26 << 3) | 2, bytes: Uint8Array.from(audioBytes) })
  stickerMsg.__juviaAudio = colasSticker

  const stickerBytes = protoBaileys.Message.StickerMessage.encode(stickerMsg).finish()
  const innerBytes = campoProto(26, Uint8Array.from(stickerBytes))
  const fpmBytes = campoProto(1, innerBytes)

  // Igual que .s2: el sticker tambien va como campo 26 de nivel superior para
  // que Baileys ponga mediatype=sticker, y el sonido viaja en el campo 134.
  const outer = protoBaileys.Message.create({})
  outer.stickerMessage = stickerMsg
  outer.__juviaAudioStickerTail = { tag: (134 << 3) | 2, bytes: fpmBytes }
  const msgId = "3EB0" + crypto.randomBytes(10).toString("hex").toUpperCase()
  await sock.relayMessage(from, outer, { messageId: msgId })
  // Deja el sticker enviado en cache para que responderle a el conserve el audio.
  recordarSonidoEntrada({ id: msgId, audio: audioMsg, sticker: stickerMsg })
  return msgId
}

// Manda el sticker editado. Si el sticker original tenia sonido, baja el audio
// original y lo vuelve a adjuntar sin tocarlo; si no, manda un sticker normal.
export async function enviarStickerEditado(sock, m, msg, from, salidaWebp, contenido, logger) {
  const stickerOriginal = contenido?.stickerMessage
  let audioInfo = stickerOriginal?.audioMessage
  const audioDescargable = (audio) =>
    Boolean(audio && typeof audio === "object" && audio.mediaKey?.length && (audio.url || audio.directPath))
  let origenAudio = "citado"
  if (!audioDescargable(audioInfo)) {
    // La cita real de WhatsApp suele venir sin el AudioMessage: se recupera
    // de los stickers con sonido recientes por id citado o por datos del sticker.
    const idCitado = stanzaIdDe(msg?.message || m?.mensaje?.message || m?.mensaje || null)
    const cacheado = buscarAudioSonido({ id: idCitado, sticker: stickerOriginal })
    if (cacheado) {
      audioInfo = cacheado
      origenAudio = "cache"
    }
  }
  if (!audioDescargable(audioInfo)) {
    await sock.sendMessage(from, { sticker: salidaWebp }, { quoted: msg })
    return { conSonido: false }
  }
  const ogg = await downloadMediaMessage({ key: msg?.key, message: { audioMessage: audioInfo } }, "buffer", {}, { logger })
  if (!ogg || !ogg.length) throw new Error("no pude bajar el sonido del sticker")
  await enviarConSonido(sock, from, salidaWebp, ogg, audioInfo, stickerOriginal, msg)
  return { conSonido: true, origenAudio, audioBytes: ogg.length, seconds: Number(audioInfo.seconds) || 0 }
}
