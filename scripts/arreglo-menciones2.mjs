// Arreglo: marry y divorce llamaban a replyMencion(...) pero esa funcion no
// estaba definida en el archivo (solo existia replyWithMention). Por eso el
// comando tiraba "replyMencion is not defined". Se agrega el alias local.
import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

const cambios = [
  {
    archivo: "comandos/perfil/marry.js",
    viejo: "    const replyWithMention = (texto, menciones) => m.replyMencion(texto, menciones)\n",
    nuevo:
      "    const replyWithMention = (texto, menciones) => m.replyMencion(texto, menciones)\n" +
      "    const replyMencion = (texto, menciones) => m.replyMencion(texto, menciones)\n",
    marca: "const replyMencion = (texto, menciones) => m.replyMencion(texto, menciones)"
  },
  {
    archivo: "comandos/perfil/divorce.js",
    viejo: "    const replyWithMention = (texto, menciones) => m.replyMencion(texto, menciones)\n",
    nuevo:
      "    const replyWithMention = (texto, menciones) => m.replyMencion(texto, menciones)\n" +
      "    const replyMencion = (texto, menciones) => m.replyMencion(texto, menciones)\n",
    marca: "const replyMencion = (texto, menciones) => m.replyMencion(texto, menciones)"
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
