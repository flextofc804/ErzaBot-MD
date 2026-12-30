import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"

// Contador de visitas de la página del bot.
// Se guarda en visitas.json (raíz del bot) para que siga sumando aunque se
// reinicie el bot: total histórico + cuántas hubo en cada día.
const RAIZ = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
export const ARCHIVO_VISITAS = path.join(RAIZ, "visitas.json")

const MAX_DIAS = 400

function hoyISO() {
  const ahora = new Date()
  const mes = String(ahora.getMonth() + 1).padStart(2, "0")
  const dia = String(ahora.getDate()).padStart(2, "0")
  return `${ahora.getFullYear()}-${mes}-${dia}`
}

function vacio() {
  return { total: 0, dias: {}, actualizado: null }
}

export function leerVisitas() {
  try {
    const datos = JSON.parse(fs.readFileSync(ARCHIVO_VISITAS, "utf8"))
    return {
      total: Number(datos.total) || 0,
      dias: datos.dias && typeof datos.dias === "object" ? datos.dias : {},
      actualizado: datos.actualizado || null
    }
  } catch {
    return vacio()
  }
}

function guardar(datos) {
  try {
    const dias = Object.entries(datos.dias)
      .sort((a, b) => (a[0] < b[0] ? 1 : -1))
      .slice(0, MAX_DIAS)
    const limpio = { total: datos.total, dias: Object.fromEntries(dias), actualizado: datos.actualizado }
    const temporal = `${ARCHIVO_VISITAS}.tmp`
    fs.writeFileSync(temporal, JSON.stringify(limpio), "utf8")
    fs.renameSync(temporal, ARCHIVO_VISITAS)
  } catch {}
}

// Suma una visita y devuelve el estado nuevo.
export function registrarVisita() {
  const datos = leerVisitas()
  const dia = hoyISO()
  datos.total += 1
  datos.dias[dia] = (Number(datos.dias[dia]) || 0) + 1
  datos.actualizado = new Date().toISOString()
  guardar(datos)
  return resumen(datos)
}

export function resumen(datos = leerVisitas()) {
  const dia = hoyISO()
  return {
    total: datos.total,
    hoy: Number(datos.dias[dia]) || 0,
    dias: datos.dias,
    actualizado: datos.actualizado
  }
}
