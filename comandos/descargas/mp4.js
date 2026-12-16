import fs from "fs"
import path from "path"
import { panel } from "../../lib/handler.js"
import { enviarPortada, captionFicha, removeFile } from "../../lib/legacy-bridge.js"
import { seguirHasta } from "../../lib/tarea-larga.js"

const LIMITE_VIDEO = 50 * 1024 * 1024
// WhatsApp acepta documentos de hasta 2 GB: se deja margen para el cifrado.
const LIMITE_DOCUMENTO = 1900 * 1024 * 1024

function explicarError(mensaje) {
  const texto = String(mensaje || "")
  if (/payment required|\b402\b|DEPLOYMENT_DISABLED/i.test(texto)) {
    return "💳 La API de descargas (zeta-core) está caída: responde 402 (pago o límite de Vercel).\n> El dueño tiene que revisar la cuenta de Vercel de zeta-core y redeployar"
  }
  if (/Nexury.*plan Free|PLAN_REQUERIDO/i.test(texto)) {
    return "💳 La key de Nexury no tiene las descargas habilitadas.\n> El dueño tiene que activar el plan que incluye descargas"
  }
  if (/falta la key de Nexury/i.test(texto)) {
    return "🔑 Falta la key de Nexury en el servidor.\n> El dueño tiene que revisar NEXURY_API_KEY en config.js"
  }
  if (texto === "AGE_RESTRICTED") return "Ese video tiene restricción de edad, probá con otro video"
  if (/YouTube bloqueó|LOGIN_REQUIRED/i.test(texto) || (/no dejo? bajar/i.test(texto) && !/la API fallo/i.test(texto))) {
    return "🚫 YouTube no dejó bajar ese video desde el servidor.\n> Probá con otro video"
  }
  if (texto.includes("Vercel bloqueó") || texto.includes("respondió HTML") || /HTTP 40[13]/.test(texto)) {
    return "⚠️ La API de descargas está bloqueando al bot.\n> Revisá en Vercel: Settings > Deployment Protection > Disabled > Redeploy"
  }
  if (texto.includes("falta la clave") || texto.toLowerCase().includes("clave invalida")) {
    return "⚠️ Falta la clave de descarga en el servidor.\n> Tiene que estar en la línea 3 de zeta-core.txt"
  }
  if (/no tiene video, solo audio/i.test(texto)) {
    return "🎧 El proveedor devolvió solo el audio, sin video.\n> Probá con otro video o de nuevo en unos minutos"
  }
  if (/no hay espacio|ENOSPC|no space left/i.test(texto)) {
    return "💾 El servidor se quedó sin espacio libre para bajar y enviar ese video.\n> El bot ya limpia solo los archivos viejos: probá de nuevo en un minuto\n> Si sigue igual, borrá la carpeta yt-tmp desde el panel de archivos"
  }
  if (/solo acepta documentos de hasta 2 GB|no acepta documentos tan grandes/i.test(texto)) {
    return "📦 Ese video no entra como documento (WhatsApp acepta hasta 2 GB).\n> Probá con uno más corto"
  }
  if (/sign in to confirm|confirm you.?re not a bot/i.test(texto)) {
    return "🤖 YouTube le está pidiendo verificación al servidor.\n> Subí un cookies.txt a la carpeta del bot y probá de nuevo"
  }
  if (/descarga pesada en curso/i.test(texto)) {
    return "⏳ Ya hay otra descarga pesada en curso en el servidor.\n> Esperá que termine y probá de nuevo"
  }
  if (/subida a WhatsApp fallo/i.test(texto)) {
    return "✅ El video se descargó bien en el servidor, pero WhatsApp cortó la subida.\n> Probá de nuevo; si sigue, es la conexión del servidor con WhatsApp"
  }
  if (texto.includes("IP_BLOQUEADA")) return "⚠️ La IP del servidor está bloqueada temporalmente por YouTube.\n> Probá de nuevo en 1 o 2 minutos"
  if (/401|DL_KEY/i.test(texto)) return "🔑 La clave del API está desactualizada.\n> Hay que actualizar la DL_KEY en Vercel o en zeta-core.txt"
  if (/timeout|aborted/i.test(texto)) return "⏳ La API tardó demasiado en procesar el video.\n> Probá de nuevo en unos minutos"
  return "❌ Error al descargar, intentá con otro video"
}

// Descarga y envia el video. Corre sola: si tarda mas que el corte del
// manejador, sigue igual y avisa al chat cuando termina (bien o mal).
async function descargarYEnviar(sock, m, consulta) {
  let descargado = null
  try {
    let meta = null
    let resultado = null
    let errorNexury = null
    let errorApi = null
    let errorPropio = null
    let errorLocal = null

    // 0) Nexury: la misma API que usa .play2.
    try {
      const { nexuryYoutubeInfo, nexuryYoutubeBajar } = await import("../../lib/nexury.js")
      const { data, meta: metaNexury } = await nexuryYoutubeInfo(consulta, "video")
      if (metaNexury.titulo || metaNexury.videoId || metaNexury.link) {
        meta = metaNexury
        const { archivo: ruta } = await nexuryYoutubeBajar(data, "video")
        resultado = { file: ruta, videoId: metaNexury.videoId || "", title: metaNexury.titulo || "", mimeType: "video/mp4" }
      }
    } catch (e) {
      errorNexury = e
      console.log(`[MP4] Nexury fallo: ${String(e?.message || e).slice(0, 140)}`)
    }

    if (!meta) {
      try {
        const { zetaCorePlayMeta } = await import("../../youtube.js")
        meta = await zetaCorePlayMeta(consulta, "video")
      } catch {}
    }

    // 1) la API de siempre, 2) la descarga propia del bot, 3) yt-dlp.
    if (!resultado?.file) {
      try {
        const { descargarYtCobalt } = await import("../../yt-cobalt.js")
        resultado = await descargarYtCobalt("video", consulta, `zenith_mp4_${Date.now()}`)
      } catch (e) {
        errorApi = e
      }
    }
    if (!resultado?.file) {
      // Plan B sin API: descarga directa del propio bot (sin Chrome ni yt-dlp).
      try {
        const { descargarPropio } = await import("../../lib/descarga-propia.js")
        const { resolveVideo } = await import("../../youtube.js")
        const idVideo = meta?.videoId || (await resolveVideo(consulta))
        if (!idVideo) throw new Error("no encontre el ID del video")
        const { archivo: ruta } = await descargarPropio(idVideo, "video")
        if (fs.statSync(ruta).size > LIMITE_DOCUMENTO) {
          try { fs.rmSync(ruta, { force: true }) } catch {}
          throw new Error("el video pesa mas de 2 GB y WhatsApp no acepta documentos tan grandes")
        }
        resultado = { file: ruta, videoId: idVideo, title: "" }
      } catch (e) {
        errorPropio = e
        console.log(`[MP4] descarga propia fallo: ${String(e?.message || e).slice(0, 140)}`)
      }
    }
    if (!resultado?.file) {
      // Plan C sin API: yt-dlp en el propio servidor (no necesita Chrome).
      try {
        const { descargarVideoLocal } = await import("../../lib/descarga-larga.js")
        const r = await descargarVideoLocal(consulta, {
          videoId: meta?.videoId,
          duracion: Number(meta?.duracion) || 0
        })
        resultado = { file: r.archivo, videoId: meta?.videoId || "", title: r.titulo }
      } catch (e) {
        errorLocal = e
        console.log(`[MP4] yt-dlp fallo: ${String(e?.message || e).slice(0, 140)}`)
      }
    }
    if (!resultado?.file) {
      const partes = []
      if (errorNexury) partes.push(`Nexury fallo: ${errorNexury?.message || errorNexury}`)
      if (errorApi) partes.push(`la API fallo: ${errorApi?.message || errorApi}`)
      if (errorPropio) partes.push(`descarga propia fallo: ${errorPropio?.message || errorPropio}`)
      if (errorLocal) partes.push(`yt-dlp fallo: ${errorLocal?.message || errorLocal}`)
      throw new Error(partes.join(" y ") || "no se pudo descargar el video")
    }
    descargado = resultado.file
    // El archivo tiene que traer video: si vino solo audio, se avisa en vez de
    // mandar un archivo que no se puede ver.
    {
      const { exigirVideo } = await import("../../lib/tipo-media.js")
      await exigirVideo(descargado)
    }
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

    try {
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
    } catch (errorEnvio) {
      // Que el aviso diga que el video bajo bien y lo que fallo fue el envio.
      const tamanoMB = Math.round((tamano || 0) / 1024 / 1024)
      throw new Error(`la subida a WhatsApp fallo (${tamanoMB} MB): ${errorEnvio?.message || errorEnvio}`)
    }
    m.reaccionar(["✅"]).catch(() => {})
  } catch (error) {
    await m.reply(panel("ERROR EN MP4", explicarError(error?.message || error)))
  } finally {
    // Si el envio falla o se corta, el archivo se borra igual: dejarlo en
    // disco era lo que terminaba llenando el servidor.
    if (descargado) removeFile(descargado)
  }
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

    // La descarga arranca aca. Si pasa del tiempo de espera, sigue sola:
    // el manejador corta el comando a los 3 min y eso mataba la descarga.
    await seguirHasta(descargarYEnviar(sock, m, consulta))
  }
}
