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

async function buscarItunes(query) {
  try {
    const q = encodeURIComponent(String(query || "").trim())
    const r = await fetch(`https://itunes.apple.com/search?term=${q}&media=music&limit=1`, {
      headers: { "User-Agent": UA, Accept: "application/json" },
      signal: AbortSignal.timeout(10000),
    })
    if (!r.ok) return null
    const j = await r.json()
    const it = Array.isArray(j?.results) && j.results[0]
    if (!it) return null
    return {
      titulo: it.trackName || it.collectionName || "track",
      artista: it.artistName || "",
      album: it.collectionName || null,
      genero: it.primaryGenreName || null,
      duracion: it.trackTimeMillis ? Math.round(it.trackTimeMillis / 1000) : null,
      fecha: it.releaseDate || null,
      miniatura: it.artworkUrl100 ? it.artworkUrl100.replace("100x100", "600x600") : null,
      preview: it.previewUrl || null,
      spotify_url: null,
      proveedor: "itunes+youtube",
    }
  } catch {
    return null
  }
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
      await m.reply(panel("USO DEL COMANDO", `> Mandame el link o el nombre del track:\n> *${ctx.prefix}spotify https://open.spotify.com/track/...*\n> *${ctx.prefix}spotify hola beba*`))
      return
    }
    m.reaccionar(["⏳", "🎵"]).catch(() => {})
    let archivos = []
    let info = null
    let motivo = ""
    try {
      await m.reply(panel("DESCARGANDO", "> ⏳ Bajando el audio..."))
      if (esEnlaceSpotify(texto)) {
        const { zetaCoreSpotify } = await import("../../youtube.js")
        const r = await zetaCoreSpotify(texto, `zenith_sp_${Date.now()}_${archivos.length}`)
        if (r?.info) info = r.info
        if (r?.file) archivos.push({ archivo: r.file, tipo: "audio" })
      } else {
        // Busqueda por nombre: iTunes para metadata + YouTube para audio completo.
        const it = await buscarItunes(texto)
        if (!it) throw new Error("no se encontro la cancion")
        info = it
        const { zetaCoreYt } = await import("../../youtube.js")
        const file = await zetaCoreYt(`${it.titulo} ${it.artista}`, "audio", `zenith_sp_${Date.now()}_${archivos.length}`)
        if (file) archivos.push({ archivo: file, tipo: "audio" })
      }
      if (!archivos.length) throw new Error("sin audio descargable")
      if (info?.miniatura) {
        try {
          await sock.sendMessage(m.chat, { image: { url: info.miniatura }, caption: captionSpotify(info) }, { quoted: m.mensaje || undefined })
        } catch (e) {
          console.log(`[SPOTIFY] portada fallo: ${String(e?.message || e).slice(0, 120)}`)
          await m.reply(captionSpotify(info))
        }
      } else if (info) {
        await m.reply(captionSpotify(info))
      }
      for (const item of archivos) {
        const buf = fs.readFileSync(item.archivo)
        await sock.sendMessage(m.chat, { audio: buf, mimetype: "audio/mpeg", ptt: false }, { quoted: m.mensaje || undefined })
      }
      m.reaccionar(["✅", "🎵"]).catch(() => {})
    } catch (error) {
      console.log(`[SPOTIFY] fallo: ${String(error?.message || error).slice(0, 160)}`)
      await m.reply(panel("ERROR EN SPOTIFY", `❌ No pude descargar ese track.\n> Probá con otro nombre o link${motivo ? `\n> Motivo: ${motivo.slice(0, 140)}` : ""}`))
      m.reaccionar(["❌"]).catch(() => {})
    } finally {
      for (const item of archivos) borrar(item.archivo)
    }
  }
}
