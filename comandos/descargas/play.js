import fs from "fs"
import path from "path"
import { panel } from "../../lib/handler.js"
import { enviarPortada, captionFicha, removeFile } from "../../lib/legacy-bridge.js"
import { seguirHasta } from "../../lib/tarea-larga.js"

// El comando solo usa APIs (Nexury y zeta-core). No hace scraping, ni descarga
// directa, ni yt-dlp: lo que pide la API es lo que se manda.
const LIMITE_MEDIA = 20 * 1024 * 1024

function explicarError(mensaje) {
  const texto = String(mensaje || "")
  if (/falta la key de Nexury/i.test(texto)) {
    return "🔑 Falta la key de la API en el servidor.\n> El dueño tiene que revisar NEXURY_API_KEY en config.js"
  }
  if (/Nexury.*plan Free|PLAN_REQUERIDO/i.test(texto)) {
    return "💳 La key de Nexury no tiene las descargas habilitadas.\n> El dueño tiene que activar el plan que incluye descargas"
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

// Baja y envia el audio. Corre sola: si tarda mas que el corte del manejador,
// sigue igual y avisa al chat cuando termina (bien o mal).
async function bajarYEnviar(sock, m, consulta, ctx) {
  let archivoLocal = null
  try {
    const { zetaCorePlayMeta, zetaCorePlayDl } = await import("../../youtube.js")
    const { bufferAArchivo, revisarAudioBuffer, verificarAudio } = await import("../../lib/media-valida.js")
    const { nexuryYoutube } = await import("../../lib/nexury.js")

    // La ficha sale de la API de siempre. Si esa API esta caida, no se rompe
    // nada: el audio igual se pide por su nombre y Nexury devuelve el titulo.
    let meta = null
    try {
      meta = await zetaCorePlayMeta(consulta, "audio")
    } catch (e) {
      console.log(`[PLAY] la API de la ficha fallo: ${String(e?.message || e).slice(0, 140)}`)
    }
    if (meta && !meta.videoId && !meta.link) {
      await m.reply(panel("SIN RESULTADOS", "> No encontré ese video, probá con otro nombre"))
      return
    }

    // La portada lleva la ficha completa del video; después va solo el audio.
    if (meta) {
      const ficha = captionFicha(meta, "audio")
      let portadaEnviada = null
      if (meta.videoId || meta.miniatura) {
        portadaEnviada = await enviarPortada(sock, m.chat, m.mensaje, meta, "audio", ficha)
      }
      if (!portadaEnviada && ficha) await m.reply(ficha)
    }

    const enlace = meta?.link || (meta?.videoId ? `https://www.youtube.com/watch?v=${meta.videoId}` : consulta)
    let errorNexury = null
    let errorApi = null

    // 1) API Nexury: entrega el mp3 ya listo desde su CDN.
    try {
      const { archivo, titulo } = await nexuryYoutube(enlace, "audio")
      archivoLocal = await verificarAudio(await dejarAudio(archivo))
      if (!meta && titulo) await m.reply(`🎧 ${titulo}`)
    } catch (e) {
      errorNexury = e
      archivoLocal = null
      console.log(`[PLAY] Nexury fallo: ${String(e?.message || e).slice(0, 140)}`)
    }

    // 2) API zeta-core (la de siempre), solo si la primera fallo.
    if (!archivoLocal && meta) {
      try {
        const buffer = await zetaCorePlayDl(meta, "audio")
        revisarAudioBuffer(buffer)
        archivoLocal = await verificarAudio(await dejarAudio(await bufferAArchivo(buffer, ".mp3")))
      } catch (e) {
        errorApi = e
        archivoLocal = null
        console.log(`[PLAY] la API de descarga fallo: ${String(e?.message || e).slice(0, 140)}`)
      }
    }

    if (!archivoLocal) {
      const partes = []
      if (errorNexury) partes.push(`Nexury: ${errorNexury?.message || errorNexury}`)
      if (errorApi) partes.push(`API: ${errorApi?.message || errorApi}`)
      throw new Error(partes.join(" | ") || "la API no devolvio el audio")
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
    await m.reply(panel("ERROR EN PLAY", explicarError(error?.message || error)))
  } finally {
    if (archivoLocal) removeFile(archivoLocal)
  }
}

export default {
  command: ["play"],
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
