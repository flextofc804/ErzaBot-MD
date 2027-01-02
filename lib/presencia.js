import { logEvento, logSubbot, depuracionActiva } from "./logger.js"

// Presencia "en línea" para que WhatsApp muestre el número activo.
// markOnlineOnConnect queda en false a propósito: así WhatsApp no marca en
// línea solo por abrir el socket, y nosotros mandamos "available" cuando toca.
//
// Renovación: cada 5 minutos (+ hasta 30 s al azar). WhatsApp Web manda
// presencia cada vez que usás la app; una sola nota "available" cada 5 minutos
// por número es muy poco tráfico (12 por hora) y no dispara límites. Mandarla
// más seguido (cada pocos segundos) sí puede parecer spam y no hace falta:
// WhatsApp mantiene "en línea" mientras la sesión sigue viva.
export const PRESENCIA_RENOVACION_MS = 5 * 60 * 1000
// Al recibir un mensaje se renueva, pero no más de una vez por minuto.
const PRESENCIA_MIN_ENTRE_ENVIOS_MS = 60 * 1000
// Si un envío de presencia tarda más que esto, se da por fallido.
const PRESENCIA_TIMEOUT_MS = 20000
// Reintento suave si falla un envío de presencia: 5s, 10s, 20s, 40s y tope 60s.
const REINTENTO_BASE_MS = 5000
const REINTENTO_MAX_MS = 60000

export function crearPresencia({ sock, numero, etiqueta, tipo = "principal", alEnviar, alFallar }) {
  const nombre = etiqueta || "BOT PRINCIPAL"
  const numeroActual = () => String(typeof numero === "function" ? numero() : numero || "").replace(/[^0-9]/g, "")
  const log = (texto) => {
    if (tipo === "sub") logSubbot(`+${numeroActual()}`, texto)
    else logEvento(nombre, texto)
  }
  const logDebug = (texto) => {
    if (depuracionActiva()) log(texto)
  }
  let timer = null
  let timerReintento = null
  let abierto = false
  let envios = 0
  let fallos = 0
  let fallosSeguidos = 0
  let ultimoEnvio = 0

  function limpiarReintento() {
    if (timerReintento) {
      clearTimeout(timerReintento)
      timerReintento = null
    }
  }

  // Un fallo de presencia NUNCA cierra la conexión: solo se reintenta suave.
  function programarReintento() {
    if (!abierto || timerReintento) return
    const n = Math.min(fallosSeguidos - 1, 4)
    const espera = Math.min(REINTENTO_MAX_MS, REINTENTO_BASE_MS * Math.pow(2, Math.max(0, n)))
    timerReintento = setTimeout(async () => {
      timerReintento = null
      if (!abierto) return
      const ok = await enviar("reintento")
      if (!ok) programarReintento()
    }, espera)
    if (typeof timerReintento.unref === "function") timerReintento.unref()
  }

  async function enviar(motivo) {
    if (!abierto || !sock?.sendPresenceUpdate) return false
    try {
      await Promise.race([
        sock.sendPresenceUpdate("available"),
        new Promise((_, rechazar) => setTimeout(() => rechazar(new Error("tiempo de espera agotado")), PRESENCIA_TIMEOUT_MS))
      ])
      envios += 1
      fallosSeguidos = 0
      limpiarReintento()
      ultimoEnvio = Date.now()
      logDebug(`presencia: available enviado (${motivo}) · total ${envios}`)
      try {
        await alEnviar?.({ motivo, total: envios })
      } catch (error) {
        log(`presencia: falló el aviso interno (${motivo}): ${error?.message || error}`)
      }
      return true
    } catch (error) {
      fallos += 1
      fallosSeguidos += 1
      const detalle = String(error?.message || error || "error desconocido")
      log(`presencia: falló available (${motivo}): ${detalle} (no se corta la conexión; se reintenta)`)
      try {
        await alFallar?.({ motivo, error: detalle })
      } catch {}
      programarReintento()
      return false
    }
  }

  function programar() {
    if (timer) clearTimeout(timer)
    timer = null
    if (!abierto) return
    const espera = PRESENCIA_RENOVACION_MS + Math.floor(Math.random() * 30000)
    timer = setTimeout(async () => {
      timer = null
      if (!abierto) return
      await enviar("renovación")
      programar()
    }, espera)
    if (typeof timer.unref === "function") timer.unref()
  }

  return {
    // Llamar cuando connection.update da "open". Devuelve true si WhatsApp
    // aceptó la presencia "available" (si no, queda reintentando en segundo plano).
    async alConectar() {
      abierto = true
      ultimoEnvio = 0
      fallosSeguidos = 0
      limpiarReintento()
      const ok = await enviar("conexión")
      programar()
      return ok
    },
    // Llamar cuando connection.update da "close" o el socket se reemplaza.
    alCerrar(motivo = "cierre") {
      if (abierto) logDebug(`presencia: se detiene la renovación (${motivo})`)
      abierto = false
      if (timer) {
        clearTimeout(timer)
        timer = null
      }
      limpiarReintento()
    },
    // Llamar al recibir un mensaje (no propio). Renueva como mucho 1 vez/min.
    async alRecibir() {
      if (!abierto) return
      if (Date.now() - ultimoEnvio < PRESENCIA_MIN_ENTRE_ENVIOS_MS) return
      await enviar("mensaje recibido")
    },
    estaAbierto: () => abierto,
    envios: () => envios,
    fallos: () => fallos,
    ultimoEnvioOk: () => ultimoEnvio
  }
}
