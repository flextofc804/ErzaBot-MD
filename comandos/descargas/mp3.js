import fs from "fs"
import { panel } from "../../lib/handler.js"
import { enviarPortada, removeFile } from "../../lib/legacy-bridge.js"

const LIMITE_DOCUMENTO = 20 * 1024 * 1024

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
  return "❌ Error al descargar, intentá con otro video en unos minutos"
}

export default {
  command: ["mp3", "ytmp3"],
  category: "descargas",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Descarga el audio de YouTube en mp3",
  async execute(sock, m, args, ctx) {
    const consulta = String(args.join(" ") || "").trim()
    if (!consulta) {
      await m.reply(panel("USO DEL COMANDO", `> Escribí un link o un nombre:\n> *${ctx.prefix}mp3 https://youtu.be/xxxx*`))
      return
    }

    m.reaccionar(["⏳", "🎧"]).catch(() => {})

    try {
      const { descargarYtCobalt } = await import("../../yt-cobalt.js")
      const resultado = await descargarYtCobalt("audio", consulta, `zenith_mp3_${Date.now()}`)
      if (resultado?.videoId) {
        try {
          await enviarPortada(
            sock,
            m.chat,
            m.mensaje,
            { videoId: resultado.videoId, titulo: resultado.title, canal: "", visitas: null, duracion: 0, miniatura: "" },
            "audio"
          )
        } catch {}
      }

      const audio = fs.readFileSync(resultado.file)
      if (audio.length > LIMITE_DOCUMENTO) {
        await sock.sendMessage(
          m.chat,
          {
            document: audio,
            mimetype: "audio/mpeg",
            fileName: "erzabot_audio.mp3",
            caption: "୲୳ EʀᴢᴀBᴏᴛ-MD/OFC - Audio largo enviado como documento"
          },
          { quoted: m.mensaje || undefined }
        )
      } else {
        await sock.sendMessage(
          m.chat,
          { audio, mimetype: resultado.mimeType || "audio/mpeg", ptt: false },
          { quoted: m.mensaje || undefined }
        )
      }
      m.reaccionar(["✅"]).catch(() => {})
      removeFile(resultado.file)
    } catch (error) {
      await m.reply(panel("ERROR EN MP3", explicarError(error?.message || error)))
    }
  }
}
