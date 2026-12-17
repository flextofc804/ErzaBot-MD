import fs from "fs"
import path from "path"
import { panel } from "../../lib/handler.js"
import { enviarPortada, captionFicha, removeFile } from "../../lib/legacy-bridge.js"
import { seguirHasta } from "../../lib/tarea-larga.js"

// Comando unico para bajar audio de YouTube. Aliases: .play, .audio, .mp3,
// .playaudio, .ytaudio, .song, .musica, .ytmp3, .yt.
// Nexury primero; si falla, prueba descarga propia, zeta-core y la API vieja.
const LIMITE_MEDIA = 20 * 1024 * 1024

function explicarError(mensaje) {
  const texto = String(mensaje || "")
  if (/falta la key de Nexury/i.test(texto)) {
    return "🔑 Falta la key de la API en el servidor.\n> El dueño tiene que revisar NEXURY_API_KEY en config.js"
  }
  if (/Nexury.*plan Free|PLAN_REQUERIDO/i.test(texto)) {
    return "💳 La key de Nexury no tiene las descargas habilitadas.\n> El dueño tiene que activar el plan que incluye descargas"
  }
  if (/nexury:|descarga propia:|zeta-core:|api vieja:/.test(texto)) {
    return "❌ Fallaron todas las vías de descarga ahora mismo.\n> Probá de nuevo en unos minutos"
  }
  if (/IP_BLOQUEADA/i.test(texto)) {
    return "⚠️ YouTube bloqueó la IP del servidor un momento.\n> Probá de nuevo en 1 o 2 minutos"
  }
  if (/anti-bot|verificaci[oó]n|no se pudo obtener/i.test(texto)) {
    return "⚠️ YouTube bloqueó la descarga en este momento.\n> Probá de nuevo en unos minutos"
  }
  if (/enotfound|econnrefused|network|fetch failed|timeout|aborted/i.test(texto)) {
    return "🌐 La API no respondió. El servidor no tiene salida o tardó demasiado.\n> Probá de nuevo en unos minutos"
  }
  if (/no encontré|no encontre|sin resultados/i.test(texto)) {
    return "🔎 No encontré ese video. Probá con otro nombre"
  }
  if (/no es audio|no es un archivo valido|vino vacio|no es valido|texto en lugar/i.test(texto)) {
    return "⚠️ La API devolvió un archivo que no es audio.\n> Probá de nuevo o con otra canción"
  }
  if (/descarga propia|zeta-core|api vieja|yt-dlp|nexury|sin archivo/i.test(texto)) {
    return "❌ No se pudo descargar ese audio por ninguna vía.\n> Probá con otra canción en unos minutos"
  }
  return "❌ La API no pudo descargar ese audio.\n> Probá con otra canción en unos minutos"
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

async function porDescargaPropia(consulta) {
  const { resolveVideo } = await import("../../youtube.js")
  const { descargarPropio } = await import("../../lib/descarga-propia.js")
  const id = await resolveVideo(consulta)
  if (!id) throw new Error("no encontré ese audio")
  const r = await descargarPropio(id, "audio")
  return {
    archivo: r.archivo,
    meta: {
      titulo: r.titulo || "",
      videoId: id,
      link: `https://www.youtube.com/watch?v=${id}`,
      miniatura: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`
    }
  }
}

async function porZetaCore(consulta) {
  const { zetaCorePlayMeta, zetaCorePlayDl } = await import("../../youtube.js")
  const meta = await zetaCorePlayMeta(consulta, "audio")
  if (!meta?.titulo && !meta?.videoId && !meta?.descargaDirecta) throw new Error("no encontré ese audio")
  const archivo = await zetaCorePlayDl(meta, "audio")
  return { archivo, meta }
}

async function porApiVieja(consulta) {
  const { descargarYtCobalt } = await import("../../yt-cobalt.js")
  const r = await descargarYtCobalt("audio", consulta, `erza_audio_${Date.now()}`)
  if (!r?.file) throw new Error("la API vieja no devolvió archivo")
  const id = r.videoId || ""
  return {
    archivo: r.file,
    meta: {
      titulo: r.title || "",
      videoId: id,
      link: id ? `https://www.youtube.com/watch?v=${id}` : "",
      miniatura: id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : ""
    }
  }
}

async function porNexury(consulta) {
  const { nexuryYoutubeInfo, nexuryYoutubeBajar } = await import("../../lib/nexury.js")
  const { data, meta } = await nexuryYoutubeInfo(consulta, "audio")
  if (!meta.titulo && !meta.videoId && !meta.link) throw new Error("no encontré ese audio")
  const { archivo } = await nexuryYoutubeBajar(data, "audio")
  return { archivo, meta }
}

// Baja y envia el audio. Corre sola: si tarda mas que el corte del manejador,
// sigue igual y avisa al chat cuando termina (bien o mal).
async function bajarYEnviar(sock, m, consulta, ctx) {
  let archivoLocal = null
  let archivoCrudo = null
  try {
    const { verificarAudio } = await import("../../lib/media-valida.js")

    // Se prueban las vias en orden hasta que una baje el audio.
    const planes = [
      ["nexury", porNexury],
      ["descarga propia", porDescargaPropia],
      ["zeta-core", porZetaCore],
      ["api vieja", porApiVieja]
    ]
    let elegido = null
    const errores = []
    // Dos pasadas: si todas las vias fallan a la vez (bloqueo pasajero),
    // se reintenta una vez la cadena completa.
    for (let pasada = 1; pasada <= 2 && !elegido; pasada++) {
      if (pasada > 1) {
        errores.length = 0
        await new Promise((r) => setTimeout(r, 4000))
      }
      for (const [nombre, fn] of planes) {
        try {
          const r = await fn(consulta)
          if (r?.archivo) {
            elegido = r
            break
          }
          errores.push(`${nombre}: sin archivo`)
        } catch (e) {
          errores.push(`${nombre}: ${String(e?.message || e).slice(0, 120)}`)
          console.log(`[PLAY] ${nombre} falló (pasada ${pasada}/2): ${String(e?.message || e).slice(0, 140)}`)
        }
      }
    }
    if (!elegido) throw new Error(errores.join(" | ") || "no se pudo descargar el audio")

    archivoCrudo = elegido.archivo
    const meta = elegido.meta || {}
    archivoLocal = await verificarAudio(await dejarAudio(archivoCrudo))

    // La portada lleva la ficha del video; después va solo el audio.
    const ficha = captionFicha(meta, "audio")
    let portadaEnviada = null
    if (meta.videoId || meta.miniatura) {
      portadaEnviada = await enviarPortada(sock, m.chat, m.mensaje, meta, "audio", ficha)
    }
    if (!portadaEnviada && ficha) await m.reply(ficha)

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
    await seguirHasta(bajarYEnviar(sock, m, consulta, ctx))
  }
}
