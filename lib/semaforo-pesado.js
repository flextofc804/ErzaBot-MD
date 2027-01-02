// Trabajo pesado compartido entre el bot principal y los sub-bots.
//
// Límite global: 3 trabajos pesados a la vez en todo el servidor. El proceso
// principal es el dueño del semáforo. Los sub-bots (procesos hijos) piden
// turno por IPC; si el IPC no está disponible, usan un límite local de 1.

const MAX_GLOBAL = 3
const MAX_COLA_GLOBAL = 12
const TIMEOUT_GLOBAL_MS = 30000
const TIMEOUT_IPC_MS = 35000

export class SemaforoPesado {
  constructor(nombre, maximo, colaMax = 8, esperaMaxMs = 30000) {
    this.nombre = nombre
    this.maximo = maximo
    this.colaMax = colaMax
    this.esperaMaxMs = esperaMaxMs
    this.activos = 0
    this.cola = []
  }

  adquirir(etiqueta = "") {
    return new Promise((resolver, rechazar) => {
      const otorgar = () => {
        this.activos += 1
        let liberado = false
        const liberar = () => {
          if (liberado) return
          liberado = true
          this.activos = Math.max(0, this.activos - 1)
          this.siguiente()
        }
        resolver(liberar)
      }

      if (this.activos < this.maximo) {
        otorgar()
        return
      }

      if (this.cola.length >= this.colaMax) {
        rechazar(new Error(`ocupado: demasiados trabajos de ${this.nombre} en espera`))
        return
      }

      const entrada = { etiqueta, resolver: otorgar, rechazar, timer: null }
      entrada.timer = setTimeout(() => {
        const indice = this.cola.indexOf(entrada)
        if (indice !== -1) this.cola.splice(indice, 1)
        rechazar(new Error(`ocupado: tiempo de espera agotado para ${this.nombre}`))
      }, this.esperaMaxMs)
      if (typeof entrada.timer.unref === "function") entrada.timer.unref()
      this.cola.push(entrada)
    })
  }

  siguiente() {
    if (this.activos >= this.maximo || !this.cola.length) return
    const siguiente = this.cola.shift()
    if (siguiente.timer) clearTimeout(siguiente.timer)
    try { siguiente.resolver() } catch {}
  }

  async ejecutar(tarea, opciones = {}) {
    const liberar = await this.adquirir(opciones.etiqueta || "")
    try {
      return await tarea()
    } finally {
      liberar()
    }
  }

  estado() {
    return { nombre: this.nombre, maximo: this.maximo, activos: this.activos, enCola: this.cola.length, colaMax: this.colaMax }
  }
}

// Semáforo global del proceso principal.
class SemaforoGlobal {
  constructor(maximo = MAX_GLOBAL, colaMax = MAX_COLA_GLOBAL, esperaMaxMs = TIMEOUT_GLOBAL_MS) {
    this.maximo = maximo
    this.colaMax = colaMax
    this.esperaMaxMs = esperaMaxMs
    this.activos = 0
    this.cola = []
    this.duenos = new Map() // ownerId -> liberar[]
  }

  adquirir(etiqueta = "", ownerId = null) {
    return new Promise((resolver, rechazar) => {
      const otorgar = () => {
        this.activos += 1
        let liberado = false
        const liberar = () => {
          if (liberado) return
          liberado = true
          this.activos = Math.max(0, this.activos - 1)
          if (ownerId) {
            const lista = this.duenos.get(ownerId)
            if (lista) {
              const i = lista.indexOf(liberar)
              if (i !== -1) lista.splice(i, 1)
              if (!lista.length) this.duenos.delete(ownerId)
            }
          }
          this.siguiente()
        }
        if (ownerId) {
          if (!this.duenos.has(ownerId)) this.duenos.set(ownerId, [])
          this.duenos.get(ownerId).push(liberar)
        }
        resolver(liberar)
      }

      if (this.activos < this.maximo) {
        otorgar()
        return
      }

      if (this.cola.length >= this.colaMax) {
        rechazar(new Error("ocupado: demasiados trabajos pesados en espera"))
        return
      }

      const entrada = { etiqueta, resolver: otorgar, rechazar, timer: null }
      entrada.timer = setTimeout(() => {
        const indice = this.cola.indexOf(entrada)
        if (indice !== -1) this.cola.splice(indice, 1)
        rechazar(new Error("ocupado: tiempo de espera agotado"))
      }, this.esperaMaxMs)
      if (typeof entrada.timer.unref === "function") entrada.timer.unref()
      this.cola.push(entrada)
    })
  }

  siguiente() {
    if (this.activos >= this.maximo || !this.cola.length) return
    const siguiente = this.cola.shift()
    if (siguiente.timer) clearTimeout(siguiente.timer)
    try { siguiente.resolver() } catch {}
  }

  liberarPorDueno(ownerId) {
    const lista = this.duenos.get(ownerId)
    if (!lista || !lista.length) return
    this.duenos.delete(ownerId)
    for (const liberar of [...lista]) liberar()
  }

  estado() {
    return { maximo: this.maximo, activos: this.activos, enCola: this.cola.length, colaMax: this.colaMax }
  }
}

const esWorker = Boolean(process.send)
const semaforoGlobalPrincipal = esWorker ? null : new SemaforoGlobal()
const semaforoFallback = new SemaforoPesado("fallback", 1)

// Cliente IPC para workers.
const pendientesIPC = new Map()
let seqIPC = 0

if (esWorker) {
  process.on("message", (msg) => {
    if (!msg || typeof msg !== "object") return
    if (msg.type !== "heavyAcquireResult") return
    const pendiente = pendientesIPC.get(msg.id)
    if (!pendiente) return
    pendientesIPC.delete(msg.id)
    clearTimeout(pendiente.timer)
    if (msg.ok) {
      const liberar = () => {
        try { process.send({ type: "heavyRelease", id: msg.id }) } catch {}
      }
      pendiente.resolve(liberar)
    } else {
      pendiente.reject(new Error(msg.error || "ocupado: no hay turno disponible"))
    }
  })
}

async function adquirirPorIPC(etiqueta) {
  if (!process.send) throw new Error("ipc no disponible")
  const id = `h${++seqIPC}`
  return new Promise((resolver, rechazar) => {
    const timer = setTimeout(() => {
      pendientesIPC.delete(id)
      rechazar(new Error("ocupado: tiempo de espera agotado"))
    }, TIMEOUT_IPC_MS)
    if (typeof timer.unref === "function") timer.unref()
    pendientesIPC.set(id, { resolver, rechazar, timer })
    try {
      process.send({ type: "heavyAcquire", id, etiqueta })
    } catch (error) {
      pendientesIPC.delete(id)
      clearTimeout(timer)
      rechazar(new Error("ipc no disponible"))
    }
  })
}

export async function adquirirTrabajoPesado(etiqueta = "", ownerId = null) {
  if (esWorker) {
    try {
      return await adquirirPorIPC(etiqueta)
    } catch (error) {
      if (String(error?.message || error).includes("ipc no disponible")) {
        return semaforoFallback.adquirir(etiqueta)
      }
      throw error
    }
  }
  return semaforoGlobalPrincipal.adquirir(etiqueta, ownerId)
}

export function liberarTrabajoPesadoPorDueno(ownerId) {
  if (!esWorker && semaforoGlobalPrincipal) semaforoGlobalPrincipal.liberarPorDueno(ownerId)
}

export async function conTrabajoPesado(tarea, opciones = {}) {
  const liberar = await adquirirTrabajoPesado(opciones.etiqueta || "", opciones.ownerId || null)
  try {
    return await tarea()
  } finally {
    liberar()
  }
}

// Compatibilidad con el código existente.
export async function conFfmpeg(tarea, opciones = {}) {
  return conTrabajoPesado(tarea, opciones)
}

export async function conSharp(tarea, opciones = {}) {
  return conTrabajoPesado(tarea, opciones)
}

export const MAX_PIXELES_CANVAS = 10_000_000
export const MAX_PIXELES_SHARP = 25_000_000

export function limitarDimensiones(ancho, alto, maxPixeles = MAX_PIXELES_CANVAS) {
  const w = Math.max(1, Number(ancho) || 1)
  const h = Math.max(1, Number(alto) || 1)
  if (w * h <= maxPixeles) return { ancho: w, alto: h }
  const escala = Math.sqrt(maxPixeles / (w * h))
  return { ancho: Math.max(1, Math.floor(w * escala)), alto: Math.max(1, Math.floor(h * escala)) }
}

export function estadoTrabajoPesado() {
  if (esWorker) return { modo: "worker", fallback: true }
  return { modo: "principal", ...semaforoGlobalPrincipal.estado() }
}
