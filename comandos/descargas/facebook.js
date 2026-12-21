import fs from "fs"
import { panel } from "../../lib/handler.js"

const TIEMPO_INTENTO_MS = 45000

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
      await sock.sendMessage(
        m.chat,
        { video: fs.readFileSync(archivo), mimetype: "video/mp4" },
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
