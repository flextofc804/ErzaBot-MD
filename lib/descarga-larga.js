// Descarga de videos largos (1-2 h) en el propio servidor con yt-dlp.
//
// Antes se pedia siempre 1080p con --max-filesize 1900M: en un video de una o
// dos horas eso pesa mas de 2 GB, yt-dlp cortaba la descarga a la mitad y el
// video nunca se enviaba. Ahora se lee la lista de formatos y se elige la
// mejor calidad que entra en el limite de documento de WhatsApp (2 GB), con
// caidas a 720p/480p/360p si el archivo excede. El timeout se calcula por
// tamaño y se revisa el espacio libre en yt-tmp y en la carpeta temporal
// donde Baileys cifra el archivo antes de subirlo.

import fs from "fs"
import os from "os"
import path from "path"
import { spawn } from "child_process"
import { fileURLToPath } from "url"
import { ensureYtDlp, ensureFfmpeg } from "../youtube.js"

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const YT_TMP_DIR = path.join(root, "yt-tmp")
const ALTURA_MAXIMA_LOCAL = 1080
// WhatsApp acepta archivos de hasta 2 GB cuando se mandan como documento.
// Se deja margen para el cifrado y para no quedar justo en el limite.
const LIMITE_DOCUMENTO_BYTES = 1900 * 1024 * 1024
const TIMEOUT_DESCARGA_LOCAL = 35 * 60 * 1000

// Cadenas de respaldo si no se pudo leer la lista de formatos: van bajando de
// calidad para que un video de 1-2 h entre igual en el limite de WhatsApp.
const CADENAS_RESPALDO = [
  `bv*[height<=1080][vcodec^=avc1]+ba[ext=m4a]/bv*[height<=1080][vcodec^=avc1]+ba`,
  `bv*[height<=720][vcodec^=avc1]+ba[ext=m4a]/bv*[height<=720][vcodec^=avc1]+ba`,
  `bv*[height<=480]+ba[ext=m4a]/bv*[height<=480]+ba`,
  `b[height<=360]/b`
]

function log(message) {
  console.log(`[VIDEO] ${message}`)
}

function removeFile(file) {
  try {
    if (file && fs.existsSync(file)) fs.unlinkSync(file)
  } catch {}
}

function gigabytes(bytes) {
  return `${(Number(bytes) / 1024 / 1024 / 1024).toFixed(1)} GB`
}

// Espacio libre (en bytes) en un directorio; null si el SO no lo informa.
function espacioLibreEn(dir) {
  try {
    if (typeof fs.statfsSync !== "function") return null
    const st = fs.statfsSync(dir)
    return Number(st.bavail) * Number(st.bsize)
  } catch {
    return null
  }
}

function limpiarYtTmp(prefijo) {
  try {
    if (!fs.existsSync(YT_TMP_DIR)) return
    for (const nombre of fs.readdirSync(YT_TMP_DIR)) {
      const esBasura = nombre.endsWith(".part") || nombre.endsWith(".ytdl")
      if (prefijo ? nombre.startsWith(prefijo) || esBasura : esBasura) {
        removeFile(path.join(YT_TMP_DIR, nombre))
      }
    }
  } catch {}
}

// Archivos abandonados por reinicios/crashes (completos, no .part) son los que
// llenan el disco: se borran si llevan mas de 1 hora en yt-tmp.
function limpiarViejosYtTmp() {
  try {
    if (!fs.existsSync(YT_TMP_DIR)) return
    const corte = Date.now() - 60 * 60 * 1000
    for (const nombre of fs.readdirSync(YT_TMP_DIR)) {
      try {
        const ruta = path.join(YT_TMP_DIR, nombre)
        if (fs.statSync(ruta).mtimeMs < corte) removeFile(ruta)
      } catch {}
    }
  } catch {}
}

let jsRuntimeLocalOk = null
function soportaJsRuntimeLocal(binary) {
  if (jsRuntimeLocalOk !== null) return Promise.resolve(jsRuntimeLocalOk)
  return new Promise((resolve) => {
    let listo = false
    const child = spawn(binary, ["--js-runtimes", `node:${process.execPath}`, "--version"], { stdio: "ignore" })
    const terminar = (valor) => {
      if (listo) return
      listo = true
      jsRuntimeLocalOk = valor
      resolve(valor)
    }
    const timer = setTimeout(() => {
      try { child.kill("SIGKILL") } catch {}
      terminar(false)
    }, 30000)
    child.on("error", () => {
      clearTimeout(timer)
      terminar(false)
    })
    child.on("exit", (code) => {
      clearTimeout(timer)
      terminar(code === 0)
    })
  })
}

// Corre yt-dlp y devuelve su salida (para -J, el JSON con los formatos).
function leerInfoYtDlp(binary, args, timeoutMs = 120000) {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, { cwd: root, stdio: ["ignore", "pipe", "pipe"] })
    let salida = ""
    let error = ""
    const timer = setTimeout(() => {
      try { child.kill("SIGKILL") } catch {}
    }, timeoutMs)
    child.stdout.on("data", (d) => {
      if (salida.length < 64 * 1024 * 1024) salida += d.toString()
    })
    child.stderr.on("data", (d) => {
      error = (error + d.toString()).slice(-2000)
    })
    child.on("error", (e) => {
      clearTimeout(timer)
      reject(e)
    })
    child.on("exit", (code) => {
      clearTimeout(timer)
      if (code === 0 && salida.trim()) {
        resolve(salida)
        return
      }
      const cola = error.split("\n").filter((l) => l.trim() && !l.startsWith("WARNING")).slice(-1)[0] || `yt-dlp salio con codigo ${code}`
      reject(new Error(cola))
    })
  })
}

// Tamaño real o estimado de un formato de yt-dlp. YouTube muchas veces no
// informa filesize en los formatos DASH de videos largos: se calcula con el
// bitrate y la duración para poder decidir ANTES de bajar nada.
function tamanoFormato(formato, duracionSeg) {
  const directo = Number(formato?.filesize) || Number(formato?.filesize_approx) || 0
  if (directo > 0) return Math.round(directo * 1.02)
  const tbr = Number(formato?.tbr) || 0
  if (tbr > 0 && duracionSeg > 0) return Math.round(((tbr * 1000) / 8) * duracionSeg * 1.05)
  return 0
}

function esH264(formato) {
  return /^(avc1|avc3|h264)/i.test(String(formato?.vcodec || ""))
}

// Elige las combinaciones de formatos que ENTRAN en el limite de documento de
// WhatsApp, de mejor calidad a peor (1080p, 720p, 480p...).
// formatos: lista de "formats" que devuelve yt-dlp -J.
export function elegirPlanesFormatos(formatos, duracionSeg, limiteBytes = LIMITE_DOCUMENTO_BYTES, maxHeight = ALTURA_MAXIMA_LOCAL) {
  const lista = (Array.isArray(formatos) ? formatos : []).filter((f) => f && !f.has_drm && f.ext !== "mhtml")
  const esVideo = (f) => f.vcodec && f.vcodec !== "none"
  const tieneAudio = (f) => f.acodec && f.acodec !== "none"
  const esAudio = (f) => tieneAudio(f) && !esVideo(f)
  const porAltura = (f) => Number(f.height) > 0 && Number(f.height) <= maxHeight

  const videos = lista.filter((f) => esVideo(f) && !tieneAudio(f) && porAltura(f))
  const audios = lista
    .filter(esAudio)
    .map((f) => ({ id: f.format_id, ext: f.ext, bytes: tamanoFormato(f, duracionSeg) }))
    .filter((a) => a.id && a.bytes > 0)
    .sort((a, b) => (a.ext === "m4a" ? 0 : 1) - (b.ext === "m4a" ? 0 : 1) || a.bytes - b.bytes)

  const planes = []
  const alturas = new Set()
  // h264 (avc1) primero: WhatsApp lo reproduce sin problema aunque se mande
  // como documento; recien despues se ofrecen av01/vp9.
  const videosOrdenados = videos
    .slice()
    .sort(
      (a, b) =>
        (esH264(b) ? 1 : 0) - (esH264(a) ? 1 : 0) ||
        Number(b.height) - Number(a.height) ||
        tamanoFormato(a, duracionSeg) - tamanoFormato(b, duracionSeg)
    )
  for (const video of videosOrdenados) {
    const altura = Number(video.height) || 0
    if (alturas.has(altura)) continue
    const bytesVideo = tamanoFormato(video, duracionSeg)
    if (!bytesVideo) continue
    const audio = audios.find((a) => bytesVideo + a.bytes <= limiteBytes)
    if (!audio) continue
    alturas.add(altura)
    planes.push({ formato: `${video.format_id}+${audio.id}`, bytes: bytesVideo + audio.bytes, altura })
    if (planes.length >= 4) break
  }

  // Progresivos (audio+video en un solo archivo): red de seguridad para los
  // casos en que YouTube no informa tamaños de los formatos DASH o el servidor
  // no tiene ffmpeg para unir video+audio.
  const progresivos = lista
    .filter((f) => esVideo(f) && tieneAudio(f) && porAltura(f) && f.ext === "mp4")
    .map((f) => ({ id: f.format_id, altura: Number(f.height) || 0, bytes: tamanoFormato(f, duracionSeg), h264: esH264(f) }))
    .filter((f) => f.id && f.bytes > 0 && f.bytes <= limiteBytes)
    .sort((a, b) => b.altura - a.altura || (b.h264 ? 1 : 0) - (a.h264 ? 1 : 0))
  for (const f of progresivos) {
    if (alturas.has(f.altura)) continue
    alturas.add(f.altura)
    planes.push({ formato: f.id, bytes: f.bytes, altura: f.altura })
    if (planes.length >= 4) break
  }

  return planes
}

// Pide la lista de formatos con el cliente que se le pase y arma los planes.
async function planesLocales(binary, url, extras) {
  const args = ["-J", ...(await argsBaseYtDlp(binary, extras?.cliente, extras?.cookies)), url]

  let info
  try {
    info = JSON.parse(await leerInfoYtDlp(binary, args))
  } catch (e) {
    log(`no se pudo leer la lista de formatos: ${e?.message || e}`)
    return []
  }
  const duracionSeg = Number(info?.duration) || Number(extras?.duracion) || 0
  return elegirPlanesFormatos(info?.formats, duracionSeg)
}

// Un video de 1-2 h puede tardar mucho: el corte se calcula con el tamaño
// elegido (300 KB/s como piso realista) en vez de un tiempo fijo de 35 min.
function tiempoDescarga(bytes, duracionSeg) {
  const margen = 15 * 60 * 1000
  let estimado = TIMEOUT_DESCARGA_LOCAL
  if (bytes > 0) estimado = Math.max(estimado, Math.round((bytes / (300 * 1024)) * 1000) + margen)
  else if (duracionSeg > 0) estimado = Math.max(estimado, duracionSeg * 3000 + margen)
  return Math.min(estimado, 4 * 60 * 60 * 1000)
}

function urlLocalDe(consulta, videoId) {
  if (videoId) return `https://www.youtube.com/watch?v=${videoId}`
  const texto = String(consulta || "").trim()
  return /^https?:\/\//i.test(texto) ? texto : `ytsearch1:${texto}`
}

async function intentoLocal(binary, url, destino, extras) {
  const formato = extras?.formato || CADENAS_RESPALDO[0]
  const maxBytes = Number(extras?.maxBytes) > 0 ? Number(extras.maxBytes) : LIMITE_DOCUMENTO_BYTES
  const limiteMs = Number(extras?.timeoutMs) > 0 ? Number(extras.timeoutMs) : TIMEOUT_DESCARGA_LOCAL
  const args = [
    "-f", formato,
    "--merge-output-format", "mp4",
    "--max-filesize", `${Math.max(1, Math.floor(maxBytes / 1024 / 1024))}M`,
    "--no-mtime", "--no-simulate",
    "--retries", "5", "--fragment-retries", "5",
    "--concurrent-fragments", "4",
    "--newline", "--progress",
    "--print", "after_move:filepath",
    "--print", "json",
    "-o", destino,
    ...(await argsBaseYtDlp(binary, extras?.cliente, extras?.cookies))
  ]
  const ffmpeg = await ensureFfmpeg()
  if (ffmpeg && ffmpeg !== "ffmpeg") args.push("--ffmpeg-location", ffmpeg)
  args.push(url)

  log(`descarga yt-dlp: ${comandoLegible(binary, args)}`)
  return await new Promise((resolve, reject) => {
    const child = spawn(binary, args, { cwd: root, stdio: ["ignore", "pipe", "pipe"] })
    let restante = ""
    let stderrTodo = ""
    let titulo = null
    let rutaImpresa = null
    let excedeTamano = false
    const timer = setTimeout(() => {
      try { child.kill("SIGKILL") } catch {}
    }, limiteMs)
    const tratarLinea = (linea) => {
      const l = linea.trim()
      if (!l) return
      if (l.startsWith("{")) {
        try {
          const j = JSON.parse(l)
          titulo = j?.title || titulo
        } catch {}
        return
      }
      if (l.includes("larger than max-filesize") || l.includes("File is larger than")) {
        excedeTamano = true
        return
      }
      if (/^\[download\]\s+[\d.]+%/.test(l)) {
        const mPct = l.match(/^\[download\]\s+([\d.]+)%/)
        if (mPct && extras?.onProgreso) {
          try { extras.onProgreso(Number(mPct[1])) } catch {}
        }
        return
      }
      if (!l.startsWith("[")) {
        // linea de --print after_move:filepath (la ruta final del archivo)
        rutaImpresa = l
      }
    }
    child.stdout.on("data", (d) => {
      restante += d.toString()
      let idx
      while ((idx = restante.indexOf("\n")) >= 0) {
        const linea = restante.slice(0, idx)
        restante = restante.slice(idx + 1)
        tratarLinea(linea)
      }
    })
    child.stderr.on("data", (d) => {
      stderrTodo = (stderrTodo + d.toString()).slice(-4000)
    })
    child.on("error", (e) => {
      clearTimeout(timer)
      reject(e)
    })
    child.on("exit", (code) => {
      clearTimeout(timer)
      if (restante.trim()) tratarLinea(restante)
      if (!excedeTamano && /max-filesize|File is larger than/i.test(stderrTodo)) excedeTamano = true
      if (code === 0 && !excedeTamano) {
        resolve({ ruta: rutaImpresa, titulo })
        return
      }
      const cola = stderrTodo.split("\n").filter((l) => l.trim() && !l.startsWith("WARNING")).slice(-2).join(" ").trim()
      if (excedeTamano) {
        const e = new Error(`el video pesa mas de ${gigabytes(maxBytes)} y WhatsApp no acepta documentos tan grandes`)
        e.tamanoExcedido = true
        reject(e)
      } else reject(new Error(cola || `yt-dlp salio con codigo ${code}`))
    })
  })
}

// video: mp4/mov llevan "ftyp" en el offset 4; mkv/webm el EBML 0x1A45DFA3.
function esVideoReal(file) {
  try {
    const fd = fs.openSync(file, "r")
    const buf = Buffer.alloc(512)
    let leidos = 0
    try {
      leidos = fs.readSync(fd, buf, 0, 512, 0)
    } finally {
      fs.closeSync(fd)
    }
    const head = buf.subarray(0, leidos)
    if (head.length > 8 && head.subarray(4, 8).toString("latin1") === "ftyp") return true
    if (head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) return true
    if (head.length > 3 && head.subarray(0, 3).toString("latin1") === "FLV") return true
    return false
  } catch {
    return false
  }
}

function resolverArchivoLocal(rutaImpresa, prefijo) {
  let ruta = rutaImpresa
  try {
    if (!ruta || !fs.existsSync(ruta)) {
      const candidatos = fs
        .readdirSync(YT_TMP_DIR)
        .filter((n) => n.startsWith(prefijo) && !n.endsWith(".part") && !n.endsWith(".ytdl"))
        .map((n) => path.join(YT_TMP_DIR, n))
        .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)
      ruta = candidatos[0] || null
    }
  } catch {
    ruta = null
  }
  if (!ruta || !fs.existsSync(ruta)) throw new Error("yt-dlp termino pero no dejo el archivo en disco")
  const tamano = fs.statSync(ruta).size
  if (tamano < 1024) throw new Error("el archivo bajado es demasiado chico para ser un video")
  if (tamano > LIMITE_DOCUMENTO_BYTES) {
    removeFile(ruta)
    const e = new Error(`el video pesa ${gigabytes(tamano)} y WhatsApp solo acepta documentos de hasta 2 GB`)
    e.tamanoExcedido = true
    throw e
  }
  if (!esVideoReal(ruta)) {
    removeFile(ruta)
    throw new Error("lo que se bajo no es un video valido")
  }
  return { archivo: ruta, tamano }
}

// Un solo archivo pesado por vez: dos peliculas a la vez llenan el disco.
const CLIENTES_CHEQUEO = [null, "android_vr", "ios"]
let descargaLocalActiva = false

// Descarga un video de YouTube en el propio servidor con yt-dlp (hasta 1080p,
// h264 para que WhatsApp lo reproduzca). Devuelve { archivo, titulo, tamano }.
// opciones: { videoId, duracion, onProgreso(pct) }
function comandoLegible(binary, args) {
  const salida = []
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--cookies") {
      salida.push("--cookies", "(archivo de cookies, oculto)")
      i++
      continue
    }
    salida.push(args[i])
  }
  return [binary, ...salida].join(" ")
}

function esPermanenteTexto(texto) {
  const t = String(texto || "")
  return /DRM protected|Private video|Video unavailable|members\.only|Members only|Sign in to confirm your age|restricci[oó]n de edad|copyright|is_live|subscriber_only|premium_only/i.test(t)
}

async function argsBaseYtDlp(binary, cliente, cookies) {
  const args = ["--no-playlist", "--no-warnings", "--geo-bypass", "--socket-timeout", "20"]
  if (await soportaJsRuntimeLocal(binary)) args.push("--js-runtimes", `node:${process.execPath}`)
  if (cliente) args.push("--extractor-args", `youtube:player_client=${cliente}`)
  if (cookies) args.push("--cookies", cookies)
  return args
}

export async function chequeoYtDlp(videoId, opciones = {}) {
  const binary = await ensureYtDlp()
  if (!binary) return { disponible: false, duracion: 0, cliente: null, json: null, error: "yt-dlp no disponible" }
  const url = urlLocalDe(opciones?.url || videoId, videoId)
  const cookiesPath = path.join(root, "cookies.txt")
  const cookies = fs.existsSync(cookiesPath) ? cookiesPath : ""
  let ultimoError = null
  let confirmadoPermanente = true
  let motivoPermanente = ""
  const inicio = Date.now()
  for (const cliente of CLIENTES_CHEQUEO) {
    if (Date.now() - inicio > 30000) break
    const base = await argsBaseYtDlp(binary, cliente, cookies)
    const args = ["-J", ...base, url]
    log(`chequeo yt-dlp: ${comandoLegible(binary, args)}`)
    try {
      const out = await leerInfoYtDlp(binary, args, 20000)
      const json = JSON.parse(out)
      let motivo = ""
      if (json?.is_live) motivo = "LIVE_VIDEO"
      const avail = String(json?.availability || "")
      if (/private/i.test(avail)) motivo = "PRIVATE_VIDEO"
      else if (/subscriber_only|premium_only/i.test(avail)) motivo = "MEMBERS_ONLY"
      if (motivo) {
        log(`chequeo yt-dlp: ${motivo} detectado con cliente ${cliente || "automático"}`)
        throw new Error(motivo)
      }
      const duracion = Number(json?.duration) || Number(opciones?.duracion) || 0
      log(`chequeo yt-dlp ok: cliente ${cliente || "automático"}, ${json?.formats?.length || 0} formatos, duración ${duracion}s`)
      return { disponible: true, duracion, cliente, json, url }
    } catch (e) {
      const msg = String(e?.message || e)
      log(`chequeo yt-dlp fallo con cliente ${cliente || "automático"}: ${msg.slice(0, 140)}`)
      ultimoError = e
      if (!esPermanenteTexto(msg)) confirmadoPermanente = false
      else if (!motivoPermanente) motivoPermanente = msg
    }
  }
  if (confirmadoPermanente && motivoPermanente) throw new Error(motivoPermanente)
  return { disponible: true, duracion: 0, cliente: null, json: null, error: String(ultimoError?.message || ultimoError || "") }
}

export async function descargarVideoLocal(consulta, opciones = {}) {
  if (descargaLocalActiva) throw new Error("ya hay una descarga pesada en curso, espera que termine")
  descargaLocalActiva = true
  try {
    return await descargarVideoLocalInterno(consulta, opciones)
  } finally {
    descargaLocalActiva = false
  }
}

async function descargarVideoLocalInterno(consulta, opciones = {}) {
  const binary = await ensureYtDlp()
  if (!binary) throw new Error("yt-dlp no esta disponible en el servidor")
  fs.mkdirSync(YT_TMP_DIR, { recursive: true })
  const url = urlLocalDe(consulta, opciones?.videoId)
  const prefijo = `juvia_${Date.now().toString(36)}_`
  const destino = path.join(YT_TMP_DIR, `${prefijo}.%(ext)s`)
  limpiarViejosYtTmp()
  limpiarYtTmp(null)
  const libre = espacioLibreEn(YT_TMP_DIR)
  if (libre !== null && libre < 1024 * 1024 * 1024) {
    throw new Error(`no hay espacio en disco para descargar (libres ${gigabytes(libre)})`)
  }
  const cookiesPath = path.join(root, "cookies.txt")
  const extras = {
    cookies: fs.existsSync(cookiesPath) ? cookiesPath : "",
    onProgreso: typeof opciones?.onProgreso === "function" ? opciones.onProgreso : null,
    duracion: Number(opciones?.duracion) || 0
  }
  let ultimoError = null

  // Baja con el plan elegido para un cliente. Si el plan falla por tamaño se
  // prueba el siguiente mas liviano; si falla por otra cosa se cambia de cliente.
  const intentarConCliente = async (cliente, planesForzados = null) => {
    let planes = planesForzados
    if (!planes || !planes.length) planes = await planesLocales(binary, url, { ...extras, cliente })
    const lista = planes.length
      ? planes
      : CADENAS_RESPALDO.map((formato) => ({ formato, bytes: 0, altura: 0 }))
    for (const plan of lista) {
      // Baileys cifra el archivo en la carpeta temporal antes de subirlo: hasta
      // terminar el envio hacen falta ~2 veces su tamaño en disco.
      if (plan.bytes > 0) {
        const necesario = Math.round(plan.bytes * 1.05) + 100 * 1024 * 1024
        const libreDisco = espacioLibreEn(YT_TMP_DIR)
        const libreTemporal = espacioLibreEn(os.tmpdir())
        if (libreDisco !== null && libreDisco < necesario) {
          ultimoError = new Error(`no hay espacio en disco para descargar este video (necesito ${gigabytes(necesario)} libres)`)
          continue
        }
        if (libreTemporal !== null && libreTemporal < necesario) {
          ultimoError = new Error(`no hay espacio temporal para enviar este video (necesito ${gigabytes(necesario)} libres en ${os.tmpdir()})`)
          continue
        }
        log(`descarga pesada: ${plan.altura ? plan.altura + "p" : "auto"} ${gigabytes(plan.bytes)}${cliente ? ` (cliente ${cliente})` : ""}`)
      }
      try {
        const r = await intentoLocal(binary, url, destino, {
          ...extras,
          cliente,
          formato: plan.formato,
          maxBytes: LIMITE_DOCUMENTO_BYTES,
          timeoutMs: tiempoDescarga(plan.bytes, extras.duracion)
        })
        const fin = resolverArchivoLocal(r.ruta, prefijo)
        limpiarYtTmp(null)
        return { ...fin, titulo: r.titulo || "" }
      } catch (e) {
        ultimoError = e
        limpiarYtTmp(prefijo)
        // Por tamaño: probar el plan mas liviano. Sin ffmpeg: los planes que
        // unen video+audio no sirven, se sigue hasta un formato progresivo.
        const sinFfmpeg = /ffmpeg/i.test(String(e?.message || ""))
        if (!e?.tamanoExcedido && !sinFfmpeg) break
      }
    }
    return null
  }

  // Modo fijado: mismo cliente y mismos formatos que el chequeo previo.
  if (opciones?.fijado === true) {
    const cliente = opciones?.cliente !== undefined ? opciones.cliente : null
    const listo = await intentarConCliente(cliente, Array.isArray(opciones?.planes) ? opciones.planes : null)
    if (listo) return listo
    throw ultimoError || new Error("no se pudo descargar el video en el servidor")
  }

  for (const cliente of [null, "android_vr", "ios"]) {
    const listo = await intentarConCliente(cliente)
    if (listo) return listo
  }
  throw ultimoError || new Error("no se pudo descargar el video en el servidor")
}
