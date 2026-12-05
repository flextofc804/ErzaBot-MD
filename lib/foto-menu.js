import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"

// Foto del menú. Es la que manda el bot oficial Y cada sub-bot, siempre con el
// texto del menú como caption. Orden:
//   1. la foto del dueño en la carpeta del bot (menu.png / menu-navidad.*)
//   2. la imagen que se guardó con .setmenu (assets/menus/principal-*.jpg)
//   3. la imagen vieja de menú (menu.jpg / menu2.png) para que nunca quede sin foto
const NOMBRES = [
  "menu-navidad.jpg",
  "menu-navidad.png",
  "menu-navidad.jpeg",
  "menu-navidad.webp",
  "menu.png"
]

const VIEJAS = ["menu.jpg", "menu.jpeg", "menu.png", "menu2.png", "menu2.jpg"]

function bases() {
  const lista = [process.cwd()]
  try {
    lista.push(path.join(path.dirname(fileURLToPath(import.meta.url)), ".."))
  } catch {}
  lista.push("/home/container")
  return [...new Set(lista.filter(Boolean))]
}

function existe(ruta) {
  try {
    return fs.existsSync(ruta) && fs.statSync(ruta).size > 0
  } catch {
    return false
  }
}

function buscar(nombre) {
  for (const base of bases()) {
    const ruta = path.join(base, nombre)
    if (existe(ruta)) return ruta
  }
  return ""
}

function buscarEnCarpeta(carpeta, prefijos) {
  try {
    if (!fs.existsSync(carpeta)) return ""
    const archivos = fs.readdirSync(carpeta).filter((nombre) => /\.(jpe?g|png|webp)$/i.test(nombre))
    for (const prefijo of prefijos) {
      const elegido = archivos.find((nombre) => nombre.toLowerCase().startsWith(prefijo))
      if (elegido) return path.join(carpeta, elegido)
    }
  } catch {}
  return ""
}

export function rutaFotoNavidad() {
  for (const nombre of NOMBRES) {
    const encontrada = buscar(nombre)
    if (encontrada) return encontrada
  }
  for (const base of bases()) {
    const guardada = buscarEnCarpeta(path.join(base, "assets", "menus"), ["principal-", "sub-", "menu"])
    if (guardada) return guardada
  }
  for (const nombre of VIEJAS) {
    const encontrada = buscar(nombre)
    if (encontrada) return encontrada
  }
  return ""
}
