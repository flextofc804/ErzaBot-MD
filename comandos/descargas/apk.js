import fs from "fs"
import path from "path"
import { panel } from "../../lib/handler.js"

const BASE = "https://www.apk20.com/playstore"
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

function limpiarNombre(texto) {
  return String(texto || "").replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80) || "app"
}

function packageDeEntrada(entrada) {
  const texto = String(entrada || "").trim()
  const m = texto.match(/[?&]id=([a-zA-Z0-9._]+)/)
  if (m) return m[1]
  if (/^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/.test(texto)) return texto
  return ""
}

async function buscarApp(consulta) {
  const r = await fetch(`${BASE}/api/database/search`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "User-Agent": UA, Accept: "application/json" },
    body: JSON.stringify({ query: consulta, page: 1, size: 5 }),
    signal: AbortSignal.timeout(30000)
  })
  if (!r.ok) throw new Error(`busqueda HTTP ${r.status}`)
  const data = await r.json()
  const items = Array.isArray(data?.items) ? data.items : Array.isArray(data) ? data : []
  const primero = items.find((it) => it?.packageName) || items[0]
  if (!primero?.packageName) throw new Error("no se encontro la app")
  return primero.packageName
}

async function detalleApp(packageName) {
  const r = await fetch(`${BASE}/api/database/apk/${encodeURIComponent(packageName)}`, {
    headers: { "User-Agent": UA, Accept: "application/json" },
    signal: AbortSignal.timeout(30000)
  })
  if (!r.ok) throw new Error(`detalle HTTP ${r.status}`)
  const data = await r.json()
  const app = Array.isArray(data) ? data[0] : data
  const versionCode = String(app?.lastVersion?.versionCode || (Array.isArray(data?.[1]) ? data[1][0]?.versionCode : "") || "").trim()
  if (!versionCode) throw new Error("no se pudo leer la version")
  return { packageName, versionCode, titulo: app?.title || packageName }
}

async function mintToken(packageName, versionCode) {
  const r = await fetch(`${BASE}/api/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "User-Agent": UA, Accept: "application/json" },
    body: JSON.stringify({ packageName, versionCode, variant: "default", format: "apk", async: true }),
    signal: AbortSignal.timeout(30000)
  })
  if (r.status === 202) {
    const job = await r.json().catch(() => ({}))
    const jobId = job?.jobId
    if (!jobId) throw new Error("la descarga se esta preparando, proba de nuevo en un rato")
    for (let i = 0; i < 60; i++) {
      await new Promise((res) => setTimeout(res, 2000))
      const jr = await fetch(`${BASE}/api/token/jobs/${encodeURIComponent(jobId)}`, {
        headers: { "User-Agent": UA, Accept: "application/json" },
        signal: AbortSignal.timeout(30000)
      })
      if (!jr.ok) continue
      const jdata = await jr.json().catch(() => ({}))
      if (jdata?.status === "ready" && jdata?.token) {
        return { token: jdata.token, filename: jdata.filename }
      }
      if (jdata?.status === "failed") {
        throw new Error(jdata?.reason || "no se pudo preparar el APK")
      }
    }
    throw new Error("la preparacion del APK tardo demasiado")
  }
  if (!r.ok) {
    const texto = await r.text().catch(() => "")
    throw new Error(`token HTTP ${r.status} ${texto.slice(0, 120)}`)
  }
  const data = await r.json()
  if (!data?.token) throw new Error("no se obtuvo el token de descarga")
  return { token: data.token, filename: data.filename }
}

async function redeemToken(token) {
  const r = await fetch(`${BASE}/api/download/redeem/${encodeURIComponent(token)}`, {
    redirect: "manual",
    headers: { "User-Agent": UA },
    signal: AbortSignal.timeout(30000)
  })
  const loc = r.headers.get("location")
  if (!loc) throw new Error("no se obtuvo el enlace de descarga")
  return new URL(loc, BASE).toString()
}

async function descargarArchivo(url, destino) {
  const r = await fetch(url, {
    headers: { "User-Agent": UA, Accept: "*/*" },
    signal: AbortSignal.timeout(10 * 60 * 1000)
  })
  if (!r.ok || !r.body) throw new Error(`descarga HTTP ${r.status}`)
  const stream = fs.createWriteStream(destino)
  const reader = r.body.getReader()
  let bytes = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    stream.write(Buffer.from(value))
    bytes += value.length
  }
  await new Promise((resolve, reject) => {
    stream.end((err) => (err ? reject(err) : resolve()))
  })
  if (bytes < 1024 * 1024) {
    try { fs.unlinkSync(destino) } catch {}
    throw new Error(`archivo invalido (${bytes} bytes)`)
  }
  return bytes
}

export default {
  command: ["apk"],
  category: "descargas",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Descargar APK de una app de Android",
  async execute(sock, m, args, ctx) {
    const entrada = args.join(" ").trim()
    if (!entrada) {
      await m.reply(
        panel(
          "USO DEL COMANDO",
          `> Mandame el nombre de la app o su package:\\n> ${ctx.prefix}apk WhatsApp\\n> ${ctx.prefix}apk com.whatsapp\\n> ${ctx.prefix}apk https://play.google.com/store/apps/details?id=com.whatsapp`
        )
      )
      return
    }
    m.reaccionar(["⏳", "📥"]).catch(() => {})
    let archivo = ""
    try {
      let packageName = packageDeEntrada(entrada)
      if (!packageName) {
        packageName = await buscarApp(entrada)
      }
      const { versionCode, titulo } = await detalleApp(packageName)
      const { token, filename } = await mintToken(packageName, versionCode)
      const urlDescarga = await redeemToken(token)
      const nombre = limpiarNombre(filename || `${packageName}.apk`)
      archivo = path.join(process.cwd(), `juvia_apk_${Date.now()}.apk`)
      await descargarArchivo(urlDescarga, archivo)
      await sock.sendMessage(
        m.chat,
        {
          document: { url: archivo },
          mimetype: "application/vnd.android.package-archive",
          fileName: nombre.endsWith(".apk") ? nombre : `${nombre}.apk`,
          caption: `୲୳ ᴇʀᴢᴀʙᴏᴛ-ᴍᴅ/OFC - ${titulo}`
        },
        { quoted: m.mensaje }
      )
      try { fs.unlinkSync(archivo) } catch {}
      archivo = ""
      m.reaccionar(["✅"]).catch(() => {})
    } catch (e) {
      if (archivo) { try { fs.unlinkSync(archivo) } catch {} }
      m.reaccionar(["❌"]).catch(() => {})
      console.log("[APK] fallo:", String(e?.message || e).slice(0, 160))
      await m.reply(
        panel(
          "ERROR APK",
          `> No se pudo descargar ese APK\\n> ${String(e?.message || "Probá de nuevo").slice(0, 140)}`
        )
      )
    }
  }
}
