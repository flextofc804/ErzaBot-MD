import fs from "fs"
import path from "path"
import { panel } from "../../lib/handler.js"
import { enviarPortada, captionFicha, removeFile } from "../../lib/legacy-bridge.js"
import { seguirHasta } from "../../lib/tarea-larga.js"

const LIMITE_MEDIA = 20 * 1024 * 1024

function explicarError(mensaje) {
  const texto = String(mensaje || "")
  if (/wget|enotfound|econnrefused|network|fetch failed/i.test(texto)) {
    return "🌐 El servidor no tiene salida a internet para bajar el audio.\n> Probá de nuevo en unos minutos"
  }
  if (/YouTube bloqueó|no dejo? bajar|LOGIN_REQUIRED|no est[aá] disponible|restriccion de edad|AGE_CHECK/i.test(texto)) {
    return "🚫 YouTube no dejó bajar ese video desde el servidor.\n> Probá con otro video o con otra canción"
  }
  if (/402/i.test(texto) && /yt-dlp/i.test(texto)) {
    return "💳 La API está cortada (402) y YouTube no dejó bajar el audio al servidor.\n> Probá de nuevo en unos minutos\n> Si sigue, subí un cookies.txt a la carpeta del bot"
  }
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
  if (/restriccion de edad|inicio de sesion|anti-bot/i.test(texto)) return "⚠️ Ese video tiene restricción de edad o verificación anti-bot.\n> Probá con otro video"
  if (/401|DL_KEY/i.test(texto)) return "🔑 La clave del API está desactualizada.\n> Hay que actualizar la DL_KEY en Vercel o en zeta-core.txt"
  if (/timeout|aborted/i.test(texto)) return "⏳ La descarga tardó demasiado.\n> Probá de nuevo en unos minutos"
  if (/sign in to confirm|confirm you.?re not a bot/i.test(texto)) {
    return "🤖 YouTube le está pidiendo verificación al servidor.\n> Subí un cookies.txt a la carpeta del bot y probá de nuevo"
  }
  if (/yt-dlp no esta disponible/i.test(texto)) return "🛠️ El servidor no tiene yt-dlp para bajar el audio.\n> Reiniciá el bot para que lo instale solo"
  return "❌ No pude descargar ese audio.\n> Probá con otro video en unos minutos"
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

// Plan con la API NEXURY: entrega el mp3 (o el mp4) ya listo, desde su CDN.
// Solo se usa si hay key guardada (nexury.txt o NEXURY_API_KEY).
async function bajarAudioNexury(consulta, meta) {
  const { nexuryYoutube } = await import("../../lib/nexury.js")
  const enlace = meta?.link || meta?.videoId ? meta.link || `https://www.youtube.com/watch?v=${meta.videoId}` : consulta
  return await nexuryYoutube(enlace, "audio")
}

// Plan gratuito de YouTube (ytv.xcasper.space): no pide key y el servidor de
// la API entrega el mp3 ya listo. Funciona aunque YouTube bloquee la IP del
// hosting, que es lo que rompe la descarga propia y yt-dlp.
async function bajarAudioXcasper(consulta, meta) {
  const { xcasperDescargar, videoIdDe } = await import("../../lib/xcasper.js")
  let id = meta?.videoId || videoIdDe(consulta)
  if (!id) {
    const { resolveVideo } = await import("../../youtube.js")
    id = await resolveVideo(consulta)
  }
  if (!id) throw new Error("no encontre el ID del video")
  return await xcasperDescargar(id, "audio")
}

// Plan A cuando la API no responde: descarga directa del propio bot, sin
// Chrome ni yt-dlp (pide el player de YouTube y baja el audio).
async function bajarAudioPropio(consulta, meta) {
  const { descargarPropio } = await import("../../lib/descarga-propia.js")
  const { resolveVideo } = await import("../../youtube.js")
  const videoId = meta?.videoId || (await resolveVideo(consulta))
  if (!videoId) throw new Error("no encontre el ID del video")
  return await descargarPropio(videoId, "audio")
}

// Plan B cuando la API no responde: bajar el audio con yt-dlp en el servidor.
async function bajarAudioLocal(consulta, meta) {
  const { descargarAudioLocal } = await import("../../lib/descarga-audio.js")
  const umbrales = [5, 50]
  let aviso = 0
  return await descargarAudioLocal(consulta, {
    videoId: meta?.videoId,
    onProgreso: (pct) => {
      while (umbrales[aviso] !== undefined && pct >= umbrales[aviso]) {
        aviso++
        if (aviso === 1) console.log(`[PLAY] bajando audio local: ${Math.floor(pct)}%`)
      }
    }
  })
}

// Baja y envia el audio. Corre sola: si tarda mas que el corte del manejador,
// sigue igual y avisa al chat cuando termina (bien o mal).
async function bajarYEnviar(sock, m, consulta, ctx) {
  let archivoLocal = null
  try {
    const { zetaCorePlayMeta, zetaCorePlayDl } = await import("../../youtube.js")
    const { revisarAudioBuffer, verificarAudio } = await import("../../lib/media-valida.js")
    let meta = null
    let errorApi = null
    let errorNexury = null
    let errorXcasper = null
    let errorPropio = null
    let errorLocal = null
    try {
      meta = await zetaCorePlayMeta(consulta, "audio")
    } catch (e) {
      errorApi = e
    }
    // Si la API de siempre esta caida, la ficha sale de la API gratuita: asi
    // el comando igual muestra portada y encuentra el video.
    if (!meta) {
      try {
        const { xcasperMeta } = await import("../../lib/xcasper.js")
        meta = await xcasperMeta(consulta)
      } catch (e) {
        if (!errorApi) errorApi = e
      }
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

    // La API primero (si esta viva es la mas rapida). Despues Nexury, la API
    // gratuita xcasper, la descarga propia del bot y, si falla, yt-dlp.
    let audio = null
    if (meta) {
      try {
        audio = await zetaCorePlayDl(meta, "audio")
        // Si la API devolvio un error o un archivo cortado, no se manda: se
        // descarta y sigue el proximo plan.
        revisarAudioBuffer(audio)
      } catch (e) {
        errorApi = e
        audio = null
        console.log(`[PLAY] API fallo: ${String(e?.message || e).slice(0, 140)}`)
      }
    }
    if (!audio || !audio.length) {
      const { nexuryListo } = await import("../../lib/nexury.js")
      const planes = [nexuryListo() ? "nexury" : null, "xcasper", "propio", "local"].filter(Boolean)
      for (const proveedor of planes) {
        try {
          const local =
            proveedor === "nexury"
              ? await bajarAudioNexury(consulta, meta)
              : proveedor === "xcasper"
                ? await bajarAudioXcasper(consulta, meta)
                : proveedor === "propio"
                  ? await bajarAudioPropio(consulta, meta)
                  : await bajarAudioLocal(consulta, meta)
          archivoLocal = await verificarAudio(await dejarAudio(local.archivo))
          if (!meta && local.titulo) await m.reply(`🎧 ${local.titulo}`)
          const mimetype = mimetypeDe(archivoLocal)
          if (fs.statSync(archivoLocal).size > LIMITE_MEDIA) {
            await sock.sendMessage(
              m.chat,
              { document: { url: archivoLocal }, mimetype, fileName: `erzabot_audio${path.extname(archivoLocal) || ".m4a"}` },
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
          return
        } catch (e) {
          if (proveedor === "local") errorLocal = e
          else if (proveedor === "nexury") errorNexury = e
          else if (proveedor === "xcasper") errorXcasper = e
          else errorPropio = e
          console.log(`[PLAY] proveedor ${proveedor} fallo: ${String(e?.message || e).slice(0, 140)}`)
        }
      }
    }

    if (!audio || !audio.length) {
      if (errorNexury || errorXcasper || errorPropio || errorLocal) {
        // Que el aviso muestre todas las causas que fallaron.
        const partes = []
        if (errorApi) partes.push(`API: ${errorApi?.message || errorApi}`)
        if (errorNexury) partes.push(`Nexury: ${errorNexury?.message || errorNexury}`)
        if (errorXcasper) partes.push(`xcasper: ${errorXcasper?.message || errorXcasper}`)
        if (errorPropio) partes.push(`descarga propia: ${errorPropio?.message || errorPropio}`)
        if (errorLocal) partes.push(`yt-dlp: ${errorLocal?.message || errorLocal}`)
        throw new Error(partes.join(" | "))
      }
      throw errorApi || new Error("la descarga vino vacía")
    }

    if (audio.length > LIMITE_MEDIA) {
      await sock.sendMessage(
        m.chat,
        {
          document: audio,
          mimetype: "audio/mpeg",
          fileName: "erzabot_audio.mp3",
          caption: `${ctx.prefix}play · audio largo enviado como documento`
        },
        { quoted: m.mensaje || undefined }
      )
    } else {
      await sock.sendMessage(
        m.chat,
        { audio, mimetype: "audio/mpeg", ptt: false },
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
  command: ["play", "audio", "mp3", "playaudio", "ytaudio", "song", "musica"],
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
