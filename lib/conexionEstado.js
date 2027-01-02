// Reglas compartidas por el bot principal y los sub-bots para reconectar y
// describir los cierres. Un solo lugar para que los dos se comporten igual.

// Espera creciente exponencial con tope y un poco de azar (jitter):
// 2s, 4s, 8s, 16s, 32s, 60s y como máximo 60s. El azar (±20%) evita que todos
// los sub-bots reconecten al mismo tiempo y saturen la conexión.
export const RECONEXION_BASE_MS = 2000
export const RECONEXION_MAX_MS = 60000

export function esperaReconexion(intento = 0) {
  const n = Math.min(Math.max(0, Math.floor(Number(intento) || 0)), 6)
  const base = Math.min(RECONEXION_MAX_MS, RECONEXION_BASE_MS * Math.pow(2, n))
  const jitter = base * 0.2 * (Math.random() * 2 - 1)
  return Math.max(1000, Math.round(base + jitter))
}

// Clasifica el código de cierre de Baileys/WhatsApp.
// tipo:
//   "rechazo"   -> sesión muerta (401/403/411): NO se reconecta, hay que revincular.
//   "conflicto" -> 440: otra conexión reemplazó a esta; no se pelea en bucle.
//   "reinicio"  -> 515: WhatsApp pidió reiniciar; se reconecta enseguida.
//   "sesion"    -> 500: sesión dañada; se reintenta con tope (maxIntentos).
//   "red"       -> 408/428/503/sin código: caída temporal; reintento infinito con espera.
export function motivoCierre(codigo) {
  const c = codigo === null || codigo === undefined ? null : Number(codigo)
  if (c === 401 || c === 403) {
    return { tipo: "rechazo", texto: "sesión rechazada por WhatsApp (hay que revincular)", reintentar: false }
  }
  if (c === 411) {
    return { tipo: "rechazo", texto: "sesión incompatible con este dispositivo (hay que revincular)", reintentar: false }
  }
  if (c === 440) {
    return { tipo: "conflicto", texto: "sesión abierta en otro lado (conflicto)", reintentar: false }
  }
  if (c === 515) {
    return { tipo: "reinicio", texto: "WhatsApp pidió reiniciar la conexión", reintentar: true, inmediato: true }
  }
  if (c === 500) {
    return { tipo: "sesion", texto: "sesión dañada (bad session)", reintentar: true, maxIntentos: 5 }
  }
  if (c === 408) {
    return { tipo: "red", texto: "tiempo agotado de WhatsApp (timeout)", reintentar: true }
  }
  if (c === 428) {
    return { tipo: "red", texto: "WhatsApp cerró la conexión (reemplazo/cierre remoto)", reintentar: true }
  }
  if (c === 503) {
    return { tipo: "red", texto: "servicio de WhatsApp no disponible (503)", reintentar: true }
  }
  if (c === null) {
    return { tipo: "red", texto: "conexión cerrada sin código (red/timeout)", reintentar: true }
  }
  return { tipo: "red", texto: "red/timeout u otro corte temporal", reintentar: true }
}
