import fs from "fs"
import path from "path"
import { panel } from "../../lib/handler.js"
import { seguirHasta } from "../../lib/tarea-larga.js"

function panelGrande(nombre, tamano, link) {
  const num = Number(tamano || 0)
  const tamanoTxt = num > 0 ? `${(num / (1024 * 1024 * 1024)).toFixed(2)} GB` : "más de 2 GB"
  return [
    "┌─💙 𝗝𝗨𝗩𝗜𝗔𝗕𝗢𝗧-𝗠𝗗",
    "├ 📁 𝗠𝗘𝗗𝗜𝗔𝗙𝗜𝗥𝗘",
    `├ ✦ Archivo: ${nombre}`,
    `├ ✦ Tamaño: ${tamanoTxt}`,
    "├",
    "├ ⚠️ Es muy grande para enviarlo por WhatsApp (máximo 2 GB)",
    "├ ✦ Descárgalo desde aquí:",
    `├ ${link}`,
    "└─⬇️ 𝗝𝗨𝗩𝗜𝗔𝗕𝗢𝗧-𝗠𝗗"
  ].join("\n")
}

function mimetypeDe(nombre) {
  const ext = path.extname(String(nombre || "")).toLowerCase()
  const mapa = {
    ".mp4": "video/mp4",
    ".mkv": "video/x-matroska",
    ".mp3": "audio/mpeg",
    ".ogg": "audio/ogg",
    ".wav": "audio/wav",
    ".zip": "application/zip",
    ".rar": "application/vnd.rar",
    ".7z": "application/x-7z-compressed",
    ".apk": "application/vnd.android.package-archive",
    ".pdf": "application/pdf",
    ".txt": "text/plain",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".gif": "image/gif",
    ".webp": "image/webp"
  }
  return mapa[ext] || "application/octet-stream"
}

// Log de avance: cada 30 segundos o cada 10%, lo que pase primero.
function crearProgreso() {
  const fmt = (bytes) => {
    if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
    return `${Math.round(bytes / (1024 * 1024))} MB`
  }
  let ultimoLog = 0
  let ultimoPct = 0
  let inicio = 0
  return (recibido, total, nombre) => {
    const ahora = Date.now()
    if (!inicio) inicio = ahora
    const pct = total ? Math.floor((recibido / total) * 100) : 0
    const pasoPct = pct - ultimoPct >= 10
    const paso30s = ultimoLog > 0 && ahora - ultimoLog >= 30000
    if (ultimoLog && !pasoPct && !paso30s) return
    if (!ultimoLog && pct < 10) return
    ultimoLog = ahora
    ultimoPct = pct
    const vel = recibido / Math.max(1, (ahora - inicio) / 1000) / (1024 * 1024)
    const totalTxt = total ? fmt(total) : "?"
    console.log(`[MF] descargando ${nombre || "archivo"}: ${fmt(recibido)} de ${totalTxt} (${pct}%) - ${Math.round(vel)} MB/s`)
  }
}

const ERROR_TAMANO = /greater than 2 GiB|too large|ERR_FS_FILE_TOO_LARGE|exceeded.*size|size.*limit|max.*size/i

export default {
  command: ["mediafire", "mf"],
  category: "descargas",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Descargar archivos de MediaFire",
  async execute(sock, m, args, ctx) {
    const link = args.join(" ").trim()
    if (!link) {
      await m.reply(
        panel(
          "¿QUÉ ARCHIVO BAJAMOS?",
          `> Uso de comando: \`${ctx.prefix}mediafire\` + link\n> Ejemplo: *${ctx.prefix}mediafire* https://www.mediafire.com/file/...`
        )
      )
      return
    }

    // El panel se manda directo (sin m.reply) para que salga limpio, sin el
    // envoltorio de "¿QUÉ ARCHIVO BAJAMOS?".
    const enviarPanel = async (texto) => {
      await sock.sendMessage(m.chat, { text: texto }, { quoted: m.mensaje || undefined }).catch(() => {})
    }

    const tarea = (async () => {
      m.reaccionar(["⏳", "📥"]).catch(() => {})
      let r = null
      let etapa = "descarga"
      try {
        console.log(`[MF] buscando link: ${link}`)
        // Scraping clasico de MediaFire: la pagina del archivo contiene el link directo.
        const respuesta = await fetch(link, { headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36" }, signal: AbortSignal.timeout(60000) })
        if (!respuesta.ok) throw new Error(`HTTP ${respuesta.status}`)
        const html = await respuesta.text()
        const mDirecto = html.match(/href="(https:\/\/download\d+\.mediafire\.com\/[^"]+)"/i)
        if (!mDirecto) throw new Error("no se encontro el enlace de descarga de MediaFire")
        const directo = mDirecto[1]
        const mNombre = html.match(/<title>([^<]+)<\/title>/i)
        const nombreScraped = mNombre ? mNombre[1].replace(/\s*-\s*MediaFire.*$/i, "").trim() : "archivo_mediafire"
        r = { descarga: directo, nombre: nombreScraped || "archivo_mediafire", tamano: 0, grande: false, link: directo }
        const nombre = r.nombre || "archivo_mediafire"
        if (r.grande || Number(r.tamano || 0) > 2 * 1024 * 1024 * 1024) {
          const gb = (Number(r.tamano || 0) / (1024 * 1024 * 1024)).toFixed(2)
          console.log(`[MF] archivo de ${gb} GB (más de 2 GB): no se descarga, se manda el link directo`)
          await enviarPanel(panelGrande(nombre, r.tamano, r.descarga || r.link || link))
          m.reaccionar(["📥"]).catch(() => {})
          return
        }
        etapa = "subida"
        console.log(`[MF] descarga lista, subiendo a WhatsApp...`)
        const tEnvio = Date.now()
        await sock.sendMessage(
          m.chat,
          {
            document: { url: r.descarga || r.archivo },
            mimetype: mimetypeDe(nombre),
            fileName: nombre
          },
          { quoted: m.mensaje || undefined }
        )
        console.log(`[MF] enviado ok (${Math.round((Date.now() - tEnvio) / 1000)}s)`)
        m.reaccionar(["✅"]).catch(() => {})
      } catch (e) {
        const textoError = String(e?.message || e)
        console.log(`[MF] fallo en la ${etapa}: ${textoError.slice(0, 200)}`)
        const nombre = r?.nombre || (() => {
          const trozo = link.split("?")[0].split("/")
          return decodeURIComponent(trozo[trozo.length - 2] || "archivo_mediafire")
        })()
        // Plan B: si falla la subida (por ejemplo "Media upload failed on all
        // hosts") o el tamaño, se manda el panel con el link directo.
        if (etapa === "subida" || ERROR_TAMANO.test(textoError)) {
          await enviarPanel(panelGrande(nombre, r?.tamano || 0, r?.descarga || r?.link || link))
          m.reaccionar(["📥"]).catch(() => {})
          return
        }
        m.reaccionar(["❌"]).catch(() => {})
        await m.reply(
          panel(
            "ERROR MEDIAFIRE",
            `> No se pudo descargar ese archivo de MediaFire\n> ${String(e?.message || "Probá de nuevo").slice(0, 140)}`
          )
        )
      } finally {
        if (r?.archivo) {
          try { fs.rmSync(r.archivo, { force: true }) } catch {}
        }
      }
    })()

    // Igual que .play2: el manejador corta a los 3 min, asi que se espera un
    // rato y la descarga sigue sola en segundo plano (ella misma responde).
    await seguirHasta(tarea)
  }
}
