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

function fmtNumero(n) {
  const v = Number(n)
  if (!Number.isFinite(v)) return ""
  if (v >= 1e6) return `${(v / 1e6).toFixed(1).replace(/\.0$/, "")}M`
  if (v >= 1e3) return `${(v / 1e3).toFixed(1).replace(/\.0$/, "")}K`
  return String(Math.round(v))
}

function fmtDuracion(seg) {
  const s = Math.round(Number(seg))
  if (!Number.isFinite(s) || s <= 0) return ""
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`
}

function fmtFecha(iso) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ""
  const p = (x) => String(x).padStart(2, "0")
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`
}

function enlaceLimpio(url) {
  const m = String(url || "").match(/instagram\.com\/(reel|reels|p|tv)\/([A-Za-z0-9_-]+)/i)
  if (!m) return String(url || "")
  const tipo = /^reel/i.test(m[1]) ? "reel" : m[1]
  return `https://www.instagram.com/${tipo}/${m[2]}/`
}

// Caption con la info del video (autor, link, fecha, duracion, vistas, etc.)
function captionIg(info, url) {
  const d = info || {}
  const lineas = []
  if (d.autor) lineas.push(`🩷 𝗔𝘂𝘁𝗼𝗿: @${d.autor}`)
  lineas.push(`🔗 𝗟𝗶𝗻𝗸: ${enlaceLimpio(url)}`)
  const fecha = fmtFecha(d.fecha)
  if (fecha) lineas.push(`📅 𝗙𝗲𝗰𝗵𝗮: ${fecha}`)
  const dur = fmtDuracion(d.duracion)
  if (dur) lineas.push(`⏱️ 𝗗𝘂𝗿𝗮𝗰𝗶𝗼𝗻: ${dur}`)
  lineas.push("📺 𝗖𝗮𝗹𝗶𝗱𝗮𝗱: HD")
  const vistas = fmtNumero(d.vistas)
  if (vistas) lineas.push(`👀 𝗩𝗶𝘀𝘁𝗮𝘀: ${vistas}`)
  const likes = fmtNumero(d.likes)
  if (likes) lineas.push(`❤️ 𝗟𝗶𝗸𝗲𝘀: ${likes}`)
  const comentarios = fmtNumero(d.comentarios)
  if (comentarios) lineas.push(`💬 𝗖𝗼𝗺𝗲𝗻𝘁𝗮𝗿𝗶𝗼𝘀: ${comentarios}`)
  if (d.audio) lineas.push(`🎵 𝗔𝘂𝗱𝗶𝗼: ${d.audio}`)
  let texto = `🌸 𝗘𝗥𝗭𝗔𝗕𝗢𝗧-𝗠𝗗 🌸\n✨ 📸 𝗜𝗡𝗦𝗧𝗔𝗚𝗥𝗔𝗠 𝗥𝗘𝗘𝗟 - 𝗛𝗗 ✨\n\n${lineas.join("\n")}`
  const desc = String(d.descripcion || d.titulo || "").trim()
  if (desc) texto += `\n\n✦ 𝗗𝗲𝘀𝗰𝗿𝗶𝗽𝗰𝗶𝗼𝗻 ✦\n${desc}`
  texto += `\n\n🌸 ⬇️ 𝗗𝗲𝘀𝗰𝗮𝗿𝗴𝗮𝗱𝗼 𝗽𝗼𝗿 𝗘𝗿𝘇𝗮𝗕𝗼𝘁-𝗠𝗗 🌸`
  return texto
}

function enlacesDe(data, salida = []) {
  if (!data || typeof data !== "object") return salida
  for (const v of Object.values(data)) {
    if (typeof v === "string" && /^https?:\/\//i.test(v)) salida.push(v)
    else if (typeof v === "object") enlacesDe(v, salida)
  }
  return salida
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
    let motivo = ""
    let info = null
    let urlInfo = ""
    try {
      await m.reply(panel("DESCARGANDO", "> ⏳ Bajando la publicación de Instagram..."))
      for (const urlIg of urls.slice(0, 10)) {
        let bajado = false
        // Primero zeta-core (onrender): es la fuente que responde siempre.
        try {
          const { zetaCoreInstagram } = await import("../../youtube.js")
          const r = await zetaCoreInstagram(urlIg, `zenith_ig_${Date.now()}_${archivos.length}`)
          if (r?.info && !info) { info = r.info; urlInfo = urlIg }
          if (r?.tipo === "video" && r.file) { archivos.push({ archivo: r.file, tipo: "video" }); bajado = true }
          else if (r?.tipo === "imagen" && Array.isArray(r.files) && r.files.length) { for (const f of r.files) archivos.push({ archivo: f, tipo: "imagen" }); bajado = true }
          else if (r?.tipo === "album" && Array.isArray(r.items) && r.items.length) { for (const it of r.items) archivos.push({ archivo: it.file, tipo: it.tipo }); bajado = true }
        } catch (eZeta) {
          motivo = String(eZeta?.message || eZeta)
          console.log(`[IG] ZETA-CORE fallo: ${motivo.slice(0, 140)}`)
        }
        if (!bajado) {
          try {
            const { nexuryVideoSocial } = await import("../../lib/nexury.js")
            const archivo = await nexuryVideoSocial(urlIg)
            if (archivo) { archivos.push({ archivo, tipo: "video" }); bajado = true }
          } catch (eNexury) {
            if (!motivo) motivo = String(eNexury?.message || eNexury)
            console.log(`[IG] Nexury fallo: ${String(eNexury?.message || eNexury).slice(0, 140)}`)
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
            { video: buf, mimetype: "video/mp4", ...(primero ? { caption: info ? captionIg(info, urlInfo) : "୲୳ EʀᴢᴀBᴏᴛ-MD/OFC - Instagram" } : {}) },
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
      await m.reply(panel("ERROR EN INSTAGRAM", `❌ No pude descargar esa publicación.\n> Probá con otro link${motivo ? `\n> Motivo: ${motivo.slice(0, 140)}` : ""}`))
      m.reaccionar(["❌"]).catch(() => {})
    } finally {
      for (const item of archivos) borrar(item.archivo)
    }
  }
}
