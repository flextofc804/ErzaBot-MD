import fs from "fs"
import path from "path"
import { panel } from "../../lib/handler.js"
import { enviarPortada, captionFicha, removeFile } from "../../lib/legacy-bridge.js"

const LIMITE_VIDEO = 50 * 1024 * 1024

function explicarError(mensaje) {
  const texto = String(mensaje || "")
  if (texto === "AGE_RESTRICTED") return "Ese video tiene restricción de edad, probá con otro video"
  if (texto.includes("Vercel bloqueó") || texto.includes("respondió HTML") || /HTTP 40[13]/.test(texto)) {
    return "⚠️ La API de descargas está bloqueando al bot.\n> Revisá en Vercel: Settings > Deployment Protection > Disabled > Redeploy"
  }
  if (texto.includes("falta la clave") || texto.toLowerCase().includes("clave invalida")) {
    return "⚠️ Falta la clave de descarga en el servidor.\n> Tiene que estar en la línea 3 de zeta-core.txt"
  }
  if (texto.includes("IP_BLOQUEADA")) return "⚠️ La IP del servidor está bloqueada temporalmente por YouTube.\n> Probá de nuevo en 1 o 2 minutos"
  if (/401|DL_KEY/i.test(texto)) return "🔑 La clave del API está desactualizada.\n> Hay que actualizar la DL_KEY en Vercel o en zeta-core.txt"
  if (/timeout|aborted/i.test(texto)) return "⏳ La API tardó demasiado en procesar el video.\n> Probá de nuevo en unos minutos"
  return "❌ Error al descargar, intentá con otro video"
}

export default {
  command: ["mp4", "ytmp4"],
  category: "descargas",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Descarga el video de YouTube en mp4",
  async execute(sock, m, args, ctx) {
    const consulta = String(args.join(" ") || "").trim()
    if (!consulta) {
      await m.reply(panel("USO DEL COMANDO", `> Escribí un link o un nombre:\n> *${ctx.prefix}mp4 https://youtu.be/xxxx*`))
      return
    }

    m.reaccionar(["⏳", "🎬"]).catch(() => {})

    try {
      const { descargarYtCobalt } = await import("../../yt-cobalt.js")
      const resultado = await descargarYtCobalt("video", consulta, `zenith_mp4_${Date.now()}`)

      let meta = null
      try {
        const { zetaCorePlayMeta } = await import("../../youtube.js")
        meta = await zetaCorePlayMeta(consulta, "video")
      } catch {}
      const datos = {
        videoId: resultado?.videoId || meta?.videoId || "",
        titulo: meta?.titulo || resultado?.title || "",
        canal: meta?.canal || "",
        link: meta?.link || "",
        likes: meta?.likes || 0,
        visitas: meta?.visitas || 0,
        duracion: meta?.duracion || 0,
        miniatura: meta?.miniatura || ""
      }
      // La ficha (canal, titulo, link, likes, visitas, duracion) va SOLO en la portada.
      const ficha = captionFicha(datos, "video")
      let portadaEnviada = null
      if (datos.videoId || datos.miniatura) {
        try {
          portadaEnviada = await enviarPortada(sock, m.chat, m.mensaje, datos, "video", ficha)
        } catch {}
      }

      const tamano = fs.statSync(resultado.file).size
      const extension = String(path.extname(resultado.file) || ".mp4")

      // Si no se pudo mandar la portada, la info se manda como texto y el video va sin caption.
      if (!portadaEnviada && ficha) await m.reply(ficha)

      const enviarComoDocumento = () =>
        sock.sendMessage(
          m.chat,
          {
            document: { url: resultado.file },
            mimetype: "video/mp4",
            fileName: `erzabot_video${extension}`
          },
          { quoted: m.mensaje || undefined }
        )

      if (tamano > LIMITE_VIDEO) {
        await enviarComoDocumento()
      } else {
        try {
          await sock.sendMessage(
            m.chat,
            {
              video: { url: resultado.file },
              mimetype: resultado.mimeType || "video/mp4"
            },
            { quoted: m.mensaje || undefined }
          )
        } catch {
          await enviarComoDocumento()
        }
      }
      m.reaccionar(["✅"]).catch(() => {})
      removeFile(resultado.file)
    } catch (error) {
      await m.reply(panel("ERROR EN MP4", explicarError(error?.message || error)))
    }
  }
}
