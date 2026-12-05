import fs from "fs"
import path from "path"
import { panel } from "../../lib/handler.js"
import { captionFicha } from "../../lib/legacy-bridge.js"

const LIMITE_VIDEO = 50 * 1024 * 1024
const LEYENDA_TIKTOK = "⋆ ୲୳ ⋆ EʀᴢᴀBᴏᴛ-MD/OFC ⋆ ୲୳ ⋆\n✧ ᴛɪᴋᴛᴏᴋ ✧"
const UA_TIKTOK = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"

function esEnlaceTiktok(texto) {
  return /(tiktok\.com|vm\.tiktok\.com|vt\.tiktok\.com)/i.test(String(texto || ""))
}

// Extrae la primera URL real de TikTok de un texto (puede venir rodeada de texto
// compartido, p. ej. de TikTok Lite). Prefiere URLs de video (vm./vt. o /video/)
// por encima de tiktok.com/tiktoklite.
function extraerEnlaceTiktok(texto) {
  const regex = /https?:\/\/(?:vm|vt|www)?\.?tiktok\.com\/[^\s"'<>()]+/gi
  const coincidencias = String(texto || "").match(regex) || []
  // recortar signos de cierre pegados al final
  const limpias = coincidencias
    .map((u) => u.replace(/["')\]}]+$/, ""))
    .filter((u) => !/tiktoklite/i.test(u) && !/\/explore\//i.test(u))
  if (limpias.length === 0) return ""
  const esVideo = (u) => /\/\/(vm|vt)\./i.test(u) || /\/video\//i.test(u)
  const video = limpias.find(esVideo)
  if (video) return video
  return limpias[0]
}

// Datos del video (creador, titulo, likes, visitas y duracion) para la ficha,
// mas los enlaces hd/sd del video o las fotos del post. tikwm es el respaldo
// que sigue sirviendo el archivo cuando el CDN de ZETA-CORE responde 403.
// Si el proveedor no responde, se sigue con la descarga y la leyenda normal.
async function metaTiktok(enlace) {
  try {
    const { default: axios } = await import("axios")
    const respuesta = await axios.get("https://www.tikwm.com/api/", {
      params: { url: enlace, hd: 1 },
      timeout: 15000,
      headers: {
        "user-agent": UA_TIKTOK,
        accept: "application/json",
        referer: "https://www.tikwm.com/"
      }
    })
    const datos = respuesta?.data?.data
    if (!datos || typeof datos !== "object") return null
    const autor = datos.author || {}
    const creador = autor.unique_id ? `@${String(autor.unique_id).replace(/^@/, "")}` : String(autor.nickname || "")
    const esUrl = (url) => typeof url === "string" && /^https?:\/\//.test(url)
    return {
      creador,
      titulo: String(datos.title || "").trim(),
      likes: Number(datos.digg_count) || 0,
      visitas: Number(datos.play_count) || 0,
      duracion: Number(datos.duration) || 0,
      link: String(datos.url || enlace),
      videos: [datos.hdplay, datos.play, datos.wmplay].filter(esUrl),
      imagenes: (Array.isArray(datos.images) ? datos.images : []).filter(esUrl)
    }
  } catch {
    return null
  }
}

// Baja un enlace de TikTok (video o foto) y devuelve la ruta del archivo.
async function descargarTiktok(url, extension, minimo) {
  const { default: axios } = await import("axios")
  const respuesta = await axios.get(url, {
    responseType: "arraybuffer",
    timeout: 90000,
    headers: { "user-agent": UA_TIKTOK, referer: "https://www.tiktok.com/", accept: "*/*" }
  })
  if (respuesta.status !== 200) throw new Error(`HTTP ${respuesta.status}`)
  const contenido = Buffer.from(respuesta.data)
  if (contenido.length < minimo) throw new Error("archivo vacío")
  // 0x3c es "<" y 0x7b es "{": pagina de error o JSON, no media
  if (contenido[0] === 0x3c || contenido[0] === 0x7b) throw new Error("la respuesta no es media válida")
  // validacion de firma magica
  const ext = String(extension || "").toLowerCase()
  if (ext === "mp4") {
    if (contenido.length < 8 || contenido.slice(4, 8).toString("latin1") !== "ftyp") throw new Error("la respuesta no es media válida")
  } else if (ext === "jpg" || ext === "jpeg") {
    if (contenido.length < 2 || contenido[0] !== 0xff || contenido[1] !== 0xd8) throw new Error("la respuesta no es media válida")
  } else {
    throw new Error("la respuesta no es media válida")
  }
  const destino = path.join(process.cwd(), `erzabot_tiktok_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${extension}`)
  fs.writeFileSync(destino, contenido)
  return destino
}

export default {
  command: ["tiktok", "tt", "ttdl"],
  category: "descargas",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Descarga videos o fotos de TikTok",
  async execute(sock, m, args, ctx) {
    const textoCrudo = String(args.join(" ") || "").trim()
    const enlace = extraerEnlaceTiktok(textoCrudo)
    if (!enlace) {
      if (!textoCrudo) {
        await m.reply(panel("USO DEL COMANDO", `> Pasame el link del video:\n> *${ctx.prefix}tiktok https://vm.tiktok.com/xxxx*`))
      } else {
        await m.reply(panel("ENLACE INVÁLIDO", "> Ese link no es de TikTok, mandame uno que empiece con tiktok.com"))
      }
      return
    }
    if (!esEnlaceTiktok(enlace)) {
      await m.reply(panel("ENLACE INVÁLIDO", "> Ese link no es de TikTok, mandame uno que empiece con tiktok.com"))
      return
    }

    m.reaccionar(["⏳", "📥"]).catch(() => {})
    const { removeFile } = await import("../../downloader.js")
    const archivosTemporales = []

    try {
      await m.reply(panel("DESCARGANDO", "> ⏳ Bajando el contenido de TikTok..."))

      const meta = await metaTiktok(enlace)
      const ficha = (meta && captionFicha(meta, "tiktok")) || LEYENDA_TIKTOK

      const { zetaCoreTiktok, customApiInfo, customApiDownloadUrl } = await import("../../youtube.js")
      let archivo = null
      const fotos = []

      const tieneFotos = (meta?.imagenes || []).length > 0

      // Posts de fotos: priorizar flujo de fotos por encima de meta.videos
      if (tieneFotos) {
        for (const directo of (meta?.imagenes || []).slice(0, 10)) {
          try {
            fotos.push(await descargarTiktok(directo, "jpg", 2000))
          } catch {}
        }
      }

      // Solo tratar meta.videos como video si no hay fotos (o no se pudieron bajar)
      if (fotos.length === 0) {
        for (const directo of meta?.videos || []) {
          try {
            archivo = await descargarTiktok(directo, "mp4", 10240)
            break
          } catch {
            archivo = null
          }
        }

        if (!archivo) {
          try {
            archivo = await zetaCoreTiktok(enlace, `zenith_tiktok_${Date.now()}`)
          } catch (error) {
            archivo = null
          }
        }

        if (!archivo && customApiInfo()) {
          try {
            archivo = await customApiDownloadUrl(enlace, "video", `zenith_tiktok_${Date.now()}`)
          } catch {
            archivo = null
          }
        }

        // fallback fotos si no se consiguio video
        if (!archivo) {
          for (const directo of (meta?.imagenes || []).slice(0, 10)) {
            try {
              fotos.push(await descargarTiktok(directo, "jpg", 2000))
            } catch {}
          }
        }
      }

      if (fotos.length > 0) {
        archivosTemporales.push(...fotos)
        for (const [i, foto] of fotos.entries()) {
          await sock.sendMessage(
            m.chat,
            { image: fs.readFileSync(foto), caption: i === 0 ? ficha : undefined },
            { quoted: m.mensaje || undefined }
          )
          await sock.sendMessage(
            m.chat,
            {
              document: { url: foto },
              mimetype: "image/jpeg",
              fileName: `erzabot_tiktok_${i + 1}.jpg`,
              caption: undefined
            },
            { quoted: m.mensaje || undefined }
          )
        }
        m.reaccionar(["✅"]).catch(() => {})
        return
      }

      if (archivo) {
        archivosTemporales.push(archivo)
        const tamano = fs.statSync(archivo).size
        if (tamano > LIMITE_VIDEO) {
          await sock.sendMessage(
            m.chat,
            {
              document: { url: archivo },
              mimetype: "video/mp4",
              fileName: "erzabot_tiktok.mp4",
              caption: ficha
            },
            { quoted: m.mensaje || undefined }
          )
        } else {
          await sock.sendMessage(
            m.chat,
            { video: fs.readFileSync(archivo), mimetype: "video/mp4", caption: ficha },
            { quoted: m.mensaje || undefined }
          )
        }
        m.reaccionar(["✅"]).catch(() => {})
        return
      }

      await m.reply(panel("SIN CONTENIDO", "> No pude descargar el video de TikTok (probá con otro link)"))
      m.reaccionar(["❌"]).catch(() => {})
      return
    } catch (error) {
      await m.reply(
        panel(
          "ERROR EN TIKTOK",
          `> ❌ ${String(error?.message || error).slice(0, 240)}\n> Verificá que el link funcione y probá de nuevo`
        )
      )
    } finally {
      for (const archivo of archivosTemporales) {
        try {
          removeFile(archivo)
        } catch {}
      }
    }
  }
}
