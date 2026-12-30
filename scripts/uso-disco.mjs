// Muestra qué ocupa espacio en la carpeta del bot. Solo tamaños y cantidades:
// NO lee ni imprime contenido de archivos (ni sesiones ni claves).
// Uso: node scripts/uso-disco.mjs
import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"

const RAIZ = path.dirname(path.dirname(fileURLToPath(import.meta.url)))

function medir(ruta) {
  let bytes = 0
  let archivos = 0
  try {
    const info = fs.lstatSync(ruta)
    if (info.isSymbolicLink()) return { bytes: 0, archivos: 0 }
    if (!info.isDirectory()) return { bytes: info.size, archivos: 1 }
    for (const entrada of fs.readdirSync(ruta, { withFileTypes: true })) {
      const sub = medir(path.join(ruta, entrada.name))
      bytes += sub.bytes
      archivos += sub.archivos
    }
  } catch {}
  return { bytes, archivos }
}

function humano(bytes) {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${bytes} B`
}

const nombres = [
  "tmp", "yt-tmp", "temp_viewonce", "backups", "sessions", "node_modules",
  "web", "media", "assets", "plugins", "comandos", "logs", "yt-tmp", "admin-panel"
]
const vistos = new Set()
const filas = []
for (const nombre of nombres) {
  if (vistos.has(nombre)) continue
  vistos.add(nombre)
  const ruta = path.join(RAIZ, nombre)
  if (!fs.existsSync(ruta)) continue
  const m = medir(ruta)
  filas.push({ nombre, ...m })
}
// Archivos sueltos grandes en la raíz (sin abrirlos).
let sueltos = 0
try {
  for (const entrada of fs.readdirSync(RAIZ, { withFileTypes: true })) {
    if (!entrada.isFile()) continue
    try {
      sueltos += fs.statSync(path.join(RAIZ, entrada.name)).size
    } catch {}
  }
} catch {}
filas.push({ nombre: "(archivos sueltos de la raíz)", bytes: sueltos, archivos: 0 })
filas.sort((a, b) => b.bytes - a.bytes)
console.log("Carpeta del bot:", RAIZ)
for (const f of filas) {
  console.log(`${humano(f.bytes).padStart(10)}  ${String(f.archivos).padStart(6)} archivos  ${f.nombre}`)
}
try {
  const copias = fs.readdirSync(path.join(RAIZ, "backups")).filter((n) => n.startsWith("database-"))
  console.log(`Backups de base de datos: ${copias.length} archivos en backups/`)
} catch {}
