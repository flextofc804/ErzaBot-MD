// Cache en memoria de stickers con sonido recientes.
// Sirve para recuperar el audio cuando la cita de WhatsApp llega sin el
// (contextInfo.quotedMessage muchas veces trae solo el StickerMessage).
// Sin imports para poder usarse desde lib/handler.js, handler.js y los comandos.

const CLAVES_GLOBAL = "__juviaSonidoCache"
const MAX_ENTRADAS = 300
const ENVOLTORIOS = [
  "audioStickerMessage",
  "ephemeralMessage",
  "viewOnceMessage",
  "viewOnceMessageV2",
  "viewOnceMessageV2Extension",
  "documentWithCaptionMessage",
  "editedMessage",
  "deviceSentMessage"
]

function cache() {
  if (!globalThis[CLAVES_GLOBAL]) {
    globalThis[CLAVES_GLOBAL] = { porId: new Map(), porSha: new Map(), orden: [] }
  }
  return globalThis[CLAVES_GLOBAL]
}

function hex(buf) {
  if (!buf || !buf.length) return ""
  try {
    return Buffer.from(buf).toString("hex")
  } catch {
    return ""
  }
}

function clavesDe(media) {
  if (!media || typeof media !== "object") return []
  const lista = [media.fileSha256, media.fileEncSha256, media.mediaKey]
  return lista.map(hex).filter(Boolean)
}

// Saca { audio, sticker } de un contenido ya decodificado, abriendo envoltorios.
export function extraerSonido(contenido, profundidad = 0) {
  if (!contenido || typeof contenido !== "object" || profundidad > 6) return null
  const sticker = contenido.stickerMessage
  if (sticker?.audioMessage) return { audio: sticker.audioMessage, sticker }
  for (const clave of ENVOLTORIOS) {
    const interno = contenido[clave]?.message
    if (!interno) continue
    const hallado = extraerSonido(interno, profundidad + 1)
    if (hallado) return hallado
  }
  return null
}

// Busca contextInfo.quotedMessage con sonido dentro de un mensaje decodificado.
function buscarCitados(nodo, salida, profundidad = 0) {
  if (!nodo || typeof nodo !== "object" || profundidad > 6) return
  if (Array.isArray(nodo)) {
    for (const item of nodo) buscarCitados(item, salida, profundidad + 1)
    return
  }
  const ci = nodo.contextInfo
  if (ci?.quotedMessage) {
    const sonido = extraerSonido(ci.quotedMessage)
    if (sonido && ci.stanzaId) salida.push({ id: ci.stanzaId, ...sonido })
  }
  for (const clave of Object.keys(nodo)) {
    const valor = nodo[clave]
    if (valor && typeof valor === "object" && clave !== "contextInfo") buscarCitados(valor, salida, profundidad + 1)
  }
}

function guardarEntrada({ id, audio, sticker }) {
  if (!audio) return
  const c = cache()
  const entrada = { id: id || "", audio, sticker: sticker || null }
  if (id) c.porId.set(id, entrada)
  for (const clave of [...clavesDe(audio), ...clavesDe(sticker)]) c.porSha.set(clave, entrada)
  c.orden.push(entrada)
  while (c.orden.length > MAX_ENTRADAS) {
    const vieja = c.orden.shift()
    if (vieja.id && c.porId.get(vieja.id) === vieja) c.porId.delete(vieja.id)
    for (const clave of [...clavesDe(vieja.audio), ...clavesDe(vieja.sticker)]) {
      if (c.porSha.get(clave) === vieja) c.porSha.delete(clave)
    }
  }
}

// Registra un sticker con sonido visto en el chat (y los citados que traiga).
export function recordarSonido(keyId, contenido) {
  try {
    const propio = extraerSonido(contenido)
    if (propio) guardarEntrada({ id: String(keyId || ""), ...propio })
    const citados = []
    buscarCitados(contenido, citados)
    for (const citado of citados) guardarEntrada(citado)
  } catch {}
}

// Registra un sticker con sonido enviado por el bot.
export function recordarSonidoEntrada(entrada) {
  try {
    guardarEntrada(entrada || {})
  } catch {}
}

// Busca el AudioMessage por id del mensaje citado o por datos del sticker.
export function buscarAudioSonido({ id, sticker } = {}) {
  try {
    const c = cache()
    if (id && c.porId.has(String(id))) return c.porId.get(String(id)).audio
    for (const clave of clavesDe(sticker)) {
      if (c.porSha.has(clave)) return c.porSha.get(clave).audio
    }
  } catch {}
  return null
}

// contextInfo.stanzaId del mensaje del comando (venga envuelto o no).
export function stanzaIdDe(mensaje, profundidad = 0) {
  if (!mensaje || typeof mensaje !== "object" || profundidad > 6) return ""
  if (mensaje.contextInfo?.stanzaId) return String(mensaje.contextInfo.stanzaId)
  for (const clave of Object.keys(mensaje)) {
    const valor = mensaje[clave]
    if (!valor || typeof valor !== "object") continue
    if (clave === "contextInfo") continue
    const hallado = stanzaIdDe(valor, profundidad + 1)
    if (hallado) return hallado
  }
  return ""
}
