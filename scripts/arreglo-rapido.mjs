// Arreglo de rapidez para .play2 (video.js) (se ejecuta en GitHub Actions).
// 1) Aviso instantaneo "Buscando ..." que se borra solo cuando llega la
//    portada, el video o el error (el usuario ya no ve solo la reaccion).
// 2) Si zeta-core no encuentra la info, se busca con xcasper (no falla en seco).
// 3) Descarga: primero xcasper (mas rapido, ya entrega H.264/AAC), si falla
//    zeta-core como antes.
import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

const cambios = [
  {
    archivo: "comandos/descargas/video.js",
    viejo: `  const data = await zetaCoreInfo(videoIdLink || consulta, "video", "720p")
  const meta = metaDeZeta(data, videoIdLink)
  if (alTenerInfo) await alTenerInfo(meta)

  // 2) Descarga del archivo con la calidad que corresponde a la duracion.
  const calidad = calidadPorDuracion(meta.duracion)
  console.log(\`[VIDEO] zeta-core \${calidad} (\${meta.duracion}s)\`)
  const { archivo } = await zetaCoreBajar(data, "video", calidad)
  return { archivo: await verificarVideo(archivo), meta }`,
    nuevo: `  let data = null
  let errorInfo = null
  try {
    data = await zetaCoreInfo(videoIdLink || consulta, "video", "720p")
  } catch (e) {
    errorInfo = e
    console.log(\`[VIDEO] zeta-core info fallo: \${String(e?.message || e).slice(0, 140)}\`)
  }
  let meta = data ? metaDeZeta(data, videoIdLink) : videoIdLink ? metaDeZeta({ titulo: consulta }, videoIdLink) : null
  // Si zeta-core no encontro nada, se intenta la busqueda de xcasper.
  if (!meta?.videoId) {
    try {
      const { xcasperMeta } = await import("../../lib/xcasper.js")
      const mx = await xcasperMeta(consulta)
      if (mx?.videoId) {
        meta = {
          videoId: mx.videoId,
          titulo: mx.titulo || consulta,
          link: mx.link || \`https://www.youtube.com/watch?v=\${mx.videoId}\`,
          miniatura: mx.miniatura || \`https://i.ytimg.com/vi/\${mx.videoId}/hqdefault.jpg\`,
          canal: mx.canal || "",
          duracion: mx.duracion || 0,
          visitas: mx.visitas ? String(mx.visitas) : ""
        }
      }
    } catch {}
  }
  if (!meta?.videoId) throw errorInfo || new Error("no encontré ese video")
  if (alTenerInfo) await alTenerInfo(meta)

  // 2) Descarga: primero xcasper (mas rapido: ya entrega H.264/AAC listo
  //    para WhatsApp), si falla se usa zeta-core con la calidad que toca.
  const calidad = calidadPorDuracion(meta.duracion)
  const videoId = meta.videoId || videoIdLink
  if (videoId) {
    try {
      const { xcasperDescargar } = await import("../../lib/xcasper.js")
      const r = await xcasperDescargar(videoId, "video")
      return { archivo: await verificarVideo(r.archivo), meta }
    } catch (e) {
      console.log(\`[VIDEO] xcasper fallo: \${String(e?.message || e).slice(0, 140)}\`)
    }
  }
  if (!data) data = await zetaCoreInfo(videoId || consulta, "video", calidad)
  console.log(\`[VIDEO] zeta-core \${calidad} (\${meta.duracion}s)\`)
  const { archivo } = await zetaCoreBajar(data, "video", calidad)
  return { archivo: await verificarVideo(archivo), meta }`,
    marca: `[VIDEO] xcasper fallo`
  },
  {
    archivo: "comandos/descargas/video.js",
    viejo: `async function bajarYEnviar(sock, m, consulta) {
  let archivoLocal = null
  let portadaEnviada = null
  try {
    const r = await bajarConZetaCore(consulta, async (meta) => {
      const ficha = captionFicha(meta, "video")
      if (meta.videoId || meta.miniatura) {
        portadaEnviada = await enviarPortada(sock, m.chat, m.mensaje, meta, "video", ficha)
      }
      if (!portadaEnviada && ficha) {
        await m.reply(ficha)
        portadaEnviada = true
      }
    })`,
    nuevo: `async function bajarYEnviar(sock, m, consulta) {
  let archivoLocal = null
  let portadaEnviada = null
  let avisoKey = null
  // Aviso instantaneo: se borra cuando llega la portada, el video o el error.
  const borrarAviso = async () => {
    if (!avisoKey) return
    const key = avisoKey
    avisoKey = null
    try {
      await sock.sendMessage(m.chat, { delete: key })
    } catch {}
  }
  try {
    try {
      const aviso = await sock.sendMessage(
        m.chat,
        { text: \`🎬 Buscando *\${String(consulta).slice(0, 80)}*...\` },
        { quoted: m.mensaje || undefined }
      )
      avisoKey = aviso?.key || null
    } catch {}
    const r = await bajarConZetaCore(consulta, async (meta) => {
      const ficha = captionFicha(meta, "video")
      if (meta.videoId || meta.miniatura) {
        portadaEnviada = await enviarPortada(sock, m.chat, m.mensaje, meta, "video", ficha)
      }
      if (!portadaEnviada && ficha) {
        await m.reply(ficha)
        portadaEnviada = true
      }
      await borrarAviso()
    })`,
    marca: `🎬 Buscando`
  },
  {
    archivo: "comandos/descargas/video.js",
    viejo: `  } catch (error) {
    console.log(\`[VIDEO] fallo: \${String(error?.message || error).slice(0, 160)}\`)
    await m.reply(panel("ERROR EN VIDEO", explicarError(error?.message || error)))
  }`,
    nuevo: `  } catch (error) {
    await borrarAviso()
    console.log(\`[VIDEO] fallo: \${String(error?.message || error).slice(0, 160)}\`)
    await m.reply(panel("ERROR EN VIDEO", explicarError(error?.message || error)))
  }`,
    marca: `await borrarAviso()\n    console.log(\`[VIDEO] fallo`
  }
]

let aplicados = 0
for (const cambio of cambios) {
  const ruta = path.join(RAIZ, cambio.archivo)
  const texto = fs.readFileSync(ruta, "utf8")
  if (texto.includes(cambio.marca)) continue // ya aplicado
  const partes = texto.split(cambio.viejo)
  if (partes.length !== 2) {
    console.error(`No se encontró el bloque en ${cambio.archivo} (o aparece más de una vez)`)
    process.exit(1)
  }
  fs.writeFileSync(ruta, partes.join(cambio.nuevo), "utf8")
  aplicados += 1
}

console.log(aplicados > 0 ? `Arreglos aplicados (${aplicados})` : "Ya estaban aplicados")
