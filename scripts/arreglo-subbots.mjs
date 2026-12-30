// Arreglos de comandos y sub-bots (se ejecuta en GitHub Actions).
// 1) "subbot" estaba repetido: comandos/grupos/subbots.js lo tapaba y .subbot <numero>
//    respondia "SOLO GRUPOS". Ahora .subbots es el del grupo y .subbot vuelve a ser el de vincular.
// 2) listbots.js repetia "subbots" (nunca se usaba).
// 3) handler: el caso especial de subbots queda solo para "subbots".
// 4) .reload llamaba a loadDB(), que no existe: ahora recarga los comandos de verdad.
// 5) El sub-bot expone sesionRegistrada() igual que el bot principal.
import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

// Cada cambio tiene una "marca": si la marca ya esta en el archivo, ese cambio
// ya se aplico y no se vuelve a tocar (correr el script dos veces no duplica nada).
const cambios = [
  {
    archivo: "comandos/grupos/subbots.js",
    viejo: `  command: ["subbots", "subbot"],\n  category: "grupos",`,
    nuevo: `  command: ["subbots"],\n  category: "grupos",`,
    marca: `  command: ["subbots"],\n  category: "grupos",`
  },
  {
    archivo: "comandos/subbots/listbots.js",
    viejo: `  command: ["listbots", "bots", "sockets", "subbots"],`,
    nuevo: `  command: ["listbots", "bots", "sockets"],`,
    marca: `  command: ["listbots", "bots", "sockets"],`
  },
  {
    archivo: "lib/handler.js",
    viejo: `    const esComandoSubbots = comando === "subbots" || comando === "subbot"`,
    nuevo: `    const esComandoSubbots = comando === "subbots"`,
    marca: `    const esComandoSubbots = comando === "subbots"\n`
  },
  {
    archivo: "comandos/admin/reload.js",
    viejo: `PREFIJOS_BASE } from "../../lib/legacy-bridge.js"\n`,
    nuevo: `PREFIJOS_BASE } from "../../lib/legacy-bridge.js"\nimport { fileURLToPath } from "url"\nimport { recargarComandos } from "../../lib/handler.js"\n\nconst CARPETA_COMANDOS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "comandos")\n`,
    marca: `import { recargarComandos } from "../../lib/handler.js"`
  },
  {
    archivo: "comandos/admin/reload.js",
    viejo: `loadDB()\nawait reply("Bot recargado correctamente")`,
    nuevo: `await recargarComandos(CARPETA_COMANDOS)\nawait reply("Bot recargado correctamente")`,
    marca: `await recargarComandos(CARPETA_COMANDOS)`
  },
  {
    archivo: "subbot-worker.js",
    viejo: `  existeSesion: (numero) => existeSesionLocal(numero),\n  obtener: (numero) => snapshotSubbots.get(soloDigitos(numero)) || null,`,
    nuevo: `  existeSesion: (numero) => existeSesionLocal(numero),\n  sesionRegistrada: (numero) => existeSesionLocal(numero),\n  obtener: (numero) => snapshotSubbots.get(soloDigitos(numero)) || null,`,
    marca: `  sesionRegistrada: (numero) => existeSesionLocal(numero),\n  obtener:`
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
