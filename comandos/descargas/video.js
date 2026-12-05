import fs from "fs"
import { panel } from "../../lib/handler.js"
import { enviarPortada, captionFicha, searchHistory } from "../../lib/legacy-bridge.js"

const LIMITE_VIDEO = 50 * 1024 * 1024

// A partir de esta duracion (en segundos) el video se baja con yt-dlp en el
// propio servidor: la API de Vercel no puede entregar peliculas (lambda de 60s).
const DURACION_LARGA = 600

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
  if (/not made this video available in your country|available in your country/i.test(texto)) {
    return "🌍 Ese video est\u00e1 bloqueado por regi\u00f3n: el que lo subi\u00f3 solo lo habilit\u00f3 para Latinoam\u00e9rica y el servidor no est\u00e1 ah\u00ed.\n> Prob\u00e1 con otra pel\u00edcula"
  }
  if (/sign in to confirm|confirm you.?re not a bot/i.test(texto)) {
    return "🤖 YouTube le est\u00e1 pidiendo verificaci\u00f3n al servidor.\n> Sub\u00ed un archivo cookies.txt a la ra\u00edz del bot (panel de archivos) y prob\u00e1 de nuevo"
  }
  if (/subida a WhatsApp fallo/i.test(texto)) {
    return "✅ La película se descargó bien en el servidor, pero WhatsApp cortó la subida.\n> Probá de nuevo: si sigue fallando, es la conexión del servidor con WhatsApp"
  }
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

// Baja el video con yt-dlp en el propio servidor y avisa el progreso al chat.
async function bajarLocal(descargarVideoLocal, consulta, meta, sock, m) {
  const umbrales = [25, 50, 75]
  let aviso = 0
  const { archivo, titulo } = await descargarVideoLocal(consulta, {
    videoId: meta?.videoId,
    onProgreso: (pct) => {
      const proximo = umbrales[aviso]
      if (proximo !== undefined && pct >= proximo) {
        aviso++
        sock.sendMessage(m.chat, { text: `⏳ Bajando... ${Math.floor(pct)}% (es pesado, siga esperando)` }, { quoted: m.mensaje || undefined }).catch(() => {})
      }
    }
  })
  if (titulo && meta && !meta.titulo) meta.titulo = titulo
  return archivo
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

      const { zetaCorePlayMeta, zetaCorePlayDl, descargarVideoLocal } = await import("../../youtube.js")
      let meta = null
      let errorApi = null
      try {
        meta = await zetaCorePlayMeta(consulta, "video")
      } catch (e) {
        errorApi = e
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

      // Videos largos (peliculas): la API de Vercel no puede entregarlos
      // (lambda de 60s + hosts con publicidad). Se bajan directo en el
      // servidor con yt-dlp, en 1080p maximo con audio h264/m4a.
      const duracionSeg = Number(meta?.duracion) || 0
      const esLargo = duracionSeg >= DURACION_LARGA
      let video = null
      let archivoLocal = null
      let errorLocal = null

      if (esLargo) {
        await m.reply(
          panel(
            "DESCARGA EN MODO PELÍCULA",
            `> *${String(meta?.titulo || consulta).slice(0, 60)}* (${Math.round(duracionSeg / 60)} min)\n> La API no alcanza para videos tan largos: lo bajo directo en 1080p.\n> Puede tardar varios minutos, quédate tranquilo`
          )
        )
        archivoLocal = await bajarLocal(descargarVideoLocal, consulta, meta, sock, m)
      } else {
        try {
          video = await zetaCorePlayDl(meta, "video")
        } catch (e) {
          errorApi = e
        }
        if (!video || !video.length) {
          // La API fallo (o devolvio basura): ultimo intento con yt-dlp local.
          try {
            archivoLocal = await bajarLocal(descargarVideoLocal, consulta, meta, sock, m)
          } catch (e) {
            errorLocal = e
          }
        }
      }
      if (!video?.length && !archivoLocal) {
        // El error de yt-dlp suele decir el motivo real (region, verificacion):
        // se prefiere por encima del error genérico de la API.
        throw errorLocal || errorApi || new Error("no se pudo descargar el video")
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
}
