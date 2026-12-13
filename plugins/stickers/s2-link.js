// .s2 con link: baja el video de TikTok, Instagram, Facebook, X o YouTube.
// Devuelve { buffer, linkSocial } y nunca tira: si todo falla, buffer va null.
//
// Orden: NEXURY (si hay key) -> zeta-core -> scraping directo -> xcasper
// (YouTube, gratis y sin key) -> descarga propia del bot (solo YouTube) ->
// fetch directo (otros links).

import fs from "fs"

function borrar(f) {
  try {
    if (f && fs.existsSync(f)) fs.unlinkSync(f)
  } catch {}
}

const ES_YOUTUBE = /(youtube\.com|youtu\.be)/i
const ES_SOCIAL = /(tiktok\.com|instagram\.com|facebook\.com|fb\.watch|twitter\.com|x\.com)/i

// 1) NEXURY: entrega el mp4 del CDN sin depender de zeta-core.
async function deNexury(url) {
  const { nexuryListo, nexuryVideoSocial, nexuryYoutube } = await import("../../lib/nexury.js")
  if (!nexuryListo()) return null
  if (ES_YOUTUBE.test(url)) {
    const r = await nexuryYoutube(url, "video")
    return r.archivo
  }
  return await nexuryVideoSocial(url)
}

// 2) ZETA-CORE (el fetch directo devuelve el HTML de TikTok/IG y ffmpeg falla
// con "Invalid data").
async function deZeta(url) {
  const yt = await import("../../youtube.js")
  let archivo = null
  if (/tiktok\.com/i.test(url)) archivo = await yt.zetaCoreTiktok(url, `s2_tt_${Date.now()}`)
  else if (/instagram\.com/i.test(url)) archivo = await yt.zetaCoreInstagram(url, `s2_ig_${Date.now()}`)
  else if (/facebook\.com|fb\.watch/i.test(url)) archivo = await yt.zetaCoreFacebook(url, `s2_fb_${Date.now()}`)
  else archivo = await yt.zetaCoreX(url, `s2_x_${Date.now()}`)
  if (archivo?.tipo === "album" && Array.isArray(archivo.items)) {
    const primero = archivo.items.find((it) => it.tipo === "video") || archivo.items[0] || null
    for (const it of archivo.items) if (it !== primero) borrar(it.file)
    archivo = primero?.file || null
  } else if (archivo?.file) {
    archivo = archivo.file
  }
  return archivo || null
}

// 3) scraping local de reserva: resuelve los links cortos (vt.tiktok.com) y
// baja el mp4 real directo del CDN.
async function deScraping(url) {
  const dl = await import("../../downloader.js")
  if (/tiktok\.com/i.test(url)) {
    const tt = await dl.tiktokDownload(url)
    if (tt?.type === "video" && tt.file) return tt.file
  } else if (/instagram\.com/i.test(url)) {
    const ig = await dl.instagramDownload(url)
    if (ig?.type === "video" && ig.file) return ig.file
  }
  return null
}

// 4) YouTube con la API gratuita xcasper (funciona aunque YouTube bloquee la
// IP del hosting; entrega el mp4 ya listo).
async function deXcasper(url) {
  const yt = await import("../../youtube.js")
  const { xcasperDescargar, videoIdDe } = await import("../../lib/xcasper.js")
  const idVideo = videoIdDe(url) || (await yt.resolveVideo(url))
  if (!idVideo) return null
  const r = await xcasperDescargar(idVideo, "video")
  return r.archivo
}

// 5) YouTube sin API: descarga directa del propio bot (InnerTube).
async function deYoutubePropio(url) {
  const yt = await import("../../youtube.js")
  const { descargarPropio } = await import("../../lib/descarga-propia.js")
  const idVideo = await yt.resolveVideo(url)
  if (!idVideo) return null
  const r = await descargarPropio(idVideo, "video")
  return r.archivo
}

export async function videoDeLink(ctx, urlVideo) {
  const esYouTube = ES_YOUTUBE.test(urlVideo)
  const esSocial = ES_SOCIAL.test(urlVideo)
  let buffer = null

  if (esSocial || esYouTube) {
    const planes = [
      ["Nexury", () => deNexury(urlVideo)],
      ...(esSocial
        ? [
            ["zeta-core", () => deZeta(urlVideo)],
            ["scraping directo", () => deScraping(urlVideo)]
          ]
        : []),
      ...(esYouTube
        ? [
            ["xcasper", () => deXcasper(urlVideo)],
            ["descarga propia", () => deYoutubePropio(urlVideo)]
          ]
        : [])
    ]
    for (const [nombre, plan] of planes) {
      try {
        const archivo = await plan()
        if (!archivo) continue
        buffer = fs.readFileSync(archivo)
        borrar(archivo)
        if (buffer?.length) break
        buffer = null
      } catch (e) {
        console.log(`s2 ${nombre} fallo:`, e?.message || e)
      }
    }
  }

  if (!buffer && !esSocial && !esYouTube) {
    const axios = (await import("axios")).default
    const resp = await axios.get(urlVideo, {
      responseType: "arraybuffer",
      timeout: 60000,
      maxContentLength: 100 * 1024 * 1024
    })
    buffer = Buffer.from(resp.data)
  }

  return { buffer, linkSocial: esSocial || esYouTube ? urlVideo : null }
}
