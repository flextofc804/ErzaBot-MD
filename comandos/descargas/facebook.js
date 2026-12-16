import fs from "fs"
import { panel } from "../../lib/handler.js"

// Descarga videos de Facebook con Nexury. Si Nexury falla, prueba la API vieja.
export default {
  command: ["facebook", "fb"],
  category: "descargas",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Descarga un video de Facebook (Nexury)",
  async execute(sock, m, args, ctx) {
    const texto = String(args.join(" ") || "").trim()
    if (!texto) {
      await m.reply(panel("USO DEL COMANDO", `> Mandame el link:\n> *${ctx.prefix}facebook https://www.facebook.com/...*`))
      return
    }
    if (!/https?:\/\//i.test(texto)) {
      await m.reply(panel("ENLACE INVÁLIDO", "> Mandame un link de Facebook"))
      return
    }
    m.reaccionar(["⏳", "📥"]).catch(() => {})
    let archivo = null
    try {
      try {
        const { nexuryVideoSocial } = await import("../../lib/nexury.js")
        archivo = await nexuryVideoSocial(texto)
      } catch (eNexury) {
        console.log(`[FB] Nexury fallo: ${String(eNexury?.message || eNexury).slice(0, 140)}`)
      }
      if (!archivo) {
        const { zetaCoreFacebook, customApiInfo, customApiDownloadUrl } = await import("../../youtube.js")
        try {
          archivo = await zetaCoreFacebook(texto, `zenith_facebook_${Date.now()}`)
        } catch {}
        if (!archivo && customApiInfo()) {
          try {
            archivo = await customApiDownloadUrl(texto, "video", `zenith_facebook_${Date.now()}`)
          } catch {}
        }
      }
      if (!archivo) throw new Error("sin video descargable")
      await sock.sendMessage(
        m.chat,
        { video: fs.readFileSync(archivo), mimetype: "video/mp4" },
        { quoted: m.mensaje || undefined }
      )
      m.reaccionar(["✅"]).catch(() => {})
    } catch (error) {
      console.log(`[FB] fallo: ${String(error?.message || error).slice(0, 160)}`)
      await m.reply(panel("ERROR EN FACEBOOK", "❌ No se pudo descargar ese video.\n> Probá con otro link"))
      m.reaccionar(["❌"]).catch(() => {})
    } finally {
      if (archivo) {
        try { fs.rmSync(archivo, { force: true }) } catch {}
      }
    }
  }
}
