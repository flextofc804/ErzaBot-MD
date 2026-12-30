import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"

// Último mensaje / última respuesta / última vez que se guardó sesión, POR
// INSTANCIA ("principal" o el número del sub-bot).
//
// Cada proceso (principal o cada worker) escribe SOLO su archivo
// sessions/actividad/<id>.json: así no hay peleas de escritura entre procesos.
// Se guarda con retardo (2 s): en memoria se actualiza al instante y al disco
// se escribe una sola vez cada 2 s como máximo. Un reinicio no vuelve a "nunca".
const RAIZ = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const CARPETA = path.join(RAIZ, "sessions", "actividad")
const RETARDO_GUARDADO_MS = 2000
const VACIO = () => ({ ultimoMensaje: 0, ultimaRespuesta: 0, sesionGuardada: 0 })

let idActual = "principal"
let datos = VACIO()
let sucio = false
let timer = null
let yaCargo = false

function archivoDe(id) {
  const limpio = String(id || "principal").replace(/[^0-9]/g, "") || "principal"
  return path.join(CARPETA, `${limpio}.json`)
}

function cargar() {
  yaCargo = true
  try {
    const crudo = JSON.parse(fs.readFileSync(archivoDe(idActual), "utf8"))
    datos = {
      ultimoMensaje: Number(crudo?.ultimoMensaje) || 0,
      ultimaRespuesta: Number(crudo?.ultimaRespuesta) || 0,
      sesionGuardada: Number(crudo?.sesionGuardada) || 0
    }
  } catch {
    // Sin archivo todavía: se empieza de cero. No es un error.
  }
}

export function usarActividad(id) {
  idActual = String(id || "principal").replace(/[^0-9]/g, "") || "principal"
  yaCargo = false
  datos = VACIO()
  cargar()
  return { ...datos }
}

export function actividadActual() {
  if (!yaCargo) cargar()
  return { ...datos }
}

/** Cualquier mensaje entrante (no propio), sea o no comando. */
export function registrarMensaje(t = Date.now()) {
  if (!yaCargo) cargar()
  datos.ultimoMensaje = Math.max(datos.ultimoMensaje || 0, t)
  programarGuardado()
}

/** Solo cuando el bot manda algo. */
export function registrarRespuesta(t = Date.now()) {
  if (!yaCargo) cargar()
  datos.ultimaRespuesta = Math.max(datos.ultimaRespuesta || 0, t)
  programarGuardado()
}

/** Cada vez que se guarda la sesión (creds.update). */
export function registrarSesionGuardada(t = Date.now()) {
  if (!yaCargo) cargar()
  datos.sesionGuardada = Math.max(datos.sesionGuardada || 0, t)
  programarGuardado()
}

function programarGuardado() {
  sucio = true
  if (timer) return
  timer = setTimeout(() => {
    timer = null
    volcarAhora()
  }, RETARDO_GUARDADO_MS)
  if (typeof timer.unref === "function") timer.unref()
}

export function volcarAhora() {
  if (timer) {
    clearTimeout(timer)
    timer = null
  }
  if (!sucio) return false
  sucio = false
  try {
    fs.mkdirSync(CARPETA, { recursive: true })
    const ruta = archivoDe(idActual)
    const tmp = `${ruta}.${process.pid}.tmp`
    fs.writeFileSync(tmp, JSON.stringify({ id: idActual, ...datos }), "utf8")
    fs.renameSync(tmp, ruta)
    return true
  } catch {
    sucio = true
    return false
  }
}

/** Lee la actividad guardada de cualquier instancia (lo usa el proceso maestro). */
export function leerActividad(id) {
  try {
    const crudo = JSON.parse(fs.readFileSync(archivoDe(id), "utf8"))
    return {
      ultimoMensaje: Number(crudo?.ultimoMensaje) || 0,
      ultimaRespuesta: Number(crudo?.ultimaRespuesta) || 0,
      sesionGuardada: Number(crudo?.sesionGuardada) || 0
    }
  } catch {
    return VACIO()
  }
}
