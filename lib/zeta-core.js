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

// Acepta el formato plano de ZETA-CORE y el formato de NEXURY
// ({status, data:{...download:{url}}}) para no romper si la API cambia.
function normalizarInfo(data) {
  if (!data || typeof data !== "object") return data
  if (!data.ok && data.status === true) {
    const d = data.data && typeof data.data === "object" ? data.data : {}
    return {
      ...data,
      ok: true,
      titulo: data.titulo || d.title || "",
      canal: data.canal || d.author || "",
      visitas: data.visitas || d.views || 0,
      duracion_segundos: data.duracion_segundos || Number(d.duration?.seconds || d.duration || 0) || 0,
      videoId: data.videoId || d.videoId || d.id || "",
      descarga_directa: data.descarga_directa || d.download?.url || "",
      miniatura: data.miniatura || d.thumbnail || d.thumb || ""
    }
  }
  return data
}

export async function zetaCoreInfo(consulta, tipo = "audio", calidad = "") {
  const ruta = tipo === "audio" ? "/ytmp3" : "/ytmp4"
  const params = new URLSearchParams({ query: String(consulta || "").trim() })
  const k = key()
  if (k) params.set("key", k)
  if (calidad && tipo !== "audio") params.set("quality", String(calidad))
  const url = `${baseUrl()}${ruta}?${params.toString()}`
  const intentar = async (ms = 25000) => {
    const { status, data } = await pedirJson(url, { headers: headers(), timeout: ms })
    if (status < 200 || status >= 300 || !data?.ok) throw new Error((data && (data.message || data.error)) || `ZETA-CORE HTTP ${status}`)
    return normalizarInfo(data)
  }
  // Igual que el cliente de NEXURY: si el primer pedido no contesta en 2,5 s
  // se lanza un segundo en paralelo y gana el que responda primero.
  const primera = intentar(25000)
  let timer = null
  const segunda = new Promise((resolve, reject) => {
    timer = setTimeout(() => intentar(25000).then(resolve, reject), 2500)
  })
  primera.then(
    () => clearTimeout(timer),
    () => clearTimeout(timer)
  )
  try {
    return await Promise.any([primera, segunda])
  } catch (agg) {
    const error = agg?.errors?.[0] || agg
    try {
      return await intentar(25000)
    } catch {
      throw error
    }
  }
}

export async function zetaCoreBajar(data, tipo = "audio", calidad = "") {
  const videoId = data?.videoId || data?.data?.videoId || data?.data?.id || ""
  const k = key()
  const params = new URLSearchParams({ query: videoId, kind: tipo === "audio" ? "audio" : "video" })
  if (k) params.set("key", k)
  if (calidad && tipo !== "audio") params.set("quality", String(calidad))
  let url = `${baseUrl()}/dl?${params.toString()}`
  // Si la API ya devolvió un enlace /dl (formato NEXURY: data.download.url), se
  // usa ese y solo se completa la calidad o la clave si faltan.
  const directa = String(data?.descarga_directa || data?.data?.download?.url || "").trim()
  if (/\/dl\?/i.test(directa)) {
    try {
      const u = new URL(directa)
      if (calidad && tipo !== "audio" && !u.searchParams.get("quality")) u.searchParams.set("quality", String(calidad))
      if (k && !u.searchParams.get("key")) u.searchParams.set("key", k)
      url = u.toString()
    } catch {}
  }
  asegurarCarpeta(CARPETA_TMP)
  const maxIntentos = tipo === "audio" ? 1 : 2
  let ultimo = null
  for (let i = 1; i <= maxIntentos; i++) {
    const archivo = path.join(CARPETA_TMP, `erza_zeta_${Date.now().toString(36)}${tipo === "audio" ? ".mp3" : ".mp4"}`)
    try {
      await descargarArchivo(url, archivo, { headers: headers(), timeout: 180000, minimo: 10 * 1024 })
      // Si la API devolvio JSON o HTML en lugar del archivo, se detecta aca.
      const fd = fs.openSync(archivo, "r")
      const buf = Buffer.alloc(64)
      const leidos = fs.readSync(fd, buf, 0, 64, 0)
      fs.closeSync(fd)
      const head = buf.subarray(0, leidos).toString("latin1").trim()
      if (head.startsWith("{") || head.startsWith("[") || head.startsWith("<")) {
        let detalle = ""
        try {
          const cuerpo = JSON.parse(fs.readFileSync(archivo, "utf8"))
          detalle = cuerpo?.error || cuerpo?.message || ""
        } catch {}
        fs.rmSync(archivo, { force: true })
        // La API contesto con un error claro: reintentar el mismo link solo
        // suma otra espera larga. Se corta y el comando pasa al respaldo.
        const error = new Error(`ZETA-CORE devolvio un error en lugar del archivo: ${String(detalle).slice(0, 120)}`)
        error.noReintentar = true
        throw error
      }
      const tamano = fs.existsSync(archivo) ? fs.statSync(archivo).size : 0
      if (tamano < 10 * 1024) { fs.rmSync(archivo, { force: true }); throw new Error("ZETA-CORE archivo vacio") }
      return { archivo, titulo: data?.titulo || "", videoId }
    } catch (e) {
      ultimo = e
      try { fs.rmSync(archivo, { force: true }) } catch {}
      console.log(`[ZETA-CORE] descarga intento ${i}/${maxIntentos} fallo: ${String(e?.message || e).slice(0, 120)}`)
      if (e?.noReintentar) break
      if (i < maxIntentos) await new Promise((r) => setTimeout(r, i <= 2 ? 4000 : 9000))
    }
  }
  throw ultimo || new Error("ZETA-CORE descarga fallo")
}