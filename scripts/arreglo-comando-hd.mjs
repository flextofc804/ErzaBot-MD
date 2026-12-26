// Arreglo: agrega el comando .hd a la categoría UTILIDADES del menú
// (menus.js), sección HERRAMIENTAS, después de toimage.
import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

const cambios = [
  {
    archivo: "menus.js",
    viejo:
      "          { cmd: \"toimage\", desc: \"sticker a imagen\" },\n" +
      "          { cmd: \"invite\", desc: \"link de invitación\" }",
    nuevo:
      "          { cmd: \"toimage\", desc: \"sticker a imagen\" },\n" +
      "          { cmd: \"hd\", desc: \"mejorar una imagen en HD\" },\n" +
      "          { cmd: \"invite\", desc: \"link de invitación\" }",
    marca: "cmd: \"hd\""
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
