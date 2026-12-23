import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"
import { CARPETA_TMP, asegurarCarpeta } from "./tmp-dir.js"
import { pedirJson, descargarArchivo } from "./zeta-download.js"

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))

function baseUrl() {
  const env = String(process.env.ZETA_CORE_URL || "").trim()
  const valida = /^https?:\/\//i.test(env) && !/zeta-core-api\.vercel\.app/i.test(env)
  return (valida ? env : "https://zeta-core-api-vercel-app.onrender.com").replace(/\/+$/, "")
}

function key() {
  const env = String(process.env.ZETA_CORE_KEY || process.env.DL_KEY || "").trim()
  if (env) return env
  try {
    for (const nombre of ["zeta-core.txt", "zeta.txt"]) {
      const archivo = path.join(root, nombre)
      if (!fs.existsSync(archivo)) continue
      const lineas = fs
        .readFileSync(archivo, "utf8")
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
      const encontrada = lineas.find((l) => !/^https?:\/\//i.test(l))
      if (encontrada) return encontrada
    }
  } catch {}
  return ""
}

function headers() {
  const k = key()
  const h = { Accept: "application/json", "User-Agent": "ErzaBot-MD" }
  if (k) h["x-api-key"] = k
  return h
}

function esTimeout(e) {
  const t = String(e?.name || e?.message || e || "").toLowerCase()
  return /timeout|aborted|abort/i.test(t)
}

export async function zetaCoreInfo(consulta, tipo = "audio", calidad = "") {
  const ruta = tipo === "audio" ? "/ytmp3" : "/ytmp4"
  const params = new URLSearchParams({ query: String(consulta || "").trim() })
  const k = key()
  if (k) params.set("key", k)
  if (calidad && tipo !== "audio") params.set("quality", String(calidad))
  const url = `${baseUrl()}${ruta}?${params.toString()}`
  const intentar = async () => {
    const { status, data } = await pedirJson(url, { headers: headers(), timeout: 120000 })
    if (status < 200 || status >= 300 || !data?.ok) throw new Error((data && (data.message || data.error)) || `ZETA-CORE HTTP ${status}`)
    return data
  }
  try {
    return await intentar()
  } catch (e) {
    if (esTimeout(e)) {
      try { return await intentar() } catch (e2) { throw e2 }
    }
    throw e
  }
}

export async function zetaCoreBajar(data, tipo = "audio", calidad = "") {
  const videoId = data?.videoId || ""
  const k = key()
  const params = new URLSearchParams({ query: videoId, kind: tipo === "audio" ? "audio" : "video" })
  if (k) params.set("key", k)
  if (calidad && tipo !== "audio") params.set("quality", String(calidad))
  const url = `${baseUrl()}/dl?${params.toString()}`
  asegurarCarpeta(CARPETA_TMP)
  const maxIntentos = tipo === "audio" ? 1 : 2
  let ultimo = null
  for (let i = 1; i <= maxIntentos; i++) {
    const archivo = path.join(CARPETA_TMP, `erza_zeta_${Date.now().toString(36)}${tipo === "audio" ? ".mp3" : ".mp4"}`)
    try {
      await descargarArchivo(url, archivo, { headers: headers(), timeout: 300000, minimo: 10 * 1024 })
      // Si la API devolvio JSON o HTML en lugar del archivo, se detecta aca.
      const fd = fs.openSync(archivo, "r")
      const buf = Buffer.alloc(64)
      const leidos = fs.readSync(fd, buf, 0, 64, 0)
      fs.closeSync(fd)
      const head = buf.subarray(0, leidos).toString("latin1").trim()
      if (head.startsWith("{") || head.startsWith("[") || head.startsWith("<")) {
        fs.rmSync(archivo, { force: true })
        throw new Error("ZETA-CORE devolvio JSON/HTML en lugar del archivo")
      }
      const tamano = fs.existsSync(archivo) ? fs.statSync(archivo).size : 0
      if (tamano < 10 * 1024) { fs.rmSync(archivo, { force: true }); throw new Error("ZETA-CORE archivo vacio") }
      return { archivo, titulo: data?.titulo || "", videoId }
    } catch (e) {
      ultimo = e
      try { fs.rmSync(archivo, { force: true }) } catch {}
      console.log(`[ZETA-CORE] descarga intento ${i}/${maxIntentos} fallo: ${String(e?.message || e).slice(0, 120)}`)
      if (i < maxIntentos) await new Promise((r) => setTimeout(r, i <= 2 ? 4000 : 9000))
    }
  }
  throw ultimo || new Error("ZETA-CORE descarga fallo")
}