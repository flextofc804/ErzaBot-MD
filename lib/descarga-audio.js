// Descarga de audio en el propio servidor con yt-dlp, para cuando la API de
// descargas no responde (por ejemplo: 402 Payment required en Vercel).
// Devuelve la ruta de un archivo de audio ya listo para enviar.

import fs from "fs"
import path from "path"
import { spawn } from "child_process"
import { fileURLToPath } from "url"
import { ensureYtDlp, ensureFfmpeg } from "../youtube.js"

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const TMP_DIR = path.join(root, "yt-tmp")
const TIMEOUT_MS = 20 * 60 * 1000
const TAMANO_MINIMO = 10 * 1024
// Varios clientes de YouTube: uno puede pasar cuando otro pide verificacion.
const CLIENTES = ["android_vr", "ios", "tv", "web_safari", "mweb"]

function removeFile(file) {
  try {
    if (file && fs.existsSync(file)) fs.unlinkSync(file)
  } catch {}
}

function limpiarRestos(prefijo) {
  try {
    if (!fs.existsSync(TMP_DIR)) return
    for (const nombre of fs.readdirSync(TMP_DIR)) {
      if (nombre.startsWith(prefijo) || nombre.endsWith(".part") || nombre.endsWith(".ytdl")) {
        removeFile(path.join(TMP_DIR, nombre))
      }
    }
  } catch {}
}

// Restos de descargas cortadas: solo los que ya tienen mas de 1 hora.
function limpiarViejos() {
  try {
    if (!fs.existsSync(TMP_DIR)) return
    const corte = Date.now() - 60 * 60 * 1000
    for (const nombre of fs.readdirSync(TMP_DIR)) {
      const ruta = path.join(TMP_DIR, nombre)
      try {
        const viejo = fs.statSync(ruta).mtimeMs < corte
        if (viejo && (nombre.endsWith(".part") || nombre.endsWith(".ytdl") || nombre.startsWith("juvia_audio_"))) {
          removeFile(ruta)
        }
      } catch {}
    }
  } catch {}
}

let jsRuntimeOk = null
function soportaJsRuntime(binary) {
  if (jsRuntimeOk !== null) return Promise.resolve(jsRuntimeOk)
  return new Promise((resolver) => {
    const hijo = spawn(binary, ["--js-runtimes", `node:${process.execPath}`, "--version"], { stdio: "ignore" })
    const cerrar = (valor) => {
      jsRuntimeOk = valor
      resolver(valor)
    }
    const reloj = setTimeout(() => {
      try { hijo.kill("SIGKILL") } catch {}
      cerrar(false)
    }, 30000)
    hijo.on("error", () => {
      clearTimeout(reloj)
      cerrar(false)
    })
    hijo.on("exit", (codigo) => {
      clearTimeout(reloj)
      cerrar(codigo === 0)
    })
  })
}

function enlaceDe(consulta, videoId) {
  if (videoId) return `https://www.youtube.com/watch?v=${videoId}`
  const texto = String(consulta || "").trim()
  return /^https?:\/\//i.test(texto) ? texto : `ytsearch1:${texto}`
}

async function intentar(binary, { url, destino, prefijo, ffmpeg, cliente, onProgreso }) {
  const args = [
    "-f", "ba[ext=m4a]/ba/b",
    "--no-playlist", "--no-warnings", "--geo-bypass", "--no-mtime",
    "--retries", "3", "--fragment-retries", "3", "--socket-timeout", "20",
    "--newline", "--print", "after_move:filepath",
    "-o", destino
  ]
  if (await soportaJsRuntime(binary)) args.push("--js-runtimes", `node:${process.execPath}`)
  const cookiesPath = path.join(root, "cookies.txt")
  if (fs.existsSync(cookiesPath)) args.push("--cookies", cookiesPath)
  if (ffmpeg && ffmpeg !== "ffmpeg") args.push("--ffmpeg-location", ffmpeg)
  if (cliente) args.push("--extractor-args", `youtube:player_client=${cliente}`)
  args.push(url)

  const ruta = await new Promise((resolver, rechazar) => {
    const hijo = spawn(binary, args, { cwd: root, stdio: ["ignore", "pipe", "pipe"] })
    let restante = ""
    let error = ""
    let titulo = ""
    let rutaImpresa = ""
    const reloj = setTimeout(() => {
      try { hijo.kill("SIGKILL") } catch {}
    }, TIMEOUT_MS)
    const linea = (texto) => {
      const l = texto.trim()
      if (!l) return
      if (l.startsWith("{")) {
        try {
          const j = JSON.parse(l)
          titulo = j?.title || titulo
        } catch {}
        return
      }
      const pct = l.match(/^\[download\]\s+([\d.]+)%/)
      if (pct && typeof onProgreso === "function") {
        try { onProgreso(Number(pct[1])) } catch {}
        return
      }
      if (!l.startsWith("[")) rutaImpresa = l
    }
    hijo.stdout.on("data", (d) => {
      restante += d.toString()
      let i
      while ((i = restante.indexOf("\n")) >= 0) {
        linea(restante.slice(0, i))
        restante = restante.slice(i + 1)
      }
    })
    hijo.stderr.on("data", (d) => {
      error = (error + d.toString()).slice(-3000)
    })
    hijo.on("error", (e) => {
      clearTimeout(reloj)
      rechazar(e)
    })
    hijo.on("exit", (codigo) => {
      clearTimeout(reloj)
      if (restante.trim()) linea(restante)
      if (codigo === 0 && rutaImpresa) {
        resolver({ archivo: rutaImpresa, titulo })
        return
      }
      const cola = error.split("\n").filter((l) => l.trim() && !l.startsWith("WARNING")).slice(-1)[0] || `yt-dlp salio con codigo ${codigo}`
      rechazar(new Error(cola))
    })
  })

  let archivo = ruta.archivo
  if (!archivo || !fs.existsSync(archivo)) {
    // Por si --print no devolvio la ruta final: se busca lo que dejo en yt-tmp.
    try {
      const candidatos = fs
        .readdirSync(TMP_DIR)
        .filter((n) => n.startsWith(prefijo) && !n.endsWith(".part") && !n.endsWith(".ytdl"))
        .map((n) => path.join(TMP_DIR, n))
        .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)
      archivo = candidatos[0] || null
    } catch {
      archivo = null
    }
  }
  if (!archivo || !fs.existsSync(archivo)) throw new Error("yt-dlp termino pero no dejo el audio en disco")
  const tamano = fs.statSync(archivo).size
  if (tamano < TAMANO_MINIMO) {
    removeFile(archivo)
    throw new Error("el audio bajado es demasiado chico para ser valido")
  }
  return { archivo, tamano, titulo: ruta.titulo || "" }
}

// Baja el audio con yt-dlp. opciones: { videoId, onProgreso(pct) }
export async function descargarAudioLocal(consulta, opciones = {}) {
  const binary = await ensureYtDlp()
  if (!binary) throw new Error("yt-dlp no esta disponible en el servidor")
  fs.mkdirSync(TMP_DIR, { recursive: true })
  limpiarViejos()

  const ffmpeg = await ensureFfmpeg()
  const prefijo = `juvia_audio_${Date.now().toString(36)}_`
  const destino = path.join(TMP_DIR, `${prefijo}.%(ext)s`)
  const url = enlaceDe(consulta, opciones?.videoId)
  let ultimoError = null

  for (const cliente of [...CLIENTES, null]) {
    try {
      return await intentar(binary, {
        url,
        destino,
        prefijo,
        ffmpeg,
        cliente,
        onProgreso: opciones?.onProgreso
      })
    } catch (e) {
      ultimoError = e
      limpiarRestos(prefijo)
      console.log(`[PLAY] cliente ${cliente || "auto"} fallo: ${String(e?.message || e).slice(0, 140)}`)
    }
  }
  throw ultimoError || new Error("yt-dlp no pudo bajar el audio")
}
