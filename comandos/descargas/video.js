import fs from "fs"
import { panel } from "../../lib/handler.js"
import { enviarPortada, captionFicha, searchHistory } from "../../lib/legacy-bridge.js"
import { seguirHasta } from "../../lib/tarea-larga.js"

// Comando unico para bajar videos de YouTube. Aliases: .play2, .playvideo,
// .video, .mp4, .ytmp4. Usa SOLO la API Nexury.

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
  if (/IP_BLOQUEADA/i.test(texto)) {
    return "⚠️ YouTube bloqueó la IP del servidor un momento.\n> Probá de nuevo en 1 o 2 minutos"
  }
  if (/anti-bot|verificaci[oó]n|no se pudo obtener|bloque|403|inicia sesi[oó]n/i.test(texto)) {
    return "⚠️ YouTube bloqueó la descarga en este momento.\n> Probá de nuevo en unos minutos"
  }
  if (/no encontré|no encontre|sin resultados/i.test(texto)) {
    return "🔎 No encontré ese video. Probá con otro nombre"
  }
  if (/no es un video valido|no es un video válido|es demasiado chico|no tiene video|vino en formato webm/i.test(texto)) {
    return "⚠️ La API devolvió un archivo que no es un video.\n> Probá de nuevo o con otro video"
  }
  if (/enotfound|econnrefused|network|fetch failed|timeout|aborted/i.test(texto)) {
    return "🌐 La API no respondió. Probá de nuevo en unos minutos"
  }
  if (/pesa mas de 2 GB|2 GB/i.test(texto)) {
    return "📦 WhatsApp no acepta un archivo tan grande (2 GB).\n> Probá con un video más corto"
  }
  if (/subida a WhatsApp fallo/i.test(texto)) {
    return "✅ El video se descargó bien, pero WhatsApp cortó la subida.\n> Probá de nuevo: si sigue, revisá la conexión del servidor"
  }
  if (/no hay espacio|ENOSPC|no space left/i.test(texto)) {
    return "💾 El servidor se quedó sin espacio libre para bajar y enviar ese video.\n> Probá de nuevo en un minuto"
  }
  return "❌ No se pudo descargar ese video. Probá de nuevo en unos minutos"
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
      await new Promise((r) => setTimeout(r, 6000 * intento))
    }
  }
  return null
}

// Limites de WhatsApp: como mensaje de video se corta cerca de 64 MB; como
// documento aguanta hasta 2 GB. Todo lo que pase de 60 MB va como documento.
const LIMITE_VIDEO_MB = 60
// A partir de 8 minutos el 1080p pesa cientos de MB: se baja en 480p, que para
// 20 minutos pesa unos 95 MB (entra comodo como documento).
const DURACION_LARGA_SEG = 8 * 60

// Baja el video por Nexury (ficha + enlace del CDN). Si el enlace del CDN
// vencio o corto, se pide de nuevo una vez (enlace fresco) antes de fallar.
async function bajarConNexury(consulta) {
  const { nexuryYoutubeInfo, nexuryYoutubeBajar, nexuryPesoEnlace } = await import("../../lib/nexury.js")
  const { verificarVideo } = await import("../../lib/media-valida.js")
  let ultimoError = null
  for (let intento = 1; intento <= 2; intento++) {
    try {
      // 1) Nexury: la misma respuesta trae la ficha y el enlace del CDN.
      const { data, meta } = await nexuryYoutubeInfo(consulta, "video")
      if (!meta.titulo && !meta.videoId && !meta.link) throw new Error("no encontré ese video")

      // 2) Video largo: se pide la misma version en 480p antes de bajar nada.
      //    El 1080p de 20 minutos pesa ~735 MB (WhatsApp corta la subida).
      const peso1080 = await nexuryPesoEnlace(data).catch(() => 0)
      let dataDescarga = data
      if (meta.duracion > DURACION_LARGA_SEG || peso1080 > 80 * 1024 * 1024) {
        try {
          const baja = await nexuryYoutubeInfo(meta.link || meta.videoId || consulta, "video", { calidad: "480p" })
          dataDescarga = baja.data
          console.log(`[VIDEO] video largo (${meta.duracion}s, ${Math.round(peso1080 / 1024 / 1024)} MB en 1080p): se baja en 480p`)
        } catch (e) {
          console.log(`[VIDEO] no se pudo pedir 480p: ${String(e?.message || e).slice(0, 140)}; sigo con el enlace original`)
        }
      }

      // Baja el mp4 del CDN de Nexury y lo revisa antes de mandarlo.
      const { archivo } = await nexuryYoutubeBajar(dataDescarga, "video")
      return { archivo: await verificarVideo(archivo), meta }
    } catch (e) {
      ultimoError = e
      console.log(`[VIDEO] Nexury intento ${intento}/2 fallo: ${String(e?.message || e).slice(0, 140)}`)
      // Si YouTube bloqueo a Nexury, no tiene sentido reintentar ya.
      if (/anti-bot|verificaci[oó]n|IP_BLOQUEADA|plan Free|PLAN_REQUERIDO|falta la key/i.test(String(e?.message || e))) break
      if (intento < 2) await new Promise((r) => setTimeout(r, 2500))
    }
  }
  throw ultimoError || new Error("Nexury no pudo con el video")
}

async function bajarConZetaCore(consulta) {
  const { zetaCoreInfo, zetaCoreBajar } = await import("../../lib/zeta-core.js")
  const { verificarVideo } = await import("../../lib/media-valida.js")
  const data = await zetaCoreInfo(consulta, "video")
  const { archivo } = await zetaCoreBajar(data, "video")
  const meta = {
    videoId: data?.videoId || "",
    titulo: data?.titulo || consulta,
    link: data?.videoId ? `https://www.youtube.com/watch?v=${data.videoId}` : "",
    miniatura: data?.videoId ? `https://i.ytimg.com/vi/${data.videoId}/hqdefault.jpg` : "",
    canal: data?.canal || "",
    duracion: data?.duracion_segundos ? data.duracion_segundos : 0,
    visitas: data?.visitas ? String(data.visitas) : ""
  }
  return { archivo: await verificarVideo(archivo), meta }
}

// Descarga y envia el video. Corre sola: si tarda mas que el corte del
// manejador, sigue igual y avisa al chat cuando termina (bien o mal).
async function bajarYEnviar(sock, m, consulta) {
  let archivoLocal = null
  try {
    const { verificarVideo } = await import("../../lib/media-valida.js")

    // Descarga: Nexury primero; si falla, respaldo zeta-core.
    let bajado = null
    let metaNexury = null
    let r = null
    try {
      r = await bajarConNexury(consulta)
    } catch (eNex) {
      console.log(`[VIDEO] Nexury fallo (${String(eNex?.message || eNex).slice(0, 80)}); probando zeta-core...`)
      r = await bajarConZetaCore(consulta)
    }
    bajado = { archivo: r.archivo, videoId: r.meta?.videoId || "", titulo: r.meta?.titulo || "" }
    metaNexury = r.meta || null
    archivoLocal = await verificarVideo(bajado.archivo)

    // 2) Ficha del video (Nexury busqueda rapida; si falla, datos basicos).
    let meta = metaNexury || {
      videoId: bajado.videoId || "",
      titulo: bajado.titulo || consulta,
      link: bajado.videoId ? `https://www.youtube.com/watch?v=${bajado.videoId}` : "",
      miniatura: bajado.videoId ? `https://i.ytimg.com/vi/${bajado.videoId}/hqdefault.jpg` : ""
    }
    try {
      const { nexuryDetalleYoutube } = await import("../../lib/nexury.js")
      meta = await nexuryDetalleYoutube(meta)
    } catch {}

    // La ficha (canal, titulo, link, visitas, duracion) va SOLO en la portada.
    const ficha = captionFicha(meta, "video")
    let portadaEnviada = null
    if (meta.videoId || meta.miniatura) {
      portadaEnviada = await enviarPortada(sock, m.chat, m.mensaje, meta, "video", ficha)
    }

    // Si no se pudo mandar la portada, la info se manda como texto y el video va sin caption.
    if (!portadaEnviada && ficha) await m.reply(ficha)

    const nombreArchivo = nombreDeArchivo(meta, "erzabot_video.mp4")
    const tamanoMB = Math.round((fs.statSync(archivoLocal).size || 0) / 1024 / 1024)

    // Los videos largos (o de mas de 60 MB) van directo como documento: como
    // video normal WhatsApp corta la subida. Los cortos van como video y, si
    // WhatsApp igual lo rechaza, se reintenta como documento.
    const comoDocumento = meta.duracion > DURACION_LARGA_SEG || tamanoMB > LIMITE_VIDEO_MB
    const media = { url: archivoLocal }
    let errorSubida = null
    try {
      if (comoDocumento) {
        console.log(`[VIDEO] video largo (${meta.duracion}s, ${tamanoMB} MB): se manda como documento`)
        errorSubida = await mandarDocumento(sock, m, media, nombreArchivo, () => fs.existsSync(archivoLocal))
      } else {
        errorSubida = await mandarVideo(sock, m, media)
        if (errorSubida) {
          console.log(`[VIDEO] video rechazado (${tamanoMB} MB), se manda como documento: ${String(errorSubida?.message || errorSubida).slice(0, 140)}`)
          errorSubida = await mandarDocumento(sock, m, media, nombreArchivo, () => fs.existsSync(archivoLocal))
        }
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
    console.log(`[VIDEO] fallo: ${String(error?.message || error).slice(0, 160)}`)
    await m.reply(panel("ERROR EN VIDEO", explicarError(error?.message || error)))
  }
}


export default {
  command: ["play2", "playvideo", "video", "mp4", "ytmp4"],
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

      // La descarga arranca aca. Si pasa del tiempo de espera, sigue sola:
      // el manejador corta el comando a los 3 min y eso mataba el .play2.
      await seguirHasta(bajarYEnviar(sock, m, consulta))
    } catch (error) {
      await m.reply(panel("ERROR EN VIDEO", explicarError(error?.message || error)))
    }
  }
}
