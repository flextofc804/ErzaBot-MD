import fs from "fs"
import { panel } from "../../lib/handler.js"

const LIMITE_VIDEO = 50 * 1024 * 1024

function esEnlaceTiktok(texto) {
  return /(tiktok\.com|vm\.tiktok\.com|vt\.tiktok\.com)/i.test(String(texto || ""))
}

export default {
  command: ["tiktok", "tt", "ttdl"],
  category: "descargas",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Descarga videos o fotos de TikTok",
  async execute(sock, m, args, ctx) {
    const enlace = String(args.join(" ") || "").trim()
    if (!enlace) {
      await m.reply(panel("USO DEL COMANDO", `> Pasame el link del video:\n> *${ctx.prefix}tiktok https://vm.tiktok.com/xxxx*`))
      return
    }
    if (!esEnlaceTiktok(enlace)) {
      await m.reply(panel("ENLACE INVÁLIDO", "> Ese link no es de TikTok, mandame uno que empiece con tiktok.com"))
      return
    }

    m.reaccionar(["⏳", "📥"]).catch(() => {})
    const { removeFile } = await import("../../downloader.js")
    const archivosTemporales = []

    try {
      await m.reply(panel("DESCARGANDO", "> ⏳ Bajando el contenido de TikTok..."))

      const { zetaCoreTiktok, customApiInfo, customApiDownloadUrl } = await import("../../youtube.js")
      let archivo = null

      try {
        archivo = await zetaCoreTiktok(enlace, `zenith_tiktok_${Date.now()}`)
      } catch (error) {
        archivo = null
      }

      if (!archivo && customApiInfo()) {
        try {
          archivo = await customApiDownloadUrl(enlace, "video", `zenith_tiktok_${Date.now()}`)
        } catch {
          archivo = null
        }
      }

      if (archivo) {
        archivosTemporales.push(archivo)
        const tamano = fs.statSync(archivo).size
        if (tamano > LIMITE_VIDEO) {
          await sock.sendMessage(
            m.chat,
            {
              document: { url: archivo },
              mimetype: "video/mp4",
              fileName: "erzabot_tiktok.mp4",
              caption: "TikTok · video pesado enviado como documento"
            },
            { quoted: m.mensaje || undefined }
          )
        } else {
          await sock.sendMessage(
            m.chat,
            { video: fs.readFileSync(archivo), mimetype: "video/mp4", caption: "⋆ ୲୳ ⋆ TikTok ⋆ ୲୳ ⋆" },
            { quoted: m.mensaje || undefined }
          )
        }
        m.reaccionar(["✅"]).catch(() => {})
        return
      }

      const { tiktokDownload } = await import("../../downloader.js")
      const resultado = await tiktokDownload(enlace)

      if (resultado.type === "video") {
        archivosTemporales.push(resultado.file)
        const tamano = fs.statSync(resultado.file).size
        const leyenda = resultado.caption
          ? `⋆ ୲୳ ⋆ TikTok ⋆ ୲୳ ⋆\n${String(resultado.caption).slice(0, 120)}`
          : "⋆ ୲୳ ⋆ TikTok ⋆ ୲୳ ⋆"
        if (tamano > LIMITE_VIDEO) {
          await sock.sendMessage(
            m.chat,
            { document: { url: resultado.file }, mimetype: "video/mp4", fileName: "erzabot_tiktok.mp4", caption: leyenda },
            { quoted: m.mensaje || undefined }
          )
        } else {
          await sock.sendMessage(
            m.chat,
            { video: fs.readFileSync(resultado.file), mimetype: "video/mp4", caption: leyenda },
            { quoted: m.mensaje || undefined }
          )
        }
        m.reaccionar(["✅"]).catch(() => {})
        return
      }

      const imagenes = (resultado.files || []).slice(0, 10)
      if (!imagenes.length) {
        await m.reply(panel("SIN CONTENIDO", "> No encontré fotos ni video en ese enlace"))
        return
      }
      for (const imagen of imagenes) {
        archivosTemporales.push(imagen)
        await sock.sendMessage(
          m.chat,
          { image: fs.readFileSync(imagen), caption: "⋆ ୲୳ ⋆ TikTok ⋆ ୲୳ ⋆" },
          { quoted: m.mensaje || undefined }
        )
      }
      m.reaccionar(["✅"]).catch(() => {})
    } catch (error) {
      await m.reply(
        panel(
          "ERROR EN TIKTOK",
          `> ❌ ${String(error?.message || error).slice(0, 240)}\n> Verificá que el link funcione y probá de nuevo`
        )
      )
    } finally {
      for (const archivo of archivosTemporales) {
        try {
          removeFile(archivo)
        } catch {}
      }
    }
  }
}
