import fs from "fs"
import path from "path"
import { panel } from "../../lib/handler.js"
import { enviarPortada, captionFicha, removeFile } from "../../lib/legacy-bridge.js"
import { seguirHasta } from "../../lib/tarea-larga.js"

// Comando unico para bajar audio de YouTube. Aliases: .play, .audio, .mp3,
// .playaudio, .ytaudio, .song, .musica, .ytmp3, .yt.
// Cadena: xcasper (primero, rapido) -> zeta-core -> yt-dlp local.
const LIMITE_MEDIA = 20 * 1024 * 1024

function explicarError(mensaje) {
  const texto = String(mensaje || "")
  if (/IP_BLOQUEADA/i.test(texto)) {
    return "⚠️ YouTube bloqueó la IP del servidor un momento.\n> Probá de nuevo en 1 o 2 minutos"
  }
  if (/anti-bot|verificaci[oó]n|no se pudo obtener|bloque|403|inicia sesi[oó]n/i.test(texto)) {
    return "⚠️ YouTube bloqueó la descarga en este momento.\n> Probá de nuevo en unos minutos"
  }
  if (/enotfound|econnrefused|network|fetch failed|timeout|aborted/i.test(texto)) {
    return "🌐 La API no respondió. Probá de nuevo en unos minutos"
  }
  if (/no encontré|no encontre|sin resultados/i.test(texto)) {
    return "🔎 No encontré esa canción. Probá con otro nombre"
  }
  if (/no es audio|no es un archivo valido|vino vacio|no es valido|texto en lugar/i.test(texto)) {
    return "⚠️ La API devolvió un archivo que no es audio.\n> Probá de nuevo o con otra canción"
  }
  return "❌ No se pudo descargar ese audio. Probá de nuevo en unos minutos"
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

async function porZetaCore(consulta) {
  const { zetaCoreInfo, zetaCoreBajar } = await import("../../lib/zeta-core.js")
  const { xcasperMeta, xcasperDescargar } = await import("../../lib/xcasper.js")
  let ultimo = null
  let videoId = null

  // Resolver el ID y la ficha con xcasper (rapido).
  let metaXc = null
  try {
    metaXc = await xcasperMeta(consulta)
    if (metaXc?.videoId) videoId = metaXc.videoId
  } catch (e) {
    ultimo = e
  }
  if (!videoId) {
    const m = String(consulta).match(/(?:v=|youtu\.be\/|shorts\/|embed\/|live\/)([A-Za-z0-9_-]{11})/)
    if (m) videoId = m[1]
  }

  // Plan A: xcasper (gratuito y rapido; hasta 320 kbps).
  if (videoId) {
    try {
      const r = await xcasperDescargar(videoId, "audio")
      const meta = {
        videoId,
        titulo: r.titulo || metaXc?.titulo || consulta,
        link: `https://www.youtube.com/watch?v=${videoId}`,
        miniatura: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        canal: metaXc?.canal || "",
        duracion: metaXc?.duracion || 0,
        visitas: metaXc?.visitas ? String(metaXc.visitas) : ""
      }
      return { archivo: r.archivo, meta }
    } catch (e) {
      ultimo = e
      console.log(`[PLAY] xcasper fallo: ${String(e?.message || e).slice(0, 120)}`)
    }
  }

  // Plan B: zeta-core (respaldo). Dos rondas: si la API falla momentaneo
  // (cambia la IP de salida y pide reintentar), la segunda ronda lo intenta
  // otra vez con todo el flujo nuevo.
  for (let i = 1; i <= 2; i++) {
    try {
      const data = await zetaCoreInfo(videoId || consulta, "audio")
      const { archivo } = await zetaCoreBajar(data, "audio")
      videoId = data?.videoId || videoId
      const meta = {
        videoId: data?.videoId || videoId || "",
        titulo: data?.titulo || consulta,
        link: (data?.videoId || videoId) ? `https://www.youtube.com/watch?v=${data.videoId || videoId}` : "",
        miniatura: (data?.videoId || videoId) ? `https://i.ytimg.com/vi/${data.videoId || videoId}/hqdefault.jpg` : "",
        canal: data?.canal || "",
        duracion: data?.duracion_segundos ? data.duracion_segundos : 0,
        visitas: data?.visitas ? String(data.visitas) : "",
        descripcion: data?.descripcion || ""
      }
      return { archivo, meta }
    } catch (e) {
      ultimo = e
      console.log(`[PLAY] zeta-core intento ${i}/2 fallo: ${String(e?.message || e).slice(0, 120)}`)
      if (i < 2) await new Promise((r) => setTimeout(r, 2500))
    }
  }

  // Plan C: yt-dlp local (si el binario esta disponible en el servidor).
  try {
    const { descargarYoutubeLocal } = await import("../../youtube.js")
    const r = await descargarYoutubeLocal(consulta, "audio")
    const meta = {
      videoId: videoId || "",
      titulo: r.titulo || consulta,
      link: videoId ? `https://www.youtube.com/watch?v=${videoId}` : "",
      miniatura: videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : "",
      canal: "",
      duracion: "",
      visitas: ""
    }
    return { archivo: r.archivo, meta }
  } catch (e) {
    ultimo = e
    console.log(`[PLAY] yt-dlp local fallo: ${String(e?.message || e).slice(0, 120)}`)
  }

  throw ultimo || new Error("no se pudo descargar el audio")
}


async function bajarYEnviar(sock, m, consulta) {
  let archivoLocal = null
  let archivoCrudo = null
  let portadaEnviada = null
  let metaPrev = null
  try {
    // Ficha rapida con xcasper y portada al instante (mientras baja el audio).
    try {
      const { xcasperMeta } = await import("../../lib/xcasper.js")
      const mx = await xcasperMeta(consulta)
      if (mx?.videoId) {
        metaPrev = {
          videoId: mx.videoId,
          titulo: mx.titulo || consulta,
          link: mx.link || `https://www.youtube.com/watch?v=${mx.videoId}`,
          miniatura: mx.miniatura || `https://i.ytimg.com/vi/${mx.videoId}/hqdefault.jpg`,
          canal: mx.canal || "",
          duracion: mx.duracion || 0,
          visitas: mx.visitas || ""
        }
        const fichaPrev = captionFicha(metaPrev, "audio")
        portadaEnviada = await enviarPortada(sock, m.chat, m.mensaje, metaPrev, "audio", fichaPrev)
        if (!portadaEnviada && fichaPrev) {
          await m.reply(fichaPrev)
          portadaEnviada = true
        }
      }
    } catch {}

    const { verificarAudio } = await import("../../lib/media-valida.js")

    const elegido = await porZetaCore(consulta)
    archivoCrudo = elegido.archivo
    const bajado = { videoId: elegido.meta?.videoId || "", titulo: elegido.meta?.titulo || consulta, meta: elegido.meta }
    archivoLocal = await verificarAudio(await dejarAudio(archivoCrudo))

    let meta = bajado.meta || metaPrev || {
      videoId: bajado.videoId || "",
      titulo: bajado.titulo || consulta,
      link: bajado.videoId ? `https://www.youtube.com/watch?v=${bajado.videoId}` : "",
      miniatura: bajado.videoId ? `https://i.ytimg.com/vi/${bajado.videoId}/hqdefault.jpg` : ""
    }

    // Si la portada no salio antes, se manda ahora; despues va solo el audio.
    if (!portadaEnviada) {
      const ficha = captionFicha(meta, "audio")
      if (meta.videoId || meta.miniatura) {
        portadaEnviada = await enviarPortada(sock, m.chat, m.mensaje, meta, "audio", ficha)
      }
      if (!portadaEnviada && ficha) await m.reply(ficha)
    }

    const mimetype = mimetypeDe(archivoLocal)
    if (fs.statSync(archivoLocal).size > LIMITE_MEDIA) {
      await sock.sendMessage(
        m.chat,
        { document: { url: archivoLocal }, mimetype, fileName: `erzabot_audio${path.extname(archivoLocal) || ".mp3"}` },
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
  } catch (error) {
    console.log(`[PLAY] fallo: ${String(error?.message || error).slice(0, 160)}`)
    await m.reply(panel("ERROR EN PLAY", explicarError(error?.message || error)))
  } finally {
    if (archivoLocal) removeFile(archivoLocal)
    if (archivoCrudo && archivoCrudo !== archivoLocal) removeFile(archivoCrudo)
  }
}


export default {
  command: ["play", "audio", "mp3", "playaudio", "ytaudio", "song", "musica", "ytmp3", "yt"],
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

    // La descarga sigue sola aunque pase del corte de 3 min del manejador.
    await seguirHasta(bajarYEnviar(sock, m, consulta))
  }
}
