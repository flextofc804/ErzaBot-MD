// Reglas compartidas por el bot principal y los sub-bots para reconectar y
// describir los cierres. Un solo lugar para que los dos se comporten igual.

// Espera creciente: 2s, 5s, 10s, 30s y como máximo 60s. Nada de reintentar
// cada segundo (evita bucles y riesgo de bloqueo en WhatsApp).
export const ESPERAS_RECONEXION_MS = [2000, 5000, 10000, 30000, 60000]

export function esperaReconexion(intento = 0) {
  const i = Math.min(Math.max(0, Number(intento) || 0), ESPERAS_RECONEXION_MS.length - 1)
  return ESPERAS_RECONEXION_MS[i]
}

// Clasifica el código de cierre de Baileys/WhatsApp.
export function motivoCierre(codigo) {
  const c = codigo === null || codigo === undefined ? null : Number(codigo)
  if (c === 401 || c === 403) {
    return { tipo: "rechazo", texto: "sesión rechazada por WhatsApp (hay que revincular)" }
  }
  if (c === 440) {
    return { tipo: "conflicto", texto: "sesión abierta en otro lado (conflicto)" }
  }
  if (c === 515) {
    return { tipo: "reinicio", texto: "WhatsApp pidió reiniciar la conexión" }
  }
  if (c === 500) {
    return { tipo: "red", texto: "sesión dañada o red (bad session)" }
  }
  if (c === null) {
    return { tipo: "red", texto: "conexión cerrada sin código (red/timeout)" }
  }
  return { tipo: "red", texto: "red/timeout u otro corte temporal" }
}
