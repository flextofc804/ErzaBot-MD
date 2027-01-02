// Lee y cambia solo el bloque EXIF (JSON de WhatsApp) de un sticker WebP.
// Los chunks de imagen no se tocan: no se recomprime ni se cambia la calidad.
const TAG_WA = 0x5741
const CLAVES_ENVOLTORIO = [
  "ephemeralMessage",
  "viewOnceMessage",
  "viewOnceMessageV2",
  "viewOnceMessageV2Extension",
  "documentWithCaptionMessage",
  "audioStickerMessage"
]

export const CLAVE_NOMBRE_VIEJA = "sticker-name"
export const CLAVE_PACK_NOMBRE = "sticker-pack-name"
export const CLAVE_PACK_PUBLISHER = "sticker-pack-publisher"
export const CLAVE_DESCRIPCION = "accessibility-text"

export function desenvolver(contenido) {
  let actual = contenido || null
  for (let i = 0; i < 4 && actual; i++) {
    const envoltorio = CLAVES_ENVOLTORIO.find((clave) => actual && actual[clave] && actual[clave].message)
    if (!envoltorio) break
    actual = actual[envoltorio].message
  }
  return actual
}

export function esWebp(buffer) {
  return (
    Buffer.isBuffer(buffer) &&
    buffer.length > 30 &&
    buffer.subarray(0, 4).toString("latin1") === "RIFF" &&
    buffer.subarray(8, 12).toString("latin1") === "WEBP"
  )
}

function leerChunks(webp) {
  const chunks = []
  let pos = 12
  while (pos + 8 <= webp.length) {
    const id = webp.toString("latin1", pos, pos + 4)
    const largo = webp.readUInt32LE(pos + 4)
    if (pos + 8 + largo > webp.length) break
    chunks.push({ id, datos: webp.subarray(pos + 8, pos + 8 + largo) })
    pos += 8 + largo + (largo & 1)
  }
  return chunks
}

function recortarJson(buffer) {
  const inicio = buffer.indexOf(0x7b)
  const fin = buffer.lastIndexOf(0x7d)
  if (inicio < 0 || fin <= inicio) return ""
  return buffer.subarray(inicio, fin + 1).toString("utf8")
}

function leerJsonDeExif(exif) {
  if (!exif || exif.length < 8) return null
  try {
    const little = exif[0] === 0x49 && exif[1] === 0x49
    const big = exif[0] === 0x4d && exif[1] === 0x4d
    if (little || big) {
      const u16 = (o) => (little ? exif.readUInt16LE(o) : exif.readUInt16BE(o))
      const u32 = (o) => (little ? exif.readUInt32LE(o) : exif.readUInt32BE(o))
      const ifd = u32(4)
      const cantidad = u16(ifd)
      for (let i = 0; i < cantidad; i++) {
        const entrada = ifd + 2 + i * 12
        if (entrada + 12 > exif.length) break
        if (u16(entrada) !== TAG_WA) continue
        const largo = u32(entrada + 4)
        const inicio = largo <= 4 ? entrada + 8 : u32(entrada + 8)
        if (inicio + largo > exif.length) break
        const texto = recortarJson(exif.subarray(inicio, inicio + largo))
        if (texto) return JSON.parse(texto)
      }
    }
  } catch {}
  const texto = recortarJson(exif)
  if (texto) {
    try {
      return JSON.parse(texto)
    } catch {}
  }
  return null
}

function crearExif(jsonTexto) {
  const datos = Buffer.from(jsonTexto, "utf8")
  // Cabecera TIFF de 26 bytes: header (8) + 1 entrada IFD (12) + siguiente IFD (4).
  // El JSON empieza en el offset 26 (0x1A).
  const cabecera = Buffer.from([
    0x49, 0x49, 0x2a, 0x00, // II + 42
    0x08, 0x00, 0x00, 0x00, // offset del IFD = 8
    0x01, 0x00, // 1 entrada
    0x41, 0x57, // tag 0x5741 (sticker pack)
    0x07, 0x00, // tipo UNDEFINED
    0x00, 0x00, 0x00, 0x00, // largo del JSON
    0x1a, 0x00, 0x00, 0x00, // offset del JSON = 26
    0x00, 0x00, 0x00, 0x00 // siguiente IFD = 0
  ])
  cabecera.writeUInt32LE(datos.length, 14)
  return Buffer.concat([cabecera, datos])
}

function dimensiones(chunks) {
  for (const chunk of chunks) {
    if (chunk.id === "VP8X" && chunk.datos.length >= 10) {
      const d = chunk.datos
      return {
        ancho: 1 + (d[4] | (d[5] << 8) | (d[6] << 16)),
        alto: 1 + (d[7] | (d[8] << 8) | (d[9] << 16))
      }
    }
    if (chunk.id === "VP8L" && chunk.datos.length >= 5) {
      const bits = chunk.datos.readUInt32LE(1)
      return { ancho: (bits & 0x3fff) + 1, alto: ((bits >> 14) & 0x3fff) + 1 }
    }
    if (chunk.id === "VP8 " && chunk.datos.length >= 10) {
      return {
        ancho: chunk.datos.readUInt16LE(6) & 0x3fff,
        alto: chunk.datos.readUInt16LE(8) & 0x3fff
      }
    }
  }
  return { ancho: 512, alto: 512 }
}

function escribirWebp(chunks, exifDatos) {
  const salida = []
  const conExif = Boolean(exifDatos)
  const tieneVp8x = chunks.some((chunk) => chunk.id === "VP8X")
  if (tieneVp8x) {
    for (const chunk of chunks) {
      if (chunk.id === "EXIF") continue
      if (chunk.id === "VP8X") {
        const datos = Buffer.from(chunk.datos)
        if (datos.length) datos[0] = conExif ? datos[0] | 0x08 : datos[0] & ~0x08
        salida.push({ id: chunk.id, datos })
      } else {
        salida.push(chunk)
      }
    }
  } else {
    const { ancho, alto } = dimensiones(chunks)
    const vp8l = chunks.find((chunk) => chunk.id === "VP8L")
    const conAlfa = chunks.some((chunk) => chunk.id === "ALPH") || Boolean(vp8l && vp8l.datos.length && (vp8l.datos[0] & 0x10))
    const vp8x = Buffer.alloc(10)
    vp8x[0] = (conAlfa ? 0x10 : 0) | (conExif ? 0x08 : 0)
    const w = ancho - 1
    const h = alto - 1
    vp8x[4] = w & 0xff
    vp8x[5] = (w >> 8) & 0xff
    vp8x[6] = (w >> 16) & 0xff
    vp8x[7] = h & 0xff
    vp8x[8] = (h >> 8) & 0xff
    vp8x[9] = (h >> 16) & 0xff
    salida.push({ id: "VP8X", datos: vp8x })
    for (const chunk of chunks) if (chunk.id !== "EXIF") salida.push(chunk)
  }
  if (conExif) salida.push({ id: "EXIF", datos: exifDatos })

  const partes = [Buffer.from("RIFF", "latin1"), Buffer.alloc(4), Buffer.from("WEBP", "latin1")]
  let total = 4
  for (const chunk of salida) {
    const cabecera = Buffer.alloc(8)
    cabecera.write(chunk.id, 0, "latin1")
    cabecera.writeUInt32LE(chunk.datos.length, 4)
    partes.push(cabecera, chunk.datos)
    total += 8 + chunk.datos.length
    if (chunk.datos.length & 1) {
      partes.push(Buffer.alloc(1))
      total += 1
    }
  }
  partes[1].writeUInt32LE(total, 0)
  return Buffer.concat(partes)
}

export function leerMetaSticker(buffer) {
  if (!esWebp(buffer)) return {}
  const exif = leerChunks(buffer).find((chunk) => chunk.id === "EXIF")
  return (exif && leerJsonDeExif(exif.datos)) || {}
}

function escribirMeta(chunks, meta) {
  if (!Object.keys(meta).length) return escribirWebp(chunks, null)
  return escribirWebp(chunks, crearExif(JSON.stringify(meta)))
}

function limpiarClavesViejas(meta) {
  delete meta[CLAVE_NOMBRE_VIEJA]
  delete meta[CLAVE_DESCRIPCION]
}

// clave: campo del JSON EXIF. valor vacío o null: borra solo ese campo.
// Siempre borra las claves viejas sticker-name y accessibility-text.
export function cambiarMetaSticker(buffer, clave, valor) {
  if (!esWebp(buffer)) throw new Error("el archivo no es un sticker webp")
  const chunks = leerChunks(buffer)
  const exifViejo = chunks.find((chunk) => chunk.id === "EXIF")
  const meta = { ...((exifViejo && leerJsonDeExif(exifViejo.datos)) || {}) }
  limpiarClavesViejas(meta)
  const texto = String(valor ?? "").trim()
  if (texto) meta[clave] = texto
  else delete meta[clave]
  return escribirMeta(chunks, meta)
}

// texto: nombre del pack. Vacío: borra el nombre.
// No toca el publicador. Siempre quita sticker-name y accessibility-text.
export function cambiarNombreSticker(buffer, texto) {
  if (!esWebp(buffer)) throw new Error("el archivo no es un sticker webp")
  const chunks = leerChunks(buffer)
  const exifViejo = chunks.find((chunk) => chunk.id === "EXIF")
  const meta = { ...((exifViejo && leerJsonDeExif(exifViejo.datos)) || {}) }
  limpiarClavesViejas(meta)
  const limpio = String(texto ?? "").trim()
  if (limpio) meta[CLAVE_PACK_NOMBRE] = limpio
  else delete meta[CLAVE_PACK_NOMBRE]
  return escribirMeta(chunks, meta)
}

// Limpia el nombre del autor: quita símbolos/control que rompen el EXIF/JSON.
// Mantiene letras (incluye acentos), números, espacios y . - _
export function limpiarNombreAutor(nombre) {
  const texto = String(nombre ?? "")
  const sinSimbolos = texto.replace(/[^\p{L}\p{N}\s.\-_]/gu, "")
  return sinSimbolos.replace(/\s+/g, " ").trim()
}

const COUNTRY_DIGITS = {
  1: [11, 11], 34: [11, 11], 39: [11, 13], 44: [12, 12], 49: [12, 13],
  51: [11, 11], 52: [12, 13], 53: [10, 10], 54: [12, 13], 55: [12, 13],
  56: [11, 11], 57: [12, 12], 58: [12, 12], 591: [11, 11], 593: [12, 12],
  595: [12, 12], 598: [11, 11], 502: [11, 11], 503: [11, 11], 504: [11, 11],
  505: [11, 11], 506: [11, 11], 507: [11, 11], 509: [11, 11]
}

// Devuelve el número sin el código de país si coincide con un código conocido.
// Si no coincide, devuelve el número completo (nunca vacío).
export function numeroSinCodigoPais(numero) {
  const digitos = String(numero ?? "").replace(/\D/g, "")
  if (!digitos) return ""
  const claves = Object.keys(COUNTRY_DIGITS).sort((a, b) => b.length - a.length)
  for (const key of claves) {
    if (!digitos.startsWith(key)) continue
    const [min, max] = COUNTRY_DIGITS[key]
    if (digitos.length >= min && digitos.length <= max) {
      return digitos.slice(key.length)
    }
  }
  // Fallback: si tiene más de 10 dígitos, quitar los primeros 2.
  if (digitos.length > 10) return digitos.slice(2)
  return digitos
}
