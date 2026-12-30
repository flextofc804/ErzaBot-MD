import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"

// Datos del PANEL (cuentas, claves, túnel, bin). Antes vivían en ./Sessions,
// que se confundía con ./sessions (las sesiones de WhatsApp). Ahora todo el
// panel usa ./panel-data.
//
// Al arrancar, si existe la carpeta vieja Sessions y todavía no hay
// panel-data, se renombra una sola vez. No se borra nada.
const RAIZ = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
export const CARPETA_PANEL = path.join(RAIZ, "panel-data")
const CARPETA_VIEJA = path.join(RAIZ, "Sessions")

function migrarCarpetaPanel() {
  try {
    if (fs.existsSync(CARPETA_PANEL) || !fs.existsSync(CARPETA_VIEJA)) return
    fs.renameSync(CARPETA_VIEJA, CARPETA_PANEL)
    console.log("[ PANEL ] Carpeta Sessions renombrada a panel-data (datos del panel conservados).")
  } catch (error) {
    console.error("[ PANEL ] No se pudo renombrar Sessions a panel-data:", String(error?.message || error))
  }
}

migrarCarpetaPanel()

export function rutaPanel(...partes) {
  return path.join(CARPETA_PANEL, ...partes)
}

export default { CARPETA_PANEL, rutaPanel }
