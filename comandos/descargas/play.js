import fs from "fs"
import path from "path"
import { panel } from "../../lib/handler.js"
import { enviarPortada, captionFicha, removeFile } from "../../lib/legacy-bridge.js"
import { seguirHasta } from "../../lib/tarea-larga.js"

// Comando unico para bajar audio de YouTube. Aliases: .play, .audio, .mp3,
// .playaudio, .ytaudio, .song, .musica, .ytmp3, .yt.
// Rapido: aviso al instante -> ficha con zeta-core (~1 s) -> portada ->
// xcasper (audio en ~10 s) -> zeta-core -> yt-dlp local.
const LIMITE_MEDIA = 20 * 1024 * 1024
const TOPE_FICHA_MS = 8000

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

// Corre una promesa con tope de tiempo: si tarda mas, devuelve null y se sigue
// con el siguiente plan (el usuario no queda esperando en silencio).
function conTope(promesa, ms) {
  return new Promise((resolver) => {
    let listo = false
    const reloj = setTimeout(() => {
      if (listo) return
      listo = true
      resolver(null)
    }, ms)
    if (typeof reloj.unref === "function") reloj.unref()
    Promise.resolve(promesa).then(
      (valor) => {
        if (listo) return
        listo = true
        clearTimeout(reloj)
        resolver(valor)
      },
      () => {
        if (listo) return
        listo = true
        clearTimeout(reloj)
        resolver(null)
      }
    )
  })
}

function idDeLink(texto) {
  const valor = String(texto || "").trim()
  const m = valor.match(/(?:v=|youtu\.be\/|shorts\/|embed\/|live\/)([A-Za-z0-9_-]{11})/)
  if (m) return m[1]
  return /^[A-Za-z0-9_-]{11}$/.test(valor) ? valor : ""
}

function metaDeZeta(data, consulta) {
  const id = data?.videoId || idDeLink(consulta) || ""
  return {
    videoId: id,
    titulo: data?.titulo || consulta,
    link: id ? `https://www.youtube.com/watch?v=${id}` : "",
    miniatura: id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : "",
    canal: data?.canal || "",
    duracion: data?.duracion_segundos || 0,
    visitas: data?.visitas ? String(data.visitas) : "",
    descripcion: data?.descripcion || ""
  }
}

// Ficha rapida: primero zeta-core (contesta en ~1 s aunque sea una busqueda
// por nombre), si falla o tarda, la busqueda de xcasper. La ficha sirve para
// la portada y para tener el videoId y bajar por el camino rapido.
async function fichaRapida(consulta) {
  const { zetaCoreInfo } = await import("../../lib/zeta-core.js")
  let data = null
  try {
    data = await conTope(zetaCoreInfo(consulta, "audio"), TOPE_FICHA_MS)
  } catch {}
  if (data?.videoId) return { data, meta: metaDeZeta(data, consulta) }
  try {
    const { xcasperMeta } = await import("../../lib/xcasper.js")
    const mx = await conTope(xcasperMeta(consulta), TOPE_FICHA_MS)
    if (mx?.videoId) {
      return {
        data: null,
        meta: {
          videoId: mx.videoId,
          titulo: mx.titulo || consulta,
          link: mx.link || `https://www.youtube.com/watch?v=${mx.videoId}`,
          miniatura: mx.miniatura || `https://i.ytimg.com/vi/${mx.videoId}/hqdefault.jpg`,
          canal: mx.canal || "",
          duracion: mx.duracion || 0,
          visitas: mx.visitas ? String(mx.visitas) : ""
        }
      }
    }
  } catch {}
  return { data: null, meta: null }
}

async function descargarAudio(consulta, ficha) {
  const { zetaCoreInfo, zetaCoreBajar } = await import("../../lib/zeta-core.js")
  const { xcasperDescargar } = await import("../../lib/xcasper.js")
  let ultimo = null
  let data = ficha?.data || null
  const meta = ficha?.meta || null
  const videoId = meta?.videoId || idDeLink(consulta)

  // Plan A: xcasper (el mas rapido: el audio de 128 kbps baja en ~10 s).
  // Ya no depende de su buscador: se usa el videoId que resolvio la ficha.
  if (videoId) {
    try {
      const r = await xcasperDescargar(videoId, "audio")
      return {
        archivo: r.archivo,
        meta: meta || {
          videoId,
          titulo: r.titulo || consulta,
          link: `https://www.youtube.com/watch?v=${videoId}`,
          miniatura: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
          canal: "",
          duracion: 0,
          visitas: ""
        }
      }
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
      if (!data) data = await zetaCoreInfo(videoId || consulta, "audio")
      const { archivo } = await zetaCoreBajar(data, "audio")
      return { archivo, meta: meta || metaDeZeta(data, consulta) }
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
    return {
      archivo: r.archivo,
      meta: meta || {
        videoId: videoId || "",
        titulo: r.titulo || consulta,
        link: videoId ? `https://www.youtube.com/watch?v=${videoId}` : "",
        miniatura: videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : "",
        canal: "",
        duracion: "",
        visitas: ""
      }
    }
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
  let avisoKey = null
  // El mensaje "Buscando..." se borra solo cuando llega la portada, el audio o
  // el error. Asi el bot contesta al instante y el chat queda limpio.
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
        { text: `🔎 Buscando *${String(consulta).slice(0, 80)}*...` },
        { quoted: m.mensaje || undefined }
      )
      avisoKey = aviso?.key || null
    } catch {}

    const { verificarAudio } = await import("../../lib/media-valida.js")

    // Ficha rapida y portada al instante (mientras baja el audio).
    const ficha = await fichaRapida(consulta)
    const metaPrev = ficha.meta
    if (metaPrev?.videoId) {
      const fichaPrev = captionFicha(metaPrev, "audio")
      portadaEnviada = await enviarPortada(sock, m.chat, m.mensaje, metaPrev, "audio", fichaPrev)
      if (!portadaEnviada && fichaPrev) {
        await m.reply(fichaPrev)
        portadaEnviada = true
      }
      if (portadaEnviada) await borrarAviso()
    }

    const elegido = await descargarAudio(consulta, ficha)
    archivoCrudo = elegido.archivo
    const bajado = { videoId: elegido.meta?.videoId || "", titulo: elegido.meta?.titulo || consulta, meta: elegido.meta }
    archivoLocal = await verificarAudio(await dejarAudio(archivoCrudo))

    const meta = bajado.meta || metaPrev || {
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
    await borrarAviso()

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
    await borrarAviso()
    await m.reply(panel("ERROR EN PLAY", explicarError(error?.message || error)))
  } finally {
    await borrarAviso()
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
