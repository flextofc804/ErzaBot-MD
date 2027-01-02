// Semaforo para trabajo pesado: ffmpeg/yt-dlp y sharp/canvas.
//
// El bot puede recibir muchos comandos a la vez. Sin limite, cada uno lanza
// un proceso de ffmpeg o yt-dlp y se come la RAM del servidor. Este modulo
// pone un tope de procesos simultaneos y una cola de espera con tope.
//
// Limites:
// - ffmpeg/yt-dlp: 2 a la vez.
// - sharp/canvas: 2 a la vez.
//
// Si el bot principal y los sub-bots corren en el mismo proceso, el semaforo
// es compartido. Si corren en procesos separados (como hoy, con subbot-worker),
// el limite es por proceso: con 1 principal + 30 sub-bots, el peor caso es
// 31 procesos * 2 = 62 ffmpeg/yt-dlp y 62 sharp/canvas al mismo tiempo.

const MAX_FFMPEG = 2
const MAX_SHARP = 2
const MAX_COLA = 8
const ESPERA_MAX_MS = 30000

export class SemaforoPesado {
  constructor(nombre, maximo, colaMax = MAX_COLA, esperaMaxMs = ESPERA_MAX_MS) {
    this.nombre = nombre
    this.maximo = maximo
    this.colaMax = colaMax
    this.esperaMaxMs = esperaMaxMs
    this.activos = 0
    this.cola = []
  }

  adquirir(etiqueta = "") {
    return new Promise((resolver, rechazar) => {
      const entrar = () => {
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
        entrar()
        return
      }

      if (this.cola.length >= this.colaMax) {
        rechazar(new Error(`ocupado: demasiados trabajos de ${this.nombre} en espera`))
        return
      }

      const entrada = {
        etiqueta,
        resolver: entrar,
        rechazar,
        timer: null
      }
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
    while (this.activos < this.maximo && this.cola.length) {
      const siguiente = this.cola.shift()
      if (siguiente.timer) clearTimeout(siguiente.timer)
      try {
        siguiente.resolver()
      } catch {}
      // resolver() incrementa activos; salir para no liberar mas de uno por llamada.
      break
    }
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

export const semaforoFfmpeg = new SemaforoPesado("ffmpeg/yt-dlp", MAX_FFMPEG)
export const semaforoSharp = new SemaforoPesado("sharp/canvas", MAX_SHARP)

export async function conFfmpeg(tarea, opciones = {}) {
  return semaforoFfmpeg.ejecutar(tarea, opciones)
}

export async function conSharp(tarea, opciones = {}) {
  return semaforoSharp.ejecutar(tarea, opciones)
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
