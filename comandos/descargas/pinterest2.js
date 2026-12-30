import { panel, reaccionar, removeFile, sendAlbumVideos, isNsfwText, elegirSimbolos, estilizarLetra, pinSearchCooldown } from "../../lib/legacy-bridge.js"
import { buscarPinterest, buscarVideosPinterest, mediaDeLinkPinterest, bajarItemPinterest, esLinkPinterest } from "../../lib/pinterest-media.js"
import { verificarVideo } from "../../lib/media-valida.js"

// Version de solo videos de .pinterest. Se buscan mas pines y se dejan
// unicamente los videos, porque WhatsApp acepta hasta 10 por album.
const BUSCAR_HASTA = 30
const MAX_VIDEOS = 8

export default {
  command: ["pinterest2", "pins2"],
  category: "descargas",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Busca y descarga solo los videos de Pinterest",
  async execute(sock, m, args, ctx) {
    const msg = m.mensaje || { key: m.key, message: {} }
    const from = m.chat
    const reply = (texto, extra) => m.reply(texto, extra)
    const pinQuery = String(args.join(" ") || "").trim().slice(0, 200)

    if (!pinQuery) {
      await reply("🎬 Escribí qué videos querés buscar:\n#pinterest2 gatos jugando\n\nTambién sirve un link de Pinterest:\n#pinterest2 https://www.pinterest.com/pin/123456789/")
      return
    }
    const esLink = esLinkPinterest(pinQuery)
    if (!esLink && isNsfwText(pinQuery)) {
      await reply("⚠️ No puedo buscar contenido +18, explícito o violento. Probá con otra búsqueda.")
      return
    }
    const pinTs = Date.now()
    if (pinTs - (pinSearchCooldown.get(from) || 0) < 8000) {
      await reply("⏳ Esperá unos segundos entre búsquedas.")
      return
    }
    pinSearchCooldown.set(from, pinTs)

    const [sPin1, sPin2] = elegirSimbolos(2)
    await reply(`${sPin1} \u0f3a ݁⋆ ۶ৎ ݁˖ . ݁ ᥫ᭡ ⋆࣪ ִֶָ ݁. ♱ \u0f3b\n\n${estilizarLetra(esLink ? "Descargando el video..." : "Buscando solo videos...")} \u27e1 ݁⋆\n\n${sPin2} \u300c ${pinQuery.slice(0, 80)} \u300d \u02da \u0d18\u29cb\u22c6`)

    try {
      // 1) Primero se busca en la pestaña de videos de Pinterest. Si sale poco,
      // se buscan pines normales y se dejan solo los que tienen video mp4.
      const soloVideos = (lista) =>
        (lista || []).filter((i) => i?.tipo === "video" && i.url && !isNsfwText(i.titulo))
      let items = []
      if (esLink) {
        try {
          items = soloVideos(await mediaDeLinkPinterest(pinQuery, MAX_VIDEOS))
        } catch (pinError) {
          console.log("pins2: Pinterest no respondió →", pinError?.message || pinError)
        }
      } else {
        try {
          items = soloVideos(await buscarVideosPinterest(pinQuery, MAX_VIDEOS))
        } catch (pinError) {
          console.log(`pins2: la pestaña de videos falló →`, pinError?.message || pinError)
        }
        if (items.length < 3) {
          try {
            items = soloVideos(await buscarPinterest(`${pinQuery} video`, BUSCAR_HASTA))
          } catch (pinError) {
            console.log(`pins2: Pinterest no respondió →`, pinError?.message || pinError)
          }
        }
      }
      items = items.slice(0, MAX_VIDEOS)
      if (!items.length) {
        await reply(
          esLink
            ? "😐 Ese pin no tiene video. Probá con otro o usá #pin para fotos."
            : `😐 No encontré videos de Pinterest para "${pinQuery}". Probá con otras palabras o usá #pin para fotos.`
        )
        return
      }

      // 2) Descarga y revisión de cada video antes de mandarlo.
      const bajados = []
      for (const item of items) {
        try {
          const bajado = await bajarItemPinterest(item)
          try {
            await verificarVideo(bajado.file)
          } catch (videoError) {
            removeFile(bajado.file)
            throw videoError
          }
          bajados.push({ ...bajado, caption: "" })
        } catch (itemError) {
          console.log(`pins2: video no se pudo bajar (${String(item.url).slice(0, 60)}) →`, itemError?.message || itemError)
        }
      }
      if (!bajados.length) {
        await reply("⚠️ No pude descargar los videos. Probá de nuevo en un rato.")
        return
      }

      // 3) Envío: álbum de videos y, si falla, de a uno.
      let enviados = 0
      try {
        await sendAlbumVideos(sock, from, bajados)
        enviados = bajados.length
      } catch (albumError) {
        console.log("pins2: álbum no soportado, mandando de a uno →", albumError?.message || albumError)
        for (const item of bajados) {
          try {
            await sock.sendMessage(from, { video: { url: item.file }, mimetype: "video/mp4" }, { quoted: msg })
            enviados++
          } catch (sendError) {
            console.log("pins2: error al enviar →", sendError?.message || sendError)
          }
        }
      }
      for (const item of bajados) removeFile(item.file)

      if (enviados) {
        reaccionar(sock, from, msg, ["✅"]).catch(() => {})
      } else {
        await reply("⚠️ Pinterest dio los videos pero WhatsApp no los pudo enviar. Probá otra búsqueda.")
      }
    } catch (e) {
      await reply(panel("ERROR EN PINTEREST2", `> La búsqueda falló.\n> Motivo técnico: ${String(e?.message || e).slice(0, 150)}`))
    }
  }
}
