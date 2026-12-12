import fs from "fs"
import { panel } from "../../lib/handler.js"
import { enviarPortada, captionFicha, searchHistory } from "../../lib/legacy-bridge.js"
import { seguirHasta } from "../../lib/tarea-larga.js"

const LIMITE_VIDEO = 50 * 1024 * 1024
// WhatsApp acepta documentos de hasta 2 GB: se deja margen para el cifrado.
const LIMITE_DOCUMENTO = 1900 * 1024 * 1024

// La API entrega videos de hasta ~45 min (~250MB). Solo para peliculas mas
// largas que eso se salta la API y se baja directo con yt-dlp en el servidor.
// Para todo lo demas la API va primero (es rapida) y yt-dlp queda de rescate.
const DURACION_SIN_API = 2700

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
  if (/falta el navegador|puppeteer/i.test(texto)) {
    return "🖥️ El servidor no tiene Chrome para el proveedor flvto.\n> El bot lo instala solo cuando hace falta: probá de nuevo en unos minutos"
  }
  if (/402/i.test(texto) && /yt-dlp/i.test(texto)) {
    return "💳 La API está cortada (402) y YouTube le pide verificación al servidor.\n> El dueño tiene que arreglar la cuenta de Vercel de zeta-core\n> Y subir cookies.txt a la carpeta del bot (panel de archivos)"
  }
  if (/not made this video available in your country|available in your country/i.test(texto)) {
    return "🌍 Ese video está bloqueado por región: el que lo subió solo lo habilitó para Latinoamérica y el servidor no está ahí.\n> Probá con otra película"
  }
  if (/no tiene video, solo audio/i.test(texto)) {
    return "🎧 El proveedor devolvió solo el audio, sin video.\n> Probá con otro video o de nuevo en unos minutos"
  }
  if (/no hay espacio/i.test(texto)) {
    return "💾 El servidor no tiene espacio libre para bajar y enviar ese video.\n> Hay que limpiar yt-tmp y la carpeta temporal en el panel de archivos"
  }
  if (/solo acepta documentos de hasta 2 GB|no acepta documentos tan grandes/i.test(texto)) {
    return "📦 Ese video no entra como documento (WhatsApp acepta hasta 2 GB).\n> Probá con uno más corto"
  }
  if (/demasiado chico|no es un video valido/i.test(texto)) {
    return "⚠️ YouTube devolvió un archivo que no es un video.\n> Probá de nuevo o con otro video"
  }
  if (/descarga pesada en curso/i.test(texto)) {
    return "⏳ Ya hay una descarga pesada en curso en el servidor.\n> Espera que termine y proba de nuevo"
  }
  if (/sign in to confirm|confirm you.?re not a bot/i.test(texto)) {
    return "🤖 YouTube le está pidiendo verificación al servidor.\n> Subí un archivo cookies.txt a la raíz del bot (panel de archivos) y probá de nuevo"
  }
  if (/subida a WhatsApp fallo/i.test(texto)) {
    return "✅ La película se descargó bien en el servidor, pero WhatsApp cortó la subida.\n> Probá de nuevo: si sigue fallando, es la conexión del servidor con WhatsApp"
  }
  if (texto === "AGE_RESTRICTED") return "Ese video tiene restricción de edad, probá con otro video"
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
  if (/401|DL_KEY/i.test(texto)) return "🔑 La clave del API está desactualizada.\n> Hay que actualizar la DL_KEY en Vercel o en zeta-core.txt"
  if (/timeout|aborted/i.test(texto)) return "⏳ La API tardó demasiado en procesar el video.\n> Probá de nuevo en unos minutos"
  return "❌ No pude descargar ese video, probá con otro"
}

// Baja el video con yt-dlp en el propio servidor y avisa el progreso al chat.
async function bajarLocal(descargarVideoLocal, consulta, meta, sock, m) {
  const umbrales = [5, 25, 50, 75]
  let aviso = 0
  const { archivo, titulo } = await descargarVideoLocal(consulta, {
    videoId: meta?.videoId,
    duracion: Number(meta?.duracion) || 0,
    onProgreso: (pct) => {
      while (umbrales[aviso] !== undefined && pct >= umbrales[aviso]) {
        aviso++
        sock.sendMessage(m.chat, { text: `⏳ Bajando... ${Math.floor(pct)}% (es pesado, siga esperando)` }, { quoted: m.mensaje || undefined }).catch(() => {})
      }
    }
  })
  if (titulo && meta && !meta.titulo) meta.titulo = titulo
  return archivo
}

// Descarga y envia el video. Corre sola: si tarda mas que el corte del
// manejador, sigue igual y avisa al chat cuando termina (bien o mal).
async function bajarYEnviar(sock, m, consulta, meta, ficha, portadaEnviada, errorMeta) {
  try {
    const { zetaCorePlayDl } = await import("../../youtube.js")
    const { descargarVideoLocal } = await import("../../lib/descarga-larga.js")
    let video = null
    let archivoLocal = null
    let errorApi = null
    let errorLocal = null
    let errorFlvto = null

    // La API va primero para TODO (es rapida y es la que funciona).
    // Solo para peliculas muy largas (+45 min, que la API no puede
    // entregar) se va directo a yt-dlp local en el servidor.
    const duracionSeg = Number(meta?.duracion) || 0
    if (duracionSeg < DURACION_SIN_API) {
      try {
        video = await zetaCorePlayDl(meta, "video")
      } catch (e) {
        errorApi = e
      }
    }
    if (!video || !video.length) {
      // Plan A sin API: flvto por scraping con navegador.
      try {
        const { descargarConFlvto } = await import("../../lib/flvto.js")
        const { resolveVideo } = await import("../../youtube.js")
        const idVideo = meta?.videoId || (await resolveVideo(consulta))
        if (!idVideo) throw new Error("no encontre el ID del video")
        const r = await descargarConFlvto({ videoId: idVideo, tipo: "video", duracion: duracionSeg })
        if (r.tamano > LIMITE_DOCUMENTO) {
          try { fs.rmSync(r.archivo, { force: true }) } catch {}
          throw new Error("el video pesa mas de 2 GB y WhatsApp no acepta documentos tan grandes")
        }
        archivoLocal = r.archivo
        if (r.titulo) {
          meta = meta || {}
          if (!meta.titulo) meta.titulo = r.titulo
        }
      } catch (e) {
        errorFlvto = e
        console.log(`[VIDEO] flvto fallo: ${String(e?.message || e).slice(0, 140)}`)
      }
    }
    if (!video?.length && !archivoLocal) {
      // Rescate con yt-dlp local: la API y flvto fallaron.
      try {
        archivoLocal = await bajarLocal(descargarVideoLocal, consulta, meta, sock, m)
      } catch (e) {
        errorLocal = e
      }
    }
    if (!video?.length && !archivoLocal) {
      if (errorLocal || errorFlvto) {
        // Que el aviso muestre todas las causas que fallaron.
        const partes = []
        const apiCaida = /payment required|\b402\b/i.test(`${errorApi?.message || ""} ${errorMeta?.message || ""}`)
        if (errorApi || apiCaida) partes.push("la API respondio 402 Payment required")
        if (errorFlvto) partes.push(`flvto fallo: ${errorFlvto?.message || errorFlvto}`)
        if (errorLocal) partes.push(`yt-dlp fallo: ${errorLocal?.message || errorLocal}`)
        throw new Error(partes.join(" y "))
      }
      throw errorApi || errorMeta || new Error("no se pudo descargar el video")
    }

    // El archivo tiene que traer video: si vino solo audio, se avisa en vez de
    // mandar un archivo que no se puede ver.
    if (archivoLocal) {
      const { exigirVideo } = await import("../../lib/tipo-media.js")
      try {
        await exigirVideo(archivoLocal)
      } catch (e) {
        try { fs.rmSync(archivoLocal, { force: true }) } catch {}
        throw e
      }
    }

    // Si no se pudo mandar la portada, la info se manda como texto y el video va sin caption.
    if (!portadaEnviada && ficha) await m.reply(ficha)

    const nombreArchivo = nombreDeArchivo(meta, archivoLocal ? "erzabot_pelicula.mp4" : "erzabot_video.mp4")

    if (archivoLocal) {
      // Archivo grande en disco: se manda como documento streameando desde
      // la ruta (sin cargar la pelicula entera en RAM) y se borra al salir.
      // La subida a WhatsApp de archivos gigantes a veces se corta: se
      // reintenta hasta 3 veces antes de rendirse.
      const tamanoMB = Math.round((fs.statSync(archivoLocal).size || 0) / 1024 / 1024)
      let errorSubida = null
      try {
        for (let intento = 1; intento <= 3; intento++) {
          try {
            await sock.sendMessage(
              m.chat,
              {
                document: { url: archivoLocal },
                mimetype: "video/mp4",
                fileName: nombreArchivo
              },
              { quoted: m.mensaje || undefined }
            )
            errorSubida = null
            break
          } catch (e) {
            errorSubida = e
            if (!fs.existsSync(archivoLocal)) break
            if (intento < 3) await new Promise((r) => setTimeout(r, 4000 * intento))
          }
        }
      } finally {
        try { fs.rmSync(archivoLocal, { force: true }) } catch {}
      }
      if (errorSubida) {
        const e = new Error(`la subida a WhatsApp fallo (${tamanoMB} MB): ${errorSubida?.message || errorSubida}`)
        e.subidaFallida = true
        throw e
      }
    } else {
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
    }
    m.reaccionar(["✅"]).catch(() => {})
  } catch (error) {
    await m.reply(panel("ERROR EN VIDEO", explicarError(error?.message || error)))
  }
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

      const { zetaCorePlayMeta } = await import("../../youtube.js")
      let meta = null
      let errorMeta = null
      try {
        meta = await zetaCorePlayMeta(consulta, "video")
      } catch (e) {
        errorMeta = e
      }
      if (meta && !meta.videoId && !meta.link) {
        await m.reply(panel("SIN RESULTADOS", "> No encontré ese video, probá con otro nombre"))
        return
      }

      // La ficha (canal, titulo, link, likes, visitas, duracion) va SOLO en la portada.
      const ficha = meta ? captionFicha(meta, "video") : ""
      let portadaEnviada = null
      if (meta && (meta.videoId || meta.miniatura)) {
        portadaEnviada = await enviarPortada(sock, m.chat, m.mensaje, meta, "video", ficha)
      }

      // La descarga arranca aca. Si pasa del tiempo de espera, sigue sola:
      // el manejador corta el comando a los 3 min y eso mataba el .play2.
      await seguirHasta(bajarYEnviar(sock, m, consulta, meta, ficha, portadaEnviada, errorMeta))
    } catch (error) {
      await m.reply(panel("ERROR EN VIDEO", explicarError(error?.message || error)))
    }
  }
}
