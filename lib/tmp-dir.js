import fs from "fs"
import path from "path"

// ─── CARPETA TEMPORAL LOCAL ─────────────────────────────────────────────────
// En contenedores Docker/Pterocarp el /tmp del sistema vive en RAM (tmpfs) y es
// muy chico: llenarlo tira "ENOSPC: no space left on device, write". Todo lo
// temporal va a ./tmp, dentro del disco principal del proyecto.
export const CARPETA_TMP = path.join(process.cwd(), "tmp")
export const CARPETA_VIEWONCE = path.join(process.cwd(), "temp_viewonce")
export const CARPETA_YT_TMP = path.join(process.cwd(), "yt-tmp")
// Los temporales se borran después de 1 hora. Nunca se toca sessions/.
export const EDAD_TEMPORALES_MS = 60 * 60 * 1000

export function asegurarCarpeta(carpeta) {
  try {
    if (!fs.existsSync(carpeta)) fs.mkdirSync(carpeta, { recursive: true })
  } catch {}
  return carpeta
}

asegurarCarpeta(CARPETA_TMP)

// Las librerías externas (yt-dlp, ffmpeg, fluent-ffmpeg, sharp, axios, ...) y
// os.tmpdir() leen estas variables: apuntándolas a ./tmp dejan de usar /tmp.
process.env.TMPDIR = CARPETA_TMP
process.env.TEMP = CARPETA_TMP
process.env.TMP = CARPETA_TMP

export function archivoTemporal(prefix, ext = "bin") {
  const nombre = `${prefix}_${Date.now()}_${Math.floor(Math.random() * 1000000)}.${ext}`
  return path.join(CARPETA_TMP, nombre)
}

// Borra los archivos con más de `edadMs` de antigüedad (recorre subcarpetas).
export function limpiarViejos(carpeta = CARPETA_TMP, edadMs = EDAD_TEMPORALES_MS) {
  let borrados = 0
  try {
    if (!fs.existsSync(carpeta)) return 0
    const ahora = Date.now()
    for (const entrada of fs.readdirSync(carpeta, { withFileTypes: true })) {
      const ruta = path.join(carpeta, entrada.name)
      try {
        const info = fs.statSync(ruta)
        if (info.isDirectory()) {
          borrados += limpiarViejos(ruta, edadMs)
          try {
            if (fs.readdirSync(ruta).length === 0 && ahora - info.mtimeMs > edadMs) fs.rmdirSync(ruta)
          } catch {}
          continue
        }
        if (ahora - info.mtimeMs > edadMs) {
          fs.unlinkSync(ruta)
          borrados += 1
        }
      } catch {}
    }
  } catch {}
  return borrados
}

// Recolector: limpia al arrancar y después cada 15 minutos (silencioso).
export function iniciarRecolectorTemporales() {
  const limpiarTodo = () => {
    try {
      limpiarViejos(CARPETA_TMP)
    } catch {}
    try {
      limpiarViejos(CARPETA_VIEWONCE)
    } catch {}
    try {
      limpiarViejos(CARPETA_YT_TMP)
    } catch {}
  }
  limpiarTodo()
  const temporizador = setInterval(limpiarTodo, 15 * 60 * 1000)
  if (typeof temporizador.unref === "function") temporizador.unref()
  return temporizador
}
