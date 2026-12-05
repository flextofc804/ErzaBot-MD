import { panel } from "../../lib/handler.js"
import { enviarPortada, captionFicha, searchHistory } from "../../lib/legacy-bridge.js"

const LIMITE_VIDEO = 50 * 1024 * 1024

// Nombre del documento con el titulo real del video (en vez de "erzabot_video.mp4").
// Se sacan los caracteres que Windows/WhatsApp no aceptan en nombres de archivo.
function nombreDeArchivo(meta, porDefecto) {
  const crudo = String(meta?.titulo || meta?.title || "").replace(/\s+/g, " ").trim()
  if (!crudo) return porDefecto
  const limpio = crudo
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "")
    .replace(/^[.\s]+|[.\s]+$/g, "")
    .slice(0, 80)
    .trim()
  if (!limpio) return porDefecto
  return (/\.mp4$/i.test(limpio) ? limpio : `${limpio}.mp4`)
}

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
  return "❌ No pude descargar ese video, probá con otro"
}

export default {
  command: ["playvideo", "play2", "video"],
  category: "descargas",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Descarga el video de YouTube con portada",
  async execute(sock, m, args, ctx) {
    const texto = String(args.join(" ") || "").trim()
    if (!texto) {
      await m.reply(panel("USO DEL COMANDO", `> Escribí un nombre o un link:\n> *${ctx.prefix}video nombre del video*`))
      return
    }

    m.reaccionar(["⏳", "🎬", "🔎"]).catch(() => {})

    try {
      let consulta = texto
      if (/^\d+$/.test(texto) && searchHistory.has(m.chat)) {
        const elegido = searchHistory.get(m.chat)[Number(texto) - 1]
        if (elegido) consulta = `https://www.youtube.com/watch?v=${elegido.id}`
      }

      const { zetaCorePlayMeta, zetaCorePlayDl } = await import("../../youtube.js")
      const meta = await zetaCorePlayMeta(consulta, "video")
      if (!meta?.videoId && !meta?.link) {
        await m.reply(panel("SIN RESULTADOS", "> No encontré ese video, probá con otro nombre"))
        return
      }
      // La ficha (canal, titulo, link, likes, visitas, duracion) va SOLO en la portada.
      const ficha = captionFicha(meta, "video")
      let portadaEnviada = null
      if (meta.videoId || meta.miniatura) {
        portadaEnviada = await enviarPortada(sock, m.chat, m.mensaje, meta, "video", ficha)
      }

      const video = await zetaCorePlayDl(meta, "video")
      if (!video || !video.length) {
        await m.reply(panel("ERROR", "> La descarga vino vacía, probá de nuevo"))
        return
      }

      // Si no se pudo mandar la portada, la info se manda como texto y el video va sin caption.
      if (!portadaEnviada && ficha) await m.reply(ficha)

      const nombreArchivo = nombreDeArchivo(meta, "erzabot_video.mp4")
      const enviarComoDocumento = () =>
        sock.sendMessage(
          m.chat,
          {
            document: video,
            mimetype: "video/mp4",
            fileName: nombreArchivo
          },
          { quoted: m.mensaje || undefined }
        )

      if (video.length > LIMITE_VIDEO) {
        await enviarComoDocumento()
      } else {
        try {
          await sock.sendMessage(
            m.chat,
            { video, mimetype: "video/mp4" },
            { quoted: m.mensaje || undefined }
          )
        } catch {
          await enviarComoDocumento()
        }
      }
      m.reaccionar(["✅"]).catch(() => {})
    } catch (error) {
      await m.reply(panel("ERROR EN VIDEO", explicarError(error?.message || error)))
    }
  }
}
