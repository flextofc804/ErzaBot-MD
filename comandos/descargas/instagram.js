import fs from "fs"
import path from "path"
import { panel } from "../../lib/handler.js"

// Descarga de Instagram con Nexury (la misma API que .play y .play2).
// Si Nexury falla, prueba la API vieja de zeta-core como respaldo.
const ES_IMAGEN = /\.(jpe?g|png|webp|gif|heic)(\?|#|$)/i
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

function borrar(archivo) {
  try { if (archivo && fs.existsSync(archivo)) fs.unlinkSync(archivo) } catch {}
}

async function bajarUrl(url, tipo) {
  const r = await fetch(url, { headers: { "User-Agent": UA, Accept: "*/*" }, signal: AbortSignal.timeout(120000) })
  if (!r.ok) throw new Error(`HTTP ${r.status}`)
  const ct = String(r.headers.get("content-type") || "")
  if (/json|html/i.test(ct)) throw new Error("la respuesta no es media")
  const buf = Buffer.from(await r.arrayBuffer())
  if (buf.length < 5000) throw new Error("archivo vacío")
  const ext = tipo === "imagen" ? ".jpg" : ".mp4"
  const archivo = path.join(process.cwd(), `erzabot_ig_${Date.now()}_${Math.random().toString(36).slice(2, 7)}${ext}`)
  fs.writeFileSync(archivo, buf)
  return archivo
}

function enlacesDe(data, salida = []) {
  if (!data || typeof data !== "object") return salida
  for (const v of Object.values(data)) {
    if (typeof v === "string" && /^https?:\/\//i.test(v)) salida.push(v)
    else if (typeof v === "object") enlacesDe(v, salida)
  }
  return salida
}

async function bajarDeZeta(urlIg) {
  const axios = (await import("axios")).default
  const r = await axios.get("https://zeta-core-api.vercel.app/instagram", {
    params: { query: urlIg },
    timeout: 60000,
    headers: { "User-Agent": "zenith-bot/1.0", Accept: "application/json" }
  })
  const data = r.data
  if (!data || data.ok !== true) throw new Error("la API vieja no devolvió media")
  const links = enlacesDe(data).filter((u) => /fbcdn|cdninstagram|\.(mp4|jpg|jpeg|webp|png)/i.test(u))
  const archivos = []
  for (const enlace of [...new Set(links)].slice(0, 10)) {
    try {
      const tipo = ES_IMAGEN.test(enlace) ? "imagen" : "video"
      archivos.push({ archivo: await bajarUrl(enlace, tipo), tipo })
    } catch {}
  }
  if (!archivos.length) throw new Error("sin media descargable")
  return archivos
}

export default {
  command: ["instagram", "reel", "ig"],
  category: "descargas",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Descarga de Instagram (Nexury)",
  async execute(sock, m, args, ctx) {
    const texto = String(args.join(" ") || "").trim()
    if (!texto) {
      await m.reply(panel("USO DEL COMANDO", `> Mandame el link del post o reel:\n> *${ctx.prefix}instagram https://www.instagram.com/p/...*`))
      return
    }
    const urls = texto.split(/\s+/).filter((u) => /^https?:\/\//i.test(u))
    if (!urls.length) {
      await m.reply(panel("ENLACE INVÁLIDO", "> Mandame un link de Instagram"))
      return
    }
    m.reaccionar(["⏳", "📥"]).catch(() => {})
    let archivos = []
    try {
      await m.reply(panel("DESCARGANDO", "> ⏳ Bajando la publicación de Instagram..."))
      for (const urlIg of urls.slice(0, 10)) {
        let bajado = false
        try {
          const { nexuryVideoSocial } = await import("../../lib/nexury.js")
          const archivo = await nexuryVideoSocial(urlIg)
          if (archivo) { archivos.push({ archivo, tipo: "video" }); bajado = true }
        } catch (eNexury) {
          console.log(`[IG] Nexury fallo: ${String(eNexury?.message || eNexury).slice(0, 140)}`)
        }
        if (!bajado) {
          try {
            const { zetaCoreInstagram } = await import("../../youtube.js")
            const r = await zetaCoreInstagram(urlIg, `zenith_ig_${Date.now()}_${archivos.length}`)
            if (r?.tipo === "video" && r.file) archivos.push({ archivo: r.file, tipo: "video" })
            else if (r?.tipo === "imagen" && Array.isArray(r.files)) for (const f of r.files) archivos.push({ archivo: f, tipo: "imagen" })
            else if (r?.tipo === "album" && Array.isArray(r.items)) for (const it of r.items) archivos.push({ archivo: it.file, tipo: it.tipo })
          } catch (eZeta) {
            console.log(`[IG] ZETA-CORE fallo: ${String(eZeta?.message || eZeta).slice(0, 140)}`)
          }
        }
      }
      if (!archivos.length) throw new Error("sin media descargable")
      let primero = true
      for (const item of archivos) {
        const buf = fs.readFileSync(item.archivo)
        if (item.tipo === "video") {
          await sock.sendMessage(
            m.chat,
            { video: buf, mimetype: "video/mp4", ...(primero ? { caption: "୲୳ EʀᴢᴀBᴏᴛ-MD/OFC - Instagram" } : {}) },
            { quoted: m.mensaje || undefined }
          )
        } else {
          await sock.sendMessage(m.chat, { image: buf }, { quoted: m.mensaje || undefined })
        }
        primero = false
      }
      m.reaccionar(["✅"]).catch(() => {})
    } catch (error) {
      console.log(`[IG] fallo: ${String(error?.message || error).slice(0, 160)}`)
      await m.reply(panel("ERROR EN INSTAGRAM", "❌ No pude descargar esa publicación.\n> Probá con otro link"))
      m.reaccionar(["❌"]).catch(() => {})
    } finally {
      for (const item of archivos) borrar(item.archivo)
    }
  }
}
