import fs from "fs"
import { spawn } from "child_process"
import ffmpegPath from "ffmpeg-static"
import { panel } from "../../lib/handler.js"
import { enviarPortada, captionFicha, searchHistory } from "../../lib/legacy-bridge.js"
import { seguirHasta } from "../../lib/tarea-larga.js"

// Comando unico para bajar videos de YouTube. Aliases: .play2, .playvideo,
// .video, .mp4, .ytmp4. Cadena: zeta-core (API propia, calidad por duracion)
// -> xcasper -> yt-dlp local.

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
    return "📦 WhatsApp no acepta un archivo tan grande (2 GB). Probá con un video más corto"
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

// Deja el video con el moov atom al principio (faststart) para que WhatsApp
// muestre la duracion real y permita adelantar la barra.
function ffmpegBinario() {
  return ffmpegPath && fs.existsSync(ffmpegPath) ? ffmpegPath : "ffmpeg"
}

function correrFfmpeg(entrada, salida, extra) {
  return new Promise((resolve) => {
    let terminado = false
    try {
      const proc = spawn(ffmpegBinario(), ["-y", "-i", entrada, ...extra, salida], { stdio: "ignore" })
      proc.on("error", () => {
        if (terminado) return
        terminado = true
        resolve(false)
      })
      proc.on("close", (code) => {
        if (terminado) return
        terminado = true
        const ok = code === 0 && fs.existsSync(salida) && fs.statSync(salida).size > 0
        if (!ok) { try { fs.rmSync(salida, { force: true }) } catch {} }
        resolve(ok)
      })
    } catch {
      resolve(false)
    }
  })
}

// Deja el video con el moov atom al principio (faststart) para que WhatsApp
// muestre la duracion real y permita adelantar la barra. Primero sin
// recomprimir (copia el video tal cual, no pierde calidad); si falla,
// recomprime en buena calidad.
// Revisa en los primeros MB si el indice (moov) ya esta antes del video
// (mdat). Si ya esta, no hace falta tocar el archivo: se ahorra tiempo.
function yaTieneFaststart(archivo) {
  let fd = null
  try {
    fd = fs.openSync(archivo, "r")
    const tam = Math.min(fs.statSync(archivo).size, 4 * 1024 * 1024)
    const buf = Buffer.alloc(tam)
    fs.readSync(fd, buf, 0, tam, 0)
    const iMoov = buf.indexOf("moov")
    const iMdat = buf.indexOf("mdat")
    if (iMoov < 0) return false
    return iMdat < 0 || iMoov < iMdat
  } catch {
    return false
  } finally {
    if (fd !== null) { try { fs.closeSync(fd) } catch {} }
  }
}

async function procesarFaststart(entrada) {
  if (yaTieneFaststart(entrada)) return entrada
  const salida = `${entrada}.fast.mp4`
  const copia = await correrFfmpeg(entrada, salida, ["-c", "copy", "-movflags", "+faststart"])
  if (!copia) {
    await correrFfmpeg(entrada, salida, [
      "-c:v", "libx264", "-preset", "ultrafast", "-crf", "22", "-pix_fmt", "yuv420p", "-threads", "0",
      "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart"
    ])
  }
  if (fs.existsSync(salida) && fs.statSync(salida).size > 0) {
    try { fs.rmSync(entrada, { force: true }) } catch {}
    return salida
  }
  return null
}

// Limites de WhatsApp: como mensaje de video se corta cerca de 64 MB; como
// documento aguanta hasta 2 GB. Todo lo que pase de 60 MB va como documento.
const LIMITE_VIDEO_MB = 60
// Duracion: hasta 45 minutos (ej. 40 min) va como video normal; de ahi en
// adelante (ej. 50 min) va como documento.
const LIMITE_VIDEO_SEG = 45 * 60

// Calidad del video segun los minutos: corto en 1080p, medio en 720p y muy
// largo en 480p. Asi se ve bien y pesa lo justo para llegar rapido.
function calidadPorDuracion(duracionSeg) {
  const d = Number(duracionSeg) || 0
  if (!d) return "720p"
  if (d <= 10 * 60) return "1080p"
  if (d <= 45 * 60) return "720p"
  return "480p"
}

// Un titulo real no es una URL. Si la API no manda titulo, se completa con
// los datos publicos del video en vez de mostrar el link como titulo.
function tituloValido(titulo) {
  const texto = String(titulo || "").trim()
  return Boolean(texto) && !/^https?:\/\//i.test(texto)
}

// Completa la ficha con datos publicos del video (canal, likes, vistas,
// duracion, fecha) cuando la API los manda vacios o en 0.
async function enriquecerMeta(meta) {
  const base = { ...(meta || {}) }
  const id = base.videoId || ""
  if (!tituloValido(base.titulo)) base.titulo = ""
  if (id) {
    base.link = base.link || `https://www.youtube.com/watch?v=${id}`
    base.miniatura = base.miniatura || `https://i.ytimg.com/vi/${id}/maxresdefault.jpg`
    const falta =
      !base.titulo || !base.canal || !Number(base.likes) || !Number(base.visitas) ||
      !Number(base.duracion) || !base.publicacion
    if (falta) {
      try {
        const { metaVistaYoutube } = await import("../../youtube.js")
        const extra = await metaVistaYoutube(id)
        if (extra) {
          if (!base.titulo && tituloValido(extra.titulo)) base.titulo = extra.titulo
          if (!base.canal && extra.canal) base.canal = extra.canal
          if (!Number(base.likes) && extra.likes) base.likes = extra.likes
          if (!Number(base.visitas) && extra.visitas) base.visitas = extra.visitas
          if (!Number(base.duracion) && extra.duracion) base.duracion = extra.duracion
          if (!base.publicacion && extra.publicacion) base.publicacion = extra.publicacion
        }
      } catch {}
    }
    // Si la pagina de YouTube no respondio, al menos titulo y canal con oEmbed.
    if (!base.titulo || !base.canal) {
      try {
        const r = await fetch(`https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${id}&format=json`, {
          signal: AbortSignal.timeout(4000)
        })
        if (r.ok) {
          const o = await r.json()
          if (!base.titulo && tituloValido(o?.title)) base.titulo = String(o.title).trim()
          if (!base.canal && o?.author_name) base.canal = String(o.author_name).trim()
        }
      } catch {}
    }
  }
  return base
}

// Junta dos fichas: los datos con valor de la primera ganan; la segunda
// completa los campos vacios.
function juntarMeta(principal, respaldo) {
  const salida = { ...(principal || {}) }
  for (const [clave, valor] of Object.entries(respaldo || {})) {
    if (valor === undefined || valor === null || valor === "") continue
    if (salida[clave] !== undefined && salida[clave] !== null && salida[clave] !== "" && salida[clave] !== 0) continue
    salida[clave] = valor
  }
  if (!tituloValido(salida.titulo)) salida.titulo = ""
  return salida
}

async function bajarConZetaCore(consulta, metaLista) {
  const { zetaCoreInfo, zetaCoreBajar } = await import("../../lib/zeta-core.js")
  const { xcasperMeta, xcasperDescargar } = await import("../../lib/xcasper.js")
  const { verificarVideo } = await import("../../lib/media-valida.js")
  let ultimo = null
  let videoId = null
  let infoZeta = null

  // Resolver ID y ficha con xcasper (rapido). Si ya la tenemos, no se repite.
  let metaXc = metaLista || null
  try {
    if (!metaXc) metaXc = await xcasperMeta(consulta)
    if (metaXc?.videoId) videoId = metaXc.videoId
  } catch (e) {
    ultimo = e
  }
  if (!videoId) {
    const m = String(consulta).match(/(?:v=|youtu\.be\/|shorts\/|embed\/|live\/)([A-Za-z0-9_-]{11})/)
    if (m) videoId = m[1]
  }

  // Plan A: ZETA-CORE (API propia). Se le pide el video en la calidad que
  // corresponde a los minutos (1080p/720p/480p) y se baja el archivo ya
  // listo que entrega la API, sin recodificarlo en el bot.
  for (let i = 1; i <= 1; i++) {
    try {
      const duracion = Number(metaXc?.duracion || 0)
      const calidad = calidadPorDuracion(duracion)
      console.log(`[VIDEO] zeta-core ${calidad} (${duracion}s)`)
      const data = await zetaCoreInfo(videoId || consulta, "video", calidad)
      infoZeta = data
      const calidadFinal = calidadPorDuracion(Number(data?.duracion_segundos || duracion || 0))
      const { archivo } = await zetaCoreBajar(data, "video", calidadFinal)
      videoId = data?.videoId || videoId
      const meta = await enriquecerMeta({
        videoId: data?.videoId || videoId || "",
        titulo: data?.titulo || metaXc?.titulo || consulta,
        link: (data?.videoId || videoId) ? `https://www.youtube.com/watch?v=${data.videoId || videoId}` : "",
        miniatura: (data?.videoId || videoId) ? `https://i.ytimg.com/vi/${data.videoId || videoId}/hqdefault.jpg` : "",
        canal: data?.canal || metaXc?.canal || "",
        likes: data?.likes || 0,
        duracion: Number(data?.duracion_segundos || duracion || 0),
        visitas: data?.visitas || metaXc?.visitas || 0,
        publicacion: data?.publicacion || "",
        descripcion: data?.descripcion || ""
      })
      return { archivo: await verificarVideo(archivo), meta }
    } catch (e) {
      ultimo = e
      console.log(`[VIDEO] zeta-core intento ${i}/1 fallo: ${String(e?.message || e).slice(0, 120)}`)
    }
  }

  // Plan B: xcasper (gratuito y rapido, hasta 720p).
  if (videoId) {
    try {
      const r = await xcasperDescargar(videoId, "video", { duracion: metaXc?.duracion || 0 })
      const meta = await enriquecerMeta(juntarMeta(infoZeta ? {
        videoId,
        titulo: infoZeta.titulo,
        link: `https://www.youtube.com/watch?v=${videoId}`,
        miniatura: infoZeta.miniatura || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        canal: infoZeta.canal,
        likes: infoZeta.likes || 0,
        duracion: infoZeta.duracion_segundos || 0,
        visitas: infoZeta.visitas || 0,
        publicacion: infoZeta.publicacion || ""
      } : null, {
        videoId,
        titulo: r.titulo || metaXc?.titulo || "",
        link: `https://www.youtube.com/watch?v=${videoId}`,
        miniatura: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        canal: metaXc?.canal || "",
        likes: metaXc?.likes || 0,
        duracion: metaXc?.duracion || 0,
        visitas: metaXc?.visitas || 0,
        publicacion: metaXc?.publicacion || ""
      }))
      return { archivo: await verificarVideo(r.archivo), meta }
    } catch (e) {
      ultimo = e
      console.log(`[VIDEO] xcasper fallo: ${String(e?.message || e).slice(0, 120)}`)
    }
  }

  // Plan C: yt-dlp local (si el binario esta disponible en el servidor).
  try {
    const { descargarYoutubeLocal } = await import("../../youtube.js")
    const r = await descargarYoutubeLocal(consulta, "video")
    const meta = await enriquecerMeta(juntarMeta(infoZeta ? {
      videoId: videoId || "",
      titulo: infoZeta.titulo,
      link: videoId ? `https://www.youtube.com/watch?v=${videoId}` : "",
      miniatura: infoZeta.miniatura || "",
      canal: infoZeta.canal,
      likes: infoZeta.likes || 0,
      duracion: infoZeta.duracion_segundos || 0,
      visitas: infoZeta.visitas || 0,
      publicacion: infoZeta.publicacion || ""
    } : null, {
      videoId: videoId || "",
      titulo: r.titulo || "",
      link: videoId ? `https://www.youtube.com/watch?v=${videoId}` : "",
      miniatura: videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : "",
      canal: "",
      duracion: 0,
      visitas: ""
    }))
    return { archivo: await verificarVideo(r.archivo), meta }
  } catch (e) {
    ultimo = e
    console.log(`[VIDEO] yt-dlp local fallo: ${String(e?.message || e).slice(0, 120)}`)
  }

  throw ultimo || new Error("no se pudo descargar el video")
}

// Descarga y envia el video. Corre sola: si tarda mas que el corte del
// manejador, sigue igual y avisa al chat cuando termina (bien o mal).
async function bajarYEnviar(sock, m, consulta) {
  let archivoLocal = null
  let portadaEnviada = null
  let metaPrev = null
  try {
    // Ficha rapida con xcasper y portada al instante (mientras baja el video).
    try {
      const { xcasperMeta } = await import("../../lib/xcasper.js")
      const mx = await xcasperMeta(consulta)
      // Con link directo xcasper devuelve el titulo vacio: se completa con los
      // datos reales del video (canal, likes, vistas, duracion) antes de
      // mandar la portada, asi sale bien y al instante mientras descarga.
      if (mx?.videoId) {
        metaPrev = await enriquecerMeta({
          videoId: mx.videoId,
          titulo: mx.titulo || "",
          link: mx.link || `https://www.youtube.com/watch?v=${mx.videoId}`,
          miniatura: mx.miniatura || `https://i.ytimg.com/vi/${mx.videoId}/hqdefault.jpg`,
          canal: mx.canal || "",
          likes: mx.likes || 0,
          duracion: mx.duracion || 0,
          visitas: mx.visitas || 0
        })
        if (tituloValido(metaPrev.titulo)) {
          const fichaPrev = captionFicha(metaPrev, "video")
          portadaEnviada = await enviarPortada(sock, m.chat, m.mensaje, metaPrev, "video", fichaPrev)
          if (!portadaEnviada && fichaPrev) {
            await m.reply(fichaPrev)
            portadaEnviada = true
          }
        }
      }
    } catch {}

    const { verificarVideo } = await import("../../lib/media-valida.js")

    const r = await bajarConZetaCore(consulta, metaPrev)
    const bajado = { archivo: r.archivo, videoId: r.meta?.videoId || "", titulo: r.meta?.titulo || "" }
    archivoLocal = await verificarVideo(bajado.archivo)
    // Antes de enviar: moov al principio para que el video sea seekable.
    archivoLocal = (await procesarFaststart(archivoLocal)) || archivoLocal

    let meta = await enriquecerMeta(juntarMeta(r.meta, metaPrev))

    if (!portadaEnviada) {
      const ficha = captionFicha(meta, "video")
      if (meta.videoId || meta.miniatura) {
        portadaEnviada = await enviarPortada(sock, m.chat, m.mensaje, meta, "video", ficha)
      }
      if (!portadaEnviada && ficha) await m.reply(ficha)
    }

    const nombreArchivo = nombreDeArchivo(meta, "erzabot_video.mp4")
    const tamanoMB = Math.round((fs.statSync(archivoLocal).size || 0) / 1024 / 1024)

    const duracion = Number(meta?.duracion || 0)
    const comoDocumento = (duracion >= LIMITE_VIDEO_SEG) || tamanoMB > LIMITE_VIDEO_MB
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

      await seguirHasta(bajarYEnviar(sock, m, consulta))
    } catch (error) {
      await m.reply(panel("ERROR EN VIDEO", explicarError(error?.message || error)))
    }
  }
}
