import fs from "fs"
import path from "path"
import { panel } from "../../lib/handler.js"

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

function borrar(archivo) {
  try { if (archivo && fs.existsSync(archivo)) fs.unlinkSync(archivo) } catch {}
}

function fmtDuracion(seg) {
  const s = Math.round(Number(seg))
  if (!Number.isFinite(s) || s <= 0) return ""
  const m = Math.floor(s / 60)
  const r = s % 60
  return `${m}:${String(r).padStart(2, "0")}`
}

function fmtFecha(iso) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ""
  const p = (x) => String(x).padStart(2, "0")
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`
}

function esEnlaceSpotify(texto) {
  return /spotify\.com\/track\/|spotify:track:/i.test(String(texto || ""))
}

function extraerEnlaceSpotify(texto) {
  const m = String(texto || "").match(/https?:\/\/open\.spotify\.com\/track\/[A-Za-z0-9]+/i)
  if (m) return m[0]
  const m2 = String(texto || "").match(/spotify:track:[A-Za-z0-9]+/i)
  if (m2) return m2[0]
  return String(texto || "").trim()
}

function captionSpotify(info) {
  const d = info || {}
  const lineas = []
  if (d.titulo) lineas.push(`🎵 𝗧𝗶𝘁𝘂𝗹𝗼: ${d.titulo}`)
  if (d.artista) lineas.push(`👤 𝗔𝗿𝘁𝗶𝘀𝘁𝗮: ${d.artista}`)
  if (d.album) lineas.push(`💿 𝗔́𝗹𝗯𝘂𝗺: ${d.album}`)
  if (d.genero) lineas.push(`🎼 𝗚𝗲́𝗻𝗲𝗿𝗼: ${d.genero}`)
  const dur = fmtDuracion(d.duracion)
  if (dur) lineas.push(`⏱️ 𝗗𝘂𝗿𝗮𝗰𝗶𝗼́𝗻: ${dur}`)
  const fecha = fmtFecha(d.fecha)
  if (fecha) lineas.push(`📅 𝗙𝗲𝗰𝗵𝗮: ${fecha}`)
  if (d.explicito) lineas.push(`🔞 𝗘𝘅𝗽𝗹𝗶́𝗰𝗶𝘁𝗼: sí`)
  if (d.proveedor) lineas.push(`🔌 𝗣𝗿𝗼𝘃𝗲𝗲𝗱𝗼𝗿: ${d.proveedor}`)
  if (d.aviso) lineas.push(`ℹ️ ${d.aviso}`)
  let texto = `🌸 𝗘𝗥𝗭𝗔𝗕𝗢𝗧-𝗠𝗗 🌸\n✨ 🎵 𝗦𝗣𝗢𝗧𝗜𝗙𝗬 - 𝗔𝗨𝗗𝗜𝗢 ✨\n\n${lineas.join("\n")}`
  if (d.spotify_url) texto += `\n\n🔗 ${d.spotify_url}`
  texto += `\n\n🌸 ⬇️ 𝗗𝗲𝘀𝗰𝗮𝗿𝗴𝗮𝗱𝗼 𝗽𝗼𝗿 𝗘𝗿𝘇𝗮𝗕𝗼𝘁-𝗠𝗗 🌸`
  return texto
}

export default {
  command: ["spotify", "spoti", "sp"],
  category: "descargas",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Descarga audio de Spotify (portada + info)",
  async execute(sock, m, args, ctx) {
    const texto = String(args.join(" ") || "").trim()
    if (!texto) {
      await m.reply(panel("USO DEL COMANDO", `> Mandame el link del track:\n> *${ctx.prefix}spotify https://open.spotify.com/track/...*`))
      return
    }
    const urls = texto.split(/\s+/).filter((u) => esEnlaceSpotify(u))
    if (!urls.length) {
      // aceptar texto suelto como link
      if (esEnlaceSpotify(texto)) urls.push(texto)
    }
    if (!urls.length) {
      await m.reply(panel("ENLACE INVÁLIDO", "> Mandame un link de Spotify"))
      return
    }
    m.reaccionar(["⏳", "🎵"]).catch(() => {})
    let archivos = []
    let info = null
    let urlInfo = ""
    let motivo = ""
    try {
      await m.reply(panel("DESCARGANDO", "> ⏳ Bajando el audio de Spotify..."))
      for (const urlSp of urls.slice(0, 5)) {
        let bajado = false
        try {
          const { zetaCoreSpotify } = await import("../../youtube.js")
          const r = await zetaCoreSpotify(urlSp, `zenith_sp_${Date.now()}_${archivos.length}`)
          if (r?.info && !info) { info = r.info; urlInfo = urlSp }
          if (r?.file) { archivos.push({ archivo: r.file, tipo: "audio" }); bajado = true }
        } catch (eZeta) {
          motivo = String(eZeta?.message || eZeta)
          console.log(`[SPOTIFY] ZETA-CORE fallo: ${motivo.slice(0, 140)}`)
        }
        if (!bajado) {
          // sin respaldo adicional
        }
      }
      if (!archivos.length) throw new Error("sin audio descargable")
      // Enviar portada con info completa primero
      if (info?.miniatura) {
        try {
          const portada = info.miniatura
          await sock.sendMessage(m.chat, { image: { url: portada }, caption: captionSpotify(info) }, { quoted: m.mensaje || undefined })
        } catch (e) {
          console.log(`[SPOTIFY] portada fallo: ${String(e?.message || e).slice(0, 120)}`)
          await m.reply(captionSpotify(info))
        }
      } else if (info) {
        await m.reply(captionSpotify(info))
      }
      // Enviar audio
      for (const item of archivos) {
        const buf = fs.readFileSync(item.archivo)
        await sock.sendMessage(
          m.chat,
          { audio: buf, mimetype: "audio/mpeg", ptt: false },
          { quoted: m.mensaje || undefined }
        )
      }
      m.reaccionar(["✅", "🎵"]).catch(() => {})
    } catch (error) {
      console.log(`[SPOTIFY] fallo: ${String(error?.message || error).slice(0, 160)}`)
      await m.reply(panel("ERROR EN SPOTIFY", `❌ No pude descargar ese track.\n> Probá con otro link${motivo ? `\n> Motivo: ${motivo.slice(0, 140)}` : ""}`))
      m.reaccionar(["❌"]).catch(() => {})
    } finally {
      for (const item of archivos) borrar(item.archivo)
    }
  }
}
