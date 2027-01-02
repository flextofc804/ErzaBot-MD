import fs from "fs"
import path from "path"
import { execFile } from "child_process"
import { promisify } from "util"
import { panel } from "../../lib/handler.js"
import { fmtMinutos, fmtVisitas, removeFile } from "../../lib/legacy-bridge.js"
import { enviarPortadaCompuesta } from "../../lib/portada-play.js"
import { seguirHasta } from "../../lib/tarea-larga.js"

const LIMITE_MEDIA = 20 * 1024 * 1024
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

async function dejarAudio(archivo) {
  const { dejarSoloAudio } = await import("../../lib/tipo-media.js")
  return await dejarSoloAudio(archivo).catch(() => archivo)
}

async function porZetaCore(consulta) {
  const { xcasperMeta } = await import("../../lib/xcasper.js")
  let ultimo = null
  let videoId = null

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

  // Plan principal: yt-dlp local.
  try {
    const { descargarYoutubeLocal } = await import("../../youtube.js")
    const r = await descargarYoutubeLocal(consulta, "audio")
    const meta = {
      videoId: videoId || "",
      titulo: r.titulo || metaXc?.titulo || consulta,
      link: videoId ? `https://www.youtube.com/watch?v=${videoId}` : "",
      miniatura: videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : "",
      canal: metaXc?.canal || "",
      duracion: metaXc?.duracion || "",
      visitas: metaXc?.visitas ? String(metaXc.visitas) : ""
    }
    return { archivo: r.archivo, meta }
  } catch (e) {
    ultimo = e
    console.log(`[PLAY] yt-dlp local fallo: ${String(e?.message || e).slice(0, 120)}`)
  }

  // Respaldo: xcasper.
  if (videoId) {
    try {
      const { xcasperDescargar } = await import("../../lib/xcasper.js")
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

  throw ultimo || new Error("no se pudo descargar el audio")
}

async function bajarYEnviar(sock, m, consulta) {
  let archivoLocal = null
  let archivoCrudo = null
  let portadaEnviada = null
  let metaPrev = null
  try {

    // Extraer videoId del query para poder enviar la portada aunque xcasper falle.
    const mId = String(consulta).match(/(?:v=|youtu\.be\/|shorts\/|embed\/|live\/)([A-Za-z0-9_-]{11})/)
    const videoIdQuery = mId ? mId[1] : (/^[A-Za-z0-9_-]{11}$/.test(String(consulta).trim()) ? String(consulta).trim() : "")
    try {
      const { xcasperMeta } = await import("../../lib/xcasper.js")
      const mx = await xcasperMeta(consulta)
      console.log(`[PLAY] busqueda xcasper keys: ${Object.keys(mx || {}).join(", ")}`)
      console.log(`[PLAY] busqueda xcasper completa: ${JSON.stringify(mx)}`)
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
      }
    } catch (e) {
      console.log(`[PLAY] xcasperMeta fallo: ${String(e?.message || e).slice(0, 120)}`)
    }
    // Si xcasper no dio metadata pero tenemos videoId, armar meta minima.
    if (!metaPrev && videoIdQuery) {
      metaPrev = {
        videoId: videoIdQuery,
        titulo: consulta,
        link: `https://www.youtube.com/watch?v=${videoIdQuery}`,
        miniatura: `https://i.ytimg.com/vi/${videoIdQuery}/mqdefault.jpg`,
        canal: "",
        duracion: 0,
        visitas: ""
      }
    }
    if (metaPrev) {
      await completarConYtDlp(metaPrev)
      const fichaPrev = mensajeDescarga(metaPrev)
      portadaEnviada = await enviarPortadaCompuesta(sock, m.chat, m.mensaje, metaPrev, "audio", fichaPrev)
      if (!portadaEnviada && fichaPrev) {
        try { await m.reply(fichaPrev); portadaEnviada = true } catch (e) { console.log(`[PLAY] m.reply fallo: ${String(e?.message || e).slice(0, 120)}`) }
      }
    }

    const { verificarAudio } = await import("../../lib/media-valida.js")
    const { obtenerCache, guardarCache } = await import("../../lib/cache-descargas.js")
    const { adquirirSlot } = await import("../../lib/cola-descargas.js")

    const botId = process.env.SUBBOT_NUM ? `subbot ${process.env.SUBBOT_NUM}` : "principal"
    const cacheId = metaPrev?.videoId || videoIdQuery || ""

    let elegido = null
    let bajado = null
    let desdeCache = false
    const cacheHit = cacheId ? obtenerCache(cacheId, "audio") : null
    if (cacheHit) {
      desdeCache = true
      const tmp = path.join(process.cwd(), `zenith_audio_cache_${Date.now()}.mp3`)
      fs.copyFileSync(cacheHit.archivo, tmp)
      archivoCrudo = tmp
      elegido = { archivo: tmp, meta: cacheHit.meta }
      bajado = { videoId: cacheHit.meta?.videoId || cacheId, titulo: cacheHit.meta?.titulo || consulta, meta: cacheHit.meta }
      console.log(`[PLAY] ${botId} salió de caché, tardó 0s`)
    } else {
      const slot = await adquirirSlot(botId)
      let ultimoErr = null
      try {
        for (let intento = 1; intento <= 3; intento++) {
          try {
            const t0 = Date.now()
            elegido = await porZetaCore(consulta)
            archivoCrudo = elegido.archivo
            bajado = { videoId: elegido.meta?.videoId || "", titulo: elegido.meta?.titulo || consulta, meta: elegido.meta }
            const vid = elegido.meta?.videoId || cacheId
            if (vid) guardarCache(vid, "audio", archivoCrudo, elegido.meta)
            console.log(`[PLAY] ${botId} intento ${intento} ok, tardó ${Math.round((Date.now() - t0) / 1000)}s`)
            ultimoErr = null
            break
          } catch (e) {
            ultimoErr = e
            console.log(`[PLAY] ${botId} intento ${intento} falló: ${String(e?.message || e).slice(0, 120)}`)
            if (intento < 3) await new Promise((r) => setTimeout(r, 2000 * intento))
          }
        }
        if (ultimoErr) throw ultimoErr
      } finally {
        slot()
      }
    }
    archivoLocal = await verificarAudio(await dejarAudio(archivoCrudo))

    let meta = bajado.meta || metaPrev || {
      videoId: bajado.videoId || "",
      titulo: bajado.titulo || consulta,
      link: bajado.videoId ? `https://www.youtube.com/watch?v=${bajado.videoId}` : "",
      miniatura: bajado.videoId ? `https://i.ytimg.com/vi/${bajado.videoId}/hqdefault.jpg` : ""
    }

    if (!portadaEnviada) {
      await completarConYtDlp(meta)
      const ficha = mensajeDescarga(meta)
      if (meta.videoId || meta.miniatura) {
        portadaEnviada = await enviarPortadaCompuesta(sock, m.chat, m.mensaje, meta, "audio", ficha)
      }
      if (!portadaEnviada && ficha) await m.reply(ficha)
    }

    const mimetype = mimetypeDe(archivoLocal)
    if (fs.statSync(archivoLocal).size > LIMITE_MEDIA) {
      await sock.sendMessage(
        m.chat,
        { document: { url: archivoLocal }, mimetype, fileName: `juviabot_audio${path.extname(archivoLocal) || ".mp3"}` },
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
    await m.reply("> ⋆｡°✩ 𝐉𝐮𝐯𝐢𝐚𝐁𝐨𝐭-𝐌𝐃 ✩°｡⋆ 💙\n> ╭─「 ❌ 𝐄𝐑𝐑𝐎𝐑 𝐄𝐍 𝐋𝐀 𝐃𝐄𝐒𝐂𝐀𝐑𝐆𝐀 」\n\n> No se pudo descargar 🩵\n> Probá de nuevo en un rato ✨")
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
      await m.reply(panel("¿QUÉ QUERÉS ESCUCHAR?", `> Uso de comando: \`${ctx.prefix}play\` + nombre o link\n> Ejemplo: *${ctx.prefix}play* una noche en Medellín`))
      return
    }

    m.reaccionar(["⏳", "🎧", "🔎"]).catch(() => {})

    await seguirHasta(bajarYEnviar(sock, m, consulta))
  }
}
