import fs from "fs"
import { panel } from "../../lib/handler.js"
import { enviarPortada, captionFicha, searchHistory } from "../../lib/legacy-bridge.js"
import { seguirHasta } from "../../lib/tarea-larga.js"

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
  if (/YouTube bloqueó|no dej[oó] bajar|LOGIN_REQUIRED/i.test(texto)) {
    return "🚫 YouTube no dejó bajar ese video desde el servidor.\n> Probá con otro video"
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

// Manda el video como video normal (se ve y suena en el chat). Si WhatsApp
// rechaza la subida, reintenta una vez y devuelve el error.
async function mandarVideo(sock, m, media) {
  for (let intento = 1; intento <= 2; intento++) {
    try {
      await sock.sendMessage(
        m.chat,
        { video: media, mimetype: "video/mp4" },
        { quoted: m.mensaje || undefined }
      )
      return null
    } catch (e) {
      if (intento === 2) return e
      await new Promise((r) => setTimeout(r, 4000 * intento))
    }
  }
  return null
}

// Ultimo recurso: manda el video como documento para que igual llegue.
async function mandarDocumento(sock, m, media, nombreArchivo, existeArchivo) {
  for (let intento = 1; intento <= 3; intento++) {
    try {
      await sock.sendMessage(
        m.chat,
        { document: media, mimetype: "video/mp4", fileName: nombreArchivo },
        { quoted: m.mensaje || undefined }
      )
      return null
    } catch (e) {
      if (intento === 3 || (existeArchivo && !existeArchivo())) return e
      await new Promise((r) => setTimeout(r, 4000 * intento))
    }
  }
  return null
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
    let errorNexury = null
    let errorXcasper = null
    let errorPropio = null
    let errorLocal = null

    // La API va primero para TODO (si esta viva es la mas rapida).
    // Solo para peliculas muy largas (+45 min, que la API no puede
    // entregar) se va directo a la descarga propia del bot.
    const duracionSeg = Number(meta?.duracion) || 0
    if (duracionSeg < DURACION_SIN_API) {
      try {
        video = await zetaCorePlayDl(meta, "video")
      } catch (e) {
        errorApi = e
      }
    }
    if (!video?.length) {
      // Plan con la API NEXURY (si hay key): entrega el mp4 ya listo.
      try {
        const { nexuryListo, nexuryYoutube } = await import("../../lib/nexury.js")
        if (nexuryListo()) {
          const enlace = meta?.link || (meta?.videoId ? `https://www.youtube.com/watch?v=${meta.videoId}` : consulta)
          const { archivo: ruta, titulo } = await nexuryYoutube(enlace, "video")
          if (fs.statSync(ruta).size > LIMITE_DOCUMENTO) {
            try { fs.rmSync(ruta, { force: true }) } catch {}
            throw new Error("el video pesa mas de 2 GB y WhatsApp no acepta documentos tan grandes")
          }
          if (titulo && meta && !meta.titulo) meta.titulo = titulo
          archivoLocal = ruta
        }
      } catch (e) {
        errorNexury = e
        console.log(`[VIDEO] Nexury fallo: ${String(e?.message || e).slice(0, 140)}`)
      }
    }
    if (!video?.length && !archivoLocal) {
      // API gratuita de YouTube (ytv.xcasper.space): entrega el mp4 ya listo y
      // no depende de la IP del hosting.
      try {
        const { xcasperDescargar, videoIdDe } = await import("../../lib/xcasper.js")
        const { resolveVideo } = await import("../../youtube.js")
        const idVideo = meta?.videoId || videoIdDe(consulta) || (await resolveVideo(consulta))
        if (!idVideo) throw new Error("no encontre el ID del video")
        const { archivo: ruta, titulo } = await xcasperDescargar(idVideo, "video")
        if (titulo && meta && !meta.titulo) meta.titulo = titulo
        archivoLocal = ruta
      } catch (e) {
        errorXcasper = e
        console.log(`[VIDEO] xcasper fallo: ${String(e?.message || e).slice(0, 140)}`)
      }
    }
    if (!video?.length && !archivoLocal) {
      // Plan A sin API: descarga directa del propio bot (sin Chrome ni yt-dlp).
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
        archivoLocal = ruta
      } catch (e) {
        errorPropio = e
        console.log(`[VIDEO] descarga propia fallo: ${String(e?.message || e).slice(0, 140)}`)
      }
    }
    if (!video?.length && !archivoLocal) {
      // Plan B sin API: yt-dlp en el propio servidor.
      try {
        archivoLocal = await bajarLocal(descargarVideoLocal, consulta, meta, sock, m)
      } catch (e) {
        errorLocal = e
        console.log(`[VIDEO] yt-dlp fallo: ${String(e?.message || e).slice(0, 140)}`)
      }
    }
    if (!video?.length && !archivoLocal) {
      if (errorNexury || errorXcasper || errorPropio || errorLocal) {
        // Que el aviso muestre todas las causas que fallaron.
        const partes = []
        const apiCaida = /payment required|\b402\b/i.test(`${errorApi?.message || ""} ${errorMeta?.message || ""}`)
        if (errorApi || apiCaida) partes.push("la API respondio 402 Payment required")
        if (errorNexury) partes.push(`Nexury fallo: ${errorNexury?.message || errorNexury}`)
        if (errorXcasper) partes.push(`xcasper fallo: ${errorXcasper?.message || errorXcasper}`)
        if (errorPropio) partes.push(`descarga propia fallo: ${errorPropio?.message || errorPropio}`)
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
    const tamanoBytes = archivoLocal ? fs.statSync(archivoLocal).size || 0 : video.length || 0
    const tamanoMB = Math.round(tamanoBytes / 1024 / 1024)

    // El video se manda SIEMPRE como video (se ve y suena en el chat), aunque
    // dure una hora o pese mucho. Nada de mandarlo como simple documento.
    // Solo si WhatsApp rechaza la subida del video se manda como documento,
    // como ultimo recurso, para que la descarga no se pierda.
    const media = archivoLocal ? { url: archivoLocal } : video
    let errorSubida = null
    try {
      errorSubida = await mandarVideo(sock, m, media)
      if (errorSubida) {
        console.log(`[VIDEO] video rechazado (${tamanoMB} MB), se manda como documento: ${String(errorSubida?.message || errorSubida).slice(0, 140)}`)
        errorSubida = await mandarDocumento(
          sock,
          m,
          media,
          nombreArchivo,
          archivoLocal ? () => fs.existsSync(archivoLocal) : null
        )
      }
    } finally {
      if (archivoLocal) {
        try { fs.rmSync(archivoLocal, { force: true }) } catch {}
      }
    }
    if (errorSubida) {
      const e = new Error(`la subida a WhatsApp fallo (${tamanoMB} MB): ${errorSubida?.message || errorSubida}`)
      e.subidaFallida = true
      throw e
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
      // Si la API de siempre esta caida, la ficha sale de la API gratuita.
      if (!meta) {
        try {
          const { xcasperMeta } = await import("../../lib/xcasper.js")
          meta = await xcasperMeta(consulta)
        } catch (e) {
          if (!errorMeta) errorMeta = e
        }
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
