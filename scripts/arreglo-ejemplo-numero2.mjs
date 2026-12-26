// Arreglo: el ejemplo de .suboff y .subon pasa de un número real
// (5491123456789) a un formato genérico: 54xxxxxxx.
import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

const cambios = [
  {
    archivo: "comandos/subbots/subapagar.js",
    viejo: "Ejemplo: *${prefix}suboff 5491123456789*",
    nuevo: "Ejemplo: *${prefix}suboff 54xxxxxxx*",
    marca: "suboff 54xxxxxxx"
  },
  {
    archivo: "comandos/subbots/subprender.js",
    viejo: "Ejemplo: *${prefix}subon 5491123456789*",
    nuevo: "Ejemplo: *${prefix}subon 54xxxxxxx*",
    marca: "subon 54xxxxxxx"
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
