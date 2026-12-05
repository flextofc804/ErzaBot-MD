import fs from "fs"
import path from "path"

// Foto del menú: se usa tal cual el archivo de imagen que el dueño deja en la
// carpeta del bot (menu-navidad.jpg, menu-navidad.png o menu.png). Sirve para el
// bot oficial y para los sub-bots, que corren en la misma carpeta.
const NOMBRES = [
  "menu-navidad.jpg",
  "menu-navidad.png",
  "menu-navidad.jpeg",
  "menu-navidad.webp",
  "menu.png"
]

function buscar(nombre) {
  const rutas = [
    path.join(process.cwd(), nombre),
    path.join(process.cwd(), "..", nombre),
    path.join("/home/container", nombre)
  ]
  return rutas.find((ruta) => fs.existsSync(ruta)) || ""
}

export function rutaFotoNavidad() {
  for (const nombre of NOMBRES) {
    const encontrada = buscar(nombre)
    if (encontrada) return encontrada
  }
  return ""
}
