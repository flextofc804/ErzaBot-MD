// Arreglo: cambia el número de ejemplo de .suboff y .subon
// de 51935611890 a 54xxxxxxx (54xxxx).
import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

const cambios = [
  {
    archivo: "comandos/subbots/subapagar.js",
    viejo: "Ejemplo: *${prefix}suboff 51935611890*",
    nuevo: "Ejemplo: *${prefix}suboff 5491123456789*",
    marca: "Ejemplo: *${prefix}suboff 54"
  },
  {
    archivo: "comandos/subbots/subprender.js",
    viejo: "Ejemplo: *${prefix}subon 51935611890*",
    nuevo: "Ejemplo: *${prefix}subon 5491123456789*",
    marca: "Ejemplo: *${prefix}subon 54"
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
