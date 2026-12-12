import fs from "fs"
import path from "path"
import { panel } from "../../lib/handler.js"
import { enviarPortada, captionFicha, removeFile } from "../../lib/legacy-bridge.js"

const LIMITE_MEDIA = 20 * 1024 * 1024

function explicarError(mensaje) {
  const texto = String(mensaje || "")
  if (/falta el navegador|puppeteer/i.test(texto)) {
    return "🖥️ El servidor no tiene Chrome para el proveedor flvto.\n> El bot lo instala solo cuando hace falta: probá de nuevo en unos minutos"
  }
  if (/402/i.test(texto) && /yt-dlp/i.test(texto)) {
    return "💳 La API está cortada (402) y el servidor tampoco pudo bajar de YouTube.\n> El dueño tiene que arreglar la cuenta de Vercel de zeta-core\n> Si YouTube pide verificación, subí cookies.txt a la carpeta del bot"
  }
  if (/payment required|\b402\b/i.test(texto)) {
    return "💳 La API de descargas está cortada: responde 402 (pago o límite de Vercel).\n> El dueño tiene que revisar la cuenta de Vercel de zeta-core y redeployar"
  }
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
  if (/sign in to confirm|confirm you.?re not a bot/i.test(texto)) {
    return "🤖 YouTube le está pidiendo verificación al servidor.\n> Subí un cookies.txt a la carpeta del bot y probá de nuevo"
  }
  if (/yt-dlp no esta disponible/i.test(texto)) return "🛠️ El servidor no tiene yt-dlp para bajar el audio.\n> Reiniciá el bot para que lo instale solo"
  return "❌ No pude descargar ese audio.\n> Probá con otro video en unos minutos"
}

function mimetypeDe(archivo) {
  const ext = String(path.extname(archivo) || "").toLowerCase()
  if (ext === ".mp3") return "audio/mpeg"
  if (ext === ".opus" || ext === ".ogg") return "audio/ogg"
  if (ext === ".webm") return "audio/webm"
  return "audio/mp4"
}

// Algunos proveedores entregan un video cuando se pidio audio: aca se deja
// siempre un archivo de audio antes de mandarlo.
async function dejarAudio(archivo) {
  const { dejarSoloAudio } = await import("../../lib/tipo-media.js")
  return await dejarSoloAudio(archivo).catch(() => archivo)
}

// Plan A cuando la API no responde: flvto por scraping con navegador.
async function bajarAudioFlvto(consulta, meta) {
  const { descargarConFlvto } = await import("../../lib/flvto.js")
  const { resolveVideo } = await import("../../youtube.js")
  const videoId = meta?.videoId || (await resolveVideo(consulta))
  if (!videoId) throw new Error("no encontre el ID del video")
  return await descargarConFlvto({ videoId, tipo: "audio" })
}

// Plan B cuando la API y flvto no responden: bajar el audio con yt-dlp.
async function bajarAudioLocal(consulta, meta) {
  const { descargarAudioLocal } = await import("../../lib/descarga-audio.js")
  const umbrales = [5, 50]
  let aviso = 0
  return await descargarAudioLocal(consulta, {
    videoId: meta?.videoId,
    onProgreso: (pct) => {
      while (umbrales[aviso] !== undefined && pct >= umbrales[aviso]) {
        aviso++
        if (aviso === 1) console.log(`[PLAY] bajando audio local: ${Math.floor(pct)}%`)
      }
    }
  })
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

    let archivoLocal = null
    try {
      const { zetaCorePlayMeta, zetaCorePlayDl } = await import("../../youtube.js")
      let meta = null
      let errorApi = null
      let errorLocal = null
      let errorFlvto = null
      try {
        meta = await zetaCorePlayMeta(consulta, "audio")
      } catch (e) {
        errorApi = e
      }
      if (meta && !meta.videoId && !meta.link) {
        await m.reply(panel("SIN RESULTADOS", "> No encontré ese video, probá con otro nombre"))
        return
      }

      // La portada lleva la ficha completa del video; después va solo el audio.
      if (meta) {
        const ficha = captionFicha(meta, "audio")
        let portadaEnviada = null
        if (meta.videoId || meta.miniatura) {
          portadaEnviada = await enviarPortada(sock, m.chat, m.mensaje, meta, "audio", ficha)
        }
        if (!portadaEnviada && ficha) await m.reply(ficha)
      }

      // La API primero (es rápida). Si falla, yt-dlp en el servidor.
      let audio = null
      if (meta) {
        try {
          audio = await zetaCorePlayDl(meta, "audio")
        } catch (e) {
          errorApi = e
        }
      }
      // Sin API: primero flvto (scraping con navegador), después yt-dlp.
      if (!audio || !audio.length) {
        for (const proveedor of ["flvto", "local"]) {
          try {
            const local = proveedor === "flvto" ? await bajarAudioFlvto(consulta, meta) : await bajarAudioLocal(consulta, meta)
            archivoLocal = await dejarAudio(local.archivo)
            if (!meta && local.titulo) await m.reply(`🎧 ${local.titulo}`)
            const mimetype = mimetypeDe(archivoLocal)
            if (fs.statSync(archivoLocal).size > LIMITE_MEDIA) {
              await sock.sendMessage(
                m.chat,
                { document: { url: archivoLocal }, mimetype, fileName: `erzabot_audio${path.extname(archivoLocal) || ".m4a"}` },
                { quoted: m.mensaje || undefined }
              )
            } else {
              await sock.sendMessage(
                m.chat,
                { audio: fs.readFileSync(archivoLocal), mimetype, ptt: false },
                { quoted: m.mensaje || undefined }
              )
            }
            m.reaccionar(["✅", "🎶"]).catch(() => {})
            return
          } catch (e) {
            if (proveedor === "flvto") errorFlvto = e
            else errorLocal = e
            console.log(`[PLAY] proveedor ${proveedor} fallo: ${String(e?.message || e).slice(0, 140)}`)
          }
        }
      }

      if (!audio || !audio.length) {
        if (errorLocal || errorFlvto) {
          // Que el aviso muestre todas las causas que fallaron.
          const partes = []
          if (errorApi) partes.push(`API: ${errorApi?.message || errorApi}`)
          if (errorFlvto) partes.push(`flvto: ${errorFlvto?.message || errorFlvto}`)
          if (errorLocal) partes.push(`yt-dlp: ${errorLocal?.message || errorLocal}`)
          throw new Error(partes.join(" | "))
        }
        throw errorApi || new Error("la descarga vino vacía")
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
    } finally {
      if (archivoLocal) removeFile(archivoLocal)
    }
  }
}
