// Copia de seguridad de las sesiones de WhatsApp (principal + subbots).
// NO imprime ni muestra credenciales: solo copia archivos y dice cuántos.
//
// Uso manual:      node scripts/respaldo-sesiones.mjs
// Uso automático:  cron cada 6 horas, por ejemplo:
//   0 */6 * * * cd /ruta/del/bot && node scripts/respaldo-sesiones.mjs >> backups/respaldo-sesiones.log 2>&1
//
// Restaurar: parar el bot, copiar el contenido de la copia elegida sobre
// ./sessions/ (respetando principal/ y subbots/) y arrancar. No pide código
// nuevo si la sesión copiada sigue vigente en WhatsApp.
import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"

const RAIZ = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const ORIGEN = path.join(RAIZ, "sessions")
const DESTINO_BASE = path.join(RAIZ, "backups", "sesiones")
const MAX_COPIAS = 8

function copiar(origen, destino) {
  let archivos = 0
  if (!fs.existsSync(origen)) return 0
  fs.mkdirSync(destino, { recursive: true })
  for (const entrada of fs.readdirSync(origen, { withFileTypes: true })) {
    const desde = path.join(origen, entrada.name)
    const hacia = path.join(destino, entrada.name)
    if (entrada.isDirectory()) archivos += copiar(desde, hacia)
    else if (entrada.isFile()) {
      fs.copyFileSync(desde, hacia)
      archivos += 1
    }
  }
  return archivos
}

function limpiarViejas() {
  try {
    if (!fs.existsSync(DESTINO_BASE)) return
    const copias = fs.readdirSync(DESTINO_BASE, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort()
    while (copias.length > MAX_COPIAS) {
      const vieja = copias.shift()
      fs.rmSync(path.join(DESTINO_BASE, vieja), { recursive: true, force: true })
      console.log(`[RESPALDO] copia vieja borrada: ${vieja}`)
    }
  } catch (error) {
    console.error("[RESPALDO] no se pudo limpiar copias viejas:", String(error?.message || error))
  }
}

if (!fs.existsSync(path.join(ORIGEN, "principal", "creds.json")) && !fs.existsSync(path.join(ORIGEN, "subbots"))) {
  console.error("[RESPALDO] no encontré sessions/principal ni sessions/subbots; no copio nada")
  process.exit(1)
}

const sello = new Date().toISOString().replace(/[:.]/g, "-")
const destino = path.join(DESTINO_BASE, sello)
let total = 0
total += copiar(path.join(ORIGEN, "principal"), path.join(destino, "principal"))
total += copiar(path.join(ORIGEN, "subbots"), path.join(destino, "subbots"))
limpiarViejas()
console.log(`[RESPALDO] listo: ${total} archivos en backups/sesiones/${sello} (se guardan las últimas ${MAX_COPIAS} copias)`)
