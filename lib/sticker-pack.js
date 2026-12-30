import fs from "fs"
import crypto from "crypto"
import { encryptedStream, MEDIA_PATH_MAP, MEDIA_HKDF_KEY_MAPPING } from "@whiskeysockets/baileys"
import { imageToSticker, loadSharp, loadFfmpeg, tempFile, removeFile, BINARIO_FFMPEG, execFile } from "./media-tools.js"

const SL_UA = "androidapp.stickerly/3.17.0 (Redmi 7; U; Android 29; en-US; us;)"
const SL_FILTRO = {
  extendSearchResult: false,
  minStickerCount: 3,
  stickerType: "ALL",
  languages: ["ALL"],
  sortBy: "RECOMMENDED",
  searchBy: "ALL"
}

export const SPACK_PENDIENTES = new Map()

export async function stickerlyBuscarPacks(keyword) {
  const respuesta = await fetch("https://api.sticker.ly/v4/stickerPack/smartSearch", {
    method: "POST",
    headers: {
      "User-Agent": SL_UA,
      "Content-Type": "application/json",
      "x-duid": Math.random().toString(16).slice(2, 18).padEnd(16, "0")
    },
    body: JSON.stringify({ keyword: String(keyword).slice(0, 60), enabledKeywordSearch: true, filter: SL_FILTRO }),
    signal: AbortSignal.timeout(20000)
  })
  const json = await respuesta.json().catch(() => null)
  const packs = json?.result?.stickerPacks
  if (Array.isArray(packs) && packs.length) return packs
  if (!json || json.error) {
    const mensaje = json?.error?.internalErrorMessage
    throw new Error(typeof mensaje === "string" && mensaje ? mensaje : "sin resultados")
  }
  const hallados = []
  const buscar = (objeto, profundidad = 0) => {
    if (!objeto || typeof objeto !== "object" || profundidad > 4 || hallados.length) return
    if (Array.isArray(objeto)) {
      for (const item of objeto) buscar(item, profundidad + 1)
      return
    }
    if ("resourceUrlPrefix" in objeto || "shareUrl" in objeto || "stickerPackId" in objeto) {
      hallados.push(objeto)
      return
    }
    for (const clave of Object.keys(objeto)) buscar(objeto[clave], profundidad + 1)
  }
  buscar(json)
  return hallados
}

export async function stickerlyUrlsDePack(pack) {
  if (pack.resourceUrlPrefix && Array.isArray(pack.resourceFiles) && pack.resourceFiles.length) {
    return pack.resourceFiles.map((archivo) => pack.resourceUrlPrefix + archivo)
  }
  const ids = [String(pack.shareUrl || "").split("/").pop(), pack.packId, pack.stickerPackId, pack.id].filter(Boolean)
  for (const id of ids) {
    try {
      const respuesta = await fetch(`https://api.sticker.ly/v3.1/stickerPack/${encodeURIComponent(String(id))}`, {
        headers: { "User-Agent": SL_UA },
        signal: AbortSignal.timeout(20000)
      })
      if (!respuesta.ok) continue
      const resultado = (await respuesta.json().catch(() => null))?.result
      if (resultado?.stickers?.length && resultado.resourceUrlPrefix) {
        return resultado.stickers.map((sticker) => resultado.resourceUrlPrefix + sticker.fileName)
      }
    } catch {}
  }
  return []
}

export async function stickerListo(buffer) {
  const esWebp =
    buffer.subarray(0, 4).toString("latin1") === "RIFF" && buffer.subarray(8, 12).toString("latin1") === "WEBP"
  if (esWebp) {
    const animado = buffer.includes("ANIM")
    return buffer.length <= (animado ? 500 * 1024 : 100 * 1024) ? buffer : null
  }
  try {
    return await imageToSticker(buffer)
  } catch {
    return null
  }
}

const CRC_TABLA = (() => {
  const tabla = new Int32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    tabla[n] = c
  }
  return tabla
})()

function crc32(buffer) {
  let crc = 0xffffffff
  for (let i = 0; i < buffer.length; i += 1) crc = CRC_TABLA[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function buildZipArchivo(archivos) {
  const partesLocales = []
  const partesCentrales = []
  let offset = 0
  for (const { name, data } of archivos) {
    const nombreBuffer = Buffer.from(name, "utf8")
    const crc = crc32(data)
    const cabeceraLocal = Buffer.alloc(30)
    cabeceraLocal.writeUInt32LE(0x04034b50, 0)
    cabeceraLocal.writeUInt16LE(20, 4)
    cabeceraLocal.writeUInt32LE(crc, 14)
    cabeceraLocal.writeUInt32LE(data.length, 18)
    cabeceraLocal.writeUInt32LE(data.length, 22)
    cabeceraLocal.writeUInt16LE(nombreBuffer.length, 26)
    partesLocales.push(cabeceraLocal, nombreBuffer, data)
    const cabeceraCentral = Buffer.alloc(46)
    cabeceraCentral.writeUInt32LE(0x02014b50, 0)
    cabeceraCentral.writeUInt16LE(20, 4)
    cabeceraCentral.writeUInt16LE(20, 6)
    cabeceraCentral.writeUInt32LE(crc, 16)
    cabeceraCentral.writeUInt32LE(data.length, 20)
    cabeceraCentral.writeUInt32LE(data.length, 24)
    cabeceraCentral.writeUInt16LE(nombreBuffer.length, 28)
    cabeceraCentral.writeUInt32LE(offset, 42)
    partesCentrales.push(cabeceraCentral, nombreBuffer)
    offset += cabeceraLocal.length + nombreBuffer.length + data.length
  }
  const inicioDirectorio = offset
  const directorio = Buffer.concat(partesCentrales)
  const finDirectorio = Buffer.alloc(22)
  finDirectorio.writeUInt32LE(0x06054b50, 0)
  finDirectorio.writeUInt16LE(archivos.length, 8)
  finDirectorio.writeUInt16LE(archivos.length, 10)
  finDirectorio.writeUInt32LE(directorio.length, 12)
  finDirectorio.writeUInt32LE(inicioDirectorio, 16)
  return Buffer.concat([...partesLocales, directorio, finDirectorio])
}

function webpAnimadoAEstatico(webp) {
  try {
    if (!webp || webp.length < 30) return null
    if (webp.subarray(0, 4).toString("latin1") !== "RIFF" || webp.subarray(8, 12).toString("latin1") !== "WEBP") {
      return null
    }
    if (!webp.includes("ANIM")) return webp
    let vp8 = null
    let vp8l = null
    let alfa = null
    let cabeceraVp8x = null
    let offset = 12
    while (offset + 8 <= webp.length) {
      const fourcc = webp.toString("latin1", offset, offset + 4)
      const tamanio = webp.readUInt32LE(offset + 4)
      const inicioDatos = offset + 8
      if (fourcc === "VP8 " || fourcc === "VP8") {
        vp8 = webp.subarray(inicioDatos, inicioDatos + tamanio)
      } else if (fourcc === "VP8L") {
        vp8l = webp.subarray(inicioDatos, inicioDatos + tamanio)
      } else if (fourcc === "VP8X") {
        cabeceraVp8x = webp.subarray(inicioDatos, inicioDatos + tamanio)
      } else if (fourcc === "ANMF") {
        let sub = inicioDatos + 16
        const finAnmf = inicioDatos + tamanio
        while (sub + 8 <= finAnmf) {
          const subFour = webp.toString("latin1", sub, sub + 4)
          const subTam = webp.readUInt32LE(sub + 4)
          if (subFour === "VP8 " || subFour === "VP8") vp8 = webp.subarray(sub + 8, sub + 8 + subTam)
          else if (subFour === "VP8L") vp8l = webp.subarray(sub + 8, sub + 8 + subTam)
          else if (subFour === "ALPH") alfa = webp.subarray(sub + 8, sub + 8 + subTam)
          sub += 8 + subTam + (subTam % 2)
        }
        if (vp8 || vp8l) break
      }
      offset = inicioDatos + tamanio + (tamanio % 2)
    }
    if (!vp8 && !vp8l) return null
    let ancho = 1
    let alto = 1
    if (cabeceraVp8x && cabeceraVp8x.length >= 10) {
      ancho = 1 + (cabeceraVp8x[4] | (cabeceraVp8x[5] << 8) | (cabeceraVp8x[6] << 16))
      alto = 1 + (cabeceraVp8x[7] | (cabeceraVp8x[8] << 8) | (cabeceraVp8x[9] << 16))
    }
    const vp8xNuevo = Buffer.alloc(10)
    vp8xNuevo[0] = alfa ? 0x10 : 0
    vp8xNuevo[4] = (ancho - 1) & 0xff
    vp8xNuevo[5] = ((ancho - 1) >> 8) & 0xff
    vp8xNuevo[6] = ((ancho - 1) >> 16) & 0xff
    vp8xNuevo[7] = (alto - 1) & 0xff
    vp8xNuevo[8] = ((alto - 1) >> 8) & 0xff
    vp8xNuevo[9] = ((alto - 1) >> 16) & 0xff
    const chunks = [["VP8X", vp8xNuevo]]
    if (alfa) chunks.push(["ALPH", alfa])
    chunks.push(vp8 ? ["VP8 ", vp8] : ["VP8L", vp8l])
    let cuerpo = Buffer.from("WEBP", "latin1")
    let total = 4
    const datosChunks = []
    for (const [fourcc, datos] of chunks) {
      const cabecera = Buffer.alloc(8)
      cabecera.write(fourcc, 0, "latin1")
      cabecera.writeUInt32LE(datos.length, 4)
      const relleno = datos.length % 2 ? Buffer.alloc(1) : null
      datosChunks.push(cabecera, datos)
      if (relleno) datosChunks.push(relleno)
      total += 8 + datos.length + (relleno ? 1 : 0)
    }
    const cabeceraRiff = Buffer.from("RIFF", "latin1")
    const tamanioRiff = Buffer.alloc(4)
    tamanioRiff.writeUInt32LE(total, 0)
    return Buffer.concat([cabeceraRiff, tamanioRiff, cuerpo, ...datosChunks])
  } catch {
    return null
  }
}

async function trayPngDe(webp) {
  const webpPlano = webpAnimadoAEstatico(webp) || webp
  try {
    const sharp = await loadSharp()
    if (sharp) {
      return await sharp(webpPlano)
        .resize(96, 96, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
        .png()
        .toBuffer()
    }
  } catch {}
  let inFile = tempFile("trayin")
  const outFile = tempFile("tray.png")
  fs.writeFileSync(inFile, webpPlano)
  try {
    const filtroTray =
      "scale='min(96,iw)':'min(96,ih)':force_original_aspect_ratio=decrease,format=rgba,pad=96:96:-1:-1:color=#00000000"
    await new Promise((resolver, rechazar) => {
      execFile(
        BINARIO_FFMPEG,
        ["-y", "-i", inFile, "-vf", filtroTray, "-vframes", "1", "-vcodec", "png", outFile],
        { timeout: 30000 },
        (error) => (error ? rechazar(error) : resolver())
      )
    })
    return fs.readFileSync(outFile)
  } catch {
    inFile = tempFile("tray.txt")
    try {
      await new Promise((resolver, rechazar) => {
        execFile(
          BINARIO_FFMPEG,
          ["-y", "-f", "lavfi", "-i", "color=#1B1B1B:s=96x96", "-frames:v", "1", "-update", "1", outFile],
          { timeout: 30000 },
          (error) => (error ? rechazar(error) : resolver())
        )
      })
      return fs.readFileSync(outFile)
    } catch {
      return Buffer.alloc(0)
    }
  } finally {
    removeFile(inFile)
    removeFile(outFile)
  }
}

async function sticker512(webp) {
  const animado = Buffer.isBuffer(webp) && webp.includes("ANIM")
  try {
    const sharp = await loadSharp()
    if (sharp) {
      return await sharp(webp, animado ? { animated: true } : {})
        .resize(512, 512, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
        .webp({ quality: 70 })
        .toBuffer()
    }
  } catch {}
  try {
    const entrada = animado ? webpAnimadoAEstatico(webp) || webp : webp
    const inFile = tempFile("pk512in")
    const outFile = tempFile("pk512.webp")
    fs.writeFileSync(inFile, entrada)
    try {
      const filtro =
        "scale='min(512,iw)':'min(512,ih)':force_original_aspect_ratio=decrease,format=rgba,pad=512:512:-1:-1:color=#00000000"
      await new Promise((resolver, rechazar) => {
        execFile(
          BINARIO_FFMPEG,
          ["-y", "-i", inFile, "-vf", filtro, "-frames:v", "1", "-an", "-vcodec", "libwebp", outFile],
          { timeout: 60000 },
          (error) => (error ? rechazar(error) : resolver())
        )
      })
      const salida = fs.readFileSync(outFile)
      if (salida.length > 16) return salida
      throw new Error("salida vacía")
    } finally {
      removeFile(inFile)
      removeFile(outFile)
    }
  } catch {
    return webp
  }
}

async function esperarArchivoListo(ruta, tamanioMinimo, timeoutMs = 10000) {
  const inicio = Date.now()
  for (;;) {
    try {
      const estado = fs.statSync(ruta)
      if (estado && estado.size >= tamanioMinimo) return estado.size
    } catch {}
    if (Date.now() - inicio > timeoutMs) throw new Error("el pack cifrado no terminó de escribirse a tiempo")
    await new Promise((resolver) => setTimeout(resolver, 10))
  }
}

let TIPOS_REGISTRADOS = false

function registrarTiposStickerPack() {
  if (TIPOS_REGISTRADOS) return true
  try {
    if (!MEDIA_PATH_MAP["sticker-pack"]) MEDIA_PATH_MAP["sticker-pack"] = "/mms/sticker-pack"
    if (!MEDIA_HKDF_KEY_MAPPING["sticker-pack"]) MEDIA_HKDF_KEY_MAPPING["sticker-pack"] = "Sticker Pack"
    TIPOS_REGISTRADOS = true
  } catch {}
  return TIPOS_REGISTRADOS
}

export async function mandarPackReal(sock, from, msg, nombrePack, stickersWebp) {
  registrarTiposStickerPack()
  const { proto } = await import("@whiskeysockets/baileys")
  const packId = crypto.randomUUID()
  const archivosZip = []
  const stickers = []
  for (const webp of stickersWebp) {
    const webpOk = await sticker512(webp)
    const nombreSticker = `${crypto.createHash("sha256").update(webpOk).digest("base64").replace(/\//g, "-")}.webp`
    if (stickers.some((existente) => existente.fileName === nombreSticker)) continue
    archivosZip.push({ name: nombreSticker, data: webpOk })
    stickers.push({
      fileName: nombreSticker,
      mimetype: "image/webp",
      isAnimated: webpOk.includes("ANIM"),
      isLottie: false,
      emojis: ["\u{1F30A}", "\u{1F4A7}", "\u{1F499}"],
      accessibilityLabel: "\u200e"
    })
  }
  if (!archivosZip.length) throw new Error("pack sin stickers")

  const trayPng = await trayPngDe(stickersWebp[0])
  const trayIconFileName = trayPng && trayPng.length > 8 ? `${packId}.png` : null
  if (trayIconFileName) archivosZip.push({ name: trayIconFileName, data: trayPng })

  const contenidos = stickers.map((sticker) => ({
    image_file: sticker.fileName,
    emojis: sticker.emojis,
    isAnimated: sticker.isAnimated
  }))

  const contentsJson = JSON.stringify(
    {
      android_play_store_link: "https://play.google.com/store/apps/details?id=com.whatsapp.stickers",
      ios_app_download_link: "https://apps.apple.com/app/whatsapp-messenger/id310633997",
      image_data_version: "1",
      avoid_cache: false,
      sticker_packs: [
        {
          identifier: packId,
          name: String(nombrePack || "Sticker Pack").slice(0, 60),
          publisher: "JuviaBot-MD",
          publisher_email: "",
          publisher_website: "",
          privacy_policy_website: "",
          license_agreement_website: "",
          image_data_version: "1",
          ...(trayIconFileName ? { tray_image_file: trayIconFileName } : {}),
          animated_sticker_pack: contenidos.some((contenido) => contenido.isAnimated),
          pack_description: `Pack de ${String(nombrePack || "Stickers").slice(0, 40)}`,
          stickers: contenidos
        }
      ]
    },
    null,
    2
  )
  archivosZip.unshift({ name: "contents.json", data: Buffer.from(contentsJson, "utf8") })

  const zip = buildZipArchivo(archivosZip)
  const cifrado = await encryptedStream(zip, "sticker-pack")
  await esperarArchivoListo(cifrado.encFilePath, Math.ceil(zip.length / 16) * 16 + 10)
  let subido = null
  try {
    subido = await sock.waUploadToServer(cifrado.encFilePath, {
      mediaType: "sticker-pack",
      fileEncSha256B64: cifrado.fileEncSha256.toString("base64"),
      timeoutMs: 120000
    })
  } finally {
    try {
      if (cifrado.encFilePath && fs.existsSync(cifrado.encFilePath)) fs.unlinkSync(cifrado.encFilePath)
    } catch {}
  }
  const rutaDirecta = subido?.directPath || subido?.direct_path
  if (!rutaDirecta) throw new Error("WhatsApp no devolvió la ruta del pack")

  const mensajePack = proto.Message.StickerPackMessage.fromObject({
    stickerPackId: packId,
    name: String(nombrePack || "Sticker Pack").slice(0, 60),
    publisher: "JuviaBot-MD",
    packDescription: `Pack de ${String(nombrePack || "Stickers").slice(0, 40)}`,
    stickerPackOrigin: proto.Message.StickerPackMessage.StickerPackOrigin?.USER_CREATED ?? 2,
    stickerPackSize: zip.length,
    stickers,
    fileSha256: cifrado.fileSha256,
    fileEncSha256: cifrado.fileEncSha256,
    mediaKey: cifrado.mediaKey,
    directPath: rutaDirecta,
    fileLength: cifrado.fileLength,
    mediaKeyTimestamp: Math.floor(Date.now() / 1000),
    ...(trayIconFileName ? { trayIconFileName } : {})
  })
  await sock.relayMessage(from, { stickerPackMessage: mensajePack }, {})
  return { packId, stickers: stickers.length }
}

export async function spackPorNombre(sock, from, msg, nombre, reply) {
  await reply(`📦 Preparando el pack de stickers *${nombre}*...`)
  let packs = []
  try {
    packs = await stickerlyBuscarPacks(nombre)
  } catch (error) {
    await reply(`No encontré packs de *${nombre}* (${String(error?.message || error).slice(0, 60)})`)
    return
  }
  if (!packs.length) {
    await reply(
      `No encontré packs de *${nombre}* 🚫\nProbá con otra palabra (en inglés hay muchos más): \`.spack cats\``
    )
    return
  }
  const palabras = String(nombre)
    .toLowerCase()
    .split(/\s+/)
    .filter((palabra) => palabra.length > 1)
  const coincide = (titulo) => {
    const limpio = String(titulo || "")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, " ")
    const minimo = Math.max(1, Math.ceil(palabras.length / 2))
    return palabras.filter((palabra) => limpio.includes(palabra)).length >= minimo
  }
  const ordenados = [...packs].sort((a, b) => (coincide(b.name) ? 1 : 0) - (coincide(a.name) ? 1 : 0))
  const elegido = ordenados[0]
  const urls = await stickerlyUrlsDePack(elegido).catch(() => [])
  if (!urls.length) {
    await reply("El pack no tiene stickers descargables, probá con otra búsqueda")
    return
  }
  const buffers = []
  for (const url of urls.slice(0, 26)) {
    try {
      const respuesta = await fetch(url, { signal: AbortSignal.timeout(20000) })
      if (!respuesta.ok) continue
      const sticker = await stickerListo(Buffer.from(await respuesta.arrayBuffer()))
      if (!sticker) continue
      buffers.push(sticker)
    } catch {}
  }
  if (!buffers.length) {
    await reply("No pude bajar los stickers del pack, probá de nuevo 🔁")
    return
  }
  try {
    await mandarPackReal(sock, from, msg, String(elegido.name || nombre), buffers)
  } catch {
    for (const sticker of buffers) {
      try {
        await sock.sendMessage(from, { sticker })
      } catch {}
    }
  }
}

export { loadFfmpeg }
