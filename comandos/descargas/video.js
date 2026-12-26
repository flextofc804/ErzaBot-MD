import fs from "fs"
import { spawn } from "child_process"
import ffmpegPath from "ffmpeg-static"
import { panel } from "../../lib/handler.js"
import { verificarVideo } from "../../lib/media-valida.js"
import { enviarPortada, captionFicha, searchHistory } from "../../lib/legacy-bridge.js"
import { seguirHasta } from "../../lib/tarea-larga.js"

// Comando unico para bajar videos de YouTube. Aliases: .play2, .playvideo,
// .video, .mp4, .ytmp4. Usa solo la API ZETA-CORE: sin respaldos, sin
// scraping y sin otras APIs.

// Nombre del documento con el titulo real del video (en vez de "erzabot_video.mp4").
// Se sacan los caracteres que Windows/WhatsApp no aceptan en nombres de archivo.
function nombreDeArchivo(meta, porDefecto) {
  const crudo = String(meta?.titulo || meta?.title || "").replace(/\s+/g, " ").trim()
  if (!crudo || /^https?:\/\//i.test(crudo)) return porDefecto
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
  if (/VIDEO_INCOMPLETO|no se pudo obtener un video/i.test(texto)) {
    return "⚠️ ZETA-CORE no pudo entregar el video completo.\n> Probá de nuevo en 1 o 2 minutos"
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
    return "📦 WhatsApp no acepta un archivo tan grande (2 GB). Probá con un video más corto"
  }
  if (/subida a WhatsApp fallo/i.test(texto)) {
    return "✅ El video se descargó bien, pero WhatsApp cortó la subida.\n> Probá de nuevo: si sigue, revisá la conexión del servidor"
  }
  if (/no hay espacio|ENOSPC|no space left/i.test(texto)) {
    return "💾 El servidor se quedó sin espacio libre para bajar y enviar ese video.\n> Probá de nuevo en un minuto"
  }
  const detalle = String(mensaje || "").trim().slice(0, 100)
  return detalle ? `❌ No se pudo descargar ese video.\n> ${detalle}` : "❌ No se pudo descargar ese video. Probá de nuevo en unos minutos"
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

function metaDeZeta(data, videoIdRespaldo) {
  const id = String(data?.videoId || videoIdRespaldo || "").trim()
  const tituloCrudo = String(data?.titulo || data?.title || "").trim()
  const titulo = tituloCrudo && !/^https?:\/\//i.test(tituloCrudo) ? tituloCrudo : ""
  return {
    videoId: id,
    titulo,
    link: id ? `https://www.youtube.com/watch?v=${id}` : "",
    miniatura: data?.miniatura || data?.thumbnail || (id ? `https://i.ytimg.com/vi/${id}/maxresdefault.jpg` : ""),
    canal: data?.canal || data?.autor || data?.channel || "",
    likes: Number(data?.likes) || "",
    duracion: Number(data?.duracion_segundos) || 0,
    visitas: Number(data?.visitas || data?.views) || "",
    publicacion: String(data?.publicacion || data?.publishDate || data?.fecha || "").trim(),
    descripcion: data?.descripcion || ""
  }
}

// Info y descarga solo con ZETA-CORE. No hay respaldos ni scraping.
async function bajarConZetaCore(consulta, alTenerInfo) {
  const { zetaCoreInfo, zetaCoreBajar } = await import("../../lib/zeta-core.js")
  const { verificarVideo } = await import("../../lib/media-valida.js")

  const m = String(consulta).match(/(?:v=|youtu\.be\/|shorts\/|embed\/|live\/)([A-Za-z0-9_-]{11})/)
  const videoIdLink = m ? m[1] : /^[A-Za-z0-9_-]{11}$/.test(String(consulta).trim()) ? String(consulta).trim() : ""

  // 1) Info de ZETA-CORE (titulo, canal, duracion, etc.).
  let data = null
  let errorInfo = null
  try {
    data = await zetaCoreInfo(videoIdLink || consulta, "video", "720p")
  } catch (e) {
    errorInfo = e
    console.log(`[VIDEO] zeta-core info fallo: ${String(e?.message || e).slice(0, 140)}`)
  }
  let meta = data ? metaDeZeta(data, videoIdLink) : videoIdLink ? metaDeZeta({ titulo: consulta }, videoIdLink) : null
  // Si zeta-core no encontro nada, se intenta la busqueda de xcasper.
  if (!meta?.videoId) {
    try {
      const { xcasperMeta } = await import("../../lib/xcasper.js")
      const mx = await xcasperMeta(consulta)
      if (mx?.videoId) {
        meta = {
          videoId: mx.videoId,
          titulo: mx.titulo || consulta,
          link: mx.link || `https://www.youtube.com/watch?v=${mx.videoId}`,
          miniatura: mx.miniatura || `https://i.ytimg.com/vi/${mx.videoId}/hqdefault.jpg`,
          canal: mx.canal || "",
          duracion: mx.duracion || 0,
          visitas: mx.visitas ? String(mx.visitas) : ""
        }
      }
    } catch {}
  }
  if (!meta?.videoId) throw errorInfo || new Error("no encontré ese video")
  if (alTenerInfo) await alTenerInfo(meta)

  // 2) Descarga: primero xcasper (mas rapido: ya entrega H.264/AAC listo
  //    para WhatsApp), si falla se usa zeta-core con la calidad que toca.
  const calidad = calidadPorDuracion(meta.duracion)
  const videoId = meta.videoId || videoIdLink
  if (videoId) {
    try {
      const { xcasperDescargar } = await import("../../lib/xcasper.js")
      const r = await xcasperDescargar(videoId, "video")
      return { archivo: await verificarVideo(r.archivo), meta }
    } catch (e) {
      console.log(`[VIDEO] xcasper fallo: ${String(e?.message || e).slice(0, 140)}`)
    }
  }
  if (!data) data = await zetaCoreInfo(videoId || consulta, "video", calidad)
  console.log(`[VIDEO] zeta-core ${calidad} (${meta.duracion}s)`)
  const { archivo } = await zetaCoreBajar(data, "video", calidad)
  return { archivo: await verificarVideo(archivo), meta }
}

// Descarga y envia el video. Corre sola: si tarda mas que el corte del
// manejador, sigue igual y avisa al chat cuando termina (bien o mal).
async function bajarYEnviar(sock, m, consulta) {
  let archivoLocal = null
  let portadaEnviada = null
  let avisoKey = null
  // Aviso instantaneo: se borra cuando llega la portada, el video o el error.
  const borrarAviso = async () => {
    if (!avisoKey) return
    const key = avisoKey
    avisoKey = null
    try {
      await sock.sendMessage(m.chat, { delete: key })
    } catch {}
  }
  try {
    try {
      const aviso = await sock.sendMessage(
        m.chat,
        { text: `🎬 Buscando *${String(consulta).slice(0, 80)}*...` },
        { quoted: m.mensaje || undefined }
      )
      avisoKey = aviso?.key || null
    } catch {}
    const r = await bajarConZetaCore(consulta, async (meta) => {
      const ficha = captionFicha(meta, "video")
      if (meta.videoId || meta.miniatura) {
        portadaEnviada = await enviarPortada(sock, m.chat, m.mensaje, meta, "video", ficha)
      }
      if (!portadaEnviada && ficha) {
        await m.reply(ficha)
        portadaEnviada = true
      }
      await borrarAviso()
    })
    const meta = r.meta || {}
    archivoLocal = await verificarVideo(r.archivo)
    // Antes de enviar: moov al principio para que el video sea seekable.
    archivoLocal = (await procesarFaststart(archivoLocal)) || archivoLocal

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
    await borrarAviso()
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
