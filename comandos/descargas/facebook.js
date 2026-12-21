import fs from "fs"
import { panel } from "../../lib/handler.js"

const TIEMPO_INTENTO_MS = 45000
const ESPERA_INFO_MS = 8000
const UA_FB = "facebookexternalhit/1.1"
const UA_GBOT = "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"

// Corre una descarga con limite de tiempo. Si se agota, limpia el archivo que
// llegue tarde para no dejar basura ni seguir esperando al usuario.
async function intentarDescarga(fn, ms = TIEMPO_INTENTO_MS) {
  const tarea = Promise.resolve().then(fn)
  let temporizador = null
  const limite = new Promise((_, rechazar) => {
    temporizador = setTimeout(() => rechazar(new Error("tiempo agotado")), ms)
  })
  try {
    return await Promise.race([tarea, limite])
  } catch (error) {
    tarea
      .then((archivo) => {
        if (archivo) {
          try { fs.rmSync(archivo, { force: true }) } catch {}
        }
      })
      .catch(() => {})
    throw error
  } finally {
    clearTimeout(temporizador)
  }
}

function fmtDuracion(segundos) {
  const total = Math.max(0, Math.floor(Number(segundos) || 0))
  if (!total) return ""
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const p = (n) => String(n).padStart(2, "0")
  return h > 0 ? `${h}:${p(m)}:${p(s)}` : `${m}:${p(s)}`
}

function fmtNumero(valor) {
  const n = Number(valor) || 0
  if (n >= 1e9) return `${(n / 1e9).toFixed(1).replace(/\.0$/, "")}B`
  if (n >= 1e6) return `${(n / 1e6).toFixed(1).replace(/\.0$/, "")}M`
  if (n >= 1e3) return `${(n / 1e3).toFixed(1).replace(/\.0$/, "")}K`
  return String(Math.round(n))
}

function fmtFecha(epochSegundos) {
  const d = new Date(Number(epochSegundos) * 1000)
  if (Number.isNaN(d.getTime())) return ""
  const p = (n) => String(n).padStart(2, "0")
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`
}

function fmtPeso(bytes) {
  const n = Number(bytes) || 0
  if (n <= 0) return ""
  if (n >= 1024 * 1024 * 1024) return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} MB`
  if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${n} B`
}

function limpiarEntidades(texto) {
  return String(texto || "")
    .replace(/&#xa0;|&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#039;|&#39;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim()
}

function metaContenido(html, propiedad) {
  const re = new RegExp(`<meta[^>]+(?:property|name)=["']${propiedad}["'][^>]+content=["']([^"']*)["']`, "i")
  const m = String(html || "").match(re)
  return m ? limpiarEntidades(m[1]) : ""
}

// "68 mil reproducciones · 4129 reacciones | Vivi Perez on Reels" -> partes
function parsearTituloFb(titulo) {
  const datos = {}
  const partes = String(titulo || "").split("|")
  const autor = partes.length > 1 ? partes[partes.length - 1].trim() : ""
  if (autor) datos.autor = autor.replace(/\s+on\s+Reels$/i, "").replace(/\s+en\s+Reels$/i, "").trim()
  const resto = partes[0] || ""
  const num = (texto, patron) => {
    const m = texto.match(new RegExp(`([\\d.,]+)\\s*(mil|k|m|b)?\\s*${patron}`, "i"))
    if (!m) return 0
    const base = Number(m[1].replace(/\.(?=\d{3}\b)/g, "").replace(",", ".")) || 0
    const suf = String(m[2] || "").toLowerCase()
    if (suf === "mil" || suf === "k") return Math.round(base * 1000)
    if (suf === "m") return Math.round(base * 1000000)
    if (suf === "b") return Math.round(base * 1000000000)
    return Math.round(base)
  }
  const vistas = num(resto, "(?:reproducciones|visualizaciones|views)")
  const reacciones = num(resto, "(?:reacciones|reactions)")
  if (vistas > 0) datos.vistas = vistas
  if (reacciones > 0) datos.reacciones = reacciones
  return datos
}

// Lee la pagina publica de Facebook (og:title, og:url, og:image) para sacar
// autor, vistas, reacciones y el enlace original. Es rapida (~1 s) y va en
// paralelo con la descarga.
async function metaPaginaFb(link) {
  try {
    const r = await fetch(link, {
      redirect: "follow",
      signal: AbortSignal.timeout(ESPERA_INFO_MS),
      headers: { "User-Agent": UA_FB, "Accept-Language": "es-ES,es;q=0.9,en;q=0.8" }
    })
    if (!r.ok) return null
    const html = await r.text()
    const tituloOg = metaContenido(html, "og:title")
    const datos = parsearTituloFb(tituloOg)
    return {
      ...datos,
      enlace: metaContenido(html, "og:url"),
      miniatura: metaContenido(html, "og:image"),
      descripcion: metaContenido(html, "og:description")
    }
  } catch {
    return null
  }
}

// Con el bot de Google la pagina trae el JSON del video: fecha y conteos reales.
async function fechaPaginaFb(link) {
  try {
    const r = await fetch(link, {
      redirect: "follow",
      signal: AbortSignal.timeout(ESPERA_INFO_MS),
      headers: { "User-Agent": UA_GBOT, "Accept-Language": "es-ES,es;q=0.9,en;q=0.8" }
    })
    if (!r.ok) return null
    const html = await r.text()
    const m = html.match(/"publish_time":(\d{9,12})/)
    return {
      publicacion: m ? Number(m[1]) : 0,
      visitasExactas: Number((html.match(/"play_count":(\d+)/) || [])[1]) || 0,
      reaccionesExactas: Number((html.match(/"reaction_count":(\d+)/) || [])[1]) || 0
    }
  } catch {
    return null
  }
}

// Arma la ficha del video con diseno ErzaBot-MD. Muestra solo lo que hay.
export function captionFacebook({ zeta, pagina, fecha, peso, link }) {
  const filas = []
  const crudo = (etiqueta, valor) => {
    const texto = String(valor || "").replace(/\s+/g, " ").trim()
    if (texto) filas.push(`✦ ${etiqueta} › ${texto}`)
  }
  const titulo = zeta?.titulo || pagina?.descripcion || ""
  crudo("🎬 𝗧𝗶𝘁𝘂𝗹𝗼", titulo)
  crudo("👤 𝗔𝘂𝘁𝗼𝗿", pagina?.autor)
  crudo("🔗 𝗘𝗻𝗹𝗮𝗰𝗲", pagina?.enlace || link)
  const dur = fmtDuracion(zeta?.duracion)
  crudo("⏱️ 𝗗𝘂𝗿𝗮𝗰𝗶𝗼𝗻", dur)
  crudo("🎥 𝗖𝗮𝗹𝗶𝗱𝗮𝗱", zeta?.calidad ? zeta.calidad.toUpperCase() : "")
  crudo("📦 𝗣𝗲𝘀𝗼", fmtPeso(peso))
  const vistas = fecha?.visitasExactas || pagina?.vistas
  crudo("👀 𝗩𝗶𝘀𝘁𝗮𝘀", vistas ? fmtNumero(vistas) : "")
  const reacciones = fecha?.reaccionesExactas || pagina?.reacciones
  crudo("❤️ 𝗥𝗲𝗮𝗰𝗰𝗶𝗼𝗻𝗲𝘀", reacciones ? fmtNumero(reacciones) : "")
  crudo("📅 𝗙𝗲𝗰𝗵𝗮", fmtFecha(fecha?.publicacion))
  const cuerpo = filas.length ? filas.join("\n") : `✦ 🔗 𝗘𝗻𝗹𝗮𝗰𝗲 › ${link}`
  return [
    "╭──────────────────╮",
    "   🎬 𝗜𝗡𝗙𝗢 𝗗𝗘𝗟 𝗩𝗜𝗗𝗘𝗢",
    "╰──────────────────╯",
    "",
    cuerpo,
    "",
    "━━━━━━━━━━━━━━━━━",
    "🤖 𝗘𝗿𝘇𝗮𝗕𝗼𝘁-𝗠𝗗 • .fb"
  ].join("\n")
}

// Descarga videos de Facebook con ZETA-CORE, Nexury y la API propia. Cada plan
// tiene su propio limite para que el comando no supere el corte del handler.
export default {
  command: ["facebook", "fb"],
  category: "descargas",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Descarga un video de Facebook",
  async execute(sock, m, args, ctx) {
    const texto = String(args.join(" ") || "").trim()
    if (!texto) {
      await m.reply(panel("USO DEL COMANDO", `> Mandame el link:\n> *${ctx.prefix}facebook https://www.facebook.com/...*`))
      return
    }
    if (!/https?:\/\//i.test(texto)) {
      await m.reply(panel("ENLACE INVÁLIDO", "> Mandame un link de Facebook"))
      return
    }
    m.reaccionar(["⏳", "📥"]).catch(() => {})
    const infoPromesa = Promise.all([
      import("../../youtube.js")
        .then(({ zetaCoreFacebookInfo }) => zetaCoreFacebookInfo(texto))
        .catch(() => null),
      metaPaginaFb(texto),
      fechaPaginaFb(texto)
    ])
      .then(([zeta, pagina, fecha]) => ({ zeta, pagina, fecha }))
      .catch(() => ({ zeta: null, pagina: null, fecha: null }))
    let archivo = null
    try {
      try {
        const { zetaCoreFacebook } = await import("../../youtube.js")
        archivo = await intentarDescarga(() => zetaCoreFacebook(texto, `zenith_facebook_${Date.now()}`))
      } catch (eZeta) {
        console.log(`[FB] ZETA fallo: ${String(eZeta?.message || eZeta).slice(0, 140)}`)
      }
      if (!archivo) {
        try {
          const { nexuryVideoSocial } = await import("../../lib/nexury.js")
          archivo = await intentarDescarga(() => nexuryVideoSocial(texto))
        } catch (eNexury) {
          console.log(`[FB] Nexury fallo: ${String(eNexury?.message || eNexury).slice(0, 140)}`)
        }
      }
      if (!archivo) {
        try {
          const { customApiInfo, customApiDownloadUrl } = await import("../../youtube.js")
          if (customApiInfo()) {
            archivo = await intentarDescarga(() => customApiDownloadUrl(texto, "video", `zenith_facebook_${Date.now()}`))
          }
        } catch (eApi) {
          console.log(`[FB] API propia fallo: ${String(eApi?.message || eApi).slice(0, 140)}`)
        }
      }
      if (!archivo) throw new Error("sin video descargable")
      const vacio = new Promise((r) => setTimeout(() => r({ zeta: null, pagina: null, fecha: null }), ESPERA_INFO_MS))
      const info = await Promise.race([infoPromesa, vacio])
      let peso = 0
      try { peso = fs.statSync(archivo).size } catch {}
      const caption = captionFacebook({
        zeta: info?.zeta || null,
        pagina: info?.pagina || null,
        fecha: info?.fecha || null,
        peso,
        link: texto
      })
      await sock.sendMessage(
        m.chat,
        { video: fs.readFileSync(archivo), mimetype: "video/mp4", caption },
        { quoted: m.mensaje || undefined }
      )
      m.reaccionar(["✅"]).catch(() => {})
    } catch (error) {
      console.log(`[FB] fallo: ${String(error?.message || error).slice(0, 160)}`)
      await m.reply(panel("ERROR EN FACEBOOK", "❌ No se pudo descargar ese video.\n> Probá con otro link"))
      m.reaccionar(["❌"]).catch(() => {})
    } finally {
      if (archivo) {
        try { fs.rmSync(archivo, { force: true }) } catch {}
      }
    }
  }
}
