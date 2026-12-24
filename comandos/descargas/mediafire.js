import fs from "fs"
import path from "path"
import { panel } from "../../lib/handler.js"
import { zetaCoreMediafire } from "../../lib/zeta-core.js"

function mimetypeDe(nombre) {
  const ext = path.extname(String(nombre || "")).toLowerCase()
  const mapa = {
    ".mp4": "video/mp4",
    ".mkv": "video/x-matroska",
    ".mp3": "audio/mpeg",
    ".ogg": "audio/ogg",
    ".wav": "audio/wav",
    ".zip": "application/zip",
    ".rar": "application/vnd.rar",
    ".7z": "application/x-7z-compressed",
    ".apk": "application/vnd.android.package-archive",
    ".pdf": "application/pdf",
    ".txt": "text/plain",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".gif": "image/gif",
    ".webp": "image/webp"
  }
  return mapa[ext] || "application/octet-stream"
}

export default {
  command: ["mediafire", "mf"],
  category: "descargas",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Descargar archivos de MediaFire",
  async execute(sock, m, args, ctx) {
    const link = args.join(" ").trim()
    if (!link) {
      await m.reply(
        panel(
          "USO DEL COMANDO",
          `> Mandame el link de MediaFire:\n> *${ctx.prefix}mediafire https://www.mediafire.com/file/...*`
        )
      )
      return
    }
    m.reaccionar(["⏳", "📥"]).catch(() => {})
    try {
      const r = await zetaCoreMediafire(link)
      const nombre = r.nombre || "archivo_mediafire"
      await sock.sendMessage(
        m.chat,
        {
          document: fs.readFileSync(r.archivo),
          mimetype: mimetypeDe(nombre),
          fileName: nombre
        },
        { quoted: m.mensaje }
      )
      try { fs.rmSync(r.archivo, { force: true }) } catch {}
      m.reaccionar(["✅"]).catch(() => {})
    } catch (e) {
      m.reaccionar(["❌"]).catch(() => {})
      console.log("[MEDIAFIRE] fallo:", String(e?.message || e).slice(0, 160))
      await m.reply(
        panel(
          "ERROR MEDIAFIRE",
          `> No se pudo descargar ese archivo de MediaFire\n> ${String(e?.message || "Probá de nuevo").slice(0, 140)}`
        )
      )
    }
  }
}
