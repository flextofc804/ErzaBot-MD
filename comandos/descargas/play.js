import fs from "fs"
import path from "path"
import { execFile } from "child_process"
import { promisify } from "util"
import { panel } from "../../lib/handler.js"
import { fmtMinutos, fmtVisitas, removeFile } from "../../lib/legacy-bridge.js"
import { enviarPortadaCompuesta } from "../../lib/portada-play.js"
import { seguirHasta } from "../../lib/tarea-larga.js"

const LIMITE_MEDIA = 20 * 1024 * 1024
const TIMEOUT_FUENTE_MS = 90000
const ejecutarYtDlp = promisify(execFile)

// Completa canal/duracion/visitas con la info del mismo yt-dlp que ya usa la
// descarga, solo si la busqueda no los trajo. No usa APIs externas nuevas.
async function completarConYtDlp(meta) {
  try {
    if (!meta || !meta.videoId) return meta
    if (meta.canal && Number(meta.duracion) && meta.visitas) return meta
    const { ensureYtDlp } = await import("../../youtube.js")
    const bin = await ensureYtDlp()
    if (!bin) return meta
    const url = `https://www.youtube.com/watch?v=${meta.videoId}`
    const cookiesPath = path.join(process.cwd(), "cookies.txt")
    const base = path.basename(String(process.execPath || "")).toLowerCase()
    const comunes = ["--dump-json", "--no-download", "--no-playlist", "--no-warnings", "--geo-bypass", "--skip-download", "--no-check-formats", "--socket-timeout", "15"]
    if (base.includes("node")) comunes.push("--js-runtimes", `node:${process.execPath}`)
    if (fs.existsSync(cookiesPath)) comunes.push("--cookies", cookiesPath)
    // Mismos clientes/impersonacion que usa la descarga (youtube.js) para que
    // no lo bloquee YouTube por "confirm you're not a bot".
    const intentos = [
      { cliente: "tv_embedded", impersonar: true },
      { cliente: null, impersonar: true },
      { cliente: "android_vr", impersonar: true },
      { cliente: "ios", impersonar: true },
      { cliente: "mweb", impersonar: true },
      { cliente: "web_safari", impersonar: true },
      { cliente: "tv_embedded", impersonar: false }
    ]
    for (const it of intentos) {
      const args = [...comunes]
      if (it.impersonar) args.push("--impersonate", "chrome")
      if (it.cliente) args.push("--extractor-args", `youtube:player_client=${it.cliente}`)
      args.push(url)
      try {
        const { stdout } = await ejecutarYtDlp(bin, args, { timeout: 20000, maxBuffer: 16 * 1024 * 1024, windowsHide: true })
        const linea = String(stdout || "").split(/\r?\n/).map((l) => l.trim()).find((l) => l.startsWith("{"))
        if (!linea) continue
        const j = JSON.parse(linea)
        console.log(`[PLAY] yt-dlp keys (${it.cliente || "default"}): ${Object.keys(j).join(", ")}`)
        if (!meta.titulo || /^https?:\/\//i.test(String(meta.titulo))) meta.titulo = String(j.title || meta.titulo || "")
        meta.canal = meta.canal || String(j.channel || j.uploader || "")
        meta.duracion = Number(meta.duracion) || Number(j.duration) || 0
        meta.visitas = meta.visitas || Number(j.view_count) || 0
        meta.miniatura = meta.miniatura || String(j.thumbnail || "")
        return meta
      } catch (e) {
        console.log(`[PLAY] yt-dlp meta (${it.cliente || "default"}, imp=${it.impersonar}) fallo: ${String(e?.stderr || e?.message || e).slice(0, 200)}`)
      }
    }
    return meta
  } catch (e) {
    console.log(`[PLAY] yt-dlp meta fallo: ${String(e?.message || e).slice(0, 140)}`)
    return meta
  }
}

function mensajeDescarga(meta) {
  try {
    const d = meta || {}
    const id =
      String(d.videoId || "").trim() ||
      (String(d.link || d.url || "").match(/(?:v=|youtu\.be\/|shorts\/|embed\/|live\/)([A-Za-z0-9_-]{11})/) || [])[1] ||
      ""
    const lineas = []
    const agregar = (emoji, etiqueta, valor) => {
      const texto = String(valor ?? "").replace(/\s+/g, " ").trim()
      if (!texto || /^(undefined|null|NaN|0)$/i.test(texto)) return
      lineas.push(`*꒰ ${emoji} ꒱ ${etiqueta}:* ${texto}`)
    }
    console.log(`[PLAY] meta keys: ${Object.keys(d).join(", ")}`)
    console.log(`[PLAY] meta completo: ${JSON.stringify(d)}`)
    const canal = d.canal || d.channel || d.creador || d.author?.name || d.author || d.uploader || d.channelName || d.autor || ""
    const durRaw = d.duracion ?? d.duration_seconds ?? d.duration ?? d.seconds ?? d.timestamp ?? ""
    const durSeg = (() => {
      if (durRaw === "" || durRaw === null || durRaw === undefined) return 0
      if (typeof durRaw === "number") return durRaw
      const txt = String(durRaw).trim()
      if (/^\d+(\.\d+)?$/.test(txt)) return Number(txt)
      const partes = txt.split(":").map(Number)
      if (partes.every((n) => Number.isFinite(n))) return partes.reduce((a, n) => a * 60 + n, 0)
      return 0
    })()
    const visRaw = d.visitas ?? d.views ?? d.viewCount ?? d.view_count ?? d.views_count ?? ""
    const visNum = (() => {
      if (visRaw === "" || visRaw === null || visRaw === undefined) return 0
      if (typeof visRaw === "number") return visRaw
      const n = Number(String(visRaw).replace(/[^\d]/g, ""))
      return Number.isFinite(n) ? n : 0
    })()
    agregar("💧", "𝐓𝐢𝐭𝐮𝐥𝐨", d.titulo || d.title || d.name)
    agregar("🦢", "𝐂𝐚𝐧𝐚𝐥", canal)
    if (durSeg) agregar("⏳", "𝐃𝐮𝐫𝐚𝐜𝐢𝐨𝐧", fmtMinutos(durSeg))
    if (visNum) agregar("🌊", "𝐕𝐢𝐬𝐢𝐭𝐚𝐬", fmtVisitas(visNum))
    agregar("🔗", "𝐋𝐢𝐧𝐤", id ? `https://www.youtube.com/watch?v=${id}` : (d.link || d.url))
    if (!lineas.length) return ""
    return [`🫧 *𝐌𝐏𝟑 𝐃𝐨𝐰𝐧𝐥𝐨𝐚𝐝* 🫧`, "", ...lineas, "", "*— ⋆｡°✩ 𝐉𝐮𝐯𝐢𝐚𝐁𝐨𝐭-𝐌𝐃 💙*"].join("\n")
  } catch {
    return ""
  }
}

function conTimeout(promesa, ms, etiqueta = "fuente") {
  let reloj
  const corte = new Promise((_, rechazar) => {
    reloj = setTimeout(() => rechazar(new Error(`timeout de ${etiqueta} (${Math.round(ms / 1000)}s)`)), ms)
    if (typeof reloj.unref === "function") reloj.unref()
  })
  return Promise.race([promesa, corte]).finally(() => clearTimeout(reloj))
}

function mimetypeDe(archivo) {
  const ext = String(path.extname(archivo) || "").toLowerCase()
  if (ext === ".mp3") return "audio/mpeg"
  if (ext === ".opus" || ext === ".ogg") return "audio/ogg"
  if (ext === ".webm") return "audio/webm"
  return "audio/mp4"
}

// Descarga el audio: primero yt-dlp local (baja solo la mejor pista de audio,
// nunca el video completo); si falla, xcasper como respaldo.
async function porZetaCore(consulta, videoIdQuery) {
  let ultimo = null

  try {
    const { descargarYoutubeLocal } = await import("../../youtube.js")
    const r = await conTimeout(
      descargarYoutubeLocal(consulta, "audio", {
        videoId: videoIdQuery || undefined,
        formato: "ba/b",
        timeoutMs: TIMEOUT_FUENTE_MS
      }),
      TIMEOUT_FUENTE_MS + 5000,
      "yt-dlp"
    )
    return { archivo: r.archivo, titulo: r.titulo || "", duracion: r.duracion || 0, fuente: "yt-dlp" }
  } catch (e) {
    ultimo = e
    console.log(`[PLAY] yt-dlp local fallo: ${String(e?.message || e).slice(0, 120)}`)
  }

  let videoId = videoIdQuery || ""
  if (!videoId) {
    try {
      const { xcasperMeta } = await import("../../lib/xcasper.js")
      const mx = await conTimeout(xcasperMeta(consulta), 8000, "xcasper meta")
      videoId = mx?.videoId || ""
    } catch (e) {
      ultimo = e
    }
  }

  if (videoId) {
    try {
      const { xcasperDescargar } = await import("../../lib/xcasper.js")
      const r = await xcasperDescargar(videoId, "audio")
      return { archivo: r.archivo, titulo: r.titulo || "", duracion: 0, fuente: "xcasper" }
    } catch (e) {
      ultimo = e
      console.log(`[PLAY] xcasper fallo: ${String(e?.message || e).slice(0, 120)}`)
    }
  }

  throw ultimo || new Error("no se pudo descargar el audio")
}

async function bajarYEnviar(sock, m, consulta) {
  let archivoCrudo = null
  let archivoTemporal = null
  let archivoCache = null
  let portadaEnviada = null
  let metaPrev = null
  const tInicio = Date.now()
  let tDatos = 0
  let tTarjeta = 0
  let tDescarga = 0
  let tConversion = 0
  let descargaMs = 0
  let conversionMs = 0
  let accionConversion = "cache"
  let desdeCache = false
  try {
    const botId = process.env.SUBBOT_NUM ? `subbot ${process.env.SUBBOT_NUM}` : "principal"

    // 1) Datos: para link/ID no hay red (xcasperMeta local); para nombre busca.
    const mId = String(consulta).match(/(?:v=|youtu\.be\/|shorts\/|embed\/|live\/)([A-Za-z0-9_-]{11})/)
    let videoIdQuery = mId ? mId[1] : (/^[A-Za-z0-9_-]{11}$/.test(String(consulta).trim()) ? String(consulta).trim() : "")
    let mxBusqueda = null
    if (!videoIdQuery) {
      try {
        const { xcasperMeta } = await import("../../lib/xcasper.js")
        mxBusqueda = await conTimeout(xcasperMeta(consulta), 12000, "xcasper meta")
        console.log(`[PLAY] busqueda xcasper keys: ${Object.keys(mxBusqueda || {}).join(", ")}`)
        console.log(`[PLAY] busqueda xcasper completa: ${JSON.stringify(mxBusqueda)}`)
        if (mxBusqueda?.videoId) videoIdQuery = mxBusqueda.videoId
      } catch (e) {
        console.log(`[PLAY] xcasperMeta fallo: ${String(e?.message || e).slice(0, 120)}`)
      }
    }
    if (!videoIdQuery) {
      try {
        const { resolveVideo } = await import("../../youtube.js")
        const rid = await conTimeout(resolveVideo(consulta), 8000, "resolve video")
        if (rid) videoIdQuery = rid
      } catch (e) {
        console.log(`[PLAY] resolveVideo fallo: ${String(e?.message || e).slice(0, 120)}`)
      }
    }
    if (videoIdQuery) {
      metaPrev = {
        videoId: videoIdQuery,
        titulo: mxBusqueda?.titulo || consulta,
        link: `https://www.youtube.com/watch?v=${videoIdQuery}`,
        miniatura: mxBusqueda?.miniatura || `https://i.ytimg.com/vi/${videoIdQuery}/hqdefault.jpg`,
        canal: mxBusqueda?.canal || "",
        duracion: mxBusqueda?.duracion || 0,
        visitas: mxBusqueda?.visitas ? String(mxBusqueda.visitas) : ""
      }
      try {
        const r = await fetch(`https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoIdQuery}&format=json`, { signal: AbortSignal.timeout(2000) })
        if (r.ok) {
          const j = await r.json()
          if (j?.title) metaPrev.titulo = j.title
          if (j?.thumbnail_url) metaPrev.miniatura = j.thumbnail_url
        }
      } catch {}
      try {
        const { metaVistaYoutube } = await import("../../youtube.js")
        const extra = await conTimeout(metaVistaYoutube(videoIdQuery), 4000, "meta")
        if (extra) {
          metaPrev.titulo = extra.titulo || metaPrev.titulo
          metaPrev.canal = extra.canal || metaPrev.canal
          metaPrev.visitas = extra.visitas || metaPrev.visitas
          metaPrev.duracion = extra.duracion || metaPrev.duracion
          metaPrev.miniatura = extra.miniatura || metaPrev.miniatura
        }
      } catch {}
    }
    if (metaPrev) await completarConYtDlp(metaPrev)
    tDatos = Date.now()

    const { verificarAudio } = await import("../../lib/media-valida.js")
    const { obtenerCache, guardarCache, unaSolaVez } = await import("../../lib/cache-descargas.js")
    const { prepararAudio } = await import("../../lib/audio-adaptativo.js")

    const cacheId = metaPrev?.videoId || videoIdQuery || ""
    const cacheHit = cacheId ? obtenerCache(cacheId, "audio") : null

    // 2) Tarjeta y descarga en paralelo: la tarjeta sale apenas esta lista.
    const ficha = mensajeDescarga(metaPrev || { videoId: cacheId, titulo: consulta, link: "", miniatura: "" })
    const tareaTarjeta = (async () => {
      if (metaPrev && (metaPrev.videoId || metaPrev.miniatura)) {
        const r = await enviarPortadaCompuesta(sock, m.chat, m.mensaje, metaPrev, "audio", ficha)
        if (r) { tTarjeta = Date.now() - tInicio; return r }
      }
      if (ficha) {
        try {
          await m.reply(ficha)
          tTarjeta = Date.now() - tInicio
          return true
        } catch (e) {
          console.log(`[PLAY] m.reply fallo: ${String(e?.message || e).slice(0, 120)}`)
        }
      }
      return null
    })()

    if (cacheHit?.extra?.listo) {
      desdeCache = true
      archivoCache = cacheHit.archivo
      metaPrev = cacheHit.meta || metaPrev
      console.log(`[PLAY] ${botId} salió de caché, tardó 0s`)
    } else {
      const clave = `${m.sender || m.chat}|${cacheId || consulta}`
      const res = await unaSolaVez(clave, async () => {
        const { adquirirSlot } = await import("../../lib/cola-descargas.js")
        const slot = await adquirirSlot(botId)
        const tD = Date.now()
        let bajado
        try {
          const consultaDescarga = metaPrev?.videoId ? `https://www.youtube.com/watch?v=${metaPrev.videoId}` : consulta
          bajado = await porZetaCore(consultaDescarga, cacheId || videoIdQuery)
          archivoCrudo = bajado.archivo
        } finally {
          slot()
        }
        const finDescarga = Date.now()

        const metaNueva = {
          ...(metaPrev || {}),
          videoId: metaPrev?.videoId || bajado.videoId || cacheId || "",
          titulo: (metaPrev?.titulo && metaPrev.titulo !== consulta ? metaPrev.titulo : "") || bajado.titulo || metaPrev?.titulo || consulta,
          duracion: Number(metaPrev?.duracion) || bajado.duracion || 0,
          link: metaPrev?.link || (cacheId ? `https://www.youtube.com/watch?v=${cacheId}` : ""),
          miniatura: metaPrev?.miniatura || (cacheId ? `https://i.ytimg.com/vi/${cacheId}/hqdefault.jpg` : "")
        }

        // Solo se convierte si el codec/contenedor no sirve para WhatsApp.
        const listo = await prepararAudio(archivoCrudo, metaNueva.duracion)
        if (listo.archivo !== archivoCrudo) {
          removeFile(archivoCrudo)
        }
        archivoCrudo = null
        const verificado = await verificarAudio(listo.archivo)
        const finConv = Date.now()

        const vid = metaNueva.videoId || cacheId
        const enCache = vid ? guardarCache(vid, "audio", verificado, metaNueva, { listo: true, accion: listo.accion }) : null
        if (enCache) removeFile(verificado)
        else archivoTemporal = verificado
        return {
          archivo: enCache || verificado,
          meta: metaNueva,
          accion: listo.accion,
          descargaMs: finDescarga - tD,
          conversionMs: finConv - finDescarga
        }
      })
      archivoCache = res.archivo
      metaPrev = res.meta || metaPrev
      descargaMs = res.descargaMs
      conversionMs = res.conversionMs
      accionConversion = res.accion
      console.log(`[PLAY] ${botId} descarga ok (${accionConversion})`)
    }
    // 3) Esperar la tarjeta (sale primero) y mandar el audio.
    try {
      portadaEnviada = await tareaTarjeta
    } catch (e) {
      console.log(`[PLAY] tarjeta fallo: ${String(e?.message || e).slice(0, 120)}`)
    }
    tConversion = Date.now()

    const meta = metaPrev || { videoId: cacheId, titulo: consulta }
    if (!portadaEnviada) {
      await completarConYtDlp(meta)
      const ficha2 = mensajeDescarga(meta)
      if (meta.videoId || meta.miniatura) {
        portadaEnviada = await enviarPortadaCompuesta(sock, m.chat, m.mensaje, meta, "audio", ficha2)
      }
      if (!portadaEnviada && ficha2) await m.reply(ficha2)
    }

    const mimetype = mimetypeDe(archivoCache)
    if (fs.statSync(archivoCache).size > LIMITE_MEDIA) {
      await sock.sendMessage(
        m.chat,
        { document: { url: archivoCache }, mimetype, fileName: `juviabot_audio${path.extname(archivoCache) || ".m4a"}` },
        { quoted: m.mensaje || undefined }
      )
    } else {
      await sock.sendMessage(
        m.chat,
        { audio: fs.readFileSync(archivoCache), mimetype, ptt: false },
        { quoted: m.mensaje || undefined }
      )
    }
    const tFin = Date.now()
    console.log(
      `[PLAY] tiempos(ms): datos ${tDatos - tInicio}, tarjeta ${tTarjeta || 0}, descarga ${descargaMs}, conversion ${conversionMs} (${accionConversion}), envio ${tFin - tConversion}, total ${tFin - tInicio}${desdeCache ? " (cache)" : ""}`
    )
    m.reaccionar(["✅", "🎶"]).catch(() => {})
  } catch (error) {
    console.log(`[PLAY] fallo: ${String(error?.message || error).slice(0, 160)}`)
    await m.reply("> ⋆｡°✩ 𝐉𝐮𝐯𝐢𝐚𝐁𝐨𝐭-𝐌𝐃 ✩°｡⋆ 💙\n> ╭─「 ❌ 𝐄𝐑𝐑𝐎𝐑 𝐄𝐍 𝐋𝐀 𝐃𝐄𝐒𝐂𝐀𝐑𝐆𝐀 」\n\n> No se pudo descargar 🩵\n> Probá de nuevo en un rato ✨")
  } finally {
    if (archivoCrudo && archivoCrudo !== archivoCache) removeFile(archivoCrudo)
    if (archivoTemporal && archivoTemporal !== archivoCache) removeFile(archivoTemporal)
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
      await m.reply(panel("¿QUÉ QUERÉS ESCUCHAR?", `> Uso de comando: \`${ctx.prefix}play\` + nombre o link\n> Ejemplo: *${ctx.prefix}play* una noche en Medellín`))
      return
    }

    m.reaccionar(["⏳", "🎧", "🔎"]).catch(() => {})

    await seguirHasta(bajarYEnviar(sock, m, consulta))
  }
}
