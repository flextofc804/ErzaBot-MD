// Arreglo: contador de mensajes por grupo (para .topcount, .msgcount y .topinactive).
// Los comandos y lib/msgcount.js se suben aparte; este script engancha el
// contador dentro de lib/handler.js sin tocar el resto.
import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

const cambios = [
  {
    archivo: "lib/handler.js",
    viejo: `import { registrar as registrarActividad } from "./actividad.js"`,
    nuevo: `import { registrar as registrarActividad } from "./actividad.js"\nimport { contarMensaje, contarComando } from "./msgcount.js"`,
    marca: `import { contarMensaje, contarComando } from "./msgcount.js"`
  },
  {
    archivo: "lib/handler.js",
    viejo:
      `      } else if (!deMiCuenta && !esDuenoDelSubbot && tieneAlOficial) {\n` +
      `        return\n` +
      `      }\n` +
      `    }\n` +
      `    const nombreGrupo = meta?.subject || from.split("@")[0]`,
    nuevo:
      `      } else if (!deMiCuenta && !esDuenoDelSubbot && tieneAlOficial) {\n` +
      `        return\n` +
      `      }\n` +
      `    }\n` +
      `    // Contador de mensajes del grupo (para .topcount, .msgcount y .topinactive).\n` +
      `    // Si el bot oficial está en el grupo, cuenta solo él: así no se cuenta doble.\n` +
      `    if (esGrupo && !deMiCuenta && (!opciones.numeroBot || !tieneAlOficial)) {\n` +
      `      contarMensaje(from, sender)\n` +
      `    }\n` +
      `    const nombreGrupo = meta?.subject || from.split("@")[0]`,
    marca: `contarMensaje(from, sender)`
  },
  {
    archivo: "lib/handler.js",
    viejo:
      `    registrarActividad({ comando, instancia, grupo: nombreGrupo, esGrupo })\n` +
      `    logComando({ instancia, origen, usuario, argumentos: texto, comando: prefijoUsado + comando })\n` +
      `    // Reacción automática con sticker de Juvia al mensaje del comando.`,
    nuevo:
      `    registrarActividad({ comando, instancia, grupo: nombreGrupo, esGrupo })\n` +
      `    if (esGrupo && !deMiCuenta && (!opciones.numeroBot || !tieneAlOficial)) contarComando(from, sender)\n` +
      `    logComando({ instancia, origen, usuario, argumentos: texto, comando: prefijoUsado + comando })\n` +
      `    // Reacción automática con sticker de Juvia al mensaje del comando.`,
    marca: `contarComando(from, sender)\n    logComando({ instancia, origen, usuario, argumentos: texto, comando: prefijoUsado + comando })\n    // Reacción automática`
  },
  {
    archivo: "lib/handler.js",
    viejo:
      `      registrarActividad({ comando, instancia, grupo: nombreGrupo, esGrupo })\n` +
      `      logComando({ instancia, origen, usuario, argumentos: texto, comando: prefijoUsado + comando })`,
    nuevo:
      `      registrarActividad({ comando, instancia, grupo: nombreGrupo, esGrupo })\n` +
      `      if (esGrupo && !deMiCuenta && (!opciones.numeroBot || !tieneAlOficial)) contarComando(from, sender)\n` +
      `      logComando({ instancia, origen, usuario, argumentos: texto, comando: prefijoUsado + comando })`,
    marca: `contarComando(from, sender)\n      logComando({ instancia, origen, usuario, argumentos: texto, comando: prefijoUsado + comando })`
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
