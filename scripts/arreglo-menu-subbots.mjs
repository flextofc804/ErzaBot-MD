// Arreglo: agrega .suboff y .subon a la categoría SUB-BOTS del menú
// (menus.js), sección GRUPOS, para que aparezcan al abrir .menu subbots.
import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

const cambios = [
  {
    archivo: "menus.js",
    viejo:
      "          { cmd: \"subbots on\", desc: \"que respondan los sub-bots del grupo\" },\n" +
      "          { cmd: \"subbots off\", desc: \"que responda solo el bot oficial\" }",
    nuevo:
      "          { cmd: \"subbots on\", desc: \"que respondan los sub-bots del grupo\" },\n" +
      "          { cmd: \"subbots off\", desc: \"que responda solo el bot oficial\" },\n" +
      "          { cmd: \"suboff\", desc: \"apagar un sub-bot solo en este grupo\" },\n" +
      "          { cmd: \"subon\", desc: \"prender un sub-bot solo en este grupo\" }",
    marca: "cmd: \"suboff\""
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
