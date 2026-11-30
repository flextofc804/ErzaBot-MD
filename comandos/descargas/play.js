import { panel } from "../../lib/handler.js"
import { enviarPortada, captionFicha } from "../../lib/legacy-bridge.js"

const LIMITE_MEDIA = 20 * 1024 * 1024

function explicarError(mensaje) {
  const texto = String(mensaje || "")
  if (texto.includes("Vercel bloqueó") || texto.includes("respondió HTML") || /HTTP 40[13]/.test(texto)) {
    return "⚠️ La API de descargas está bloqueando al bot.\n> Revisá en Vercel: Settings > Deployment Protection > Disabled > Redeploy"
  }
  if (texto.includes("falta la clave") || texto.toLowerCase().includes("clave invalida")) {
    return "⚠️ Falta la clave de descarga en el servidor.\n> Tiene que estar en la línea 3 de zeta-core.txt"
  }
  if (texto.includes("IP_BLOQUEADA")) return "⚠️ La IP del servidor está bloqueada temporalmente por YouTube.\n> Probá de nuevo en 1 o 2 minutos"
  if (/restriccion de edad|inicio de sesion|anti-bot/i.test(texto)) return "⚠️ Ese video tiene restricción de edad o verificación anti-bot.\n> Probá con otro video"
  if (/401|DL_KEY/i.test(texto)) return "🔑 La clave del API está desactualizada.\n> Hay que actualizar la DL_KEY en Vercel o en zeta-core.txt"
  if (/timeout|aborted/i.test(texto)) return "⏳ La API tardó demasiado en procesar el video.\n> Probá de nuevo en unos minutos"
  return "❌ No pude descargar ese audio.\n> Probá con otro video en unos minutos"
}

export default {
  command: ["play", "audio", "mp3", "playaudio", "ytaudio", "song", "musica"],
  category: "descargas",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Descarga el audio de un video de YouTube",
  async execute(sock, m, args, ctx) {
    const consulta = String(args.join(" ") || "").trim()
    if (!consulta) {
      await m.reply(panel("USO DEL COMANDO", `> Escribí un nombre o un link:\n> *${ctx.prefix}play nombre de la canción*\n> *${ctx.prefix}play https://youtu.be/xxxx*`))
      return
    }

    m.reaccionar(["⏳", "🎧", "🔎"]).catch(() => {})

    try {
      const { zetaCorePlayMeta, zetaCorePlayDl } = await import("../../youtube.js")
      const meta = await zetaCorePlayMeta(consulta, "audio")
      if (!meta?.videoId && !meta?.link) {
        await m.reply(panel("SIN RESULTADOS", "> No encontré ese video, probá con otro nombre"))
        return
      }

      // La portada lleva la ficha completa del video; después va solo el audio.
      const ficha = captionFicha(meta, "audio")
      let portadaEnviada = null
      if (meta.videoId || meta.miniatura) {
        portadaEnviada = await enviarPortada(sock, m.chat, m.mensaje, meta, "audio", ficha)
      }
      if (!portadaEnviada && ficha) await m.reply(ficha)

      const audio = await zetaCorePlayDl(meta, "audio")
      if (!audio || !audio.length) {
        await m.reply(panel("ERROR", "> La descarga vino vacía, probá de nuevo"))
        return
      }

      if (audio.length > LIMITE_MEDIA) {
        await sock.sendMessage(
          m.chat,
          {
            document: audio,
            mimetype: "audio/mpeg",
            fileName: "erzabot_audio.mp3",
            caption: `${ctx.prefix}play · audio largo enviado como documento`
          },
          { quoted: m.mensaje || undefined }
        )
      } else {
        await sock.sendMessage(
          m.chat,
          { audio, mimetype: "audio/mpeg", ptt: false },
          { quoted: m.mensaje || undefined }
        )
      }
      m.reaccionar(["✅", "🎶"]).catch(() => {})
    } catch (error) {
      await m.reply(panel("ERROR EN PLAY", explicarError(error?.message || error)))
    }
  }
}
