// Arreglo: permite que un sub-bot apagado SOLO en un grupo pueda volver a
// prenderse con .subon <numero> (o .subprender / .prendersub). Antes, cuando
// el grupo estaba silenciado para esa instancia, el handler ignoraba todo
// mensaje salvo .prenderbot y .bot on.
import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

const cambios = [
  {
    archivo: "lib/handler.js",
    viejo:
      "    if (pausadoGlobal || grupoSilenciado || comandoSilenciado) {\n" +
      "      const accionPedida = String(args[0] || \"\").toLowerCase()\n" +
      "      const enciende =\n" +
      "        comando === \"prenderbot\" || (comando === \"bot\" && [\"on\", \"activar\", \"encender\", \"1\"].includes(accionPedida))\n",
    nuevo:
      "    if (pausadoGlobal || grupoSilenciado || comandoSilenciado) {\n" +
      "      const accionPedida = String(args[0] || \"\").toLowerCase()\n" +
      "      // Un sub-bot apagado solo en este grupo puede volver con .subon <numero>.\n" +
      "      const esSubOn = [\"subon\", \"subprender\", \"prendersub\"].includes(comando)\n" +
      "      const destinoSub = String(args[0] || \"\").replace(/[^0-9]/g, \"\")\n" +
      "      const propioSub = soloDigitos(opciones.numeroBot || \"\")\n" +
      "      const enciendeGrupo = esSubOn && grupoSilenciado && propioSub && (!destinoSub || destinoSub === propioSub)\n" +
      "      const enciende =\n" +
      "        comando === \"prenderbot\" || enciendeGrupo || (comando === \"bot\" && [\"on\", \"activar\", \"encender\", \"1\"].includes(accionPedida))\n",
    marca: "const enciendeGrupo = esSubOn && grupoSilenciado && propioSub"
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
