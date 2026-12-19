import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"
import { CARPETA_TMP, asegurarCarpeta } from "./tmp-dir.js"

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

export async function zetaCoreInfo(consulta, tipo = "audio") {
  const ruta = tipo === "audio" ? "/ytmp3" : "/ytmp4"
  const params = new URLSearchParams({ query: String(consulta || "").trim() })
  const k = key()
  if (k) params.set("key", k)
  const url = `${baseUrl()}${ruta}?${params.toString()}`
  const intentar = async () => {
    const resp = await fetch(url, { headers: headers(), signal: AbortSignal.timeout(90000) })
    const data = await resp.json().catch(() => null)
    if (!resp.ok || !data?.ok) throw new Error(data?.message || `ZETA-CORE HTTP ${resp.status}`)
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

export async function zetaCoreBajar(data, tipo = "audio") {
  const videoId = data?.videoId || ""
  const k = key()
  const params = new URLSearchParams({ query: videoId, kind: tipo === "audio" ? "audio" : "video" })
  if (k) params.set("key", k)
  const url = `${baseUrl()}/dl?${params.toString()}`
  asegurarCarpeta(CARPETA_TMP)
  const maxIntentos = tipo === "audio" ? 1 : 2
  let ultimo = null
  for (let i = 1; i <= maxIntentos; i++) {
    const archivo = path.join(CARPETA_TMP, `erza_zeta_${Date.now().toString(36)}${tipo === "audio" ? ".mp3" : ".mp4"}`)
    try {
      const resp = await fetch(url, { headers: headers(), signal: AbortSignal.timeout(180000) })
      const ct = String(resp.headers.get("content-type") || "")
      if (/json/i.test(ct)) {
        const txt = await resp.text()
        let j = null
        try { j = JSON.parse(txt) } catch {}
        ultimo = new Error((j && (j.message || j.error)) || `ZETA-CORE HTTP ${resp.status}`)
        throw ultimo
      }
      if (!resp.ok || !resp.body) throw new Error(`ZETA-CORE descarga HTTP ${resp.status}`)
      const { pipeline } = await import("stream/promises")
      const { Readable } = await import("stream")
      await pipeline(Readable.fromWeb(resp.body), fs.createWriteStream(archivo))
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