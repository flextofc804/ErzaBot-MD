import fs from "fs"
import { panel } from "../../lib/handler.js"
import { captionFicha } from "../../lib/legacy-bridge.js"

const TIEMPO_INTENTO_MS = 45000
const ESPERA_INFO_MS = 5000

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

// Pide la ficha del video a ZETA-CORE y a Nexury al mismo tiempo. Va en
// paralelo con la descarga: si tarda o falla, el video sale igual.
function pedirInfo(texto) {
  return Promise.all([
    import("../../youtube.js")
      .then(({ zetaCoreFacebookInfo }) => zetaCoreFacebookInfo(texto))
      .catch(() => null),
    import("../../lib/nexury.js")
      .then(({ nexuryInfoSocial }) => nexuryInfoSocial(texto))
      .catch(() => null)
  ])
    .then(([zf, nx]) => ({ zf, nx }))
    .catch(() => ({ zf: null, nx: null }))
}

// Arma la ficha del video para el pie de foto. Si no hay ningun dato, devuelve
// un texto simple.
function captionFacebook({ zf, nx }, link) {
  const meta = { link }
  if (nx?.creador) meta.canal = nx.creador
  const titulo = nx?.titulo || zf?.titulo || (nx?.descripcion ? nx.descripcion.slice(0, 90) : "")
  if (titulo) meta.titulo = titulo
  const duracion = Number(nx?.duracion) || Number(zf?.duracion) || 0
  if (duracion > 0) meta.duracion = duracion
  if (zf?.calidad) meta.calidad = zf.calidad.toUpperCase()
  if (nx?.publicacion) meta.publicacion = nx.publicacion
  if (nx?.visitas) meta.visitas = nx.visitas
  if (nx?.likes) meta.likes = nx.likes
  if (nx?.descripcion) meta.descripcion = nx.descripcion
  return captionFicha(meta, "facebook") || "୲୳ EʀᴢᴀBᴏᴛ-MD/OFC - Facebook"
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
    const infoPromesa = pedirInfo(texto)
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
      const espera = new Promise((r) => setTimeout(() => r({ zf: null, nx: null }), ESPERA_INFO_MS))
      const info = await Promise.race([infoPromesa, espera])
      const caption = captionFacebook(info || {}, texto)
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
