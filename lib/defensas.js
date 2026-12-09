import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"

// ---------- DEFENSAS DEL BOT ----------
// Todo lo que frena el spam vive aca, separado del handler: cooldown por
// comando y por usuario, limite por chat, bloqueo automatico de spammers y
// una cola con tope para que la API de WhatsApp no se sature.
const RAIZ = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const ARCHIVO_LOG = path.join(RAIZ, "sessions", "seguridad.log")
const MAX_LOG = 256 * 1024

const CONFIG = {
  cooldownComandoMs: 4000, // mismo comando del mismo usuario
  usuarioMax: 8, // comandos por usuario
  usuarioVentanaMs: 10000,
  chatMax: 25, // comandos por chat (grupo o privado)
  chatVentanaMs: 60000,
  bloqueoMs: 10 * 60 * 1000,
  avisosMax: 3, // avisos antes del bloqueo
  avisosVentanaMs: 5 * 60 * 1000,
  colaMax: 24,
  enParalelo: 6
}

const comandos = new Map()
const porUsuario = new Map()
const porChat = new Map()
const avisos = new Map()
const bloqueados = new Map()

const TEXTO_LENTO = "> Estoy lento ahora mismo ⏳\n> Prueba otra vez en unos segundos."

function ahora() {
  return Date.now()
}

function limpiarMapa(mapa, ventana) {
  const t = ahora()
  for (const [clave, valor] of mapa) {
    if (Array.isArray(valor)) {
      const vivos = valor.filter((marca) => t - marca < ventana)
      if (vivos.length) mapa.set(clave, vivos)
      else mapa.delete(clave)
    } else if (t - valor > ventana) {
      mapa.delete(clave)
    }
  }
  if (mapa.size > 8000) mapa.clear()
}

function anotarLog(linea) {
  try {
    fs.mkdirSync(path.dirname(ARCHIVO_LOG), { recursive: true })
    try {
      const st = fs.statSync(ARCHIVO_LOG)
      if (st.size > MAX_LOG) fs.renameSync(ARCHIVO_LOG, ARCHIVO_LOG + ".1")
    } catch {}
    fs.appendFileSync(ARCHIVO_LOG, `${new Date().toISOString()} ${linea}\n`)
  } catch {}
}

function contar(mapa, clave, ventana) {
  const t = ahora()
  const lista = (mapa.get(clave) || []).filter((marca) => t - marca < ventana)
  lista.push(t)
  mapa.set(clave, lista)
  return lista.length
}

function bloquear(clave, motivo) {
  bloqueados.set(clave, ahora() + CONFIG.bloqueoMs)
  anotarLog(`BLOQUEO ${clave} motivo=${motivo} minutos=${Math.round(CONFIG.bloqueoMs / 60000)}`)
}

function avisar(clave, motivo) {
  const veces = contar(avisos, clave, CONFIG.avisosVentanaMs)
  anotarLog(`AVISO ${clave} motivo=${motivo} veces=${veces}`)
  if (veces >= CONFIG.avisosMax) {
    bloquear(clave, motivo)
    avisos.delete(clave)
    return true
  }
  return false
}

// Devuelve { ok, texto } . Si ok es false y no hay texto, se ignora en
// silencio (spam normal); si hay texto, el bot avisa una sola vez.
export function revisarComando({ instancia = "BOT", chat = "", sender = "", numero = "", comando = "", esOwner = false } = {}) {
  const t = ahora()
  if (comandos.size > 8000) comandos.clear()
  if (porUsuario.size > 8000) porUsuario.clear()
  if (porChat.size > 4000) porChat.clear()
  if (bloqueados.size > 4000) limpiarMapa(bloqueados, CONFIG.bloqueoMs)

  const idUsuario = `${instancia}|${numero || sender}`
  const idChat = `${instancia}|${chat}`

  if (esOwner) {
    // El dueño no tiene esperas ni bloqueos: solo se cuentan sus comandos.
    bloqueados.delete(idUsuario)
    contar(porUsuario, idUsuario, CONFIG.usuarioVentanaMs)
    contar(porChat, idChat, CONFIG.chatVentanaMs)
    return { ok: true }
  }

  const hasta = bloqueados.get(idUsuario)
  if (hasta) {
    if (hasta > t) {
      const minutos = Math.max(1, Math.ceil((hasta - t) / 60000))
      return { ok: false, texto: `> Estás bloqueado por spam ⛔\n> Vuelve en ${minutos} min.` }
    }
    bloqueados.delete(idUsuario)
  }

  const claveComando = `${idUsuario}|${comando}`
  const ultimo = comandos.get(claveComando) || 0
  if (t - ultimo < CONFIG.cooldownComandoMs) return { ok: false }
  comandos.set(claveComando, t)

  const totalUsuario = contar(porUsuario, idUsuario, CONFIG.usuarioVentanaMs)
  if (totalUsuario > CONFIG.usuarioMax) {
    const nuevoBloqueo = avisar(idUsuario, "muchos comandos seguidos")
    return {
      ok: false,
      texto: nuevoBloqueo
        ? `> Demasiados comandos ⛔\n> Quedaste bloqueado ${Math.round(CONFIG.bloqueoMs / 60000)} min.`
        : "> Más despacio 🐢\n> Espera unos segundos."
    }
  }

  const totalChat = contar(porChat, idChat, CONFIG.chatVentanaMs)
  if (totalChat > CONFIG.chatMax) {
    const nuevoBloqueo = avisar(idChat, "chat saturado de comandos")
    if (nuevoBloqueo) {
      return {
        ok: false,
        texto: `> Este chat va muy rápido ⛔\n> Comandos pausados ${Math.round(CONFIG.bloqueoMs / 60000)} min.`
      }
    }
    return { ok: false }
  }

  return { ok: true }
}

// ---------- COLA DE EJECUCION ----------
const cola = []
let activos = 0

function siguiente() {
  if (activos >= CONFIG.enParalelo) return
  const tarea = cola.shift()
  if (!tarea) return
  activos += 1
  Promise.resolve()
    .then(tarea.trabajo)
    .then(tarea.resolver, tarea.rechazar)
    .finally(() => {
      activos -= 1
      siguiente()
    })
}

// Si hay demasiada cola, devuelve { saturado: true } en vez de encolar más.
export function ejecutarEnCola(trabajo) {
  if (activos >= CONFIG.enParalelo || cola.length) {
    if (cola.length >= CONFIG.colaMax) return Promise.resolve({ saturado: true })
    return new Promise((resolver, rechazar) => {
      cola.push({ trabajo, resolver, rechazar })
      siguiente()
    }).then((valor) => ({ valor }))
  }
  activos += 1
  return Promise.resolve()
    .then(trabajo)
    .then((valor) => ({ valor }))
    .finally(() => {
      activos -= 1
      siguiente()
    })
}

export function saturado() {
  return cola.length >= CONFIG.colaMax || activos >= CONFIG.enParalelo + 2
}

export function estadoDefensas() {
  const t = ahora()
  let bloqueadosActivos = 0
  for (const hasta of bloqueados.values()) if (hasta > t) bloqueadosActivos += 1
  return {
    activos,
    enCola: cola.length,
    bloqueados: bloqueadosActivos,
    saturado: saturado(),
    config: { ...CONFIG }
  }
}

export function registrarSospechoso(texto) {
  anotarLog(texto)
}

export const TEXTO_SATURADO = TEXTO_LENTO

export default {
  revisarComando,
  ejecutarEnCola,
  saturado,
  estadoDefensas,
  registrarSospechoso,
  TEXTO_SATURADO
}
