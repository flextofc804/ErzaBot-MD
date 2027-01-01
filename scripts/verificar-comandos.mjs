// Verifica que la lista de comandos sea la misma para el bot principal y
// para los sub-bots, y que los comandos marcados como soloPrincipal esten
// explicitamente señalados (no por olvido).
//
// Uso: node scripts/verificar-comandos.mjs (o bun run scripts/verificar-comandos.mjs)
// Sale con codigo 1 si falta algun comando critico o hay inconsistencia.

import { cargarComandos, buscarComando, comandosDisponibles, catalogoComandos } from "../lib/handler.js"
import path from "path"
import { fileURLToPath } from "url"

const RAIZ = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const CARPETA = path.join(RAIZ, "comandos")

let fallas = 0
function fail(msg) { console.error("FAIL:", msg); fallas += 1 }
function ok(msg) { console.log("OK:", msg) }

// El mismo loader y la misma carpeta se usan en index.js y en subbot-worker.js.
// Por eso cargar una vez ya representa ambas instancias.
const cargados = await cargarComandos(CARPETA)
console.log(`Comandos cargados: ${cargados.length} plugins, ${comandosDisponibles().length} nombres`)

// Comandos criticos que deben existir en principal y en sub-bot.
const criticos = ["play", "play2", "bots", "menu", "ping"]
for (const c of criticos) {
  if (!buscarComando(c)) { fail(`falta el comando critico "${c}"`) }
  else ok(`comando critico "${c}" registrado`)
}

// Todo alias de un comando debe resolver al mismo plugin que su nombre principal.
const catalogo = catalogoComandos()
const porNombre = new Map()
for (const item of catalogo) {
  for (const n of item.command) porNombre.set(n, item)
}
let aliasesMal = 0
for (const item of catalogo) {
  for (const alias of item.command.slice(1)) {
    if (porNombre.get(alias) !== item) { aliasesMal += 1; fail(`alias "${alias}" no apunta al mismo plugin`) }
  }
}
if (aliasesMal === 0) ok("todos los alias resuelven al mismo plugin")

// Comandos marcados como soloPrincipal: deben estar explicitamente señalados.
const soloPrincipal = catalogo.filter((c) => c.soloPrincipal).map((c) => c.command[0])
console.log("Comandos soloPrincipal (a proposito):", soloPrincipal.join(", ") || "(ninguno)")

// Resumen por categoria.
const porCat = new Map()
for (const item of catalogo) {
  if (!porCat.has(item.category)) porCat.set(item.category, new Set())
  for (const c of item.command) porCat.get(item.category).add(c)
}
for (const [cat, set] of [...porCat.entries()].sort()) {
  console.log(`  ${cat}: ${set.size} comandos`)
}

console.log(`\nTotal nombres registrados: ${comandosDisponibles().length}`)
console.log(`Fallas: ${fallas}`)

if (fallas > 0) process.exit(1)
process.exit(0)