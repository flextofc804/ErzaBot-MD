import fs from "fs"
import path from "path"
import { panel } from "../../lib/handler.js"
import { captionFicha } from "../../lib/legacy-bridge.js"

const LIMITE_VIDEO = 50 * 1024 * 1024
const LEYENDA_TIKTOK = "⋆ ୲୳ ⋆ ᴇʀᴢᴀʙᴏᴛ-ᴍᴅ/OFC ⋆ ୲୳ ⋆\n✧ ᴛɪᴋᴛᴏᴋ ✧"
const UA_TIKTOK = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"

function esEnlaceTiktok(texto) {
  return /(tiktok\.com|vm\.tiktok\.com|vt\.tiktok\.com)/i.test(String(texto || ""))
}

// Los mensajes compartidos llegan con texto de mas ("Esta publicacion se ha
// compartido a traves de TikTok Lite...") y hasta con una SEGUNDA URL. Se extrae
// la primera URL real de TikTok y se ignora la de tiktoklite/explore.
function extraerEnlaceTiktok(texto) {
  const coincidencias = String(texto || "").match(/https?:\/\/(?:vm|vt|www)?\.?tiktok\.com\/[^\s"'<>()]+/gi) || []
  for (const cruda of coincidencias) {
    const limpia = cruda.replace(/[.,;:)\]}'"\u00bb]+$/, "")
    if (/tiktoklite|\/explore\//i.test(limpia)) continue
    return limpia
  }
  return ""
}

// Datos del video (creador, titulo, likes, visitas y duracion) para la ficha,
// mas los enlaces hd/sd del video o las fotos del post. tikwm es el respaldo
// que sigue sirviendo el archivo cuando el CDN de ZETA-CORE responde 403.
// Si el proveedor no responde, se sigue con la descarga y la leyenda normal.
async function metaTiktok(enlace) {
  const { default: axios } = await import("axios")
  const pedir = async () => {
    const respuesta = await axios.get("https://www.tikwm.com/api/", {
      params: { url: enlace, hd: 1 },
      timeout: 15000,
      headers: {
        "user-agent": UA_TIKTOK,
        accept: "application/json",
        referer: "https://www.tikwm.com/"
      }
    })
    return { datos: respuesta?.data?.data, msg: String(respuesta?.data?.msg || "") }
  }
  // tikwm a veces responde "Url parsing is failed" o vacio para links validos
  // (rate limit de su lado). Con 2 reintentos cortos se evitan los falsos
  // "SIN CONTENIDO" que solo fueron un tirón de tikwm.
  let linkMuerto = false
  for (let intento = 1; intento <= 3; intento++) {
    try {
      const { datos, msg: msgTikwm } = await pedir()
      if (!datos || typeof datos !== "object") {
        // "Url parsing is failed" con un link bien formado = la publicacion
        // no existe mas (borrada/expirada): TikTok redirige el link a su
        // portada y tikwm no puede parsearla.
        if (/url parsing/i.test(msgTikwm)) linkMuerto = true
        continue
      }
      const autor = datos.author || {}
      const esUrl = (url) => typeof url === "string" && /^https?:\/\//.test(url)
      const ficha = {
        creador: autor.unique_id ? `@${String(autor.unique_id).replace(/^@/, "")}` : String(autor.nickname || ""),
        titulo: String(datos.title || "").trim(),
        likes: Number(datos.digg_count) || 0,
        visitas: Number(datos.play_count) || 0,
        duracion: Number(datos.duration) || 0,
        link: String(datos.url || enlace),
        videos: [datos.hdplay, datos.play, datos.wmplay].filter(esUrl),
        imagenes: (Array.isArray(datos.images) ? datos.images : []).filter(esUrl)
      }
      return { meta: ficha, linkMuerto: false }
    } catch {}
    if (intento < 3) await new Promise((r) => setTimeout(r, 1500))
  }
  return { meta: null, linkMuerto }
}

// Ficha y enlaces desde Nexury (la misma API que .play y .play2).
async function metaTiktokNexury(enlace) {
  try {
    const { claveNexury } = await import("../../lib/nexury.js")
    const clave = claveNexury()
    if (!clave) return null
    const r = await fetch(`https://api.nexurywa.xyz/api/tiktok?url=${encodeURIComponent(enlace)}&key=${encodeURIComponent(clave)}`, {
      headers: { "X-API-Key": clave, Accept: "application/json", "User-Agent": "JuviaBot/1.0" },
      signal: AbortSignal.timeout(60000)
    })
    const json = await r.json()
    const d = json?.data || json
    if (!d || typeof d !== "object" || json?.status === false) return null
    const links = d.links || {}
    const esUrl = (u) => typeof u === "string" && /^https?:\/\//.test(u)
    const videos = [links.hd, links.sd, links.wm, d.video, d.play].filter(esUrl)
    const imagenes = (Array.isArray(d.images) ? d.images : []).filter(esUrl)
    if (!videos.length && !imagenes.length) return null
    return {
      creador: d.author?.username ? `@${String(d.author.username).replace(/^@/, "")}` : String(d.author?.nickname || ""),
      titulo: String(d.title || "").trim(),
      likes: Number(d.stats?.likes) || 0,
      visitas: Number(d.stats?.views) || 0,
      duracion: Number(d.duration) || 0,
      link: String(d.url || enlace),
      videos,
      imagenes
    }
  } catch (e) {
    console.log(`[TIKTOK] Nexury fallo: ${String(e?.message || e).slice(0, 120)}`)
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
  // Firma magica: un MP3 (ID3) o un JPEG disfrazado pasaban este punto y WhatsApp
  // no puede reproducirlos. MP4 real = "ftyp" en bytes 4..8. JPEG real = FF D8.
  if (extension === "mp4" && contenido.slice(4, 8).toString("latin1") !== "ftyp") throw new Error("la respuesta no es un video MP4 válido")
  if (extension === "jpg" && !(contenido[0] === 0xff && contenido[1] === 0xd8)) throw new Error("la respuesta no es una imagen válida")
  const destino = path.join(process.cwd(), `juvia_tiktok_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${extension}`)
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
  description: "Descarga videos o fotos de TikTok (Nexury)",
  async execute(sock, m, args, ctx) {
    const texto = String(args.join(" ") || "").trim()
    if (!texto) {
      await m.reply(panel("¿QUÉ VIDEO BAJAMOS?", `> Uso de comando: \`${ctx.prefix}tiktok\` + link\n> Ejemplo: *${ctx.prefix}tiktok* https://vm.tiktok.com/xxxx`))
      return
    }
    const enlace = extraerEnlaceTiktok(texto)
    if (!enlace || !esEnlaceTiktok(enlace)) {
      await m.reply(panel("ENLACE INVÁLIDO", "> Ese link no es de TikTok, mandame uno que empiece con tiktok.com"))
      return
    }

    m.reaccionar(["⏳", "📥"]).catch(() => {})
    const { removeFile } = await import("../../downloader.js")
    const archivosTemporales = []

    try {
      let meta = await metaTiktokNexury(enlace)
      let linkMuerto = false
      if (!meta) {
        const r = await metaTiktok(enlace)
        meta = r.meta
        linkMuerto = r.linkMuerto
      }
      const ficha = (meta && captionFicha(meta, "tiktok")) || LEYENDA_TIKTOK

      const { customApiInfo, customApiDownloadUrl } = await import("../../youtube.js")
      let archivo = null
      const fotos = []

      // Posts de FOTOS con música: tikwm devuelve en play/hdplay el MP3 de la
      // música del post, no un video. Si hay imágenes, las fotos van PRIMERO;
      // los "videos" quedan como último respaldo (con la firma mágica, un MP3
      // se descarta solo y no llega jamás al usuario como video).
      const esPostDeFotos = (meta?.imagenes?.length || 0) > 0

      if (esPostDeFotos) {
        for (const directo of (meta?.imagenes || []).slice(0, 10)) {
          try {
            fotos.push(await descargarTiktok(directo, "jpg", 2000))
          } catch {}
        }
      }

      if (!fotos.length) {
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
            const { nexuryVideoSocial } = await import("../../lib/nexury.js")
            archivo = await nexuryVideoSocial(enlace)
          } catch {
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
      }

      if (fotos.length > 0) {
        archivosTemporales.push(...fotos)
        for (const [i, foto] of fotos.entries()) {
          // Vista previa en el chat (WhatsApp la re-comprime siempre)
          await sock.sendMessage(
            m.chat,
            { image: fs.readFileSync(foto), caption: i === 0 ? ficha : undefined },
            { quoted: m.mensaje || undefined }
          )
          // Calidad ORIGINAL sin compresion: la misma foto como documento
          await sock.sendMessage(
            m.chat,
            {
              document: { url: foto },
              mimetype: "image/jpeg",
              fileName: `juvia_tiktok_${i + 1}.jpg`,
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
              fileName: "juvia_tiktok.mp4",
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
        // Audio del video (igual que .ig)
        try {
          const { execFile } = await import("child_process")
          const { promisify } = await import("util")
          const exec = promisify(execFile)
          const ffmpegBin = (await import("ffmpeg-static")).default
          const audioPath = String(archivo).replace(/\.[^.]+$/, "") + "_audio.mp3"
          await exec(ffmpegBin, ["-y", "-i", archivo, "-vn", "-c:a", "libmp3lame", "-q:a", "4", audioPath], { timeout: 120000 })
          if (fs.existsSync(audioPath) && fs.statSync(audioPath).size > 1024) {
            const abuf = fs.readFileSync(audioPath)
            await sock.sendMessage(m.chat, { audio: abuf, mimetype: "audio/mpeg", ptt: false }, { quoted: m.mensaje || undefined })
          }
          try { fs.unlinkSync(audioPath) } catch {}
        } catch (eAudio) {
          console.log("[TIKTOK] audio extra fallo: " + String(eAudio && eAudio.message || eAudio).slice(0, 120))
        }
        m.reaccionar(["✅"]).catch(() => {})
        return
      }

      if (linkMuerto) {
        await m.reply(
          panel(
            "EL LINK ESTÁ CAÍDO O EXPIRÓ",
            "> Ese link ya no apunta a ninguna publicación (la borraron o el enlace expiró).\n> Compartí el post de nuevo desde la app y mandame el link nuevo"
          )
        )
      } else {
        await m.reply(panel("SIN CONTENIDO", "> No pude descargar el video de TikTok (probá con otro link)"))
      }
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
