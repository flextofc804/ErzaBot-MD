import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"

// ---------- ESTADO COMPARTIDO DEL PANEL ----------
// Un único archivo para todo lo que el panel y WhatsApp pueden cambiar desde
// procesos distintos (servidor del panel, bot principal y cada sub-bot en su
// propio hijo):
//
//   {
//     "botPrincipalPausado": false,
//     "subbotsPausados": { "<numero>": true },
//     "gruposOff": { "principal": { "<jid>": true }, "<numero>": {} },
//     "comandosOff": { "principal": ["play"], "<numero>": [] }
//   }
//
// Cada instancia ("principal" o el número de un sub-bot) tiene SU propia
// entrada: apagar algo acá nunca toca a las demás instancias.
const RAIZ = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
export const ARCHIVO_ESTADO = path.join(RAIZ, "web", "panel-state.json")
const ARCHIVO_TMP = ARCHIVO_ESTADO + ".tmp"
const ARCHIVO_LOCK = ARCHIVO_ESTADO + ".lock"
const LOCK_ESPERA_MS = 20
const LOCK_INTENTOS = 60
const LOCK_CADUCO_MS = 5000

// Cache por firma del archivo (mtime + tamaño): el proceso que atiende
// WhatsApp lee el estado en cada mensaje sin parsear el JSON de nuevo.
let cache = { firma: "", estado: null }

function objeto(valor) {
  return valor && typeof valor === "object" && !Array.isArray(valor) ? valor : {}
}

function soloDigitos(valor) {
  return String(valor ?? "").replace(/[^0-9]/g, "")
}

function idInstancia(numero) {
  return soloDigitos(numero) || "principal"
}

function listaComandos(valor) {
  const salida = []
  for (const item of Array.isArray(valor) ? valor : []) {
    const nombre = String(item ?? "").toLowerCase().trim()
    if (nombre && !salida.includes(nombre)) salida.push(nombre)
  }
  return salida
}

function mapaGrupos(valor) {
  const salida = {}
  if (!valor || typeof valor !== "object" || Array.isArray(valor)) return salida
  for (const [jid, apagado] of Object.entries(valor)) {
    if (apagado === true) salida[String(jid)] = true
  }
  return salida
}

function clonar(estado) {
  return JSON.parse(JSON.stringify(estado))
}

// Acepta tanto el formato nuevo como el archivo viejo del panel
// (comandosOff: [] y gruposOff: { jid: true }), que queda como config del
// Bot Principal para no perder lo que ya estaba apagado.
export function normalizarEstado(crudo) {
  const base = objeto(crudo)
  const subbotsPausados = {}
  for (const [clave, valor] of Object.entries(objeto(base.subbotsPausados))) {
    const num = soloDigitos(clave)
    if (valor === true && num) subbotsPausados[num] = true
  }

  const gruposOff = {}
  const crudoGrupos = base.gruposOff
  if (crudoGrupos && typeof crudoGrupos === "object" && !Array.isArray(crudoGrupos)) {
    const plano = Object.values(crudoGrupos).some((v) => v === true || v === false)
    if (plano) {
      const limpio = mapaGrupos(crudoGrupos)
      if (Object.keys(limpio).length) gruposOff.principal = limpio
    } else {
      for (const [clave, valor] of Object.entries(crudoGrupos)) {
        gruposOff[idInstancia(clave)] = mapaGrupos(valor)
      }
    }
  }

  const comandosOff = {}
  const crudoComandos = base.comandosOff
  if (Array.isArray(crudoComandos)) {
    const limpio = listaComandos(crudoComandos)
    if (limpio.length) comandosOff.principal = limpio
  } else if (crudoComandos && typeof crudoComandos === "object") {
    for (const [clave, valor] of Object.entries(crudoComandos)) {
      comandosOff[idInstancia(clave)] = listaComandos(valor)
    }
  }

  return {
    botPrincipalPausado: base.botPrincipalPausado === true,
    subbotsPausados,
    gruposOff,
    comandosOff
  }
}

function firmaArchivo() {
  try {
    const st = fs.statSync(ARCHIVO_ESTADO)
    return `${st.mtimeMs}:${st.size}`
  } catch {
    return "0:0"
  }
}

export function leerEstado() {
  const firma = firmaArchivo()
  if (cache.estado && cache.firma === firma) return clonar(cache.estado)
  let estado = normalizarEstado({})
  try {
    const crudo = fs.readFileSync(ARCHIVO_ESTADO, "utf8").trim()
    if (crudo) estado = normalizarEstado(JSON.parse(crudo))
  } catch {}
  cache = { firma, estado }
  return clonar(estado)
}

function dormir(ms) {
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
  } catch {
    const limite = Date.now() + ms
    while (Date.now() < limite) {}
  }
}

// Bloqueo entre procesos: el panel y cada worker de sub-bot escriben este
// mismo archivo, así que el read-modify-write se serializa como database.json.
function tomarBloqueo() {
  for (let intento = 0; intento < LOCK_INTENTOS; intento += 1) {
    try {
      const descriptor = fs.openSync(ARCHIVO_LOCK, "wx")
      fs.writeSync(descriptor, String(process.pid))
      fs.closeSync(descriptor)
      return true
    } catch {
      try {
        const edad = Date.now() - fs.statSync(ARCHIVO_LOCK).mtimeMs
        if (edad > LOCK_CADUCO_MS) fs.rmSync(ARCHIVO_LOCK, { force: true })
      } catch {}
      dormir(LOCK_ESPERA_MS)
    }
  }
  return false
}

function liberarBloqueo() {
  try {
    fs.rmSync(ARCHIVO_LOCK, { force: true })
  } catch {}
}

function escribir(estado) {
  const contenido = JSON.stringify(estado, null, 2) + "\n"
  fs.mkdirSync(path.dirname(ARCHIVO_ESTADO), { recursive: true })
  fs.writeFileSync(ARCHIVO_TMP, contenido, "utf8")
  fs.renameSync(ARCHIVO_TMP, ARCHIVO_ESTADO)
  cache = { firma: firmaArchivo(), estado: clonar(estado) }
}

export function actualizarEstado(mutador) {
  const bloqueado = tomarBloqueo()
  try {
    // Se relee bajo lock para no pisar cambios de otro proceso.
    cache = { firma: "", estado: null }
    const estado = leerEstado()
    mutador(estado)
    escribir(normalizarEstado(estado))
    return clonar(cache.estado)
  } finally {
    if (bloqueado) liberarBloqueo()
  }
}

// ---------- PAUSA GLOBAL DE UNA INSTANCIA ----------
export function instanciaPausada(numero) {
  const id = idInstancia(numero)
  const estado = leerEstado()
  if (id === "principal") return estado.botPrincipalPausado === true
  return estado.subbotsPausados[id] === true
}

export function pausarInstancia(numero, pausado = true) {
  const id = idInstancia(numero)
  actualizarEstado((estado) => {
    if (id === "principal") {
      estado.botPrincipalPausado = pausado === true
      return
    }
    if (pausado) estado.subbotsPausados[id] = true
    else delete estado.subbotsPausados[id]
  })
  return id
}

export function instanciasPausadas() {
  return Object.keys(leerEstado().subbotsPausados)
}

// ---------- INTERRUPTORES POR INSTANCIA ----------
// Devuelve qué mapas tiene ya guardados esa instancia en el archivo del panel.
// Si todavía no tiene entrada, el llamador cae a la config vieja de
// database.json (migración sin perder apagados previos).
export function estadoInstanciaPanel(numero) {
  const id = idInstancia(numero)
  const estado = leerEstado()
  return {
    id,
    tieneComandos: Object.prototype.hasOwnProperty.call(estado.comandosOff, id),
    tieneGrupos: Object.prototype.hasOwnProperty.call(estado.gruposOff, id),
    comandosOff: Array.isArray(estado.comandosOff[id]) ? [...estado.comandosOff[id]] : [],
    gruposOff: { ...(estado.gruposOff[id] || {}) }
  }
}

export function guardarInterruptores(numero, { comandosOff, gruposOff } = {}) {
  const id = idInstancia(numero)
  actualizarEstado((estado) => {
    estado.comandosOff[id] = listaComandos(comandosOff)
    estado.gruposOff[id] = mapaGrupos(gruposOff)
  })
  return id
}

export function grupoApagadoEnPanel(numero, groupId) {
  const jid = String(groupId || "").trim()
  if (!jid) return false
  return estadoInstanciaPanel(numero).gruposOff[jid] === true
}

export function comandoApagadoEnPanel(numero, comando) {
  const nombre = String(comando || "").toLowerCase().trim()
  if (!nombre) return false
  return estadoInstanciaPanel(numero).comandosOff.includes(nombre)
}

export default {
  ARCHIVO_ESTADO,
  normalizarEstado,
  leerEstado,
  actualizarEstado,
  instanciaPausada,
  pausarInstancia,
  instanciasPausadas,
  estadoInstanciaPanel,
  guardarInterruptores,
  grupoApagadoEnPanel,
  comandoApagadoEnPanel
}
