import fs from "fs"
import path from "path"
import { panel } from "../../lib/handler.js"
import { seguirHasta } from "../../lib/tarea-larga.js"

function mimetypeDe(archivo) {
  const ext = String(path.extname(archivo) || "").toLowerCase()
  if (ext === ".mp3") return "audio/mpeg"
  if (ext === ".opus" || ext === ".ogg") return "audio/ogg"
  if (ext === ".webm") return "audio/webm"
  return "audio/mp4"
}

export default {
  command: ["spotify", "sp", "sptfy"],
  category: "descargas",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Descarga el audio de una canción (busca en YouTube con yt-dlp)",
  async execute(sock, m, args, ctx) {
    const consulta = String(args.join(" ") || "").trim()
    if (!consulta) {
      await m.reply(panel("¿QUÉ ESCUCHAMOS EN SPOTIFY?", `> Uso de comando: \`${ctx.prefix}spotify\` + nombre o link\n> Ejemplo: *${ctx.prefix}spotify* una noche en Medellín`))
      return
    }

    m.reaccionar(["⏳", "🎧"]).catch(() => {})

    const tarea = (async () => {
      let archivo = null
      try {
        const { descargarYoutubeLocal } = await import("../../youtube.js")
        const r = await descargarYoutubeLocal(consulta, "audio")
        archivo = r.archivo
        const titulo = r.titulo || consulta

        const mimetype = mimetypeDe(archivo)
        await sock.sendMessage(
          m.chat,
          { audio: fs.readFileSync(archivo), mimetype, ptt: false },
          { quoted: m.mensaje || undefined }
        )
        m.reaccionar(["✅", "🎶"]).catch(() => {})
      } catch (e) {
        console.log(`[SPOTIFY] fallo: ${String(e?.message || e).slice(0, 160)}`)
        await m.reply(panel("ERROR EN SPOTIFY", `> No se pudo descargar ese audio\\n> ${String(e?.message || "Probá de nuevo").slice(0, 140)}`))
        m.reaccionar(["❌"]).catch(() => {})
      } finally {
        if (archivo) {
          try { fs.unlinkSync(archivo) } catch {}
        }
      }
    })()

    await seguirHasta(tarea)
  }
}