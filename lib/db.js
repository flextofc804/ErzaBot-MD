import fs from "fs"
import path from "path"
import crypto from "crypto"
import { fileURLToPath } from "url"
import { OWNER_NUMERO, OWNER_NUMEROS } from "../config.js"
import { estadoInstanciaPanel, guardarInterruptores } from "./panelState.js"

const RAIZ = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
export const ARCHIVO_DB = path.join(RAIZ, "database.json")
const ARCHIVO_TMP = path.join(RAIZ, "database.json.tmp")
const CARPETA_BACKUPS = path.join(RAIZ, "backups")

const ARCHIVO_BLOQUEO = path.join(RAIZ, "database.json.lock")
const BLOQUEO_ESPERA_MS = 25
const BLOQUEO_INTENTOS = 60
const BLOQUEO_CADUCO_MS = 5000

let db = null
let guardando = false
let guardadoPendiente = false
// Texto exacto que este proceso leyó/escribió por última vez: sirve para saber
// si otro proceso (un sub-bot en su propio hijo) escribió mientras tanto.
let baseGuardada = ""

function objeto(valor) {
  return valor && typeof valor === "object" && !Array.isArray(valor) ? valor : {}
}

function limpiarNumero(valor) {
  return String(valor ?? "").replace(/[^0-9]/g, "")
}

function normalizar(cargada) {
  const base = objeto(cargada)
  const settings = objeto(base.settings)
  const groups = objeto(base.groups)
  // La bienvenida viene activada por defecto: si un grupo nunca configuró el
  // valor (no existe o es undefined), se trata como activada. Solo queda
  // apagada si un admin la apagó explícitamente (welcome === false).
  for (const grupo of Object.values(groups)) {
    if (grupo && typeof grupo === "object" && !Array.isArray(grupo) && typeof grupo.welcome !== "boolean") {
      grupo.welcome = true
    }
  }
  // La bienvenida viene desactivada por defecto. No se fuerza a los grupos.
  return {
    economy: objeto(base.economy),
    gacha: objeto(base.gacha),
    profiles: objeto(base.profiles),
    warns: objeto(base.warns),
    levels: objeto(base.levels),
    stickers: objeto(base.stickers),
    msgCounts: objeto(base.msgCounts),
    uno: objeto(base.uno),
    usuarios: objeto(base.usuarios),
    groups,
    subbots: objeto(base.subbots),
    instancias: objeto(base.instancias),
    settings: {
      ...settings,
      welcomeDefaultOn: true,
      owners: Array.isArray(settings.owners) ? settings.owners.map(limpiarNumero).filter(Boolean) : [],
      modoPrivado: settings.modoPrivado === true,
      comandosOff: Array.isArray(settings.comandosOff) ? settings.comandosOff.map((c) => String(c).toLowerCase()) : [],
      subbotsAvisados: Array.isArray(settings.subbotsAvisados) ? settings.subbotsAvisados.map(String) : [],
      avisoPrivado: objeto(settings.avisoPrivado),
      mapLid: objeto(settings.mapLid)
    }
  }
}

function escribirAtomico(contenido) {
  fs.writeFileSync(ARCHIVO_TMP, contenido, "utf8")
  fs.renameSync(ARCHIVO_TMP, ARCHIVO_DB)
}

function respaldarArchivoCorrupto() {
  try {
    if (!fs.existsSync(ARCHIVO_DB)) return ""
    const destino = path.join(RAIZ, `database.corrupto-${Date.now()}.json`)
    fs.copyFileSync(ARCHIVO_DB, destino)
    return destino
  } catch {
    return ""
  }
}

export function cargarDB() {
  try {
    if (!fs.existsSync(ARCHIVO_DB)) {
      baseGuardada = ""
      return normalizar({})
    }
    const crudo = fs.readFileSync(ARCHIVO_DB, "utf8").trim()
    if (!crudo) {
      baseGuardada = ""
      return normalizar({})
    }
    baseGuardada = crudo
    return normalizar(JSON.parse(crudo))
  } catch {
    respaldarArchivoCorrupto()
    baseGuardada = ""
    return normalizar({})
  }
}

function dormir(ms) {
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
  } catch {
    const limite = Date.now() + ms
    while (Date.now() < limite) {}
  }
}

// Bloqueo entre procesos: el bot principal y cada sub-bot escriben el mismo
// database.json, así que las escrituras se serializan con un archivo de lock.
function tomarBloqueo() {
  for (let intento = 0; intento < BLOQUEO_INTENTOS; intento += 1) {
    try {
      const descriptor = fs.openSync(ARCHIVO_BLOQUEO, "wx")
      fs.writeSync(descriptor, String(process.pid))
      fs.closeSync(descriptor)
      return true
    } catch {
      try {
        const edad = Date.now() - fs.statSync(ARCHIVO_BLOQUEO).mtimeMs
        if (edad > BLOQUEO_CADUCO_MS) fs.rmSync(ARCHIVO_BLOQUEO, { force: true })
      } catch {}
      dormir(BLOQUEO_ESPERA_MS)
    }
  }
  return false
}

function liberarBloqueo() {
  try {
    fs.rmSync(ARCHIVO_BLOQUEO, { force: true })
  } catch {}
}

// Conserva lo que otro proceso escribió y aplica solo las secciones que este
// proceso modificó (comparadas contra lo último que leyó/escribió).
function fusionarConDisco() {
  const contenido = JSON.stringify(db, null, 2)
  if (!baseGuardada || !fs.existsSync(ARCHIVO_DB)) return contenido
  let enDisco = ""
  try {
    enDisco = fs.readFileSync(ARCHIVO_DB, "utf8").trim()
  } catch {
    return contenido
  }
  if (!enDisco || enDisco === baseGuardada) return contenido
  let otro
  let base
  try {
    otro = normalizar(JSON.parse(enDisco))
    base = JSON.parse(baseGuardada)
  } catch {
    return contenido
  }
  const fusion = { ...otro }
  for (const clave of Object.keys(db)) {
    if (clave === "settings" || clave === "subbots") {
      const actuales = { ...objeto(otro[clave]) }
      const previos = objeto(base[clave])
      for (const sub of Object.keys(db[clave] || {})) {
        if (JSON.stringify(db[clave][sub]) !== JSON.stringify(previos[sub])) actuales[sub] = db[clave][sub]
      }
      fusion[clave] = actuales
      continue
    }
    if (JSON.stringify(db[clave]) !== JSON.stringify(base[clave])) fusion[clave] = db[clave]
  }
  return JSON.stringify(normalizar(fusion), null, 2)
}

export function obtenerDB() {
  if (!db) db = cargarDB()
  return db
}

export function reemplazarDB(nueva) {
  db = normalizar(nueva)
  return db
}

export function recargarDB() {
  db = cargarDB()
  return db
}

export function guardarDB() {
  if (!db) return false
  if (guardando) {
    guardadoPendiente = true
    return false
  }
  guardando = true
  const bloqueado = tomarBloqueo()
  try {
    const contenido = fusionarConDisco()
    escribirAtomico(contenido)
    baseGuardada = contenido
    // Se adopta lo fusionado sin cambiar la identidad del objeto db: los
    // comandos que ya guardaron una referencia siguen viendo datos válidos.
    const fusionado = normalizar(JSON.parse(contenido))
    for (const clave of Object.keys(fusionado)) db[clave] = fusionado[clave]
    return true
  } catch (error) {
    try {
      const contenido = JSON.stringify(db, null, 2)
      fs.writeFileSync(ARCHIVO_DB, contenido, "utf8")
      baseGuardada = contenido
      return true
    } catch {
      return false
    }
  } finally {
    if (bloqueado) liberarBloqueo()
    guardando = false
    if (guardadoPendiente) {
      guardadoPendiente = false
      setTimeout(() => {
        try {
          guardarDB()
        } catch {}
      }, 250)
    }
  }
}

export function backupDB() {
  try {
    if (!fs.existsSync(CARPETA_BACKUPS)) fs.mkdirSync(CARPETA_BACKUPS, { recursive: true })
    const destino = path.join(CARPETA_BACKUPS, `database-${new Date().toISOString().replace(/[:.]/g, "-")}.json`)
    fs.writeFileSync(destino, JSON.stringify(obtenerDB(), null, 2), "utf8")
    return destino
  } catch {
    return ""
  }
}

export function ajustesGrupo(groupId) {
  const actual = obtenerDB()
  if (!actual.groups[groupId] || typeof actual.groups[groupId] !== "object") {
    actual.groups[groupId] = {}
  }
  const grupo = actual.groups[groupId]
  if (typeof grupo.antilink !== "boolean") grupo.antilink = false
  if (typeof grupo.botOff !== "boolean") grupo.botOff = false
  if (typeof grupo.onlyadmin !== "boolean") grupo.onlyadmin = false
  if (typeof grupo.welcome !== "boolean") grupo.welcome = true
  if (typeof grupo.goodbye !== "boolean") grupo.goodbye = false
  if (typeof grupo.welcomeMsg !== "string") grupo.welcomeMsg = ""
  if (typeof grupo.goodbyeMsg !== "string") grupo.goodbyeMsg = ""
  if (!Array.isArray(grupo.comandosOff)) grupo.comandosOff = []
  // Por defecto el gacha y la economia estan activos en todos los grupos.
  // Antes quedaban en undefined y .wr respondia "gacha desactivado".
  if (typeof grupo.gacha !== "boolean") grupo.gacha = true
  if (typeof grupo.economy !== "boolean") grupo.economy = true
  if (typeof grupo.nsfw !== "boolean") grupo.nsfw = false
  if (!Number.isFinite(grupo.warnLimit)) grupo.warnLimit = 3
  return grupo
}

// Modo .subbots de un grupo leído SIEMPRE del archivo: el bot oficial y cada
// sub-bot corren en procesos distintos y cachean su propia copia de la db, así
// que si el oficial guardaba "on" el sub-bot seguía creyendo "auto" y no
// contestaba (y el oficial ya estaba callado): el grupo quedaba sin respuestas.
let cacheModoSubbots = { mtime: 0, datos: null }

export function modoSubbotsDeGrupo(groupId) {
  if (!groupId) return "auto"
  try {
    const mtime = fs.statSync(ARCHIVO_DB).mtimeMs
    if (!cacheModoSubbots.datos || mtime !== cacheModoSubbots.mtime) {
      cacheModoSubbots = { mtime, datos: JSON.parse(fs.readFileSync(ARCHIVO_DB, "utf8")) }
    }
    const valor = cacheModoSubbots.datos?.groups?.[groupId]?.subbots
    return valor === "on" || valor === "off" ? valor : "auto"
  } catch {
    return "auto"
  }
}

export function estaDesactivado(groupId, comando) {
  const actual = obtenerDB()
  const nombre = String(comando || "").toLowerCase()
  if (!nombre) return false
  const globales = Array.isArray(actual.settings.comandosOff) ? actual.settings.comandosOff : []
  if (globales.includes(nombre)) return true
  if (!groupId) return false
  const grupo = actual.groups[groupId]
  const locales = grupo && Array.isArray(grupo.comandosOff) ? grupo.comandosOff : []
  return locales.includes(nombre)
}

// ---------- CONFIGURACION AISLADA POR SUB-BOT ----------
// Cada sub-bot guarda su propia configuración en database.json:
//   db.subbots[<numero>] = { comandosOff: [], gruposOff: {}, gruposCache: [], webToken: "", ... }
// Apagar #play en un sub-bot NO afecta al bot principal ni a los demás sub-bots.
function claveSubbot(numero) {
  const clave = limpiarNumero(numero)
  return /^\d{10,15}$/.test(clave) ? clave : ""
}

export function ajustesSubbot(numero) {
  const clave = claveSubbot(numero)
  if (!clave) return null
  const actual = obtenerDB()
  if (!actual.subbots || typeof actual.subbots !== "object" || Array.isArray(actual.subbots)) actual.subbots = {}
  const previo = actual.subbots[clave]
  if (!previo || typeof previo !== "object" || Array.isArray(previo)) actual.subbots[clave] = {}
  const sub = actual.subbots[clave]
  if (!Array.isArray(sub.comandosOff)) sub.comandosOff = []
  if (!sub.gruposOff || typeof sub.gruposOff !== "object" || Array.isArray(sub.gruposOff)) sub.gruposOff = {}
  if (!Array.isArray(sub.gruposCache)) sub.gruposCache = []
  if (typeof sub.webToken !== "string") sub.webToken = ""
  return sub
}

// Comando apagado SOLO para ese sub-bot, o grupo silenciado SOLO para ese
// sub-bot. Nunca mira db.settings.comandosOff (esa es la config del principal).
export function estaApagadoEnSubbot(numero, groupId, comando) {
  const clave = claveSubbot(numero)
  if (!clave) return false
  const sub = obtenerDB().subbots?.[clave]
  if (!sub || typeof sub !== "object") return false
  const nombre = String(comando || "").toLowerCase()
  if (nombre && Array.isArray(sub.comandosOff)) {
    if (sub.comandosOff.some((c) => String(c).toLowerCase() === nombre)) return true
  }
  if (groupId && sub.gruposOff && typeof sub.gruposOff === "object" && sub.gruposOff[groupId] === true) return true
  return false
}

// ---------- INTERRUPTORES POR INSTANCIA ("principal" / cada sub-bot) ----------
// Un solo mapa por instancia dentro de database.json:
//   db.instancias["principal"] = { comandosOff: [], gruposOff: { "<jid>": true } }
//   db.instancias["54911..."]  = { comandosOff: [], gruposOff: { "<jid>": true } }
// Apagar un comando o silenciar un grupo en una instancia NO toca a las demas:
// el bot principal y cada sub-bot leen unicamente su propia entrada.
function limpiarListaComandos(lista) {
  const salida = []
  for (const c of Array.isArray(lista) ? lista : []) {
    const nombre = String(c || "").toLowerCase().trim()
    if (nombre && !salida.includes(nombre)) salida.push(nombre)
  }
  return salida
}

function limpiarMapaGrupos(mapa) {
  const salida = {}
  if (!mapa || typeof mapa !== "object" || Array.isArray(mapa)) return salida
  for (const [gid, off] of Object.entries(mapa)) {
    if (off === true) salida[String(gid)] = true
  }
  return salida
}

export function idInstancia(numero) {
  const clave = limpiarNumero(numero)
  return clave || "principal"
}

// Configuracion anterior a los mapas por instancia. Se hereda UNA sola vez para
// no perder lo que ya estaba apagado (settings/groups del principal o
// subbots[numero] de cada sub-bot).
function herenciaInstancia(datos, id) {
  const comandos = []
  const grupos = {}
  if (!datos || typeof datos !== "object") return { comandosOff: [], gruposOff: {} }
  if (id === "principal") {
    comandos.push(...(Array.isArray(datos.settings?.comandosOff) ? datos.settings.comandosOff : []))
    for (const [gid, grupo] of Object.entries(datos.groups || {})) {
      if (grupo && grupo.botOff === true) grupos[String(gid)] = true
    }
    return { comandosOff: limpiarListaComandos(comandos), gruposOff: grupos }
  }
  const sub = datos.subbots?.[id]
  if (sub && typeof sub === "object") {
    comandos.push(...(Array.isArray(sub.comandosOff) ? sub.comandosOff : []))
    Object.assign(grupos, limpiarMapaGrupos(sub.gruposOff))
  }
  return { comandosOff: limpiarListaComandos(comandos), gruposOff: grupos }
}

export function ajustesInstancia(numero) {
  const actual = obtenerDB()
  // El mapa completo se refresca desde el archivo antes de tocarlo: si no, el
  // proceso que guarda con una copia vieja (por ejemplo un sub-bot en su hijo)
  // reemplazaria la seccion entera y borraria las entradas de las demas
  // instancias.
  const enDisco = dbEnDisco()
  if (enDisco && enDisco.instancias && typeof enDisco.instancias === "object") {
    actual.instancias = { ...objeto(enDisco.instancias), ...objeto(actual.instancias) }
  }
  if (!actual.instancias || typeof actual.instancias !== "object" || Array.isArray(actual.instancias)) actual.instancias = {}
  const id = idInstancia(numero)
  const previo = actual.instancias[id]
  if (!previo || typeof previo !== "object" || Array.isArray(previo)) actual.instancias[id] = {}
  const inst = actual.instancias[id]
  inst.comandosOff = limpiarListaComandos(inst.comandosOff)
  inst.gruposOff = limpiarMapaGrupos(inst.gruposOff)
  if (inst.migrado !== true) {
    const previa = herenciaInstancia(actual, id)
    inst.comandosOff = limpiarListaComandos([...inst.comandosOff, ...previa.comandosOff])
    inst.gruposOff = { ...previa.gruposOff, ...inst.gruposOff }
    inst.migrado = true
  }
  return inst
}

// Lectura fresca del archivo: el panel corre en el proceso maestro y cada
// sub-bot en su propio proceso hijo, con copias distintas de la db. El proceso
// que atiende WhatsApp tiene que mirar database.json para enterarse del cambio
// en el momento (mismo truco que modoSubbotsDeGrupo).
let cacheInstanciasDisco = { mtime: 0, datos: null }

function dbEnDisco() {
  try {
    const mtime = fs.statSync(ARCHIVO_DB).mtimeMs
    if (!cacheInstanciasDisco.datos || mtime !== cacheInstanciasDisco.mtime) {
      cacheInstanciasDisco = { mtime, datos: JSON.parse(fs.readFileSync(ARCHIVO_DB, "utf8")) }
    }
    return cacheInstanciasDisco.datos
  } catch {
    return null
  }
}

// Estado de los interruptores de UNA instancia: { id, comandosOff, gruposOff }.
// La fuente de verdad es web/panel-state.json (el panel y WhatsApp escriben en
// procesos distintos). Si la instancia todavía no tiene entrada ahí se usa la
// config vieja de database.json, así no se pierde nada de lo ya apagado.
export function estadoInstancia(numero) {
  const id = idInstancia(numero)
  const panel = estadoInstanciaPanel(id)
  const datos = dbEnDisco()
  if (datos) {
    const propia = datos.instancias?.[id]
    const valida = propia && typeof propia === "object" && !Array.isArray(propia)
    const fuente = valida ? propia : herenciaInstancia(datos, id)
    return {
      id,
      comandosOff: panel.tieneComandos ? panel.comandosOff : limpiarListaComandos(fuente.comandosOff),
      gruposOff: panel.tieneGrupos ? panel.gruposOff : limpiarMapaGrupos(fuente.gruposOff)
    }
  }
  const memoria = ajustesInstancia(id)
  return {
    id,
    comandosOff: panel.tieneComandos ? panel.comandosOff : [...memoria.comandosOff],
    gruposOff: panel.tieneGrupos ? panel.gruposOff : { ...memoria.gruposOff }
  }
}

export function comandoApagadoEnInstancia(numero, comando) {
  const nombre = String(comando || "").toLowerCase().trim()
  if (!nombre) return false
  return estadoInstancia(numero).comandosOff.includes(nombre)
}

export function grupoApagadoEnInstancia(numero, groupId) {
  const gid = String(groupId || "").trim()
  if (!gid) return false
  return estadoInstancia(numero).gruposOff[gid] === true
}

// Prende/apaga un comando SOLO en esa instancia. Escribe el archivo compartido
// del panel (fuente de verdad) y espeja la config histórica en database.json
// para que .comando, el panel viejo y el resto del bot no se desincronicen.
export function apagarComandoInstancia(numero, comando, apagado) {
  const nombre = String(comando || "").toLowerCase().trim()
  if (!nombre) return null
  const id = idInstancia(numero)
  const estado = estadoInstancia(id)
  const set = new Set(estado.comandosOff)
  if (apagado) set.add(nombre)
  else set.delete(nombre)
  const comandosOff = [...set]
  const actual = obtenerDB()
  if (id === "principal") {
    const globales = new Set(limpiarListaComandos(actual.settings?.comandosOff))
    if (apagado) globales.add(nombre)
    else globales.delete(nombre)
    actual.settings.comandosOff = [...globales]
  } else {
    const sub = actual.subbots?.[id]
    if (sub && typeof sub === "object") sub.comandosOff = comandosOff
  }
  const inst = ajustesInstancia(id)
  inst.comandosOff = comandosOff
  guardarDB()
  guardarInterruptores(id, { comandosOff, gruposOff: estado.gruposOff })
  return { id, comandosOff, gruposOff: { ...estado.gruposOff } }
}

// Silencia/prende un grupo SOLO en esa instancia.
export function apagarGrupoInstancia(numero, groupId, apagado) {
  const gid = String(groupId || "").trim()
  if (!gid) return null
  const id = idInstancia(numero)
  const estado = estadoInstancia(id)
  const gruposOff = { ...estado.gruposOff }
  if (apagado) gruposOff[gid] = true
  else delete gruposOff[gid]
  const actual = obtenerDB()
  if (id === "principal") {
    ajustesGrupo(gid).botOff = Boolean(apagado)
  } else {
    const sub = actual.subbots?.[id]
    if (sub && typeof sub === "object") {
      if (!sub.gruposOff || typeof sub.gruposOff !== "object" || Array.isArray(sub.gruposOff)) sub.gruposOff = {}
      if (apagado) sub.gruposOff[gid] = true
      else delete sub.gruposOff[gid]
    }
  }
  const inst = ajustesInstancia(id)
  inst.gruposOff = { ...gruposOff }
  guardarDB()
  guardarInterruptores(id, { comandosOff: estado.comandosOff, gruposOff })
  return { id, comandosOff: [...estado.comandosOff], gruposOff }
}

// Token de sesión web exclusivo del número (se entrega al vincular y se guarda
// en localStorage del navegador). Es lo que autentica al dueño del sub-bot.
export function asegurarTokenWeb(numero) {
  const sub = ajustesSubbot(numero)
  if (!sub) return ""
  if (!sub.webToken || sub.webToken.length < 32) {
    sub.webToken = crypto.randomBytes(24).toString("hex")
    guardarDB()
  }
  return sub.webToken
}

export function olvidarAccesoWeb(numero) {
  const clave = claveSubbot(numero)
  if (!clave) return false
  const sub = obtenerDB().subbots?.[clave]
  if (!sub || typeof sub !== "object") return false
  delete sub.webToken
  delete sub.recovery
  guardarDB()
  return true
}

function igualToken(a, b) {
  const ha = crypto.createHash("sha256").update(String(a || "")).digest()
  const hb = crypto.createHash("sha256").update(String(b || "")).digest()
  try {
    return crypto.timingSafeEqual(ha, hb)
  } catch {
    return false
  }
}

// Devuelve el número dueño del token web, o "" si no corresponde a ninguno.
export function subbotPorTokenWeb(token) {
  const valor = String(token || "").trim()
  if (valor.length < 32) return ""
  const actual = obtenerDB()
  for (const [numero, sub] of Object.entries(actual.subbots || {})) {
    if (!sub || typeof sub !== "object") continue
    if (!sub.webToken) continue
    if (igualToken(sub.webToken, valor)) return claveSubbot(numero)
  }
  return ""
}

// Código de 6 dígitos que el PROPIO sub-bot manda por WhatsApp para recuperar
// el acceso al panel en otro navegador.
export function guardarCodigoRecuperacion(numero, codigo, ttlMs = 5 * 60 * 1000) {
  const sub = ajustesSubbot(numero)
  if (!sub) return null
  const datos = { code: String(codigo || ""), vence: Date.now() + ttlMs, intentos: 0 }
  sub.recovery = datos
  guardarDB()
  return datos
}

export function validarCodigoRecuperacion(numero, codigo) {
  const clave = claveSubbot(numero)
  if (!clave) return { ok: false, error: "Número inválido" }
  const sub = obtenerDB().subbots?.[clave]
  const datos = sub && typeof sub.recovery === "object" ? sub.recovery : null
  if (!datos || !datos.code) return { ok: false, error: "Pedí un código nuevo" }
  if (Date.now() > Number(datos.vence || 0)) {
    delete sub.recovery
    guardarDB()
    return { ok: false, error: "El código venció, pedí uno nuevo" }
  }
  datos.intentos = Number(datos.intentos || 0) + 1
  if (datos.intentos > 5) {
    delete sub.recovery
    guardarDB()
    return { ok: false, error: "Demasiados intentos, pedí un código nuevo" }
  }
  const esperado = String(datos.code)
  if (!igualToken(esperado, String(codigo || ""))) {
    guardarDB()
    return { ok: false, error: "Código incorrecto" }
  }
  delete sub.recovery
  guardarDB()
  return { ok: true }
}

// Lista de grupos del sub-bot cacheada en su propia entrada (se refresca cada
// vez que el sub-bot se conecta o recibe mensajes).
export function guardarGruposCacheSubbot(numero, lista) {
  const clave = claveSubbot(numero)
  if (!clave) return false
  const grupos = []
  for (const item of Array.isArray(lista) ? lista : []) {
    if (!item || !item.id) continue
    grupos.push({
      id: String(item.id),
      subject: String(item.subject || item.id),
      size: Number(item.size || 0)
    })
  }
  const actual = obtenerDB()
  if (!actual.subbots || typeof actual.subbots !== "object" || Array.isArray(actual.subbots)) actual.subbots = {}
  if (!actual.subbots[clave] || typeof actual.subbots[clave] !== "object") actual.subbots[clave] = {}
  const sub = actual.subbots[clave]
  if (!Array.isArray(sub.gruposCache) || JSON.stringify(sub.gruposCache) !== JSON.stringify(grupos)) {
    sub.gruposCache = grupos
    guardarDB()
  }
  return true
}

export function gruposCacheSubbot(numero) {
  const clave = claveSubbot(numero)
  if (!clave) return []
  const sub = obtenerDB().subbots?.[clave]
  return sub && Array.isArray(sub.gruposCache) ? sub.gruposCache : []
}

// ---------- USUARIOS QUE USAN .menu ----------
// Cada persona que manda .menu (en el bot oficial o en un sub-bot) queda
// guardada en database.json bajo "usuarios". Se fusiona con lo que haya en
// disco antes de guardar para no pisar lo que anotó otro proceso.
function claveUsuarioMenu(valor) {
  return String(valor || "").split("@")[0].split(":")[0].replace(/[^0-9]/g, "")
}

// Lectura fresca del archivo (sin cache): el oficial y los sub-bots escriben
// seguido y así la lista siempre incluye lo último que anotó el otro proceso.
function usuariosEnDisco() {
  try {
    const crudo = JSON.parse(fs.readFileSync(ARCHIVO_DB, "utf8"))
    if (crudo?.usuarios && typeof crudo.usuarios === "object" && !Array.isArray(crudo.usuarios)) return crudo.usuarios
  } catch {}
  return null
}

export function registrarUsuarioMenu(valor) {
  const clave = claveUsuarioMenu(valor)
  if (!clave) return false
  const actual = obtenerDB()
  const enDisco = usuariosEnDisco()
  if (enDisco) actual.usuarios = { ...enDisco, ...objeto(actual.usuarios) }
  if (!actual.usuarios || typeof actual.usuarios !== "object" || Array.isArray(actual.usuarios)) actual.usuarios = {}
  if (actual.usuarios[clave]) return false
  actual.usuarios[clave] = Date.now()
  guardarDB()
  return true
}

export function usuariosRegistrados() {
  const fuente = usuariosEnDisco() || objeto(obtenerDB().usuarios)
  return Object.keys(fuente)
}

// Guarda la relación LID (@lid) -> número real de teléfono en settings.mapLid.
// WhatsApp manda cada vez más usuarios identificados por LID o por nombre de
// usuario: esta tabla permite resolver el teléfono real y que .code/.qr usen
// el número correcto en vez del LID.
export function registrarMapaLid(lid, numero, opciones = {}) {
  try {
    const lidDigitos = limpiarNumero(String(lid ?? "").split("@")[0].split(":")[0])
    const numeroDigitos = limpiarNumero(String(numero ?? "").split("@")[0].split(":")[0])
    if (!lidDigitos || !numeroDigitos) return false
    if (lidDigitos === numeroDigitos) return false
    // El LID interno puede tener 14-15 dígitos; el teléfono real, 8-13.
    if (!/^\d{6,20}$/.test(lidDigitos) || !/^\d{8,13}$/.test(numeroDigitos)) return false
    const actual = obtenerDB()
    if (!actual.settings || typeof actual.settings !== "object") return false
    if (!actual.settings.mapLid || typeof actual.settings.mapLid !== "object") actual.settings.mapLid = {}
    if (actual.settings.mapLid[lidDigitos] === numeroDigitos) return true
    actual.settings.mapLid[lidDigitos] = numeroDigitos
    if (opciones.guardar !== false) guardarDB()
    return true
  } catch {
    return false
  }
}

// Dueño de un sub-bot: el número que lo vinculó (se guarda al crearlo).
// Sirve para que esa persona pueda usar los comandos de dueño en su sub-bot
// sin darle permisos sobre el bot principal ni tocar la sesión.
export function duenoDeSubbot(numero) {
  const clave = limpiarNumero(numero)
  if (!clave) return ""
  const actual = obtenerDB()
  const sub = actual.subbots?.[clave]
  return limpiarNumero(sub?.dueno || "")
}

export function numerosOwner() {
  const actual = obtenerDB()
  const configurados = Array.isArray(actual.settings.owners) ? actual.settings.owners : []
  const numeros = new Set(configurados.map(limpiarNumero).filter(Boolean))
  // El dueño definido en config.js siempre cuenta como owner, aunque
  // database.json no tenga settings.owners (caso habitual).
  const principales = [OWNER_NUMERO, ...(Array.isArray(OWNER_NUMEROS) ? OWNER_NUMEROS : [])]
  for (const valor of principales) {
    const numero = limpiarNumero(valor)
    if (numero) numeros.add(numero)
  }
  return numeros
}

export { RAIZ }

// ---------- RECLAMO DE REELS (compartido entre procesos) ----------
// El bot principal y cada sub-bot corren en procesos separados y reciben el
// MISMO mensaje. Para que el auto-reel no lo descargue dos veces (una responde
// el principal y otra el sub-bot), el primero que toma el reclamo gana: el
// claim se guarda en un archivo compartido bajo lock, igual que database.json.
const ARCHIVO_REELS = path.join(RAIZ, "reels-procesados.json")
const ARCHIVO_REELS_LOCK = ARCHIVO_REELS + ".lock"
const REELS_TTL_MS = 60 * 60 * 1000 // 1 hora
const REELS_MAX = 1000

export function reclamarReel(clave) {
  const claveNueva = String(clave || "")
  if (!claveNueva) return true
  for (let intento = 0; intento < 10; intento += 1) {
    try {
      const descriptor = fs.openSync(ARCHIVO_REELS_LOCK, "wx")
      fs.writeSync(descriptor, String(process.pid))
      fs.closeSync(descriptor)
    } catch {
      try {
        if (Date.now() - fs.statSync(ARCHIVO_REELS_LOCK).mtimeMs > 5000) {
          fs.rmSync(ARCHIVO_REELS_LOCK, { force: true })
        }
      } catch {}
      dormir(20)
      continue
    }
    try {
      let datos = {}
      try {
        datos = JSON.parse(fs.readFileSync(ARCHIVO_REELS, "utf8"))
      } catch {}
      const ahora = Date.now()
      const salida = {}
      for (const [k, v] of Object.entries(datos)) {
        if (ahora - Number(v) < REELS_TTL_MS) salida[k] = v
      }
      // otro proceso ya reclamó este reel: el principal (o el sub-bot que llegó
      // primero) se encarga de descargarlo y mandarlo
      if (salida[claveNueva]) return false
      salida[claveNueva] = ahora
      const claves = Object.keys(salida)
      if (claves.length > REELS_MAX) {
        for (const k of claves.slice(0, claves.length - REELS_MAX)) delete salida[k]
      }
      const tmp = ARCHIVO_REELS + ".tmp"
      fs.writeFileSync(tmp, JSON.stringify(salida))
      fs.renameSync(tmp, ARCHIVO_REELS)
      return true
    } catch {
      // si falla el disco, mejor intentar descargar (igual hay cooldown local)
      return true
    } finally {
      try {
        fs.rmSync(ARCHIVO_REELS_LOCK, { force: true })
      } catch {}
    }
  }
  return true
}
