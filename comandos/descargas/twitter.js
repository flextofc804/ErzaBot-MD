import fs from "fs"
import path from "path"
import { panel } from "../../lib/handler.js"

// Descarga videos de Twitter/X con Nexury. Si Nexury falla, prueba la API vieja.
export default {
  command: ["twitter", "x"],
  category: "descargas",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Descarga un video de Twitter/X (Nexury)",
  async execute(sock, m, args, ctx) {
    const texto = String(args.join(" ") || "").trim()
    if (!texto) {
      await m.reply(panel("¿QUÉ PUBLICACIÓN BAJAMOS?", `> Uso de comando: \`${ctx.prefix}twitter\` + link\n> Ejemplo: *${ctx.prefix}twitter* https://x.com/...`))
      return
    }
    const urlOriginal = (texto.match(/https?:\/\/[^\s"'<>]+/i) || [""])[0].replace(/[.,;:)]+$/, "")
    if (!urlOriginal || !/twitter\.com|x\.com/i.test(urlOriginal)) {
      await m.reply(panel("ENLACE INVÁLIDO", "> Mandame un link de Twitter/X"))
      return
    }
    m.reaccionar(["⏳", "📥"]).catch(() => {})
    let archivo = null
    let motivo = ""
    try {
      try {
        const { nexuryVideoSocial } = await import("../../lib/nexury.js")
        archivo = await nexuryVideoSocial(urlOriginal)
      } catch (eNexury) {
        motivo = String(eNexury?.message || eNexury)
        console.log(`[TW] Nexury fallo: ${motivo.slice(0, 140)}`)
      }
      if (!archivo) {
        const { customApiInfo, customApiDownloadUrl } = await import("../../youtube.js")
        if (customApiInfo()) {
          try {
            archivo = await customApiDownloadUrl(urlOriginal, "video", `zenith_twitter_${Date.now()}`)
          } catch (eApi) {
            motivo = motivo || String(eApi?.message || eApi)
            console.log(`[TW] API propia fallo: ${String(eApi?.message || eApi).slice(0, 140)}`)
          }
        }
      }
      if (!archivo) {
        try {
          const { ensureYtDlp } = await import("../../youtube.js")
          const { execFile } = await import("child_process")
          const { promisify } = await import("util")
          const exec = promisify(execFile)
          const binary = await ensureYtDlp()
          if (binary) {
            const salida = path.join(process.cwd(), `juviabot_x_${Date.now()}.mp4`)
            await exec(binary, ["--no-playlist", "-o", salida, urlOriginal], { timeout: 60000 })
            if (fs.existsSync(salida) && fs.statSync(salida).size > 10000) archivo = salida
          }
        } catch (eYt) {
          motivo = motivo || String(eYt?.message || eYt)
          console.log(`[TW] yt-dlp fallo: ${String(eYt?.message || eYt).slice(0, 140)}`)
        }
      }
      if (!archivo) throw new Error(motivo || "sin video descargable")
      await sock.sendMessage(
        m.chat,
        { video: fs.readFileSync(archivo), mimetype: "video/mp4" },
        { quoted: m.mensaje || undefined }
      )
      m.reaccionar(["✅"]).catch(() => {})
    } catch (error) {
      console.log(`[TW] fallo: ${String(error?.message || error).slice(0, 160)}`)
      await m.reply(panel("ERROR EN TWITTER/X", `❌ No se pudo descargar ese video.\n> ${String(error?.message || error).slice(0, 140)}`))
      m.reaccionar(["❌"]).catch(() => {})
    } finally {
      if (archivo) {
        try { fs.rmSync(archivo, { force: true }) } catch {}
      }
    }
  }
}
