// Eleccion de calidad adaptativa para .play (audio) y .play2 (video).
// Reglas:
// - Nunca subir por encima de la resolucion original del video.
// - Video: 720p hasta 5 min; de 5 a 10 min 720p solo si entra en 60 MB, si no
//   480p; de 10 a 20 min 480p; mas de 20 min 360p. Siempre la mejor que entre
//   en el tope estimando peso con duracion y bitrate real de los formatos.
// - Audio: se baja la mejor pista disponible. Solo si hay que convertir se
//   usa 256k (menos de 6 min), 192k (6 a 10 min) o 160k (mas de 10 min).

export const TOPE_VIDEO_MB = 60

const TABLA_KBPS = { 720: 1200, 480: 700, 360: 450, 240: 250, 144: 120 }

export function bitrateAudioObjetivo(duracionSeg) {
  const d = Number(duracionSeg) || 0
  if (d > 600) return 160
  if (d < 360) return d > 0 ? 256 : 192
  return 192
}

export function alturaPermitidaPorDuracion(duracionSeg) {
  const d = Number(duracionSeg) || 0
  if (d <= 600) return 720
  if (d <= 1200) return 480
  return 360
}

function tamanoFormatoMB(formato, duracionSeg) {
  const bytes = Number(formato?.filesize || formato?.filesize_approx || 0)
  if (bytes > 0) return bytes / 1024 / 1024
  const tbr = Number(formato?.tbr || formato?.vbr || formato?.abr || 0)
  if (tbr > 0 && duracionSeg > 0) return (tbr * duracionSeg) / 8 / 1024
  return 0
}

function esHttps(formato) {
  const proto = String(formato?.protocol || "")
  return !/m3u8/i.test(proto)
}

export function elegirCalidadVideo({ duracionSeg, formatos = [], alturaOriginal = 0, topeMB = TOPE_VIDEO_MB }) {
  const d = Number(duracionSeg) || 0
  const regla = alturaPermitidaPorDuracion(d)
  const alturasFormatos = formatos.map((f) => Number(f?.height) || 0).filter(Boolean)
  const orig = Number(alturaOriginal) || Math.max(0, ...alturasFormatos)
  const maxAltura = Math.min(regla, orig || regla)

  const audios = formatos.filter(
    (f) => String(f?.acodec || "") && f.acodec !== "none" && (!f.vcodec || f.vcodec === "none") && esHttps(f)
  )
  audios.sort((a, b) => Number(b?.abr || b?.tbr || 0) - Number(a?.abr || a?.tbr || 0))
  const audio = audios[0] || null
  const audioMB = audio
    ? tamanoFormatoMB(audio, d) || (d ? (Number(audio.abr || 128) * d) / 8 / 1024 : 0)
    : d
      ? (128 * d) / 8 / 1024
      : 0

  const alturas = [...new Set(alturasFormatos)].sort((a, b) => b - a)
  const candidatas = []
  for (const h of alturas) {
    if (h > maxAltura) continue
    const videos = formatos.filter(
      (f) => (Number(f?.height) || 0) === h && String(f?.vcodec || "") && f.vcodec !== "none" && esHttps(f)
    )
    const avc = videos.filter((f) => /^avc1/i.test(String(f.vcodec)) && (!f.ext || f.ext === "mp4"))
    const pool = avc.length ? avc : videos
    if (!pool.length) continue
    pool.sort((a, b) => tamanoFormatoMB(b, d) - tamanoFormatoMB(a, d))
    const mejor = pool[0]
    let videoMB = tamanoFormatoMB(mejor, d)
    if (!videoMB) videoMB = ((TABLA_KBPS[h] || 0) * d) / 8 / 1024
    candidatas.push({
      altura: h,
      estimadoMB: +(videoMB + audioMB).toFixed(1),
      formatoId: String(mejor.format_id || ""),
      avc: avc.length > 0
    })
  }
  candidatas.sort((a, b) => b.altura - a.altura)
  const elegida = candidatas.find((c) => c.estimadoMB > 0 && c.estimadoMB <= topeMB) || candidatas[candidatas.length - 1]
  const altura = Math.min(elegida?.altura || maxAltura || regla, orig || maxAltura || regla)
  const selector =
    `bv*[height<=${altura}][vcodec^=avc1][ext=mp4]+ba[ext=m4a]/` +
    `bv*[height<=${altura}][vcodec^=avc1]+ba[ext=m4a]/` +
    `bv*[height<=${altura}][vcodec^=avc1]+ba/bv*[height<=${altura}]+ba/` +
    `b[height<=${altura}]/b`
  return {
    altura,
    estimadoMB: elegida?.estimadoMB || 0,
    selector,
    regla,
    original: orig,
    maxAltura,
    formatoId: elegida?.formatoId || "",
    motivo: elegida
      ? `duracion=${Math.round(d)}s regla<=${regla}p original<=${orig}p tope=${topeMB}MB estimado=${elegida.estimadoMB}MB`
      : "sin formatos con altura utilizable"
  }
}

export default { elegirCalidadVideo, bitrateAudioObjetivo, alturaPermitidaPorDuracion, TOPE_VIDEO_MB }
