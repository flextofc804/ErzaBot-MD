import fs from "fs"
import path from "path"
import { CARPETA_TMP, asegurarCarpeta } from "./tmp-dir.js"

function baseUrl() {
  return (process.env.ZETA_CORE_URL || "https://zeta-core-api-vercel-app.onrender.com").replace(/\/+$/, "")
}

function key() {
  return process.env.ZETA_CORE_KEY || process.env.DL_KEY || ""
}

function headers() {
  const k = key()
  const h = { Accept: "application/json", "User-Agent": "ErzaBot-MD" }
  if (k) h["x-api-key"] = k
  return h
}

export async function zetaCoreInfo(consulta, tipo = "audio") {
  const ruta = tipo === "audio" ? "/ytmp3" : "/ytmp4"
  const params = new URLSearchParams({ query: String(consulta || "").trim() })
  const k = key()
  if (k) params.set("key", k)
  const url = `${baseUrl()}${ruta}?${params.toString()}`
  const resp = await fetch(url, { headers: headers(), signal: AbortSignal.timeout(30000) })
  const data = await resp.json().catch(() => null)
  if (!resp.ok || !data?.ok) throw new Error(data?.message || `ZETA-CORE HTTP ${resp.status}`)
  return data
}

export async function zetaCoreBajar(data, tipo = "audio") {
  const videoId = data?.videoId || ""
  const k = key()
  const params = new URLSearchParams({ query: videoId, kind: tipo === "audio" ? "audio" : "video" })
  if (k) params.set("key", k)
  const url = `${baseUrl()}/dl?${params.toString()}`
  asegurarCarpeta(CARPETA_TMP)
  const archivo = path.join(CARPETA_TMP, `erza_zeta_${Date.now().toString(36)}${tipo === "audio" ? ".mp3" : ".mp4"}`)
  const resp = await fetch(url, { headers: headers(), signal: AbortSignal.timeout(300000) })
  if (!resp.ok || !resp.body) throw new Error(`ZETA-CORE descarga HTTP ${resp.status}`)
  const { pipeline } = await import("stream/promises")
  const { Readable } = await import("stream")
  await pipeline(Readable.fromWeb(resp.body), fs.createWriteStream(archivo))
  const tamano = fs.existsSync(archivo) ? fs.statSync(archivo).size : 0
  if (tamano < 10 * 1024) { fs.rmSync(archivo, { force: true }); throw new Error("ZETA-CORE archivo vacio") }
  return { archivo, titulo: data?.titulo || "", videoId }
}
