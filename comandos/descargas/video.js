import fs from "fs"
import { panel } from "../../lib/handler.js"
import { enviarPortada, captionFicha, searchHistory } from "../../lib/legacy-bridge.js"
import { seguirHasta } from "../../lib/tarea-larga.js"

// El comando solo usa APIs (Nexury y zeta-core). No hace scraping, ni descarga
// directa, ni yt-dlp: lo que pide la API es lo que se manda.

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
  if (/falta la key de Nexury/i.test(texto)) {
    return "🔑 Falta la key de la API en el servidor.\n> El dueño tiene que revisar NEXURY_API_KEY en config.js"
  }
  if (/Nexury.*plan Free|PLAN_REQUERIDO/i.test(texto)) {
    return "💳 La key de Nexury no tiene las descargas habilitadas.\n> El dueño tiene que activar el plan que incluye descargas"
  }
  if (/no encontré|no encontre|sin resultados/i.test(texto)) {
    return "🔎 No encontré ese video. Probá con otro nombre"
  }
  if (/no es un video valido|no es un video válido|es demasiado chico|no tiene video|vino en formato webm/i.test(texto)) {
    return "⚠️ La API devolvió un archivo que no es un video.\n> Probá de nuevo o con otro video"
  }
  if (/enotfound|econnrefused|network|fetch failed|timeout|aborted/i.test(texto)) {
    return "🌐 La API no respondió. El servidor no tiene salida o tardó demasiado.\n> Probá de nuevo en unos minutos"
  }
  if (/pesa mas de 2 GB|2 GB/i.test(texto)) {
    return "📦 WhatsApp no acepta un archivo tan grande (2 GB).\n> Probá con un video más corto"
  }
  if (/subida a WhatsApp fallo/i.test(texto)) {
    return "✅ El video se descargó bien, pero WhatsApp cortó la subida.\n> Probá de nuevo: si sigue, revisá la conexión del servidor"
  }
  return "❌ La API no pudo descargar ese video. Probá con otro"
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

// Descarga y envia el video. Corre sola: si tarda mas que el corte del
// manejador, sigue igual y avisa al chat cuando termina (bien o mal).
async function bajarYEnviar(sock, m, consulta, meta, ficha, portadaEnviada, errorMeta) {
  let archivoLocal = null
  try {
    const { zetaCorePlayDl } = await import("../../youtube.js")
    const { nexuryYoutube } = await import("../../lib/nexury.js")
    const { verificarVideo, verificarVideoBuffer } = await import("../../lib/media-valida.js")

    const enlace = meta?.link || (meta?.videoId ? `https://www.youtube.com/watch?v=${meta.videoId}` : consulta)
    let errorNexury = null
    let errorApi = null

    // 1) API Nexury (si hay key): entrega el mp4 ya listo.
    try {
      const { archivo, titulo } = await nexuryYoutube(enlace, "video")
      if (titulo && meta && !meta.titulo) meta.titulo = titulo
      archivoLocal = await verificarVideo(archivo)
    } catch (e) {
      errorNexury = e
      archivoLocal = null
      console.log(`[VIDEO] Nexury fallo: ${String(e?.message || e).slice(0, 140)}`)
    }

    // 2) API zeta-core (la de siempre), solo si la primera fallo. El video va a
    // disco y se revisa antes de mandarlo: si la API devolvio un error o un
    // archivo cortado, no se manda.
    if (!archivoLocal && meta) {
      try {
        archivoLocal = await verificarVideoBuffer(await zetaCorePlayDl(meta, "video"))
      } catch (e) {
        errorApi = e
        archivoLocal = null
        console.log(`[VIDEO] la API de descarga fallo: ${String(e?.message || e).slice(0, 140)}`)
      }
    }

    if (!archivoLocal) {
      const partes = []
      if (errorNexury) partes.push(`Nexury fallo: ${errorNexury?.message || errorNexury}`)
      if (errorApi) partes.push(`API fallo: ${errorApi?.message || errorApi}`)
      throw new Error(partes.join(" y ") || errorMeta || "la API no devolvio el video")
    }

    // Si no se pudo mandar la portada, la info se manda como texto y el video va sin caption.
    if (!portadaEnviada && ficha) await m.reply(ficha)

    const nombreArchivo = nombreDeArchivo(meta, "erzabot_video.mp4")
    const tamanoMB = Math.round((fs.statSync(archivoLocal).size || 0) / 1024 / 1024)

    // El video se manda SIEMPRE como video (se ve y suena en el chat), aunque
    // dure una hora o pese mucho. Nada de mandarlo como simple documento.
    // Solo si WhatsApp rechaza la subida del video se manda como documento,
    // como ultimo recurso, para que la descarga no se pierda.
    const media = { url: archivoLocal }
    let errorSubida = null
    try {
      errorSubida = await mandarVideo(sock, m, media)
      if (errorSubida) {
        console.log(`[VIDEO] video rechazado (${tamanoMB} MB), se manda como documento: ${String(errorSubida?.message || errorSubida).slice(0, 140)}`)
        errorSubida = await mandarDocumento(sock, m, media, nombreArchivo, () => fs.existsSync(archivoLocal))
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
  command: ["play2"],
  category: "descargas",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Descarga el video de YouTube con portada",
  async execute(sock, m, args, ctx) {
    const texto = String(args.join(" ") || "").trim()
    if (!texto) {
      await m.reply(panel("USO DEL COMANDO", `> Escribí un nombre o un link:\n> *${ctx.prefix}play2 nombre del video*`))
      return
    }

    m.reaccionar(["⏳", "🎬", "🔎"]).catch(() => {})

    try {
      let consulta = texto
      if (/^\d+$/.test(texto) && searchHistory.has(m.chat)) {
        const elegido = searchHistory.get(m.chat)[Number(texto) - 1]
        if (elegido) consulta = `https://www.youtube.com/watch?v=${elegido.id}`
      }

      // La ficha sale de la API de siempre. Si esa API esta caida, no se rompe
      // nada: el video igual se pide por su nombre y Nexury devuelve el titulo.
      const { zetaCorePlayMeta } = await import("../../youtube.js")
      let meta = null
      let errorMeta = null
      try {
        meta = await zetaCorePlayMeta(consulta, "video")
      } catch (e) {
        errorMeta = e
        console.log(`[VIDEO] la API de la ficha fallo: ${String(e?.message || e).slice(0, 140)}`)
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
