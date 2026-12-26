import http from "http"
import fs from "fs"
import path from "path"
import crypto from "crypto"
import net from "net"
import { fileURLToPath } from "url"
import { startTunnel } from "./tunnel.js"
import {
  obtenerDB,
  guardarDB,
  ajustesGrupo,
  ajustesSubbot,
  asegurarTokenWeb,
  subbotPorTokenWeb,
  guardarCodigoRecuperacion,
  validarCodigoRecuperacion,
  gruposCacheSubbot,
  estadoInstancia,
  apagarComandoInstancia,
  apagarGrupoInstancia
} from "../lib/db.js"
import {
  instanciaPausada,
  pausarInstancia,
  estadoInstanciaPanel,
  guardarInterruptores
} from "../lib/panelState.js"
import subbots from "../lib/subbotManager.js"
import { leerCredsEnDisco } from "../lib/auth-state-cifrado.js"
import { revisar as revisarEscudo, recordar, blindar, modoAtaque } from "../lib/escudo.js"
import { listaEnVivo, topComandos, totalEjecutados } from "../lib/actividad.js"

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const ajustes = { turnstileSecretos: [], turnstileSitio: "", webUrl: "", webOrigenes: [] }
const PUBLIC_DIR = path.join(__dirname, "public")
const SUBS_DIR = path.resolve("./Sessions/Subs")
const ACCESS_FILE = path.resolve("./Sessions/panel-access.json")
const MAIN_FILE = path.resolve("./Sessions/panel-main.json")
const MAIN_KEY = String(process.env.PANEL_MAIN_KEY || process.env.PANEL_KEY || "")
const GUEST_KEY = String(process.env.PANEL_GUEST_KEY || "")
const PANEL_KEY = String(process.env.PANEL_KEY || "")
const BUILD = "v1"
const MAX_SUBS = 50
const PAIR_COOLDOWN_MS = 45000
const RETRY_MS = 15000
const PAIR_TTL_MS = 120000
const IP_WINDOW_MS = 60 * 60 * 1000
const IP_MAX_REQUESTS = 8
const API_WINDOW_MS = 60000
const API_MAX_REQUESTS = 180
const BODY_LIMIT = 16384
const MAIN_TOKEN_DAYS = 30
const INVITE_MS = 15 * 60 * 1000
const MAIN_FAIL_WINDOW = 10 * 60 * 1000
const MAIN_MAX_FAILS = 6
const MAIN_FAIL_MAX_IPS = 2000
const RAIZ = path.dirname(path.dirname(__filename))
const WEB_DIR = path.join(RAIZ, "web")
// La clave del dueño global sale del entorno (.env / variables del host).
// Si no está definida se usa la de siempre para no romper el acceso.
const PANEL_PASS = String(process.env.PANEL_PASS || "")
const MAX_SUBBOTS = 30
const TTL_RECUPERACION_MS = 5 * 60 * 1000
let getSockFn = () => null
let getComandosFn = () => []
let servidor = null
const inicioMs = Date.now()
// Dominios permitidos para publicar el enlace (opcional, separados por coma).
const DOMINIOS_PUBLICOS = String(process.env.PANEL_DOMINIOS || "")
  .split(",")
  .map((item) => item.trim().toLowerCase())
  .filter(Boolean)
let ultimaPublicada = ""

function direccionPublica(req) {
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "")
    .split(",")[0]
    .trim()
    .toLowerCase()
  if (!host || !host.includes(".")) return ""
  if (/^(localhost|127\.|0\.0\.0\.0|\[::1\])/.test(host)) return ""
  if (DOMINIOS_PUBLICOS.length && !DOMINIOS_PUBLICOS.some((dominio) => host === dominio || host.endsWith("." + dominio))) return ""
  const proto = String(req.headers["x-forwarded-proto"] || "https").split(",")[0].trim().toLowerCase()
  // La web es https: una direccion http no le sirve y rompe la pagina.
  if (proto !== "https") return ""
  return "https://" + host
}

function publicarEnlace(url) {
  const base = String(url || "").trim().replace(/\/+$/, "")
  if (!/^https?:\/\/[^\s]+$/.test(base)) return
  if (base === ultimaPublicada) return
  ultimaPublicada = base
  import("../lib/panelLink.js")
    .then((modulo) => modulo.publishPanelLink(base))
    .catch(() => {})
}

function publicarAlArrancar() {
  import("../lib/panelLink.js")
    .then((modulo) => modulo.publishPanelLink(process.env.PANEL_PUBLIC_URL || ""))
    .catch(() => {})
}

function recordarDireccion(req) {
  if (!String(req.url || "").startsWith("/api/")) return
  publicarEnlace(direccionPublica(req))
}

// ---------- avatar ----------
// Imagen real: web/avatar.jpg (guardala ahí en el repositorio).
// Si todavía no existe, se devuelve este SVG carmesí con las iniciales "EB"
// para que el panel nunca muestre una imagen rota.
const AVATAR_FALLBACK = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256" role="img" aria-label="ErzaBotOFC"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#9B2235"/><stop offset="1" stop-color="#3A0B14"/></linearGradient></defs><rect width="256" height="256" fill="url(#g)"/><circle cx="128" cy="128" r="104" fill="none" stroke="#E0A899" stroke-opacity="0.35" stroke-width="3"/><text x="128" y="153" font-family="monospace" font-size="86" font-weight="700" fill="#F8DAD3" text-anchor="middle">EB</text></svg>`

function servirAvatar(res) {
  const ruta = path.join(WEB_DIR, "avatar.jpg")
  fs.readFile(ruta, (error, data) => {
    if (error || !data || !data.length) {
      res.writeHead(200, {
        "Content-Type": "image/svg+xml; charset=utf-8",
        "Cache-Control": "no-store"
      })
      res.end(AVATAR_FALLBACK)
      return
    }
    res.writeHead(200, {
      "Content-Type": "image/jpeg",
      "Content-Length": data.length,
      "Cache-Control": "public, max-age=300"
    })
    res.end(data)
  })
}

// ---------- utilidades ----------
function normalizarNumero(valor) {
  return String(valor ?? "").replace(/[^0-9]/g, "")
}

function esNumeroValido(numero) {
  return /^\d{10,15}$/.test(String(numero || ""))
}

function mascararNumero(num) {
  const n = normalizarNumero(num)
  if (n.length <= 8) return n
  return n.slice(0, 5) + "****" + n.slice(-3)
}

function leerBody(req) {
  return new Promise((resolve) => {
    let data = ""
    req.on("data", (c) => {
      data += c
      if (data.length > 1e6) req.destroy()
    })
    req.on("end", () => {
      try {
        resolve(JSON.parse(data || "{}"))
      } catch {
        resolve({})
      }
    })
    req.on("error", () => resolve({}))
  })
}

function responder(res, status, obj, cookieToken) {
  const body = JSON.stringify(obj)
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type,x-panel-pass,x-subbot-token",
    "Cache-Control": "no-store"
  }
  if (cookieToken && /^[a-f0-9]{64}$/.test(String(cookieToken))) {
    headers["Set-Cookie"] = `erza_acct=${cookieToken}; HttpOnly; Secure; SameSite=None; Path=/; Max-Age=${30 * 86400}`
  }
  res.writeHead(status, headers)
  res.end(body)
}

function esAdmin(req, body) {
  if (!PANEL_PASS) return false
  const clave = String((body && body.pass) || req.headers["x-panel-pass"] || "")
  try {
    const a = Buffer.from(clave)
    const b = Buffer.from(PANEL_PASS)
    if (a.length !== b.length) return false
    return crypto.timingSafeEqual(a, b)
  } catch {
    return false
  }
}

function getSock() {
  try {
    return typeof getSockFn === "function" ? getSockFn() : getSockFn
  } catch {
    return null
  }
}

const rateLimitMap = new Map()
function ipReal(req) {
  const xff = String(req.headers?.["x-forwarded-for"] || "").split(",")[0].trim()
  if (xff) return xff
  return req.socket?.remoteAddress || "unknown"
}
function enmascararNumero(valor) {
  const d = String(valor ?? "").replace(/[^0-9]/g, "")
  if (d.length <= 4) return "****"
  return "***" + d.slice(-4)
}
function rateLimitOk(ip, maximo = 3) {
  const ahora = Date.now()
  const ventana = 2 * 60 * 1000
  let lista = rateLimitMap.get(ip) || []
  lista = lista.filter((t) => ahora - t < ventana)
  if (lista.length >= maximo) {
    rateLimitMap.set(ip, lista)
    return false
  }
  lista.push(ahora)
  rateLimitMap.set(ip, lista)
  return true
}

// ---------- estado del sub-bot en vivo ----------
function estadoEnVivo(numero) {
  const num = normalizarNumero(numero)
  if (!esNumeroValido(num)) return { existe: false, conectado: false }
  let entrada = null
  try {
    entrada = subbots.listar().find((e) => normalizarNumero(e.numero) === num) || null
  } catch {
    entrada = null
  }
  return { existe: Boolean(entrada), conectado: Boolean(entrada?.conectado) }
}

// Lee el token de la cookie HttpOnly erza_acct (si existe).
function leerCookieToken(req) {
  const cookie = String(req.headers && req.headers.cookie || "")
  const m = cookie.match(/(?:^|;\s*)erza_acct=([a-f0-9]{64})(?:;|$)/)
  return m ? m[1] : ""
}

// Devuelve el número dueño del token (cookie HttpOnly, header o body).
function numeroDeToken(req, body) {
  const token = String((body && body.token) || req.headers["x-subbot-token"] || leerCookieToken(req) || "").trim()
  if (!token) return ""
  try {
    return normalizarNumero(subbotPorTokenWeb(token))
  } catch {
    return ""
  }
}

// Resuelve sobre quién opera la petición:
//   { tipo: "principal" }  -> bot principal (solo admin global)
//   { tipo: "subbot", numero, conectado, admin }
//   { tipo: null }         -> sin acceso (panel bloqueado)
function resolverScope(req, body = {}, urlObj = null) {
  const admin = esAdmin(req, body)
  let pedido = normalizarNumero(
    urlObj ? urlObj.searchParams.get("scope") || "" : (body && (body.scope || body.numero)) || ""
  )
  // Compatibilidad con la tabla en vivo: manda el índice de subbots.listar().
  if (admin && !pedido && body && body.index !== undefined && body.index !== null && body.index !== "") {
    const item = subbots.listar()[Number(body.index)]
    pedido = normalizarNumero(item?.numero || "")
  }
  if (admin) {
    if (esNumeroValido(pedido)) {
      const vivo = estadoEnVivo(pedido)
      const registrado = Boolean(obtenerDB().subbots?.[pedido]) || vivo.existe
      if (registrado) return { tipo: "subbot", numero: pedido, admin: true, conectado: vivo.conectado, existe: vivo.existe }
    }
    return { tipo: "principal", admin: true }
  }
  const numero = numeroDeToken(req, body)
  if (!numero) return { tipo: null, admin: false }
  const vivo = estadoEnVivo(numero)
  return {
    tipo: "subbot",
    numero,
    admin: false,
    conectado: Boolean(vivo.existe && vivo.conectado),
    existe: vivo.existe
  }
}

const MENSAJE_BLOQUEO = "🔒 Vinculá y conectá tu Sub-Bot para desbloquear el control de tus comandos, grupos y sesión."

// ---------- estado compartido (web/panel-state.json) ----------
// La pausa del Bot Principal, la de cada sub-bot y los interruptores por
// instancia viven en ese archivo, que también leen los procesos de WhatsApp.
// Acá solo se migra una vez lo que quedó apagado en database.json antes de
// que existiera el archivo, para no perder configuraciones previas.
function migrarEstadoPanel() {
  try {
    const ids = ["principal", ...Object.keys(obtenerDB().subbots || {})]
    for (const id of ids) {
      const panel = estadoInstanciaPanel(id)
      if (panel.tieneComandos && panel.tieneGrupos) continue
      const estado = estadoInstancia(id)
      guardarInterruptores(id, { comandosOff: estado.comandosOff, gruposOff: estado.gruposOff })
    }
  } catch {}
}

// ---------- API ----------
async function datosStatus() {
  const sock = getSock()
  const botPrincipalOnline = Boolean(sock && sock.user)
  let lista = []
  let conectados = 0
  try {
    lista = subbots.listar()
    conectados = subbots.conectados()
  } catch {}
  const ahora = Date.now()
  const subbotsPublicos = lista.map((e, idx) => {
    const desde = e.desde || ahora
    return {
      index: idx,
      numero: mascararNumero(e.numero),
      estado: e.conectado ? "Conectado" : "Reconectando",
      conectado: Boolean(e.conectado),
      pausado: Boolean(e.pausado),
      conectadoDesde: desde,
      uptimeSeg: Math.floor((ahora - desde) / 1000)
    }
  })
  let db = {}
  try {
    db = obtenerDB() || {}
  } catch {}
  const perfiles = db.profiles && typeof db.profiles === "object" ? Object.keys(db.profiles).length : 0
  const chats = db.groups && typeof db.groups === "object" ? Object.keys(db.groups) : []
  const grupos = chats.filter((id) => String(id).endsWith("@g.us")).length
  return {
    // Campos que usa la web (igual que Minato).
    mainOnline: botPrincipalOnline,
    users: perfiles,
    groups: grupos,
    bots: 1 + conectados,
    subs: conectados,
    maxSubs: MAX_SUBBOTS,
    build: "2.1.0",
    locked: Boolean(PANEL_PASS),
    // Actividad en vivo: solo nombre del comando y hora (nunca el mensaje).
    feed: listaEnVivo({ limite: 12 }),
    top: topComandos(5),
    executed: totalEjecutados(),
    // Campos del panel de Erza.
    botPrincipal: botPrincipalOnline ? "Online" : "Offline",
    botPrincipalPausado: instanciaPausada("principal"),
    totalSubbots: conectados,
    totalSesiones: lista.length,
    maxSubbots: MAX_SUBBOTS,
    uptimeSeg: Math.floor((Date.now() - inicioMs) / 1000),
    ramMB: Math.round(process.memoryUsage().rss / 1024 / 1024),
    subbots: subbotsPublicos
  }
}

async function apiStatus(req, res) {
  // Cache de 2s: el panel refresca cada 5s y la base no se satura.
  const datos = await recordar("status", 2000, datosStatus)
  responder(res, 200, datos)
}

// Actividad de comandos en vivo.
//   - Dueño global: ve todos los bots y el grupo donde se usó.
//   - Dueño de un sub-bot: ve SOLO los comandos de su propio número.
//   - Sin token ni clave: sin datos (el panel le pide vincular su sub-bot).
async function apiFeed(req, res) {
  const admin = esAdmin(req, {})
  const numero = numeroDeToken(req, {})
  if (!admin && !numero) {
    return responder(res, 200, { ok: false, feed: [], top: [], executed: 0, motivo: "vincula-tu-sub-bot" })
  }
  // Cache de 5s por dueño: se lee igual aunque el panel refresque seguido.
  const datos = await recordar(`feed:${admin ? "admin" : numero}`, 5000, async () => ({
    ok: true,
    feed: listaEnVivo({ numero: admin ? "" : numero, grupo: true, limite: 25 }),
    top: topComandos(5),
    executed: totalEjecutados()
  }))
  responder(res, 200, datos)
}

async function apiMe(req, res) {
  const admin = esAdmin(req, {})
  const tokenParaCookie = String(req.headers["x-subbot-token"] || leerCookieToken(req) || "").trim()
  const numero = numeroDeToken(req, {})
  const vivo = numero ? estadoEnVivo(numero) : { existe: false, conectado: false }
  // autenticado = el token pertenece a un sub-bot registrado.
  // conectado   = ese sub-bot está en línea ahora (lo que desbloquea el panel).
  const autenticado = Boolean(numero)
  const respuesta = {
    autenticado,
    conectado: Boolean(autenticado && vivo.conectado),
    numeroCensurado: numero ? mascararNumero(numero) : "",
    isAdminGlobal: admin,
    // Pausa reversible: el bot queda en silencio pero conserva su sesión.
    pausado: Boolean(numero && instanciaPausada(numero)),
    sesionGuardada: Boolean(numero && subbots.sesionRegistrada(numero)),
    principalPausado: instanciaPausada("principal")
  }
  // El dueño global necesita los números reales para elegir qué sub-bot
  // administra. Sin la clave, el panel nunca los recibe (solo censurados).
  if (admin) {
    try {
      const porNumero = new Map()
      for (const e of subbots.listar()) {
        const clave = normalizarNumero(e.numero)
        if (!clave) continue
        porNumero.set(clave, { numero: clave, conectado: Boolean(e.conectado) })
      }
      // También los sub-bots registrados que hoy están pausados/off: el admin
      // puede prender o apagar sus interruptores igual.
      const db = obtenerDB()
      for (const numeroGuardado of Object.keys(db.subbots || {})) {
        const clave = normalizarNumero(numeroGuardado)
        if (!clave || porNumero.has(clave)) continue
        porNumero.set(clave, { numero: clave, conectado: false })
      }
      respuesta.subbots = [...porNumero.values()].map((s, index) => ({
        index,
        ...s,
        pausado: instanciaPausada(s.numero)
      }))
    } catch {
      respuesta.subbots = []
    }
  }
  responder(res, 200, respuesta, (numero && /^[a-f0-9]{64}$/.test(tokenParaCookie)) ? tokenParaCookie : null)
}

async function apiPair(req, res) {
  const ip = ipReal(req)
  if (!rateLimitOk(ip)) {
    responder(res, 429, { ok: false, error: "Demasiadas solicitudes. Esperá 2 minutos." })
    return
  }
  const body = await leerBody(req)
  const numero = normalizarNumero(body.number || body.numero)
  if (!esNumeroValido(numero)) {
    responder(res, 400, { ok: false, error: "Número inválido (usá código de país, sin +)" })
    return
  }
  const sock = getSock()
  if (!sock) {
    responder(res, 503, { ok: false, error: "Bot principal no conectado" })
    return
  }
  try {
    const resultado = await subbots.crear(numero, {
      sock,
      jid: numero + "@s.whatsapp.net",
      modoQr: false,
      dueno: ""
    })
    // Token web exclusivo de este número: el navegador lo guarda en
    // localStorage y con él se desbloquean comandos, grupos y su sesión.
    const webToken = asegurarTokenWeb(numero)
    if (resultado?.codigo) {
      responder(res, 200, { ok: true, code: resultado.codigo, vence: resultado.vence, webToken }, webToken)
    } else if (resultado?.yaVinculado) {
      responder(res, 200, { ok: true, code: null, yaVinculado: true, webToken, mensaje: "El sub-bot ya estaba vinculado" }, webToken)
    } else if (resultado?.qr) {
      responder(res, 200, { ok: true, qr: resultado.qr, webToken }, webToken)
    } else {
      responder(res, 200, { ok: true, resultado, webToken }, webToken)
    }
  } catch (error) {
    const mensaje = String(error?.message || error)
    // Ya está vinculado y conectado: igual le damos su token web para que el
    // panel se desbloquee en este navegador.
    if (mensaje.includes("YA_CONECTADO")) {
      const webToken = asegurarTokenWeb(numero)
      responder(res, 200, { ok: true, code: null, yaVinculado: true, webToken, mensaje: "El sub-bot ya estaba vinculado" }, webToken)
      return
    }
    responder(res, 400, { ok: false, error: mensaje })
  }
}

// Recuperar acceso en otro navegador: el PROPIO sub-bot manda un código de 6
// dígitos por WhatsApp (chat con uno mismo).
async function apiRecoverRequest(req, res) {
  const ip = ipReal(req)
  if (!rateLimitOk(ip, 5)) {
    responder(res, 429, { ok: false, error: "Demasiadas solicitudes. Esperá 2 minutos." })
    return
  }
  const body = await leerBody(req)
  const numero = normalizarNumero(body.number || body.numero)
  if (!esNumeroValido(numero)) {
    responder(res, 400, { ok: false, error: "Número inválido (usá código de país, sin +)" })
    return
  }
  const vivo = estadoEnVivo(numero)
  if (!vivo.existe) {
    responder(res, 404, { ok: false, error: "Ese número no tiene un sub-bot vinculado" })
    return
  }
  if (!vivo.conectado) {
    responder(res, 409, { ok: false, error: "Tu sub-bot no está conectado ahora mismo" })
    return
  }
  try {
    const codigo = String(crypto.randomInt(0, 1000000)).padStart(6, "0")
    const texto = [
      "╭" + "─".repeat(26) + "╮",
      "  ⋆ ୲୳ ⋆ EʀᴢᴀBᴏᴛ-MD/OFC ⋆ ୲୳ ⋆",
      "╰" + "─".repeat(26) + "╯",
      "",
      "🔐 CÓDIGO DE ACCESO AL PANEL",
      "",
      `> Código: *${codigo}*`,
      "> Vence en 5 minutos",
      "> Si no lo pediste, ignoralo.",
      "└" + "─".repeat(15) + "┘"
    ].join("\n")
    await subbots.enviarTexto(numero, numero + "@s.whatsapp.net", texto)
    // El código se guarda recién cuando el mensaje salió de verdad: si el
    // sub-bot se desconectó a mitad de camino, no queda un código válido que
    // el usuario nunca recibió.
    guardarCodigoRecuperacion(numero, codigo, TTL_RECUPERACION_MS)
    responder(res, 200, { ok: true, enviado: true, vence: Date.now() + TTL_RECUPERACION_MS })
  } catch (error) {
    const detalle = String(error?.message || error)
    // El sub-bot se desconectó justo cuando se pedía el código (por ejemplo,
    // le cerraron la sesión desde el teléfono). No es un error 500: se avisa
    // claro para que el usuario vuelva a vincularlo.
    if (/no está conectado|desconect|bad-request|connection closed|not connected/i.test(detalle)) {
      console.error("[PANEL WEB] recuperar sin sub-bot conectado:", numero, "->", detalle)
      responder(res, 409, {
        ok: false,
        error: "Tu sub-bot no está conectado ahora mismo: la sesión se cerró. Volvé a vincularlo con .code y pedí un código nuevo."
      })
      return
    }
    console.error("[PANEL WEB] ruta fallo:", req.method, req.url, "->", String(error?.stack || error?.message || error))
    responder(res, 500, { ok: false, error: detalle })
  }
}

async function apiRecoverVerify(req, res) {
  const ip = ipReal(req)
  if (!rateLimitOk(ip, 8)) {
    responder(res, 429, { ok: false, error: "Demasiados intentos. Esperá 2 minutos." })
    return
  }
  const body = await leerBody(req)
  const numero = normalizarNumero(body.number || body.numero)
  const codigo = normalizarNumero(body.code || body.codigo)
  if (!esNumeroValido(numero) || codigo.length !== 6) {
    responder(res, 400, { ok: false, error: "Número o código inválido" })
    return
  }
  try {
    const resultado = validarCodigoRecuperacion(numero, codigo)
    if (!resultado.ok) {
      responder(res, 401, { ok: false, error: resultado.error || "Código incorrecto" })
      return
    }
    const webToken = asegurarTokenWeb(numero)
    const vivo = estadoEnVivo(numero)
    responder(res, 200, {
      ok: true,
      webToken,
      conectado: Boolean(vivo.conectado),
      numeroCensurado: mascararNumero(numero)
    }, webToken)
  } catch (error) {
    console.error("[PANEL WEB] ruta fallo:", req.method, req.url, "->", String(error?.stack || error?.message || error))
    responder(res, 500, { ok: false, error: String(error?.message || error) })
  }
}

// Pausar / Encender SIN borrar la sesión (Bot Principal o cualquier sub-bot).
// El dueño de un sub-bot puede encenderlo aunque esté pausado/desconectado:
// ese es justo el estado del que hay que sacarlo.
async function apiControlToggle(req, res) {
  const body = await leerBody(req)
  const scope = resolverScope(req, body)
  if (!scope.tipo) {
    responder(res, 401, { ok: false, error: MENSAJE_BLOQUEO })
    return
  }
  const accion = String(body.action || "").toLowerCase()
  const pausar = accion === "pause" || accion === "pausar" || accion === "stop"
  const encender = accion === "resume" || accion === "encender" || accion === "start" || accion === "prender"
  if (!pausar && !encender) {
    responder(res, 400, { ok: false, error: "Acción desconocida" })
    return
  }

  // Un índice que ya no existe no debe terminar pausando al principal.
  if (scope.tipo === "principal" && body.index !== undefined && body.index !== null && body.index !== "") {
    responder(res, 400, { ok: false, error: "Sub-bot no encontrado" })
    return
  }

  // Solo el admin global llega acá con scope "principal".
  if (scope.tipo === "principal") {
    pausarInstancia("principal", pausar)
    responder(res, 200, { ok: true, scope: "principal", pausado: pausar })
    return
  }

  try {
    const resultado = pausar ? await subbots.pausar(scope.numero) : await subbots.prender(scope.numero)
    responder(res, 200, {
      ok: true,
      scope: mascararNumero(scope.numero),
      pausado: pausar,
      resultado
    })
  } catch (error) {
    responder(res, 400, { ok: false, error: String(error?.message || error) })
  }
}

async function apiSessionAction(req, res) {
  const body = await leerBody(req)
  const scope = resolverScope(req, body)
  const action = String(body.action || "").toLowerCase()
  const esEliminar = action === "delete" || action === "eliminar"
  const esPausar = action === "stop" || action === "pausar" || action === "detener" || action === "pause"
  const esEncender =
    action === "start" || action === "encender" || action === "resume" || action === "prender"
  const esReconectar = action === "restart" || action === "reconectar"

  let numero = ""
  if (scope.tipo === "subbot") {
    // Encender o eliminar tienen que funcionar aunque el sub-bot esté pausado
    // o desconectado (si no, el dueño no podría reactivarlo nunca).
    if (!scope.admin && !scope.conectado && !esEncender && !esEliminar && !esReconectar) {
      responder(res, 401, { ok: false, error: MENSAJE_BLOQUEO })
      return
    }
    numero = scope.numero
  } else if (scope.tipo === "principal" && scope.admin) {
    const pedido = normalizarNumero(body.numero)
    const item = pedido ? null : subbots.listar()[Number(body.index)]
    numero = normalizarNumero(item?.numero || pedido)
  } else {
    responder(res, 401, { ok: false, error: MENSAJE_BLOQUEO })
    return
  }

  if (!esNumeroValido(numero)) {
    responder(res, 400, { ok: false, error: "ID/número inválido" })
    return
  }

  const sock = getSock()
  try {
    if (esEliminar) {
      const r = await subbots.eliminar(numero)
      responder(res, 200, { ok: true, resultado: r })
    } else if (esPausar) {
      // Pausa persistente: conserva la sesión y el watchdog no la revive.
      const r = await subbots.pausar(numero)
      responder(res, 200, { ok: true, resultado: r, pausado: true })
    } else if (esEncender) {
      const r = await subbots.prender(numero)
      responder(res, 200, { ok: true, resultado: r, pausado: false })
    } else if (esReconectar) {
      try {
        await subbots.detener(numero)
      } catch {}
      await new Promise((r) => setTimeout(r, 500))
      const r = await subbots.crear(numero, { sock, jid: numero + "@s.whatsapp.net", modoQr: false })
      responder(res, 200, { ok: true, resultado: r })
    } else {
      responder(res, 400, { ok: false, error: "Acción desconocida" })
    }
  } catch (error) {
    responder(res, 400, { ok: false, error: String(error?.message || error) })
  }
}

async function apiCommandsGet(req, res, urlObj) {
  try {
    const scope = resolverScope(req, {}, urlObj)
    const comandos = typeof getComandosFn === "function" ? getComandosFn() : []
    if (scope.tipo === "subbot") {
      // Solo los comandos apagados de ESE sub-bot (db.instancias[numero]).
      const estado = estadoInstancia(scope.numero)
      responder(res, 200, {
        commands: comandos,
        disabled: estado.comandosOff,
        scope: { tipo: "subbot", numero: mascararNumero(scope.numero), conectado: Boolean(scope.conectado) },
        locked: !(scope.admin || scope.conectado)
      })
      return
    }
    if (scope.tipo === "principal") {
      migrarEstadoPanel()
      responder(res, 200, {
        commands: comandos,
        disabled: estadoInstancia("principal").comandosOff,
        scope: { tipo: "principal", numero: "" },
        locked: false
      })
      return
    }
    responder(res, 200, {
      commands: comandos,
      disabled: [],
      scope: { tipo: null, numero: "" },
      locked: true
    })
  } catch (error) {
    console.error("[PANEL WEB] ruta fallo:", req.method, req.url, "->", String(error?.stack || error?.message || error))
    responder(res, 500, { ok: false, error: String(error?.message || error) })
  }
}

async function apiCommandsToggle(req, res) {
  const body = await leerBody(req)
  const scope = resolverScope(req, body)
  if (!scope.tipo) {
    responder(res, 401, { ok: false, error: MENSAJE_BLOQUEO })
    return
  }
  if (scope.tipo === "subbot" && !scope.admin && !scope.conectado) {
    responder(res, 401, { ok: false, error: MENSAJE_BLOQUEO })
    return
  }
  const comando = String(body.command || body.comando || "")
    .toLowerCase()
    .replace(/^[#$%/&.!?;]+/, "")
    .trim()
  const enabled = body.enabled !== undefined ? Boolean(body.enabled) : !body.disabled
  if (!comando) {
    responder(res, 400, { ok: false, error: "Falta el comando" })
    return
  }
  try {
    if (scope.tipo === "subbot") {
      // SOLO la configuración de ESE sub-bot: db.instancias[numero].
      if (!ajustesSubbot(scope.numero)) {
        responder(res, 400, { ok: false, error: "Sub-bot inválido" })
        return
      }
      apagarComandoInstancia(scope.numero, comando, !enabled)
      responder(res, 200, { ok: true, command: comando, enabled, scope: mascararNumero(scope.numero) })
      return
    }
    // Bot principal: panel-state.json["principal"] (espeja settings.comandosOff).
    apagarComandoInstancia("principal", comando, !enabled)
    responder(res, 200, { ok: true, command: comando, enabled, scope: "principal" })
  } catch (error) {
    console.error("[PANEL WEB] ruta fallo:", req.method, req.url, "->", String(error?.stack || error?.message || error))
    responder(res, 500, { ok: false, error: String(error?.message || error) })
  }
}

async function apiGroupsGet(req, res, urlObj) {
  try {
    const scope = resolverScope(req, {}, urlObj)
    if (!scope.tipo) {
      responder(res, 200, { grupos: [], scope: { tipo: null }, locked: true })
      return
    }
    if (scope.tipo === "principal") {
      const sock = getSock()
      if (!sock) {
        responder(res, 503, { ok: false, error: "Bot principal no conectado", locked: false })
        return
      }
      migrarEstadoPanel()
      const participando = await sock.groupFetchAllParticipating()
      const db = obtenerDB()
      const silenciados = estadoInstancia("principal").gruposOff
      const grupos = Object.entries(participando || {}).map(([id, meta]) => {
        const g = (db.groups && db.groups[id]) || {}
        return {
          id,
          subject: meta?.subject || id,
          size: Array.isArray(meta?.participants) ? meta.participants.length : 0,
          botOff: g.botOff === true || silenciados[id] === true
        }
      })
      grupos.sort((a, b) => String(a.subject).localeCompare(String(b.subject)))
      responder(res, 200, { grupos, scope: { tipo: "principal", numero: "" }, locked: false })
      return
    }

    // Sub-bot: SOLO sus grupos (en vivo si está conectado, si no el cache).
    const numero = scope.numero
    let lista = []
    let enVivo = false
    try {
      lista = await subbots.grupos(numero)
      enVivo = true
    } catch {
      lista = gruposCacheSubbot(numero)
    }
    const silenciados = estadoInstancia(numero).gruposOff
    const grupos = (Array.isArray(lista) ? lista : []).map((g) => ({
      id: g.id,
      subject: g.subject || g.id,
      size: Number(g.size || 0),
      botOff: silenciados[g.id] === true
    }))
    grupos.sort((a, b) => String(a.subject).localeCompare(String(b.subject)))
    responder(res, 200, {
      grupos,
      scope: { tipo: "subbot", numero: mascararNumero(numero), conectado: Boolean(enVivo || scope.conectado) },
      locked: !(scope.admin || scope.conectado)
    })
  } catch (error) {
    console.error("[PANEL WEB] ruta fallo:", req.method, req.url, "->", String(error?.stack || error?.message || error))
    responder(res, 500, { ok: false, error: String(error?.message || error) })
  }
}

async function apiGroupsToggle(req, res) {
  const body = await leerBody(req)
  const scope = resolverScope(req, body)
  if (!scope.tipo) {
    responder(res, 401, { ok: false, error: MENSAJE_BLOQUEO })
    return
  }
  if (scope.tipo === "subbot" && !scope.admin && !scope.conectado) {
    responder(res, 401, { ok: false, error: MENSAJE_BLOQUEO })
    return
  }
  const groupId = String(body.groupId || body.id || "").trim()
  if (!groupId) {
    responder(res, 400, { ok: false, error: "Falta groupId" })
    return
  }
  const enabled = body.enabled !== undefined ? Boolean(body.enabled) : !body.disabled
  try {
    if (scope.tipo === "subbot") {
      // SOLO silencia ese grupo para ESE sub-bot: db.instancias[numero].
      if (!ajustesSubbot(scope.numero)) {
        responder(res, 400, { ok: false, error: "Sub-bot inválido" })
        return
      }
      apagarGrupoInstancia(scope.numero, groupId, !enabled)
      responder(res, 200, { ok: true, groupId, enabled, scope: mascararNumero(scope.numero) })
      return
    }
    // Bot principal: panel-state.json["principal"] (espeja groups[jid].botOff).
    apagarGrupoInstancia("principal", groupId, !enabled)
    responder(res, 200, { ok: true, groupId, enabled, scope: "principal" })
  } catch (error) {
    console.error("[PANEL WEB] ruta fallo:", req.method, req.url, "->", String(error?.stack || error?.message || error))
    responder(res, 500, { ok: false, error: String(error?.message || error) })
  }
}


const PAIR_GLOBAL_MAX = 20
const PANEL_TOKEN_DAYS = 90
const ACCOUNTS_FILE = path.resolve('./Sessions/panel-accounts.json')
const ACCOUNT_TOKEN_DAYS = 30
const ACCOUNT_FAIL_WINDOW = 10 * 60 * 1000
const ACCOUNT_MAX_FAILS = 8
const ACCOUNT_USER_MAX_FAILS = 8
const ACCOUNT_USER_LOCK_MS = 15 * 60 * 1000
const OPEN_REGISTER = !/^(0|false|no)$/i.test(String(process.env.PANEL_OPEN_REGISTER ?? '1').trim())
// Cuenta nueva con Google, GitHub o Discord. Se apaga con PANEL_OAUTH_REGISTER=0.
const OAUTH_REGISTER = !/^(0|false|no)$/i.test(String(process.env.PANEL_OAUTH_REGISTER ?? '1').trim())
// El correo del dueño entra como administrador. Se cambia con PANEL_OAUTH_OWNER.
const OAUTH_OWNER = String(process.env.PANEL_OAUTH_OWNER || 'jostin207oficialmanitoxd@gmail.com').trim().toLowerCase()
const ROLE_LIMITS = { admin: MAX_SUBS, premium: 3, user: 1 }
const ROLE_LABELS = { admin: 'Administrador', premium: 'Premium', user: 'Usuario' }
const BOT_NAME = String(process.env.PANEL_BOT_NAME || 'Erza').trim()
const WEB_FILE = path.resolve('./Sessions/panel-web.json')
const TURNSTILE_FILE = path.resolve('./Sessions/turnstile.txt')

function loadWebConfig() {
  let file = {}
  try {
    file = JSON.parse(fs.readFileSync(WEB_FILE, 'utf8')) || {}
  } catch {}
  const url = String(process.env.PANEL_WEB_URL || file.url || ajustes.webUrl || '').trim().replace(/\/+$/, '')
  const list = [
    ...String(process.env.PANEL_WEB_ORIGINS || '').split(','),
    ...(Array.isArray(file.origins) ? file.origins : []),
    ...(Array.isArray(ajustes.webOrigenes) ? ajustes.webOrigenes : [])
  ]
  const origins = []
  for (const item of list) {
    const value = cleanOrigin(item)
    if (value && !origins.includes(value)) origins.push(value)
  }
  const own = cleanOrigin(url)
  if (own && !origins.includes(own)) origins.push(own)
  return { url: /^https:\/\/[^\s]+$/.test(url) ? url : '', origins }
}

function cleanOrigin(value) {
  try {
    const url = new URL(String(value || '').trim())
    if (url.protocol !== 'https:') return ''
    return url.origin.toLowerCase()
  } catch {
    return ''
  }
}

const WEB = loadWebConfig()
const WEB_TRUSTED = WEB.url ? [cleanOrigin(WEB.url)].filter(Boolean) : []

const API_FILE = path.resolve('./Sessions/panel-api.json')
const API_MAX_FAILS = 12
const API_FAIL_WINDOW = 10 * 60 * 1000
const API_FAIL_MAX_IPS = 2000
const API_REQUEST_WINDOW = 60000
const API_REQUEST_MAX = 120
const apiTokens = new Map()
const apiFails = new Map()
const apiCalls = new Map()

const PUBLIC_FILES = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/index.html', ['index.html', 'text/html; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/changelog', ['changelog.html', 'text/html; charset=utf-8']],
  ['/changelog.html', ['changelog.html', 'text/html; charset=utf-8']],
])

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'geolocation=(), microphone=(), camera=()',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' https: data:; style-src 'self'; script-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'",
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains'
}

const HUB_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; img-src 'self' https: data: blob:; media-src 'self' https: blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdnjs.cloudflare.com; font-src 'self' data: https://fonts.gstatic.com https://cdnjs.cloudflare.com; script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net https://cdnjs.cloudflare.com; connect-src 'self' https:; frame-src 'self' https:; base-uri 'none'; form-action 'self'"
}

const requests = new Map()
const byNumber = new Map()
const cooldowns = new Map()
const ipHits = new Map()
const apiHits = new Map()
const access = new Map()
const accounts = new Map()
const acctFails = new Map()
const acctUserFails = new Map()
const regHits = new Map()
const groupCache = new Map()
const feed = []
const consoleLines = new Map()
const CONSOLE_MAX = 200
const mainLines = []
const invites = new Map()
const mainFails = new Map()
const pairGlobal = []
const mainCode = { owner: null, link: '' }
let consoleSeq = 0
let botsMin = null
let botsMax = 0
let mainSince = 0
let bootedAt = Date.now()

function turnstileSecrets() {
  const lista = []
  const env = String(process.env.PANEL_TURNSTILE_SECRET || process.env.TURNSTILE_SECRET || '').trim()
  if (env) lista.push(...env.split(/[\s,;]+/).filter(Boolean))
  try {
    const archivo = String(fs.readFileSync(TURNSTILE_FILE, 'utf8')).trim()
    if (archivo) lista.push(...archivo.split(/[\s,;]+/).filter(Boolean))
  } catch {}
  if (Array.isArray(ajustes.turnstileSecretos)) {
    for (const valor of ajustes.turnstileSecretos) {
      const texto = String(valor || '').trim()
      if (texto) lista.push(...texto.split(/[\s,;]+/).filter(Boolean))
    }
  }
  return [...new Set(lista)]
}

async function turnstileOk(token, req) {
  const secrets = turnstileSecrets()
  if (!secrets.length) return false
  const value = String(token || '').trim()
  if (!value || value.length > 2048) return false
  for (const secret of secrets) {
    try {
      const form = new URLSearchParams({ secret, response: value, remoteip: clientIp(req) })
      const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST',
        body: form,
        signal: AbortSignal.timeout(8000)
      })
      if (!res.ok) continue
      const data = await res.json()
      if (data && data.success) return true
    } catch {}
  }
  return false
}

const challenges = new Map()
const CHALLENGE_TTL = 5 * 60 * 1000
const CHALLENGE_ZEROS = 3

function newChallenge() {
  const now = Date.now()
  for (const [key, item] of challenges) {
    if (now - item.at > CHALLENGE_TTL) challenges.delete(key)
  }
  if (challenges.size > 5000) challenges.clear()
  const id = crypto.randomBytes(18).toString('hex')
  challenges.set(id, { at: now, zeros: CHALLENGE_ZEROS })
  return { id, zeros: CHALLENGE_ZEROS }
}

function challengeOk(value) {
  const id = String(value?.id || '')
  const item = challenges.get(id)
  if (!item) return false
  if (Date.now() - item.at > CHALLENGE_TTL) {
    challenges.delete(id)
    return false
  }
  const number = String(value?.n ?? '')
  if (!/^\d{1,12}$/.test(number)) return false
  const digest = crypto.createHash('sha256').update(`${id}:${number}`).digest('hex')
  if (!digest.startsWith('0'.repeat(item.zeros))) return false
  challenges.delete(id)
  return true
}

function digitsOf(value) {
  return String(value || '').replace(/\D/g, '')
}

function normalizePhone(input) {
  let s = digitsOf(input)
  if (!s) return ''
  if (s.startsWith('0')) s = s.replace(/^0+/, '')
  if (s.length === 10 && s.startsWith('3')) s = '57' + s
  if (s.startsWith('52') && !s.startsWith('521') && s.length >= 12) s = '521' + s.slice(2)
  if (s.startsWith('54') && !s.startsWith('549') && s.length >= 11) s = '549' + s.slice(2)
  return s
}

const COUNTRY_DIGITS = {
  1: [11, 11], 34: [11, 11], 39: [11, 13], 44: [12, 12], 49: [12, 13],
  51: [11, 11], 52: [12, 13], 53: [10, 10], 54: [12, 13], 55: [12, 13],
  56: [11, 11], 57: [12, 12], 58: [12, 12], 591: [11, 11], 593: [12, 12],
  595: [12, 12], 598: [11, 11], 502: [11, 11], 503: [11, 11], 504: [11, 11],
  505: [11, 11], 506: [11, 11], 507: [11, 11], 509: [11, 11]
}

function phoneProblem(number) {
  const keys = Object.keys(COUNTRY_DIGITS).sort((a, b) => b.length - a.length)
  for (const key of keys) {
    if (!number.startsWith(key)) continue
    const [min, max] = COUNTRY_DIGITS[key]
    if (number.length >= min && number.length <= max) return ''
    if (number.length < min) {
      const falta = min - number.length
      return `A ese número le falta ${falta} dígito${falta === 1 ? '' : 's'}. Con el código de país ${key} debe tener ${min} números en total.`
    }
    const sobran = number.length - max
    return `Ese número tiene ${sobran} dígito${sobran === 1 ? '' : 's'} de más. Con el código de país ${key} debe tener ${max} números en total.`
  }
  return ''
}

function firstIp(value) {
  const raw = String(value || '').split(',')[0].trim().replace(/^::ffff:/, '')
  return net.isIP(raw) ? raw : ''
}

function clientIp(req) {
  const peer = String(req.socket.remoteAddress || '').replace(/^::ffff:/, '')
  if (peer === '127.0.0.1' || peer === '::1' || !peer) {
    const real = firstIp(req.headers['cf-connecting-ip']) || firstIp(req.headers['x-forwarded-for'])
    if (real) return real
  }
  return net.isIP(peer) ? peer : 'unknown'
}

function privateHost(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '')
  if (!host) return true
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.home.arpa')) return true
  const parts = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)
  if (parts) {
    const a = Number(parts[1])
    const b = Number(parts[2])
    if (a === 0 || a === 10 || a === 127) return true
    if (a === 169 && b === 254) return true
    if (a === 172 && b >= 16 && b <= 31) return true
    if (a === 192 && b === 168) return true
    if (a === 100 && b >= 64 && b <= 127) return true
    if (a >= 224) return true
    return false
  }
  if (host.includes(':')) {
    if (host === '::1' || host === '::' || host.startsWith('fe80') || host.startsWith('fc') || host.startsWith('fd') || host.startsWith('::ffff:')) return true
    return false
  }
  return false
}

function maskNumber(number) {
  return String(number).replace(/^(\d{2})\d+(\d{2})$/, '$1****$2')
}

function maskText(text) {
  return String(text ?? '').replace(/\d{8,}/g, match => maskNumber(match))
}

function pushConsole(number, entry = {}) {
  const key = digitsOf(number)
  if (!key) return
  const line = {
    id: ++consoleSeq,
    at: Number(entry.at) || Date.now(),
    kind: entry.text ? 'sys' : 'cmd',
    command: entry.command ? cleanText(entry.command, 32).toLowerCase() : '',
    group: entry.group ? maskText(cleanText(entry.group, 60)) : '',
    chat: entry.chat === 'direct' ? 'direct' : 'group',
    user: entry.user ? maskNumber(digitsOf(entry.user)) : '',
    text: entry.text ? maskText(cleanText(entry.text, 180)) : ''
  }
  const list = consoleLines.get(key) || []
  list.push(line)
  if (list.length > CONSOLE_MAX) list.splice(0, list.length - CONSOLE_MAX)
  consoleLines.set(key, list)
  if (consoleLines.size > 200) consoleLines.delete(consoleLines.keys().next().value)
  const mainNumber = mainNumberDigits()
  if (mainNumber && key === mainNumber) {
    mainLines.push(line)
    if (mainLines.length > 300) mainLines.splice(0, mainLines.length - 300)
  }
}

function mainNumberDigits() {
  return digitsOf(String(global.client?.user?.id || '').split(':')[0])
}

function mainSession() {
  const sock = global.client
  const user = sock?.user
  const number = mainNumberDigits()
  const conf = global.db?.data?.settings?.[botJidOf(number)]
  const online = Boolean(user?.id)
  if (online && !mainSince) mainSince = Date.now()
  if (!online) mainSince = 0
  const chats = global.db?.data?.chats
  const groups = chats && typeof chats === 'object' ? Object.keys(chats).filter(id => id.endsWith('@g.us')).length : 0
  const users = global.db?.data?.users && typeof global.db.data.users === 'object' ? Object.keys(global.db.data.users).length : 0
  return {
    number: number ? maskNumber(number) : '',
    name: user?.name ? maskText(cleanText(user.name, 40)) : '',
    online,
    executed: Number(conf?.commandsejecut) || 0,
    connectedAt: mainSince,
    uptime: Math.floor((Date.now() - bootedAt) / 1000),
    lastAt: mainLines.length ? mainLines[mainLines.length - 1].at : 0,
    lines: mainLines.length,
    groups,
    users,
    subs: countSubs()
  }
}

function sessionInfo(number) {
  const key = digitsOf(number)
  const entry = subEntry(key)
  const sock = entry?.sock
  const conf = global.db?.data?.settings?.[botJidOf(key)]
  const list = consoleLines.get(key) || []
  return {
    number: maskNumber(key),
    online: Boolean(sock?.user?.id),
    linked: sessionLinked(key),
    stopped: Boolean(global.subBotDisabled?.has(key)),
    profileName: sock?.user?.name ? maskText(sock.user.name) : '',
    executed: Number(conf?.commandsejecut) || 0,
    connectedAt: Number(entry?.connectedAt) || Number(entry?.startedAt) || 0,
    lastAt: list.length ? list[list.length - 1].at : 0,
    lines: list.length
  }
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex')
}

function loadAccess() {
  try {
    const raw = JSON.parse(fs.readFileSync(ACCESS_FILE, 'utf8'))
    if (raw && typeof raw === 'object') {
      for (const [key, value] of Object.entries(raw)) {
        if (!/^[a-f0-9]{64}$/.test(key) || !value) continue
        if (value.role === 'main' && value.who) {
          access.set(key, {
            role: 'main',
            who: value.who === 'owner' ? 'owner' : 'guest',
            at: Number(value.at) || Date.now(),
            exp: Number(value.exp) || 0
          })
          continue
        }
        if (value.role === 'account' && value.user) {
          access.set(key, {
            role: 'account',
            user: String(value.user),
            at: Number(value.at) || Date.now(),
            exp: Number(value.exp) || 0
          })
          continue
        }
        if (value.number) {
          access.set(key, { number: digitsOf(value.number), at: Number(value.at) || Date.now() })
        }
      }
    }
  } catch {}
}

function loadMainCode() {
  try {
    const raw = JSON.parse(fs.readFileSync(MAIN_FILE, 'utf8'))
    if (raw?.owner?.salt && raw?.owner?.hash) {
      mainCode.owner = { salt: String(raw.owner.salt), hash: String(raw.owner.hash) }
    }
    if (typeof raw?.link === 'string' && /^[a-f0-9]{32,128}$/.test(raw.link)) mainCode.link = raw.link
  } catch {}
}

function saveMainCode() {
  try {
    fs.mkdirSync(path.dirname(MAIN_FILE), { recursive: true })
    fs.writeFileSync(MAIN_FILE, JSON.stringify(mainCode), { mode: 0o600 })
    try { fs.chmodSync(MAIN_FILE, 0o600) } catch {}
  } catch {}
}

function secretHash(code, salt) {
  return crypto.scryptSync(String(code), salt, 32).toString('hex')
}

function sameSecret(a, b) {
  const first = Buffer.from(String(a))
  const second = Buffer.from(String(b))
  if (!first.length || first.length !== second.length) return false
  return crypto.timingSafeEqual(first, second)
}

function checkOwnerCode(code) {
  if (!code) return false
  if (MAIN_KEY && sameSecret(MAIN_KEY, code)) return true
  if (mainCode.owner && sameSecret(secretHash(code, mainCode.owner.salt), mainCode.owner.hash)) return true
  return false
}

function checkGuestCode(code) {
  if (!code) return false
  if (GUEST_KEY && sameSecret(GUEST_KEY, code)) return true
  const item = invites.get(String(code).toUpperCase())
  if (!item) return false
  if (Date.now() - item.at > INVITE_MS) {
    invites.delete(String(code).toUpperCase())
    return false
  }
  invites.delete(String(code).toUpperCase())
  return true
}

function cleanUser(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 16)
}

function loadAccounts() {
  try {
    const raw = JSON.parse(fs.readFileSync(ACCOUNTS_FILE, 'utf8'))
    if (!raw || typeof raw !== 'object') return
    for (const [name, value] of Object.entries(raw)) {
      const key = cleanUser(name)
      if (key.length < 3 || !value?.salt || !value?.hash) continue
      const role = ROLE_LIMITS[value.role] ? value.role : 'user'
      accounts.set(key, {
        salt: String(value.salt),
        hash: String(value.hash),
        role,
        limit: Math.min(MAX_SUBS, Math.max(1, Number(value.limit) || ROLE_LIMITS[role])),
        until: Number(value.until) || 0,
        numbers: Array.isArray(value.numbers) ? [...new Set(value.numbers.map(digitsOf).filter(Boolean))].slice(0, MAX_SUBS) : [],
        passkeys: Array.isArray(value.passkeys)
          ? value.passkeys
            .filter(item => item && typeof item.id === 'string' && item.key && typeof item.key === 'object')
            .slice(0, PASSKEY_MAX)
          : [],
        email: String(value.email || '').toLowerCase().slice(0, 120),
        proveedor: String(value.proveedor || '').slice(0, 20),
        ip: String(value.ip || ''),
        at: Number(value.at) || Date.now()
      })
    }
  } catch {}
}

function saveAccounts() {
  try {
    fs.mkdirSync(path.dirname(ACCOUNTS_FILE), { recursive: true })
    const out = {}
    for (const [name, value] of accounts) out[name] = value
    fs.writeFileSync(ACCOUNTS_FILE, JSON.stringify(out), { mode: 0o600 })
    try { fs.chmodSync(ACCOUNTS_FILE, 0o600) } catch {}
  } catch {}
}

function setAccountPassword(account, password) {
  const salt = crypto.randomBytes(16).toString('hex')
  account.salt = salt
  account.hash = secretHash(password, salt)
}

const PASSKEY_CHALLENGES = new Map()
const PASSKEY_TTL = 3 * 60 * 1000
const PASSKEY_MAX = 5

function b64u(value) {
  return Buffer.from(value).toString('base64url')
}

function desdeB64u(value) {
  return Buffer.from(String(value || ''), 'base64url')
}

function origenWebAuthn(req) {
  const crudo = String(req.headers.origin || '').trim()
  if (!crudo) return null
  try {
    const url = new URL(crudo)
    const privado = url.hostname === 'localhost' || url.hostname === '127.0.0.1'
    if (url.protocol !== 'https:' && !privado) return null
    const partes = url.hostname.split('.')
    const rpId = net.isIP(url.hostname)
      ? url.hostname
      : (partes.length > 2 ? partes.slice(-2).join('.') : url.hostname)
    return { origin: url.origin, rpId }
  } catch {
    return null
  }
}

function cborDecodificar(buffer) {
  let offset = 0
  const leer = () => {
    const inicial = buffer[offset++]
    if (inicial === undefined) throw new Error('Datos de huella incompletos.')
    const mayor = inicial >> 5
    const menor = inicial & 31
    let largo = menor
    if (menor === 24) largo = buffer[offset++]
    else if (menor === 25) { largo = buffer.readUInt16BE(offset); offset += 2 }
    else if (menor === 26) { largo = buffer.readUInt32BE(offset); offset += 4 }
    else if (menor === 27) { largo = Number(buffer.readBigUInt64BE(offset)); offset += 8 }
    if (mayor === 0) return largo
    if (mayor === 1) return -1 - largo
    if (mayor === 2) { const valor = buffer.subarray(offset, offset + largo); offset += largo; return valor }
    if (mayor === 3) { const valor = buffer.subarray(offset, offset + largo).toString('utf8'); offset += largo; return valor }
    if (mayor === 4) { const lista = []; for (let i = 0; i < largo; i++) lista.push(leer()); return lista }
    if (mayor === 5) {
      const mapa = {}
      for (let i = 0; i < largo; i++) {
        const clave = leer()
        mapa[String(clave)] = leer()
      }
      return mapa
    }
    if (mayor === 7) return null
    throw new Error('Formato de huella no soportado.')
  }
  return leer()
}

function llaveDesdeCose(cose) {
  const tipo = Number(cose['1'])
  if (tipo !== 2 || Number(cose['3']) !== -7 || Number(cose['-1']) !== 1) {
    throw new Error('La huella debe usar una llave P-256.')
  }
  return { kty: 'EC', crv: 'P-256', x: b64u(cose['-2']), y: b64u(cose['-3']) }
}

function leerAuthData(authData) {
  if (!Buffer.isBuffer(authData) || authData.length < 37) {
    throw new Error('Los datos de la huella están incompletos.')
  }
  const rpIdHash = authData.subarray(0, 32)
  const flags = authData[32]
  const counter = authData.readUInt32BE(33)
  let credencial = null
  let llave = null
  if ((flags & 0x40) !== 0) {
    const largoTipo = authData.readUInt16BE(53)
    credencial = authData.subarray(55, 55 + largoTipo)
    llave = llaveDesdeCose(cborDecodificar(authData.subarray(55 + largoTipo)))
  }
  return { rpIdHash, flags, counter, credencial, llave }
}

function limpiarRetos() {
  const ahora = Date.now()
  for (const [clave, valor] of PASSKEY_CHALLENGES) {
    if (ahora - valor.at > PASSKEY_TTL) PASSKEY_CHALLENGES.delete(clave)
  }
}

function crearReto(req, user, tipo) {
  const origen = origenWebAuthn(req)
  if (!origen) throw new Error('La huella solo funciona desde el panel con HTTPS.')
  limpiarRetos()
  const reto = b64u(crypto.randomBytes(32))
  PASSKEY_CHALLENGES.set(reto, { user, tipo, ...origen, at: Date.now() })
  return { reto, ...origen }
}

function tomarReto(reto, tipo, user) {
  const clave = String(reto || '')
  const guardado = PASSKEY_CHALLENGES.get(clave)
  PASSKEY_CHALLENGES.delete(clave)
  if (!guardado || guardado.tipo !== tipo || guardado.user !== user) {
    throw new Error('La verificación expiró. Inténtalo otra vez.')
  }
  if (Date.now() - guardado.at > PASSKEY_TTL) {
    throw new Error('La verificación expiró. Inténtalo otra vez.')
  }
  return guardado
}

function datosCliente(payload) {
  try {
    return JSON.parse(desdeB64u(payload).toString('utf8'))
  } catch {
    throw new Error('La respuesta de la huella no es válida.')
  }
}

function huellaRegistrada(account, id) {
  const lista = Array.isArray(account.passkeys) ? account.passkeys : []
  return lista.find(item => item && item.id === id) || null
}

function adminCount() {
  let total = 0
  for (const account of accounts.values()) if (account.role === 'admin') total++
  return total
}

function createAccount(name, password, role, days, number, ip = '') {
  const key = cleanUser(name)
  const rank = ROLE_LIMITS[role] ? role : 'user'
  const account = {
    salt: '',
    hash: '',
    role: rank,
    limit: ROLE_LIMITS[rank],
    until: Number(days) > 0 ? Date.now() + Number(days) * 86400000 : 0,
    numbers: [],
    passkeys: [],
    ip: String(ip || ''),
    at: Date.now()
  }
  setAccountPassword(account, password)
  accounts.set(key, account)
  const digits = digitsOf(number)
  if (digits) account.numbers.push(digits)
  saveAccounts()
  return account
}

function accountPayload(name) {
  const account = accounts.get(name)
  if (!account) return null
  const used = account.numbers.length
  const daysLeft = account.until ? Math.max(0, Math.ceil((account.until - Date.now()) / 86400000)) : 0
  return {
    user: name,
    role: account.role,
    roleLabel: ROLE_LABELS[account.role],
    limit: account.limit,
    used,
    over: used > account.limit,
    numbers: account.numbers.map((item, index) => ({ index, number: maskNumber(item) })),
    passkeys: (account.passkeys || []).map((item, index) => ({ index, id: item.id, label: item.label || `Huella ${index + 1}`, at: item.at || 0 })),
    hasPasskey: Boolean(account.passkeys && account.passkeys.length),
    until: account.until,
    daysLeft,
    expired: Boolean(account.until && account.until < Date.now())
  }
}

function accountList() {
  return [...accounts.keys()].sort().map(name => accountPayload(name))
}

function pendingFor(name, number) {
  let total = 0
  for (const item of requests.values()) {
    if (item.account !== name || item.number === number) continue
    if (item.status === 'waiting' || item.status === 'code') total++
  }
  return total
}

function accountNumberOwner(digits) {
  for (const [name, account] of accounts) {
    if (account.numbers.includes(digits)) return name
  }
  return ''
}

function accountSession(req) {
  const found = tokenOf(req)
  if (!found?.entry || found.entry.role !== 'account') return null
  if (found.entry.exp && found.entry.exp < Date.now()) {
    access.delete(hashToken(found.token))
    saveAccess()
    return null
  }
  if (!accounts.has(found.entry.user)) return null
  if (found.entry.exp && found.entry.exp - Date.now() < 30 * 86400000) {
    found.entry.exp = Date.now() + ACCOUNT_TOKEN_DAYS * 86400000
    saveAccess()
  }
  return found.entry
}

function issueAccountToken(name) {
  const token = crypto.randomBytes(32).toString('hex')
  access.set(hashToken(token), {
    role: 'account',
    user: name,
    at: Date.now(),
    exp: Date.now() + ACCOUNT_TOKEN_DAYS * 86400000
  })
  saveAccess()
  return token
}

function dropAccountTokens(name) {
  let changed = false
  for (const [key, value] of access) {
    if (value.role === 'account' && value.user === name) {
      access.delete(key)
      changed = true
    }
  }
  if (changed) saveAccess()
  return changed
}

function assignSubbot(name, number) {
  const account = accounts.get(name)
  const digits = digitsOf(number)
  if (!account || !digits || account.numbers.includes(digits)) return
  account.numbers.push(digits)
  saveAccounts()
}

// Libera el cupo de un numero cuando su sesion ya no existe.
function releaseAccountNumber(number) {
  const key = digitsOf(number)
  if (!key) return 0
  let changed = 0
  for (const account of accounts.values()) {
    const before = account.numbers.length
    account.numbers = account.numbers.filter(item => item !== key)
    if (account.numbers.length !== before) changed++
  }
  if (changed) saveAccounts()
  return changed
}

function isPendingNumber(key) {
  for (const item of requests.values()) {
    if (item.number === key && (item.status === 'waiting' || item.status === 'code')) return true
  }
  return false
}

// Un numero sin sesion guardada no debe ocupar el cupo de la cuenta.
function pruneDeadNumbers(account) {
  if (!account || !Array.isArray(account.numbers)) return
  const keep = account.numbers.filter(key => sessionLinked(key) || isPendingNumber(key))
  if (keep.length !== account.numbers.length) {
    account.numbers = keep
    saveAccounts()
  }
}

function sessionGone(number) {
  const key = digitsOf(number)
  if (!key) return
  releaseAccountNumber(key)
  groupCache.delete(key)
  addFeed(`La sesión de +${maskNumber(key)} se cerró desde WhatsApp`)
}

function accountFailWait(req) {
  const ip = clientIp(req)
  const item = acctFails.get(ip)
  if (!item) return 0
  if (Date.now() - item.at > ACCOUNT_FAIL_WINDOW) {
    acctFails.delete(ip)
    return 0
  }
  return item.count >= ACCOUNT_MAX_FAILS ? Math.ceil((ACCOUNT_FAIL_WINDOW - (Date.now() - item.at)) / 1000) : 0
}

function noteAccountFail(req) {
  const ip = clientIp(req)
  const item = acctFails.get(ip)
  if (!item || Date.now() - item.at > ACCOUNT_FAIL_WINDOW) {
    if (acctFails.size >= MAIN_FAIL_MAX_IPS) {
      for (const [key, value] of acctFails) {
        if (Date.now() - value.at > ACCOUNT_FAIL_WINDOW) acctFails.delete(key)
      }
      if (acctFails.size >= MAIN_FAIL_MAX_IPS) acctFails.delete(acctFails.keys().next().value)
    }
    acctFails.set(ip, { count: 1, at: Date.now() })
    return
  }
  item.count++
}

function accountUserWait(name) {
  const item = acctUserFails.get(name)
  if (!item) return 0
  if (item.lockUntil && item.lockUntil > Date.now()) {
    return Math.ceil((item.lockUntil - Date.now()) / 1000)
  }
  if (Date.now() - item.at > ACCOUNT_USER_LOCK_MS) {
    acctUserFails.delete(name)
    return 0
  }
  return 0
}

function noteAccountUserFail(name) {
  const item = acctUserFails.get(name)
  if (!item || Date.now() - item.at > ACCOUNT_USER_LOCK_MS) {
    if (acctUserFails.size >= 5000) acctUserFails.delete(acctUserFails.keys().next().value)
    acctUserFails.set(name, { count: 1, at: Date.now(), lockUntil: 0 })
    return
  }
  item.count++
  item.at = Date.now()
  if (item.count >= ACCOUNT_USER_MAX_FAILS) {
    item.lockUntil = Date.now() + ACCOUNT_USER_LOCK_MS
  }
}

function clearAccountUserFails(name) {
  acctUserFails.delete(name)
}

function corsFor(req) {
  const origin = allowedOrigin(req.headers.origin)
  if (!origin) return null
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Panel-Key, X-API-Token',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS, PATCH, DELETE',
    'Access-Control-Max-Age': '600',
    Vary: 'Origin'
  }
}

function sameOrigin(req) {
  const origin = String(req.headers.origin || '').trim()
  if (!origin) return true
  if (allowedOrigin(origin)) return true
  const host = String(req.headers.host || '').toLowerCase()
  try {
    const from = new URL(origin).host.toLowerCase()
    if (host && from === host) return true
    const base = publicBase()
    if (base && from === new URL(base).host.toLowerCase()) return true
  } catch {}
  return false
}

function loadApiTokens() {
  for (const item of String(process.env.PANEL_API_TOKEN || '').split(',')) {
    const value = item.trim()
    if (value.length >= 24) apiTokens.set(hashToken(value), { label: 'env', at: Date.now() })
  }
  try {
    const raw = JSON.parse(fs.readFileSync(API_FILE, 'utf8')) || {}
    const list = Array.isArray(raw) ? raw : (Array.isArray(raw.tokens) ? raw.tokens : [])
    for (const item of list) {
      const label = cleanText(item?.label, 24) || 'web'
      const hash = String(item?.hash || '').trim().toLowerCase()
      if (/^[a-f0-9]{64}$/.test(hash)) {
        apiTokens.set(hash, { label, at: Date.now() })
        continue
      }
      const token = String(item?.token || '').trim()
      if (token.length >= 24) apiTokens.set(hashToken(token), { label, at: Date.now() })
    }
  } catch {}
}

function bootstrapApi() {
  if (apiTokens.size) return
  const token = crypto.randomBytes(32).toString('hex')
  apiTokens.set(hashToken(token), { label: 'web', at: Date.now() })
  try {
    fs.writeFileSync(API_FILE, JSON.stringify({ tokens: [{ label: 'web', hash: hashToken(token), at: Date.now() }] }, null, 2))
  } catch {}
  console.log('[ PANEL ] API privada creada para la web del dominio.')
  console.log('[ PANEL ] Token de la API, en 4 partes (se juntan sin espacios):')
  for (const part of token.match(/.{16}/g) || []) console.log(`[ PANEL ]   ${part}`)
  console.log('[ PANEL ] Guárdalo en el gestor de la web. Si lo pierdes, borra Sessions/panel-api.json y reinicia el bot.')
}

function apiTokenOf(req) {
  const header = String(req.headers.authorization || '').trim()
  const bearer = header.replace(/^Bearer\s+/i, '').trim()
  const raw = bearer || String(req.headers['x-api-token'] || '').trim()
  return /^[A-Za-z0-9_-]{24,200}$/.test(raw) ? raw : ''
}

function apiAuth(req) {
  const raw = apiTokenOf(req)
  if (!raw) return null
  return apiTokens.get(hashToken(raw)) || null
}

function apiFailWait(req) {
  const ip = clientIp(req)
  const item = apiFails.get(ip)
  if (!item) return 0
  if (Date.now() - item.at > API_FAIL_WINDOW) {
    apiFails.delete(ip)
    return 0
  }
  return item.count >= API_MAX_FAILS ? Math.ceil((API_FAIL_WINDOW - (Date.now() - item.at)) / 1000) : 0
}

function noteApiFail(req) {
  const ip = clientIp(req)
  const item = apiFails.get(ip)
  if (!item || Date.now() - item.at > API_FAIL_WINDOW) {
    if (apiFails.size >= API_FAIL_MAX_IPS) {
      for (const [key, value] of apiFails) {
        if (Date.now() - value.at > API_FAIL_WINDOW) apiFails.delete(key)
      }
      if (apiFails.size >= API_FAIL_MAX_IPS) apiFails.delete(apiFails.keys().next().value)
    }
    apiFails.set(ip, { count: 1, at: Date.now() })
    return
  }
  item.count++
}

function apiLimited(req) {
  const ip = clientIp(req)
  const now = Date.now()
  const list = (apiCalls.get(ip) || []).filter(ts => now - ts < API_REQUEST_WINDOW)
  if (list.length >= API_REQUEST_MAX) {
    apiCalls.set(ip, list)
    return true
  }
  list.push(now)
  apiCalls.set(ip, list)
  if (apiCalls.size > 4000) apiCalls.delete(apiCalls.keys().next().value)
  return false
}

function apiId(number) {
  const key = digitsOf(number)
  if (!key) return ''
  return crypto.createHash('sha256').update(`nexury:${key}`).digest('hex').slice(0, 16)
}

function apiSubbotKeys() {
  const list = []
  try {
    if (!fs.existsSync(SUBS_DIR)) return list
    for (const dir of fs.readdirSync(SUBS_DIR)) {
      const key = digitsOf(dir)
      if (!key || key !== dir) continue
      if (!fs.existsSync(path.join(SUBS_DIR, dir, 'creds.json'))) continue
      list.push(key)
    }
  } catch {}
  return list
}

function apiFind(id) {
  const wanted = String(id || '').trim().toLowerCase()
  if (!/^[a-f0-9]{16}$/.test(wanted)) return ''
  return apiSubbotKeys().find(key => apiId(key) === wanted) || ''
}

function apiSummary(number) {
  const key = digitsOf(number)
  const info = sessionInfo(key)
  const conf = global.db?.data?.settings?.[botJidOf(key)]
  const since = Number(info.connectedAt) || 0
  return {
    id: apiId(key),
    number: maskNumber(key),
    online: Boolean(info.online),
    linked: Boolean(info.linked),
    stopped: Boolean(info.stopped),
    namebot: conf?.namebot || 'Minato',
    botname: conf?.botname || 'MinatoBot-MD',
    connectedAt: since,
    lastAt: Number(info.lastAt) || 0,
    lines: Number(info.lines) || 0,
    executed: Number(info.executed) || 0,
    uptime: since ? Math.max(0, Math.floor((Date.now() - since) / 1000)) : 0
  }
}

function apiDetail(number) {
  const key = digitsOf(number)
  const conf = global.db?.data?.settings?.[botJidOf(key)] || {}
  const list = consoleLines.get(key) || []
  return {
    ok: true,
    build: BUILD,
    subbot: apiSummary(key),
    settings: {
      namebot: conf.namebot || 'Minato',
      botname: conf.botname || 'MinatoBot-MD',
      banner: conf.banner || '',
      icon: conf.icon || '',
      currency: conf.currency || 'Ryō',
      link: conf.link || '',
      prefix: Array.isArray(conf.prefix) ? conf.prefix : (typeof conf.prefix === 'string' ? [conf.prefix] : ['/', '!', '.', '#']),
      self: Boolean(conf.self),
      channelId: conf.id || '',
      channelName: conf.nameid || ''
    },
    lines: list.slice(-80)
  }
}

function apiInfo() {
  const main = mainSession()
  return {
    ok: true,
    api: 1,
    name: BOT_NAME,
    build: BUILD,
    time: Date.now(),
    uptime: Math.floor((Date.now() - bootedAt) / 1000),
    main: { online: Boolean(main.online), number: main.number, name: main.name, subs: Number(main.subs) || 0 },
    subs: countSubs(),
    maxSubs: MAX_SUBS
  }
}

function apiRemove(number) {
  const key = digitsOf(number)
  if (!key) return false
  try { stopSubBot(key) } catch {}
  try { global.subBotDisabled?.delete(key) } catch {}
  let revoked = 0
  for (const [token, value] of access) {
    if (value.number === key) {
      access.delete(token)
      revoked++
    }
  }
  if (revoked) saveAccess()
  groupCache.delete(key)
  consoleLines.delete(key)
  try { fs.rmSync(path.join(SUBS_DIR, key), { recursive: true, force: true }) } catch {}
  for (const [id, item] of requests) {
    if (item.number === key) requests.delete(id)
  }
  byNumber.delete(key)
  cooldowns.delete(key)
  releaseAccountNumber(key)
  addFeed(`Sesión borrada: +${maskNumber(key)}`)
  return true
}

async function apiSettings(number, payload) {
  const key = digitsOf(number)
  const botJid = botJidOf(key)
  const conf = ensureSettings(botJid)
  if (!conf) return { code: 503, body: { ok: false, error: 'La base de datos no está lista.' } }
  const notes = []
  if ('namebot' in payload) {
    const value = cleanText(payload.namebot, 30)
    if (!value) return { code: 400, body: { ok: false, error: 'El nombre corto no puede quedar vacío.' } }
    conf.namebot = value
  }
  if ('botname' in payload) {
    const value = cleanText(payload.botname, 40)
    if (!value) return { code: 400, body: { ok: false, error: 'El nombre del bot no puede quedar vacío.' } }
    conf.botname = value
  }
  if ('banner' in payload) {
    const value = cleanUrl(payload.banner)
    if (value === null) return { code: 400, body: { ok: false, error: 'El banner debe ser un enlace http o https.' } }
    if (value) conf.banner = value
  }
  if ('icon' in payload) {
    const value = cleanUrl(payload.icon)
    if (value === null) return { code: 400, body: { ok: false, error: 'El icono debe ser un enlace http o https.' } }
    if (value) conf.icon = value
  }
  if ('currency' in payload) {
    const value = cleanText(payload.currency, 16)
    if (value) conf.currency = value
  }
  if ('link' in payload) {
    const value = cleanUrl(payload.link)
    if (value === null) return { code: 400, body: { ok: false, error: 'Ese enlace no es válido.' } }
    if (value) conf.link = value
  }
  if ('channelId' in payload) {
    let value = cleanText(payload.channelId, 120)
    const link = value.match(/whatsapp\.com\/channel\/([A-Za-z0-9]+)/i)
    if (link) value = link[1]
    if (/^\d{10,}$/.test(value)) value = `${value}@newsletter`
    if (value && !/^[A-Za-z0-9._-]+@newsletter$/.test(value)) {
      return { code: 400, body: { ok: false, error: 'Ese canal no es válido. Pega el enlace del canal o su ID.' } }
    }
    if (value) conf.id = value
  }
  if ('channelName' in payload) {
    const value = cleanText(payload.channelName, 60)
    if (value) conf.nameid = value
  }
  if ('prefix' in payload) {
    const list = cleanPrefix(payload.prefix)
    if (!list.length) return { code: 400, body: { ok: false, error: 'Deja al menos un prefijo.' } }
    conf.prefix = list
  }
  if ('self' in payload) conf.self = Boolean(payload.self)

  global.db?.markDirty?.()
  try { global.db?.save?.() } catch {}
  saveSessionData(key)

  const sock = subEntry(key)?.sock
  if (sock?.user?.id) {
    if ('botname' in payload) {
      try {
        await sock.updateProfileName(conf.botname.slice(0, 25))
      } catch {
        notes.push('El nombre se guardó, pero WhatsApp no aceptó el cambio de perfil ahora.')
      }
    }
    if ('icon' in payload) {
      try {
        await sock.updateProfilePicture(sock.user.id, { url: conf.icon })
      } catch {
        notes.push('El icono se guardó para los menús, pero la foto de perfil no se pudo cambiar.')
      }
    }
  } else if ('icon' in payload || 'botname' in payload) {
    notes.push('Tu subbot está desconectado: los cambios se aplican cuando vuelva a estar en línea.')
  }

  return { code: 200, body: { ...apiDetail(key), notes } }
}

async function handleApi(req, res, pathname) {
  if (!apiTokens.size) {
    return sendJson(res, 503, { ok: false, error: 'La API privada todavía no está activada. Reinicia el bot para crear su token.' })
  }
  if (apiLimited(req)) return sendJson(res, 429, { ok: false, error: 'Demasiadas peticiones. Espera un momento.' })
  const auth = apiAuth(req)
  if (!auth) {
    const wait = apiFailWait(req)
    if (wait) return sendJson(res, 429, { ok: false, error: `Demasiados intentos. Espera ${Math.ceil(wait / 60)} minutos.` })
    noteApiFail(req)
    return sendJson(res, 401, { ok: false, error: 'Token de la API no válido.' })
  }
  apiFails.delete(clientIp(req))
  const parts = pathname.replace(/\/+$/, '').split('/').filter(Boolean)
  if (parts.length === 2) {
    if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'Método no permitido.' })
    return sendJson(res, 200, apiInfo())
  }
  if (parts[2] !== 'subbots') return sendJson(res, 404, { ok: false, error: 'Ruta no encontrada.' })
  if (parts.length === 3) {
    if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'Método no permitido.' })
    return sendJson(res, 200, { ok: true, build: BUILD, maxSubs: MAX_SUBS, subbots: apiSubbotKeys().map(key => apiSummary(key)) })
  }
  const number = apiFind(parts[3])
  if (!number) return sendJson(res, 404, { ok: false, error: 'Ese subbot no existe en este bot.' })
  const action = String(parts[4] || '').toLowerCase()
  if (action === 'power') {
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'Método no permitido.' })
    const payload = await readJson(req, res)
    if (!payload) return
    const on = payload.on === true || payload.action === 'on'
    if (on) {
      if (!sessionLinked(number)) return sendJson(res, 409, { ok: false, error: 'Ese número no tiene sesión guardada. Pide un código para vincularlo primero.' })
      if (!global.client?.user?.id) return sendJson(res, 503, { ok: false, error: 'El principal todavía no está conectado. Prueba en un minuto.' })
      global.subBotDisabled?.delete(number)
      pushConsole(number, { text: 'Encendido desde el panel' })
      addFeed(`Subbot encendido: +${maskNumber(number)}`)
      Promise.resolve()
        .then(() => startSubBot(null, global.client, '', false, number, '', {}, false, {}, false))
        .catch(() => {})
      return sendJson(res, 200, { ok: true, subbot: apiSummary(number) })
    }
    const stopped = stopSubBot(number)
    pushConsole(number, { text: 'Apagado desde el panel. La sesión y los ajustes siguen guardados.' })
    addFeed(`Subbot apagado: +${maskNumber(number)}`)
    return sendJson(res, 200, { ok: true, stopped, subbot: apiSummary(number) })
  }
  if (action) return sendJson(res, 404, { ok: false, error: 'Ruta no encontrada.' })
  if (req.method === 'GET') return sendJson(res, 200, apiDetail(number))
  if (req.method === 'PATCH') {
    const payload = await readJson(req, res)
    if (!payload) return
    const result = await apiSettings(number, payload)
    return sendJson(res, result.code, result.body)
  }
  if (req.method === 'DELETE') {
    const payload = await readJson(req, res)
    if (!payload) return
    if (String(payload.confirm || '') !== apiId(number)) {
      return sendJson(res, 400, { ok: false, error: 'Confirma la sesión para cerrarla.' })
    }
    apiRemove(number)
    return sendJson(res, 200, { ok: true, removed: apiId(number) })
  }
  return sendJson(res, 405, { ok: false, error: 'Método no permitido.' })
}

function countSubs() {
  try {
    if (!fs.existsSync(SUBS_DIR)) return 0
    return fs.readdirSync(SUBS_DIR).filter(dir => fs.existsSync(path.join(SUBS_DIR, dir, 'creds.json'))).length
  } catch {
    return 0
  }
}

function subEntry(number) {
  return global.subBotInstances?.get(String(number)) || null
}

function connectedBots() {
  const subs = global.subBotInstances?.size || 0
  const main = global.client?.user?.id ? 1 : 0
  return subs + main
}

function trackBots() {
  const total = connectedBots()
  if (botsMin === null || total < botsMin) botsMin = total
  if (total > botsMax) botsMax = total
}

function addFeed(text) {
  feed.unshift({ text, at: Date.now() })
  if (feed.length > 12) feed.length = 12
}

function topCommands() {
  const stats = global.db?.data?.stats?.commands
  if (!stats || typeof stats !== 'object') return []
  return Object.entries(stats)
    .filter(([, n]) => Number(n) > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([name, uses]) => ({ name, uses: Number(uses) }))
}

function totalCommandsRun() {
  const settings = global.db?.data?.settings
  if (!settings || typeof settings !== 'object') return 0
  return Object.values(settings).reduce((sum, item) => sum + (Number(item?.commandsejecut) || 0), 0)
}

function serverStats() {
  const data = global.db?.data || {}
  const users = data.users && typeof data.users === 'object' ? Object.keys(data.users).length : 0
  const chats = data.chats && typeof data.chats === 'object' ? Object.keys(data.chats) : []
  const groups = chats.filter(id => id.endsWith('@g.us')).length
  trackBots()
  return {
    users,
    groups,
    bots: connectedBots(),
    botsMin: botsMin ?? 0,
    botsMax,
    subs: countSubs(),
    maxSubs: MAX_SUBS,
    mainOnline: Boolean(global.client?.user?.id),
    uptime: Math.floor((Date.now() - bootedAt) / 1000),
    top: topCommands(),
    executed: totalCommandsRun(),
    feed,
    locked: Boolean(PANEL_KEY),
    build: BUILD
  }
}

function sendJson(res, code, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(code, {
    ...SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
    Pragma: 'no-cache',
    Expires: '0',
    'X-Panel-Build': BUILD,
    'Content-Length': Buffer.byteLength(body)
  })
  res.end(body)
}

function sendText(res, code, text, type = 'text/plain; charset=utf-8', extraHeaders = null) {
  res.writeHead(code, {
    ...SECURITY_HEADERS,
    ...(extraHeaders || {}),
    'Content-Type': type,
    'Cache-Control': (extraHeaders && extraHeaders['Cache-Control']) || 'no-store, no-cache, must-revalidate, max-age=0',
    Pragma: 'no-cache',
    'X-Panel-Build': BUILD
  })
  res.end(text)
}

function readBody(req, limit = BODY_LIMIT) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', chunk => {
      size += chunk.length
      if (size > limit) {
        reject(new Error('cuerpo demasiado grande'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

async function readJson(req, res) {
  try {
    const raw = await readBody(req)
    return raw ? JSON.parse(raw) : {}
  } catch {
    sendJson(res, 400, { ok: false, error: 'Solicitud inválida.' })
    return null
  }
}

const TIPOS_ASSET = {
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8'
}

const PREFIJOS_APIHUB = ['/js/', '/css/', '/fa/', '/fonts/', '/media/']

function proxyApi(req, res) {
  let destino
  try {
    destino = new URL(req.url || '/', baseApiInterna())
  } catch {
    return sendJson(res, 502, { ok: false, error: 'La direccion de la API no es valida.' })
  }
  const peticion = http.request({
    hostname: destino.hostname,
    port: destino.port || 80,
    path: destino.pathname + destino.search,
    method: req.method,
    headers: { ...req.headers, host: destino.host }
  }, (respuesta) => {
    res.writeHead(respuesta.statusCode || 502, respuesta.headers)
    respuesta.pipe(res)
  })
  peticion.on('error', () => {
    try { sendJson(res, 502, { ok: false, error: 'La API no responde. Revisa que el servidor de api.nexury este encendido.' }) } catch {}
  })
  req.pipe(peticion)
}

// Lee la sesion de la API (cookie nx_sesion) para entrar con Google, GitHub o Discord.
function perfilSocial(req) {
  const cookie = String(req.headers.cookie || '').split(';').map(parte => parte.trim()).find(parte => parte.startsWith('nx_sesion='))
  if (!cookie) return Promise.resolve(null)
  let destino
  try { destino = new URL('/api/auth/me', baseApiInterna()) } catch { return Promise.resolve(null) }
  return new Promise((resolve) => {
    let listo = false
    const terminar = (valor) => { if (!listo) { listo = true; resolve(valor) } }
    const peticion = http.request({
      hostname: destino.hostname,
      port: destino.port || 80,
      path: destino.pathname + destino.search,
      method: 'GET',
      headers: { cookie, accept: 'application/json' }
    }, (respuesta) => {
      let texto = ''
      respuesta.setEncoding('utf8')
      respuesta.on('data', (parte) => {
        texto += parte
        if (texto.length > 20000) { respuesta.destroy(); terminar(null) }
      })
      respuesta.on('end', () => {
        try {
          const datos = JSON.parse(texto)
          const usuario = datos && datos.data && datos.data.usuario
          if (!datos || !datos.status || !usuario || !usuario.email) return terminar(null)
          terminar({
            email: String(usuario.email).toLowerCase().trim().slice(0, 120),
            nombre: String(usuario.nombre || '').slice(0, 60),
            proveedor: String(usuario.proveedor || '').slice(0, 20)
          })
        } catch { terminar(null) }
      })
    })
    peticion.on('error', () => terminar(null))
    peticion.setTimeout(8000, () => { peticion.destroy(); terminar(null) })
    peticion.end()
  })
}

const EXT_ASSET_SEGURO = new Set([
  '.js', '.css', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.ico',
  '.woff', '.woff2', '.ttf', '.otf', '.eot'
])

const RUTAS_PRIVADAS = [
  '/Sessions', '/core', '/cmds', '/config', '/scripts', '/node_modules',
  '/.git', '/.env', '/web', '/lib', '/src', '/tmp', '/package.json',
  '/package-lock.json', '/boot.js', '/main.js', '/index.js', '/settings.js',
  '/README.md', '/LICENSE', '/panel.js', '/db.json'
]

function rutaPrivada(pathname) {
  const ruta = String(pathname || '')
  if (ruta.includes('..') || ruta.includes('\\') || ruta.includes('\0') || ruta.includes('%')) return true
  return RUTAS_PRIVADAS.some(base => ruta === base || ruta.startsWith(base + '/') || ruta.startsWith(base + '.'))
}

function serveStatic(res, urlPath, extraHeaders = null) {
  const target = PUBLIC_FILES.get(urlPath)
  if (!target) return sendText(res, 404, '404')
  fs.readFile(path.join(PUBLIC_DIR, target[0]), (err, data) => {
    if (err) return sendText(res, 404, '404')
    res.writeHead(200, {
      ...SECURITY_HEADERS,
      ...(extraHeaders || {}),
      'Content-Type': target[1],
      'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
      Pragma: 'no-cache',
      Expires: '0',
      'X-Panel-Build': BUILD
    })
    res.end(data)
  })
}

function pruneRequests() {
  const now = Date.now()
  for (const [id, item] of requests) {
    if (now - item.at > PAIR_TTL_MS) requests.delete(id)
  }
  for (const [number, id] of byNumber) {
    if (!requests.has(id)) byNumber.delete(number)
  }
}

function publicRequest(id) {
  const item = requests.get(id)
  if (!item) return null
  const now = Date.now()
  const out = {
    id,
    number: maskNumber(item.number),
    status: item.status,
    code: item.status === 'code' ? item.code : null,
    botName: item.botName ? maskText(item.botName) : null,
    error: item.error || null,
    retryIn: Math.max(0, Math.ceil((RETRY_MS - (now - (cooldowns.get(item.number) || 0))) / 1000)),
    secondsLeft: Math.max(0, Math.floor((PAIR_TTL_MS - (now - item.at)) / 1000))
  }
  if (item.status === 'linked' && item.token) out.token = item.token
  return out
}

function limitApi(req) {
  const ip = clientIp(req)
  const now = Date.now()
  const hits = (apiHits.get(ip) || []).filter(ts => now - ts < API_WINDOW_MS)
  if (hits.length >= API_MAX_REQUESTS) return false
  hits.push(now)
  apiHits.set(ip, hits)
  if (apiHits.size > 1500) apiHits.delete(apiHits.keys().next().value)
  return true
}
async function handleAccount(req, res) {
  if (req.method === 'GET') {
    const session = accountSession(req)
    const me = session ? accountPayload(session.user) : null
    if (!me) {
      return sendJson(res, 200, { ok: true, authed: false, configured: accounts.size > 0, me: null, users: [] })
    }
    return sendJson(res, 200, {
      ok: true,
      authed: true,
      configured: true,
      me,
      users: me.role === 'admin' ? accountList() : []
    })
  }
  if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'Método no permitido.' })

  const payload = await readJson(req, res)
  if (!payload) return
  const action = cleanText(payload.action, 20)

  if (action === 'login' || action === 'register' || action === 'oauth') {
    const origin = String(req.headers.origin || '').trim().toLowerCase().replace(/\/$/, '')
    const permitidos = ['', 'https://nexurywa.xyz', 'https://www.nexurywa.xyz', 'https://minato.nexurywa.xyz', 'https://erza.nexurywa.xyz', 'null']
    if (!permitidos.includes(origin)) {
      return sendJson(res, 403, { ok: false, error: 'El acceso solo está disponible desde el dominio principal.' })
    }
  }

  if (action === 'oauth') {
    const perfil = await perfilSocial(req)
    if (!perfil) {
      return sendJson(res, 401, { ok: false, error: 'Tu sesión de Google, GitHub o Discord venció. Entra otra vez.' })
    }
    let name = ''
    for (const [clave, cuenta] of accounts) {
      if (cuenta.email && cuenta.email === perfil.email) { name = clave; break }
    }
    if (!name) {
      if (!OAUTH_REGISTER) {
        return sendJson(res, 403, { ok: false, error: 'El registro está cerrado. El dueño del panel crea las cuentas.' })
      }
      const base = cleanUser(String(perfil.email.split('@')[0] || '')) || 'usuario'
      let intento = base
      let numero = 1
      while (accounts.has(intento) && numero < 200) {
        intento = `${base}${numero++}`.slice(0, 16)
      }
      if (accounts.has(intento)) {
        return sendJson(res, 409, { ok: false, error: 'No se pudo crear un usuario para tu cuenta. Pide al dueño del panel que te cree uno.' })
      }
      const rango = perfil.email === OAUTH_OWNER ? 'admin' : 'user'
      createAccount(intento, crypto.randomBytes(24).toString('hex'), rango, 0, '', clientIp(req))
      const nueva = accounts.get(intento)
      nueva.email = perfil.email
      nueva.proveedor = perfil.proveedor
      saveAccounts()
      addFeed(`Cuenta nueva con ${perfil.proveedor}: ${intento}`)
      name = intento
    }
    const cuenta = accounts.get(name)
    if (cuenta.until && cuenta.until < Date.now()) {
      return sendJson(res, 403, { ok: false, error: 'Tu cuenta está en pausa. Escríbenos para activarla.' })
    }
    const token = issueAccountToken(name)
    addFeed(`Entró la cuenta ${name} con ${perfil.proveedor}`)
    const me = accountPayload(name)
    return sendJson(res, 200, { ok: true, token, me, users: me.role === 'admin' ? accountList() : [] })
  }

  if (action === 'login') {
    const wait = accountFailWait(req)
    if (wait) return sendJson(res, 429, { ok: false, error: `Demasiados intentos. Espera ${Math.ceil(wait / 60)} minutos.` })
    if (!accounts.size) return sendJson(res, 400, { ok: false, error: 'Todavía no hay cuentas creadas en este panel.' })
    const name = cleanUser(payload.user)
    const password = String(payload.password || '')
    const account = name ? accounts.get(name) : null
    const userWait = name ? accountUserWait(name) : 0
    if (userWait) {
      return sendJson(res, 429, { ok: false, error: `Demasiados intentos con ese usuario. Espera ${Math.ceil(userWait / 60)} minutos.` })
    }
    if (!account || !password || !sameSecret(secretHash(password, account.salt), account.hash)) {
      noteAccountFail(req)
      if (name) noteAccountUserFail(name)
      return sendJson(res, 401, { ok: false, error: 'Usuario o clave incorrectos.' })
    }
    if (account.until && account.until < Date.now()) {
      return sendJson(res, 403, { ok: false, error: 'Tu cuenta está en pausa. Escríbenos para activarla.' })
    }
    if ((account.passkeys || []).length) {
      const { reto, rpId } = crearReto(req, name, 'login')
      return sendJson(res, 200, {
        ok: true,
        twoFactor: true,
        challenge: reto,
        rpId,
        user: name,
        allow: account.passkeys.map(item => item.id)
      })
    }
    acctFails.delete(clientIp(req))
    clearAccountUserFails(name)
    const token = issueAccountToken(name)
    addFeed(`Entró la cuenta ${name}`)
    const me = accountPayload(name)
    return sendJson(res, 200, { ok: true, token, me, users: me.role === 'admin' ? accountList() : [] })
  }

  if (action === 'webauthn-options-login') {
    const name = cleanUser(payload.user)
    const account = name ? accounts.get(name) : null
    if (!account || !(account.passkeys || []).length) {
      return sendJson(res, 404, { ok: false, error: 'Esa cuenta no tiene huella registrada.' })
    }
    const { reto, rpId } = crearReto(req, name, 'login')
    return sendJson(res, 200, {
      ok: true,
      challenge: reto,
      rpId,
      allow: account.passkeys.map(item => item.id)
    })
  }

  if (action === 'webauthn-login') {
    const name = cleanUser(payload.user)
    const account = name ? accounts.get(name) : null
    const wait = accountFailWait(req)
    if (wait) return sendJson(res, 429, { ok: false, error: `Demasiados intentos. Espera ${Math.ceil(wait / 60)} minutos.` })
    if (!account || !(account.passkeys || []).length) {
      noteAccountFail(req)
      return sendJson(res, 401, { ok: false, error: 'Usuario o clave incorrectos.' })
    }
    try {
      const reto = tomarReto(payload.challenge, 'login', name)
      const guardada = huellaRegistrada(account, String(payload.id || ''))
      if (!guardada) throw new Error('Esa huella no está registrada en la cuenta.')
      const cliente = datosCliente(payload.clientDataJSON)
      if (cliente.type !== 'webauthn.get' || cliente.challenge !== payload.challenge || cliente.origin !== reto.origin) {
        throw new Error('La verificación no coincide con el panel.')
      }
      const authData = desdeB64u(payload.authenticatorData)
      const datos = leerAuthData(authData)
      const esperado = crypto.createHash('sha256').update(reto.rpId).digest()
      if (!datos.rpIdHash.equals(esperado)) throw new Error('La huella pertenece a otro dominio.')
      const firmado = Buffer.concat([
        authData,
        crypto.createHash('sha256').update(desdeB64u(payload.clientDataJSON)).digest()
      ])
      const llave = crypto.createPublicKey({ key: guardada.key, format: 'jwk' })
      const firma = desdeB64u(payload.signature)
      const valida = crypto.verify('sha256', firmado, { key: llave, dsaEncoding: 'der' }, firma)
      if (!valida) throw new Error('La huella no coincide.')
      if (Number(datos.counter) > 0 && Number(datos.counter) < Number(guardada.count || 0)) {
        throw new Error('Huella repetida. Vuelve a intentarlo.')
      }
      guardada.count = Number(datos.counter) || 0
      saveAccounts()
      acctFails.delete(clientIp(req))
      const token = issueAccountToken(name)
      addFeed(`Entró la cuenta ${name} con huella`)
      const me = accountPayload(name)
      return sendJson(res, 200, { ok: true, token, me, users: me.role === 'admin' ? accountList() : [] })
    } catch (error) {
      noteAccountFail(req)
      return sendJson(res, 401, { ok: false, error: error.message || 'No se pudo verificar la huella.' })
    }
  }

  if (action === 'register') {
    if (!OPEN_REGISTER) {
      return sendJson(res, 403, { ok: false, error: 'El registro está cerrado. El dueño del panel crea las cuentas.' })
    }
    let verified = challengeOk(payload.challenge)
    if (!verified) verified = await turnstileOk(payload.turnstile, req)
    if (!verified) {
      return sendJson(res, 400, { ok: false, error: 'No se pudo completar la verificación. Espera un segundo y vuelve a intentarlo.' })
    }
    const ip = clientIp(req)
    const now = Date.now()
    const hits = (regHits.get(ip) || []).filter((at) => now - at < 3600000)
    if (hits.length >= 1) {
      return sendJson(res, 429, { ok: false, error: 'Ya creaste una cuenta desde esta conexión. Entra con ella.' })
    }
    const duenaIp = [...accounts.entries()].find(([, item]) => item.ip && item.ip === ip)
    if (duenaIp) {
      return sendJson(res, 409, { ok: false, error: 'Ya existe una cuenta creada desde esta conexión. Entra con esa cuenta.' })
    }
    const name = cleanUser(payload.user)
    if (name.length < 3) return sendJson(res, 400, { ok: false, error: 'El usuario debe tener 3 letras o más, sin espacios ni símbolos raros.' })
    if (accounts.has(name)) return sendJson(res, 409, { ok: false, error: 'Ese usuario ya está ocupado. Prueba con otro.' })
    const password = String(payload.password || '')
    if (password.length < 8 || password.length > 64) return sendJson(res, 400, { ok: false, error: 'La clave debe tener entre 8 y 64 caracteres.' })
    createAccount(name, password, 'user', 0, '', ip)
    regHits.set(ip, [...hits, now])
    if (regHits.size > 2000) regHits.delete(regHits.keys().next().value)
    addFeed(`Cuenta nueva: ${name}`)
    const me = accountPayload(name)
    return sendJson(res, 200, { ok: true, token: issueAccountToken(name), me, users: [] })
  }

  if (action === 'logout') {
    const found = tokenOf(req)
    if (found?.entry?.role === 'account') {
      access.delete(hashToken(found.token))
      saveAccess()
    }
    return sendJson(res, 200, { ok: true })
  }

  const session = accountSession(req)
  if (!session) return sendJson(res, 401, { ok: false, error: 'Entra con tu cuenta primero.' })
  const self = accounts.get(session.user)
  if (!self) return sendJson(res, 401, { ok: false, error: 'Esa cuenta ya no existe.' })
  const back = () => ({ ok: true, me: accountPayload(session.user), users: accountList() })

  if (action === 'password') {
    const current = String(payload.current || '')
    const next = String(payload.next || '')
    if (!sameSecret(secretHash(current, self.salt), self.hash)) {
      return sendJson(res, 403, { ok: false, error: 'La clave actual no es correcta.' })
    }
    if (next.length < 8 || next.length > 64) {
      return sendJson(res, 400, { ok: false, error: 'La clave nueva debe tener entre 8 y 64 caracteres.' })
    }
    setAccountPassword(self, next)
    saveAccounts()
    dropAccountTokens(session.user)
    return sendJson(res, 200, { ok: true, token: issueAccountToken(session.user) })
  }

  if (action === 'webauthn-options') {
    const { reto, rpId } = crearReto(req, session.user, 'register')
    return sendJson(res, 200, {
      ok: true,
      challenge: reto,
      rpId,
      user: { id: session.user, name: session.user, displayName: session.user },
      exclude: (self.passkeys || []).map(item => item.id)
    })
  }

  if (action === 'webauthn-register') {
    if ((self.passkeys || []).length >= PASSKEY_MAX) {
      return sendJson(res, 400, { ok: false, error: 'Ya tienes el máximo de huellas guardadas.' })
    }
    try {
      const reto = tomarReto(payload.challenge, 'register', session.user)
      const cliente = datosCliente(payload.clientDataJSON)
      if (cliente.type !== 'webauthn.create' || cliente.challenge !== payload.challenge || cliente.origin !== reto.origin) {
        throw new Error('La verificación no coincide con el panel.')
      }
      const atestacion = cborDecodificar(desdeB64u(payload.attestationObject))
      const datos = leerAuthData(atestacion.authData)
      if (!datos.credencial || !datos.llave) throw new Error('La huella no trajo una llave válida.')
      const esperado = crypto.createHash('sha256').update(reto.rpId).digest()
      if (!datos.rpIdHash.equals(esperado)) throw new Error('La huella pertenece a otro dominio.')
      const id = b64u(datos.credencial)
      if (huellaRegistrada(self, id)) throw new Error('Esa huella ya está registrada.')
      self.passkeys = [
        ...(self.passkeys || []),
        {
          id,
          key: datos.llave,
          count: Number(datos.counter) || 0,
          label: cleanText(payload.label, 24) || 'Huella',
          at: Date.now()
        }
      ]
      saveAccounts()
      addFeed(`Huella activada en ${session.user}`)
      return sendJson(res, 200, back())
    } catch (error) {
      return sendJson(res, 400, { ok: false, error: error.message || 'No se pudo guardar la huella.' })
    }
  }

  if (action === 'webauthn-remove') {
    const id = String(payload.id || '')
    const antes = (self.passkeys || []).length
    self.passkeys = (self.passkeys || []).filter(item => item.id !== id)
    if (self.passkeys.length === antes) {
      return sendJson(res, 404, { ok: false, error: 'Esa huella no existe.' })
    }
    saveAccounts()
    addFeed(`Huella desactivada en ${session.user}`)
    return sendJson(res, 200, back())
  }

  if (action === 'enter') {
    const index = Number(payload.index)
    const target = Number.isInteger(index) && index >= 0 ? self.numbers[index] : ''
    if (!target) return sendJson(res, 404, { ok: false, error: 'Ese subbot no está en tu cuenta.' })
    return sendJson(res, 200, { ok: true, token: issueToken(target), number: target })
  }

  if (self.role !== 'admin') {
    return sendJson(res, 403, { ok: false, error: 'Solo un administrador puede hacer eso.' })
  }

  if (action === 'create') {
    const name = cleanUser(payload.user)
    if (name.length < 3) return sendJson(res, 400, { ok: false, error: 'El usuario debe tener 3 letras o más, sin espacios ni símbolos raros.' })
    if (accounts.has(name)) return sendJson(res, 409, { ok: false, error: 'Ya existe una cuenta con ese usuario.' })
    const password = String(payload.password || '')
    if (password.length < 8 || password.length > 64) return sendJson(res, 400, { ok: false, error: 'La clave debe tener entre 8 y 64 caracteres.' })
    const role = ROLE_LIMITS[payload.role] ? payload.role : 'premium'
    const days = Math.max(0, Math.min(3650, Number(payload.days) || 0))
    const digits = digitsOf(payload.number)
    if (digits) {
      const problem = phoneProblem(digits)
      if (problem) return sendJson(res, 400, { ok: false, error: problem })
      if (!sessionLinked(digits)) return sendJson(res, 400, { ok: false, error: 'Ese número todavía no tiene un subbot vinculado.' })
      const owner = accountNumberOwner(digits)
      if (owner) return sendJson(res, 409, { ok: false, error: `Ese número ya está en la cuenta ${owner}.` })
    }
    createAccount(name, password, role, days, digits)
    addFeed(`Cuenta creada: ${name}`)
    return sendJson(res, 200, back())
  }

  if (action === 'role' || action === 'extend' || action === 'newpass' || action === 'delete') {
    const name = cleanUser(payload.user)
    const account = accounts.get(name)
    if (!account) return sendJson(res, 404, { ok: false, error: 'Esa cuenta no existe.' })

    if (action === 'role') {
      const role = ROLE_LIMITS[payload.role] ? payload.role : ''
      if (!role) return sendJson(res, 400, { ok: false, error: 'Rango no válido.' })
      if (account.role === 'admin' && role !== 'admin' && adminCount() <= 1) {
        return sendJson(res, 400, { ok: false, error: 'Tiene que quedar al menos un administrador.' })
      }
      account.role = role
      account.limit = ROLE_LIMITS[role]
      saveAccounts()
      addFeed(`Rango de ${name}: ${ROLE_LABELS[role]}`)
      return sendJson(res, 200, back())
    }

    if (action === 'extend') {
      const days = Math.max(0, Math.min(3650, Number(payload.days) || 30))
      account.until = days ? Math.max(Date.now(), account.until || 0) + days * 86400000 : 0
      saveAccounts()
      addFeed(`Plan de ${name} renovado por ${days} días`)
      return sendJson(res, 200, back())
    }

    if (action === 'newpass') {
      const password = crypto.randomBytes(6).toString('base64url')
      setAccountPassword(account, password)
      saveAccounts()
      dropAccountTokens(name)
      return sendJson(res, 200, { ...back(), password })
    }

    if (name === session.user) return sendJson(res, 400, { ok: false, error: 'No puedes borrar tu propia cuenta.' })
    if (account.role === 'admin' && adminCount() <= 1) {
      return sendJson(res, 400, { ok: false, error: 'Tiene que quedar al menos un administrador.' })
    }
    dropAccountTokens(name)
    for (const digits of account.numbers) {
      for (const [key, value] of access) if (value.number === digits) access.delete(key)
      try { stopSubBot(digits) } catch {}
      try { global.subBotDisabled?.add?.(digits) } catch {}
    }
    accounts.delete(name)
    saveAccounts()
    saveAccess()
    addFeed(`Cuenta borrada: ${name}`)
    return sendJson(res, 200, back())
  }

  return sendJson(res, 400, { ok: false, error: 'Acción no válida.' })
}


function saveAccess() {
  try {
    fs.mkdirSync(path.dirname(ACCESS_FILE), { recursive: true })
    const out = {}
    for (const [key, value] of access) out[key] = value
    fs.writeFileSync(ACCESS_FILE, JSON.stringify(out), { mode: 0o600 })
    try { fs.chmodSync(ACCESS_FILE, 0o600) } catch {}
  } catch {}
}
function issueToken(number) {
  const token = crypto.randomBytes(32).toString('hex')
  access.set(hashToken(token), { number, at: Date.now(), exp: Date.now() + PANEL_TOKEN_DAYS * 24 * 60 * 60 * 1000 })
  if (access.size > 300) {
    const oldest = [...access.entries()].sort((a, b) => a[1].at - b[1].at)[0]
    if (oldest) access.delete(oldest[0])
  }
  saveAccess()
  return token
}
function tokenOf(req) {
  const header = String(req.headers.authorization || '')
  const raw = header.replace(/^Bearer\s+/i, '').trim() || String(req.headers['x-panel-token'] || '').trim()
  if (!/^[a-f0-9]{64}$/.test(raw)) return null
  return { token: raw, entry: access.get(hashToken(raw)) || null }
}
function cleanText(value, max) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max)
}
function sessionLinked(number) {
  // Lee creds.json descifrando si SESSIONS_ENCRYPTION_KEY está activa.
  return leerCredsEnDisco(path.join(SUBS_DIR, String(number))).vinculada
}

function stopSubBot(n){ try { subbots.detener(n) } catch {} }
async function manejarRequest(req, res) {
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type,x-panel-pass,x-subbot-token"
    })
    res.end()
    return
  }
  const secretoOrigen = String(process.env.ORIGIN_SECRET || "").trim()
  if (secretoOrigen) {
    const recibido = String(req.headers?.["x-origin-secret"] || "").trim()
    let ok = false
    try {
      const a = Buffer.from(recibido)
      const b = Buffer.from(secretoOrigen)
      ok = a.length === b.length && crypto.timingSafeEqual(a, b)
    } catch {
      ok = false
    }
    if (!ok) {
      responder(res, 403, { ok: false, error: "Origen no autorizado" })
      return
    }
  }
  const urlObj = new URL(req.url, "http://" + (req.headers.host || "localhost"))
  const pathname = urlObj.pathname

  // ESCUDO: limite por IP, por ruta y por segundo, bloqueo temporal y modo
  // bajo ataque. Se aplica antes de tocar cualquier dato.
  const revision = revisarEscudo(req, pathname)
  if (!revision.ok) {
    res.writeHead(revision.estado, {
      "Content-Type": "application/json; charset=utf-8",
      "Retry-After": String(revision.retry || 60),
      "Cache-Control": "no-store"
    })
    res.end(JSON.stringify({
      ok: false,
      error: revision.estado === 403
        ? "Acceso bloqueado temporalmente."
        : "Demasiadas peticiones. Espera un poco."
    }))
    return
  }

  recordarDireccion(req)

  if (pathname === "/avatar.jpg" && req.method === "GET") return servirAvatar(res)
  // Latido público: la web de Erza (erza.nexurywa.xyz) usa este endpoint para
  // saber si el panel está encendido antes de mostrar el aviso de sin servidor.
  if (pathname === "/api/public" && req.method === "GET") {
    // Cache de 3s (mas largo en modo ataque): miles de latidos no cuestan nada.
    const datos = await recordar("publico", 3000, async () => {
      const sock = getSock()
      let activos = 0
      let total = 0
      try {
        activos = subbots.conectados()
        total = subbots.total ? subbots.total() : subbots.listar().length
      } catch {}
      return {
        ok: true,
        name: "Erza",
        build: "2.1.0",
        online: Boolean(sock && sock.user),
        connected: activos,
        subs: total,
        maxSubs: MAX_SUBBOTS,
        uptime: Math.floor((Date.now() - inicioMs) / 1000),
        at: Date.now()
      }
    })
    return responder(res, 200, datos)
  }
  if (pathname === "/api/status" && req.method === "GET") return apiStatus(req, res)
  if (pathname === "/api/feed" && req.method === "GET") return apiFeed(req, res)
  if (pathname === "/api/me" && req.method === "GET") return apiMe(req, res)
  if (pathname === "/api/account") return handleAccount(req, res)
  if (pathname === "/api/pair" && req.method === "POST") return apiPair(req, res)
  if (pathname === "/api/recover/request" && req.method === "POST") return apiRecoverRequest(req, res)
  if (pathname === "/api/recover/verify" && req.method === "POST") return apiRecoverVerify(req, res)
  if (pathname === "/api/session/action" && req.method === "POST") return apiSessionAction(req, res)
  if (pathname === "/api/control" && req.method === "POST") return apiControlToggle(req, res)
  if (pathname === "/api/commands" && req.method === "GET") return apiCommandsGet(req, res, urlObj)
  if (pathname === "/api/commands/toggle" && req.method === "POST") return apiCommandsToggle(req, res)
  if (pathname === "/api/groups" && req.method === "GET") return apiGroupsGet(req, res, urlObj)
  if (pathname === "/api/groups/toggle" && req.method === "POST") return apiGroupsToggle(req, res)

  if (req.method === "GET") {
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": modoAtaque() ? "public, max-age=60" : "no-store"
    })
    res.end(HTML_PAGINA)
    return
  }
  responder(res, 404, { ok: false, error: "Not found" })
}

const HTML_PAGINA = `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=5.0" />
<title>ErzaBot-MD Control Panel</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;600;700&family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>
:root {
  --bg:#050406;
  --card:rgba(18,13,16,0.82);
  --border:rgba(196,85,102,0.22);
  --border-strong:rgba(224,168,153,0.42);
  --crimson:#9B2235;
  --crimson-dark:#6E1423;
  --rose:#E0A899;
  --green:#00E599;
  --amber:#F59E0B;
  --danger:#E11D48;
  --text:#F4EAE8;
  --muted:#AC9394;
  --shadow:0 18px 44px rgba(0,0,0,0.42);
}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
html,body{margin:0;padding:0;min-height:100%;overflow-x:hidden}
body{
  background-color:var(--bg);
  background-image:radial-gradient(circle at 15% 10%, rgba(122,24,42,0.28) 0%, #090709 45%, #050406 100%);
  background-attachment:fixed;
  color:var(--text);
  font-family:'Inter',system-ui,-apple-system,sans-serif;
  font-size:15px;
  line-height:1.5;
}
/* Cuadrícula muy sutil sobre el degradado vino. */
body::before{
  content:"";position:fixed;inset:0;z-index:0;pointer-events:none;
  background-image:linear-gradient(rgba(214,154,148,0.04) 1px,transparent 1px),linear-gradient(90deg,rgba(214,154,148,0.04) 1px,transparent 1px);
  background-size:44px 44px;
}
/* Marca de agua difuminada del avatar (misma foto de la cabecera). */
body::after{
  content:"";position:fixed;inset:-30px;z-index:0;pointer-events:none;
  background:url("/avatar.jpg") center/cover no-repeat;
  opacity:0.06;filter:blur(2px) saturate(1.15);
}
a{color:var(--rose);text-decoration:none}
a:hover{color:#F3CFC5}
.mono{font-family:'JetBrains Mono',monospace}
.container{position:relative;z-index:1;max-width:1180px;margin:0 auto;padding:26px 20px 64px}

/* ---------- Barra superior ---------- */
.topbar{display:flex;align-items:center;gap:16px;padding:14px 18px;border:1px solid var(--border);border-radius:16px;background:var(--card);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);box-shadow:var(--shadow);margin-bottom:22px}
.brand{display:flex;align-items:center;gap:12px;min-width:0;flex:1 1 auto}
.avatar-wrap{position:relative;flex:0 0 44px;width:44px;height:44px;border-radius:12px;overflow:hidden;display:grid;place-items:center;border:2px solid var(--crimson);box-shadow:0 0 15px rgba(155,34,53,0.55);background:linear-gradient(135deg,#9B2235,#2A0A10)}
.avatar-fallback{position:absolute;inset:0;display:grid;place-items:center;font-family:'JetBrains Mono',monospace;font-size:15px;font-weight:700;letter-spacing:.5px;color:#F8DAD3;background:linear-gradient(135deg,#9B2235 0%,#4A0D18 100%)}
.avatar{position:relative;z-index:1;width:100%;height:100%;object-fit:cover;display:block}
.brand-title{font-family:'JetBrains Mono',monospace;font-weight:700;font-size:15px;line-height:1.35;letter-spacing:.2px;color:var(--text);overflow-wrap:anywhere}
.nav{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.nav a{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:40px;padding:9px 14px;border-radius:10px;font-size:13px;color:var(--muted);border:1px solid transparent;transition:color .15s,border-color .15s,background .15s}
.nav a:hover{color:var(--text);border-color:var(--border);background:rgba(155,34,53,0.10)}
.nav a.active{color:#fff;background:linear-gradient(135deg,#9B2235 0%,#6E1423 100%);border-color:rgba(224,168,153,0.5);box-shadow:inset 0 0 0 1px rgba(224,168,153,0.22),0 6px 18px rgba(110,20,35,0.35)}
.nav a .lock{display:none;font-size:11px}
body.locked .nav a[data-lock] .lock{display:inline}
body.locked .nav a[data-lock]{opacity:.7}
.admin-row{margin-left:auto;flex:0 0 auto}

/* ---------- Grillas ---------- */
.grid{display:grid;gap:16px}
.grid-4{grid-template-columns:repeat(4,1fr)}
.grid-2{grid-template-columns:repeat(2,1fr)}
.card{background:var(--card);border:1px solid var(--border);border-radius:16px;padding:18px;backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);box-shadow:0 10px 28px rgba(0,0,0,0.26);transition:border-color .2s,box-shadow .2s}
.card:hover{border-color:var(--border-strong);box-shadow:0 14px 38px rgba(0,0,0,0.38),0 0 22px rgba(155,34,53,0.16)}
.card h3{margin:0 0 10px;font-size:13px;color:var(--muted);text-transform:uppercase;letter-spacing:1px;font-family:'JetBrains Mono',monospace}
.metric{font-size:26px;font-weight:700;font-family:'JetBrains Mono',monospace}

/* ---------- Badges ---------- */
.badge{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;font-size:12px;font-family:'JetBrains Mono',monospace;border:1px solid var(--border);white-space:nowrap}
.badge.green{color:var(--green);border-color:rgba(0,229,153,0.42);background:rgba(0,229,153,0.10)}
.badge.yellow{color:var(--amber);border-color:rgba(245,158,11,0.45);background:rgba(245,158,11,0.10)}
.badge.red{color:var(--danger);border-color:rgba(225,29,72,0.45);background:rgba(225,29,72,0.10)}

/* ---------- Formularios y botones ---------- */
.input{width:100%;padding:12px 14px;border-radius:10px;border:1px solid var(--border);background:rgba(8,5,7,0.55);color:var(--text);font-family:'JetBrains Mono',monospace;font-size:14px;transition:border-color .15s,box-shadow .15s}
.input::placeholder{color:#8C7376}
.input:focus{outline:none;border-color:var(--rose);box-shadow:0 0 0 3px rgba(155,34,53,0.22)}
select.input{max-width:340px}
.btn{padding:10px 16px;min-height:42px;border-radius:10px;border:1px solid rgba(196,85,102,0.28);background:rgba(255,255,255,0.04);color:var(--text);cursor:pointer;font-family:'Inter',sans-serif;font-size:14px;font-weight:500;transition:border-color .15s,background .15s,filter .15s,transform .1s}
.btn:hover{border-color:var(--border-strong);background:rgba(155,34,53,0.12)}
.btn:active{transform:translateY(1px)}
.btn:disabled{opacity:.45;cursor:not-allowed}
.btn.primary{background:linear-gradient(135deg,#9B2235 0%,#6E1423 100%);border-color:rgba(224,168,153,0.55);box-shadow:inset 0 0 0 1px rgba(224,168,153,0.22),0 8px 20px rgba(110,20,35,0.35);color:#fff;font-weight:600}
.btn.primary:hover{filter:brightness(1.08)}
.btn.danger{border-color:rgba(225,29,72,0.5);color:#FF6B85;background:rgba(225,29,72,0.07)}
.btn.danger:hover{border-color:var(--danger);background:rgba(225,29,72,0.16)}
.btn.ghost{background:transparent}
.codebox{font-family:'JetBrains Mono',monospace;font-size:34px;letter-spacing:6px;text-align:center;padding:18px;border-radius:12px;border:1px dashed rgba(196,85,102,0.55);background:linear-gradient(135deg,rgba(155,34,53,0.14),rgba(110,20,35,0.05));margin:12px 0;user-select:all;cursor:pointer;color:#FBE7E1;overflow-wrap:anywhere}

/* ---------- Tablas ---------- */
.table-wrap{width:100%;overflow-x:auto;-webkit-overflow-scrolling:touch;border-radius:10px}
.table{width:100%;min-width:560px;border-collapse:collapse}
.table th,.table td{padding:10px 12px;border-bottom:1px solid var(--border);text-align:left;font-size:13px;vertical-align:middle}
.table th{color:var(--muted);font-family:'JetBrains Mono',monospace;font-size:11px;text-transform:uppercase;letter-spacing:1px;white-space:nowrap}
.table td{color:var(--text)}

/* ---------- Switch ---------- */
.switch{position:relative;display:inline-block;width:40px;height:22px;flex:0 0 auto}
.switch input{opacity:0;width:0;height:0}
.slider{position:absolute;cursor:pointer;inset:0;background:rgba(255,255,255,0.1);border-radius:22px;transition:.2s;border:1px solid var(--border)}
.slider:before{content:"";position:absolute;height:16px;width:16px;left:2px;top:2px;background:#fff;border-radius:50%;transition:.2s}
.switch input:checked + .slider{background:var(--green);border-color:var(--green)}
.switch input:checked + .slider:before{transform:translateX(18px)}
.switch input:disabled + .slider{opacity:.4;cursor:not-allowed}

/* ---------- Varios ---------- */
.footer-note{color:var(--muted);font-size:12px;margin-top:12px}
.modal-backdrop{position:fixed;inset:0;background:rgba(5,4,6,0.72);backdrop-filter:blur(6px);display:none;align-items:center;justify-content:center;z-index:50;padding:16px}
.modal{background:var(--card);border:1px solid var(--border);border-radius:16px;padding:22px;width:90%;max-width:420px;backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);box-shadow:var(--shadow)}
.modal h2{margin:0 0 12px;font-size:16px}
.row{display:flex;gap:10px;flex-wrap:wrap;align-items:center}
.spacer{height:14px}
.hidden{display:none !important}
.admin-only{display:none}
body.admin .admin-only{display:inline-flex}
.admin-block{display:none}
body.admin .admin-block{display:block}
.search{margin-bottom:12px}
.lockbanner{display:flex;gap:14px;align-items:center;border-color:rgba(245,158,11,0.35);background:rgba(245,158,11,0.07)}
.lockicon{font-size:26px;line-height:1}
.lockbanner strong{display:block;margin-bottom:4px}
.lockbanner .footer-note{margin-top:0}
.lockoverlay{display:flex;gap:12px;align-items:center;border:1px dashed rgba(245,158,11,0.4);border-radius:12px;padding:16px;background:rgba(245,158,11,0.06);color:var(--amber);font-size:14px}
.toast{position:fixed;left:50%;transform:translateX(-50%);bottom:26px;background:rgba(18,13,16,0.96);border:1px solid var(--border-strong);box-shadow:var(--shadow);padding:11px 16px;border-radius:10px;font-size:13px;z-index:200;opacity:0;pointer-events:none;transition:opacity .2s;max-width:calc(100vw - 24px)}
.toast.show{opacity:1}
.mi-estado{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap}

/* ---------- Tablets ---------- */
@media(max-width:1024px){
  .grid-4{grid-template-columns:repeat(2,1fr)}
  .grid-2{grid-template-columns:1fr}
  .topbar{flex-wrap:wrap;row-gap:12px}
  .brand{order:1}
  .admin-row{order:2}
  .nav{order:3;flex:1 1 100%;flex-wrap:nowrap;justify-content:flex-start;overflow-x:auto;padding-bottom:2px;scrollbar-width:none;-ms-overflow-style:none}
  .nav::-webkit-scrollbar{display:none}
}

/* ---------- Celulares ---------- */
@media(max-width:640px){
  .container{padding:14px 12px 46px}
  .topbar{padding:12px;gap:10px;border-radius:14px;margin-bottom:16px}
  .brand{gap:10px}
  .avatar-wrap{flex:0 0 36px;width:36px;height:36px;border-radius:10px}
  .avatar-fallback{font-size:12px}
  .brand-title{font-size:11.5px;letter-spacing:0;line-height:1.3}
  .nav a{flex:1 0 auto;min-height:42px;padding:10px 12px;font-size:12.5px}
  .grid-4{grid-template-columns:repeat(2,1fr);gap:10px}
  .grid-2{gap:10px}
  .card{padding:15px;border-radius:14px}
  .metric{font-size:20px}
  .row{flex-direction:column;align-items:stretch}
  .row > *{min-width:0}
  .row > .input,.row > select,.row > .btn{width:100%}
  .topbar > .admin-row{flex-direction:row;align-items:center;width:auto;margin-left:auto}
  .topbar > .admin-row > .btn{width:auto}
  .mi-estado{flex-direction:column;align-items:flex-start}
  .codebox{font-size:26px;letter-spacing:4px;padding:16px 10px}
  .table .btn{width:auto}
  .table th,.table td{padding:9px 10px}
  .toast{left:12px;right:12px;bottom:16px;transform:none;text-align:center}
  .modal{width:100%;max-width:100%}
  .lockbanner,.lockoverlay{align-items:flex-start}
  .spacer{height:10px}
}

@media(max-width:360px){
  .brand-title{font-size:10.5px}
  .metric{font-size:18px}
  .card{padding:13px}
  .nav a{padding:9px 10px;font-size:12px}
}
</style>
</head>
<body>
<div class="container">
  <div class="topbar">
    <div class="brand">
      <!--
        AVATAR: guardá tu imagen como web/avatar.jpg en el repositorio.
        GET /avatar.jpg la sirve; si el archivo todavía no existe, el panel
        muestra automáticamente el fallback SVG carmesí con las iniciales "EB".
      -->
      <div class="avatar-wrap">
        <span class="avatar-fallback" aria-hidden="true">EB</span>
        <img class="avatar" src="/avatar.jpg" alt="Avatar de ErzaBotOFC" onerror="this.style.display='none'" />
      </div>
      <div class="brand-title">「 ✦ 𝐄𝐫𝐳𝐚𝐁𝐨𝐭𝐎𝐅𝐂 // 𝐂𝐨𝐧𝐭𝐫𝐨𝐥 𝐏𝐚𝐧𝐞𝐥 ✦ 」</div>
    </div>
    <div class="nav">
      <a href="/" data-route="/">Inicio</a>
      <a href="/comandos" data-route="/comandos" data-lock="1"><span class="lock">🔒</span> Comandos</a>
      <a href="/grupos" data-route="/grupos" data-lock="1"><span class="lock">🔒</span> Grupos</a>
      <a href="/soporte" data-route="/soporte">Soporte</a>
    </div>
    <!-- Entrada de administrador oculta: solo aparece con #admin en la URL. -->
    <div class="row admin-row hidden" id="adminRow"><button class="btn ghost" id="adminBtn">Admin</button></div>
  </div>

  <div id="view-home" class="view">
    <div class="grid grid-4">
      <div class="card"><h3>● 𝐒𝐲𝐬𝐭𝐞𝐦</h3><div class="metric" id="mBot">--</div><div class="footer-note">Bot principal</div></div>
      <div class="card"><h3>Sub-Bots</h3><div class="metric" id="mSubs">-- / 30</div><div class="footer-note">Activos en vivo</div></div>
      <div class="card"><h3>Uptime</h3><div class="metric" id="mUp">--</div><div class="footer-note">Servidor</div></div>
      <div class="card"><h3>RAM</h3><div class="metric" id="mRam">-- MB</div><div class="footer-note">Consumo</div></div>
    </div>
    <div class="spacer"></div>

    <div class="card admin-block" id="masterCard">
      <h3>▸ Control Maestro del Bot Principal</h3>
      <div class="mi-estado">
        <span class="badge green" id="masterEstado">● Encendido</span>
        <button class="btn" id="masterBtn">Pausar ⏸️</button>
      </div>
      <div class="footer-note">Pausar el Bot Principal lo deja en silencio sin borrar su sesión: se vuelve a encender con un clic. Los sub-bots NO se ven afectados.</div>
    </div>
    <div class="spacer"></div>

    <div class="card admin-block" id="adminSubsCard">
      <h3>▸ Control de Sub-Bots (Pausar / Encender)</h3>
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>Sub-Bot</th><th>Estado</th><th>Acciones</th></tr></thead>
          <tbody id="adminSubsBody"><tr><td colspan="3" style="color:var(--muted)">Sin sub-bots registrados</td></tr></tbody>
        </table>
      </div>
      <div class="footer-note">Pausar conserva la sesión: al encenderlo vuelve a responder sin vincular de nuevo. Solo "Eliminar" borra la carpeta de la sesión.</div>
    </div>
    <div class="spacer"></div>

    <div class="card lockbanner hidden" id="lockBanner">
      <div class="lockicon">🔒</div>
      <div>
        <strong>Panel bloqueado</strong>
        <div class="footer-note" id="lockText">Vinculá y conectá tu Sub-Bot para desbloquear el control de tus comandos, grupos y sesión.</div>
      </div>
    </div>
    <div class="spacer" id="lockSpacer"></div>

    <div class="card hidden" id="miSubbotCard">
      <h3>▸ Mi Sub-Bot (<span id="miNumero">--</span>)</h3>
      <div class="mi-estado">
        <span class="badge green" id="miEstado">● Conectado</span>
        <div class="row">
          <button class="btn primary hidden" id="miEncender" data-mi-action="resume">Encender ▶️</button>
          <button class="btn" id="miPausar" data-mi-action="pause">Pausar ⏸️</button>
          <button class="btn" data-mi-action="restart">Reconectar</button>
          <button class="btn danger" data-mi-action="delete">Eliminar Sesión</button>
        </div>
      </div>
      <div class="footer-note" id="miAyuda">Pausar NO borra tu sesión: al darle Encender vuelve a responder sin vincular de nuevo. Estas acciones afectan SOLO a tu sub-bot.</div>
    </div>
    <div class="spacer"></div>

    <div class="card" id="pairCard">
      <h3>▸ Generador de Código de Vinculación</h3>
      <div class="row">
        <input id="pairNumber" class="input" placeholder="54911..." style="flex:1;min-width:200px" />
        <button class="btn primary" id="pairBtn">Generar Código ⚡</button>
      </div>
      <div id="codeBox" class="codebox hidden">--------</div>
      <div class="row" style="margin:8px 0">
        <button class="btn" id="copyCodeBtn">Copiar Código 📋</button>
        <span id="copyStatus" class="footer-note"></span>
      </div>
      <div class="footer-note" id="pairState">Guía rápida: 1) Ingresá el número con código de país. 2) Tocá Generar Código. 3) En WhatsApp: Dispositivos vinculados → Vincular con número de teléfono → pegá el código de 8 dígitos.</div>
    </div>
    <div class="spacer"></div>

    <div class="card">
      <h3>▸ Ya tengo un Sub-Bot conectado (Recuperar acceso)</h3>
      <div class="footer-note">Si ya vinculaste tu sub-bot y estás en otro navegador, pedí un código de 6 dígitos: te lo manda tu propio sub-bot por WhatsApp.</div>
      <div class="spacer"></div>
      <div class="row">
        <input id="recoverNumber" class="input" placeholder="54911..." style="flex:1;min-width:200px" />
        <button class="btn" id="recoverBtn">Enviar código 🔐</button>
      </div>
      <div id="recoverStep2" class="hidden">
        <div class="spacer"></div>
        <div class="row">
          <input id="recoverCode" class="input" placeholder="Código de 6 dígitos" maxlength="6" style="flex:1;min-width:160px" />
          <button class="btn primary" id="recoverVerifyBtn">Verificar</button>
        </div>
      </div>
      <input type="hidden" id="recoverNumberSave" />
      <div class="footer-note" id="recoverState"></div>
    </div>
    <div class="spacer"></div>

    <div class="card">
      <h3>Sub-Bots Activos en Vivo (<span id="subsCount">0</span> / 30)</h3>
      <div class="table-wrap">
        <table class="table" id="subsTable">
          <thead><tr><th>Número</th><th>Estado</th><th>Conexión</th><th>Uptime</th><th class="admin-only">Acciones</th></tr></thead>
          <tbody id="subsBody"><tr><td colspan="5" style="color:var(--muted)">Cargando...</td></tr></tbody>
        </table>
      </div>
      <div class="footer-note">Los números se muestran censurados. Tus ajustes y tu sesión se manejan desde «Mi Sub-Bot».</div>
    </div>
    <div class="spacer"></div>

    <div class="card" id="feedCard">
      <h3>▸ Comandos en Vivo (<span id="feedTotal">0</span> ejecutados)</h3>
      <div class="footer-note">Se ve el comando y la hora, nunca el texto del mensaje. El dueño global ve todos los bots; cada sub-bot ve solo lo suyo. Se borra al reiniciar.</div>
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>Hora</th><th>Comando</th><th>Bot</th><th>Grupo</th></tr></thead>
          <tbody id="feedBody"><tr><td colspan="4" style="color:var(--muted)">Sin actividad todavía.</td></tr></tbody>
        </table>
      </div>
      <div class="footer-note" id="feedTop"></div>
    </div>
  </div>

  <div id="view-comandos" class="view hidden">
    <div class="card">
      <h3>▸ Gestor de Comandos On/Off</h3>
      <div class="footer-note" id="cmdScopeNote">Cada sub-bot tiene sus propios comandos apagados: lo que apagues acá NO afecta al bot principal ni a otros sub-bots. Si un comando está apagado, el bot no responde nada (silencio total).</div>
      <div class="spacer"></div>
      <div class="row hidden" id="cmdScopeWrap">
        <select id="cmdScope" class="input"></select>
      </div>
      <div id="cmdLock" class="lockoverlay hidden">🔒 Vinculá y conectá tu Sub-Bot para desbloquear el control de tus comandos, grupos y sesión.</div>
      <div id="cmdCard">
        <input id="cmdSearch" class="input search" placeholder="Buscar comando..." />
        <div id="cmdList" class="grid grid-2"></div>
      </div>
    </div>
  </div>

  <div id="view-grupos" class="view hidden">
    <div class="card">
      <h3>▸ Control por Grupo Específico</h3>
      <div class="footer-note" id="grpScopeNote">Se muestran únicamente los grupos de ese sub-bot. Silenciar un grupo acá NO afecta al bot principal ni a otros sub-bots.</div>
      <div class="spacer"></div>
      <div class="row hidden" id="grpScopeWrap">
        <select id="grpScope" class="input"></select>
      </div>
      <div id="grpLock" class="lockoverlay hidden">🔒 Vinculá y conectá tu Sub-Bot para desbloquear el control de tus comandos, grupos y sesión.</div>
      <div id="grpCard">
        <input id="groupSearch" class="input search" placeholder="Buscar por nombre o ID..." />
        <div class="table-wrap">
          <table class="table">
            <thead><tr><th>Grupo</th><th>ID</th><th>Miembros</th><th>Bot</th><th>Acción</th></tr></thead>
            <tbody id="groupsBody"><tr><td colspan="5" style="color:var(--muted)">Cargando...</td></tr></tbody>
          </table>
        </div>
      </div>
    </div>
  </div>

  <div id="view-soporte" class="view hidden">
    <div class="card">
      <h3>▸ Guía, Explicación y Soporte</h3>
      <p><strong>Vinculación con código de 8 dígitos:</strong> Ingresá tu número con código de país en la vista Inicio y tocá "Generar Código". En tu WhatsApp: Dispositivos vinculados → Vincular con número de teléfono → pegá el código. El código expira a los ~60 segundos; si expira, generá uno nuevo.</p>
      <p><strong>Panel desbloqueado solo con tu sub-bot:</strong> Comandos, grupos y las acciones de tu sesión se habilitan cuando tu sub-bot está conectado. Si eliminás tu sesión o WhatsApp la cierra, el panel se vuelve a bloquear (🔒) automáticamente.</p>
      <p><strong>Recuperar acceso en otro navegador:</strong> usá "Ya tengo un Sub-Bot conectado (Recuperar acceso)", ingresá tu número y el código de 6 dígitos que te llega por WhatsApp desde tu propio sub-bot.</p>
      <p><strong>Aislamiento por sub-bot:</strong> apagar un comando o silenciar un grupo en tu panel afecta únicamente a tu sub-bot. El bot principal y los demás sub-bots siguen funcionando igual.</p>
      <p><strong>Eliminar / reconectar una sesión:</strong> desde la tarjeta "Mi Sub-Bot" podés Reconectar, Pausar o Eliminar tu sesión. Después de eliminar, vinculá de nuevo con un código nuevo.</p>
      <p><strong>Errores comunes:</strong> Código expirado (pedí uno nuevo), límite de 4 dispositivos vinculados en WhatsApp (desvinculá uno viejo), conexión inestable (reconectá).</p>
      <p><strong>Enlaces:</strong> <a href="https://chat.whatsapp.com/HurikkSgXWbIdxH1S99MUz" target="_blank">Grupo oficial de soporte</a></p>
    </div>
  </div>
</div>

<div class="modal-backdrop" id="adminModal">
  <div class="modal">
    <h2>Clave de Administrador</h2>
    <input id="adminPass" class="input" type="password" placeholder="Clave del dueño global" />
    <div class="spacer"></div>
    <div class="row">
      <button class="btn primary" id="adminOk">Entrar</button>
      <button class="btn" id="adminCancel">Cancelar</button>
    </div>
    <div class="footer-note" id="adminError"></div>
    <div class="footer-note">La clave se guarda en localStorage. Con ella administrás el Bot Principal y cualquier sub-bot.</div>
  </div>
</div>

<div class="toast" id="toast"></div>

<script>
var $ = function (s) { return document.querySelector(s); };
var TOKEN = localStorage.getItem('subbotToken') || '';
var me = { autenticado: false, conectado: false, numeroCensurado: '', isAdminGlobal: false, pausado: false, sesionGuardada: false, principalPausado: false };
var scopeAdmin = '';
var listaSubbots = [];
var listaAdmin = [];
var esperaTimer = null;
var toastTimer = null;
var avisoSesion = '';

function esc(t) {
  return String(t == null ? '' : t).replace(/[&<>"']/g, function (ch) {
    return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch];
  });
}
function toast(msg) {
  var el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2600);
}
function cabeceras() {
  var h = {};
  if (TOKEN) h['x-subbot-token'] = TOKEN;
  var pass = localStorage.getItem('panelPass') || '';
  if (pass) h['x-panel-pass'] = pass;
  return h;
}
function apiGet(ruta) {
  return fetch(ruta, { headers: cabeceras(), credentials: 'include' }).then(function (r) { return r.json(); });
}
function apiPost(ruta, cuerpo) {
  var h = cabeceras();
  h['Content-Type'] = 'application/json';
  return fetch(ruta, { method: 'POST', headers: h, body: JSON.stringify(cuerpo || {}), credentials: 'include' }).then(function (r) { return r.json(); });
}
function desbloqueado() { return Boolean(me.conectado || me.isAdminGlobal); }

// La fila de administrador NO se muestra en el panel público: se revela
// escribiendo #admin en la URL (o ?admin=1) y además queda abierta mientras
// haya sesión de admin iniciada en este navegador.
function entradaAdmin() {
  var fila = document.getElementById('adminRow');
  if (!fila) return;
  var pedido = /admin/i.test(String(location.hash || '').replace('#', '')) ||
    new URLSearchParams(location.search).get('admin') === '1';
  if (me.isAdminGlobal || pedido) fila.classList.remove('hidden');
  if (pedido && !me.isAdminGlobal) {
    var modal = document.getElementById('adminModal');
    document.getElementById('adminError').textContent = '';
    modal.style.display = 'flex';
    document.getElementById('adminPass').focus();
  }
}

function aplicarBloqueo() {
  var ok = desbloqueado();
  document.body.classList.toggle('locked', !ok);
  document.body.classList.toggle('admin', Boolean(me.isAdminGlobal));
  var filaAdmin = document.getElementById('adminRow');
  if (filaAdmin && me.isAdminGlobal) filaAdmin.classList.remove('hidden');
  var banner = document.getElementById('lockBanner');
  if (banner) banner.classList.toggle('hidden', ok);
  var cmdLock = document.getElementById('cmdLock');
  if (cmdLock) cmdLock.classList.toggle('hidden', ok);
  var grpLock = document.getElementById('grpLock');
  if (grpLock) grpLock.classList.toggle('hidden', ok);
  var cmdCard = document.getElementById('cmdCard');
  if (cmdCard) cmdCard.classList.toggle('hidden', !ok);
  var grpCard = document.getElementById('grpCard');
  if (grpCard) grpCard.classList.toggle('hidden', !ok);
  // La tarjeta "Mi Sub-Bot" se muestra al dueño aunque esté pausado o
  // desconectado: desde ahí mismo lo vuelve a encender.
  var mi = document.getElementById('miSubbotCard');
  if (mi) mi.classList.toggle('hidden', !(me.autenticado || me.isAdminGlobal));
  var lockText = document.getElementById('lockText');
  if (lockText) {
    lockText.textContent = avisoSesion || (me.pausado
      ? 'Tu sub-bot está pausado: dale a Encender para que vuelva a responder. La sesión está intacta.'
      : (!me.conectado && !me.sesionGuardada && me.autenticado
        ? 'Tu sesión se cerró desde tu WhatsApp: vinculá tu sub-bot de nuevo para desbloquear el panel.'
        : 'Vinculá y conectá tu Sub-Bot para desbloquear el control de tus comandos, grupos y sesión.'));
  }
  pintarMiBotones();
  var miNum = document.getElementById('miNumero');
  if (miNum) miNum.textContent = me.numeroCensurado || '--';
  var mostrarScope = Boolean(me.isAdminGlobal || me.autenticado);
  var scopeWrap = document.getElementById('cmdScopeWrap');
  if (scopeWrap) scopeWrap.classList.toggle('hidden', !mostrarScope);
  var scopeWrap2 = document.getElementById('grpScopeWrap');
  if (scopeWrap2) scopeWrap2.classList.toggle('hidden', !mostrarScope);
  var note = document.getElementById('cmdScopeNote');
  if (note && !me.isAdminGlobal) {
    note.textContent = me.conectado
      ? 'Estás administrando los comandos de TU sub-bot (' + me.numeroCensurado + '). Lo que apagues acá no afecta al bot principal ni a otros sub-bots.'
      : 'Vinculá y conectá tu Sub-Bot para desbloquear el control de tus comandos.';
  }
  var noteG = document.getElementById('grpScopeNote');
  if (noteG && !me.isAdminGlobal) {
    noteG.textContent = me.conectado
      ? 'Se muestran solo los grupos de TU sub-bot (' + me.numeroCensurado + ').'
      : 'Vinculá y conectá tu Sub-Bot para desbloquear el control de tus grupos.';
  }
}

function rutaActual() {
  var p = location.pathname || '/';
  return ['/', '/comandos', '/grupos', '/soporte'].indexOf(p) >= 0 ? p : '/';
}
function route() {
  var p = rutaActual();
  document.querySelectorAll('.nav a').forEach(function (a) { a.classList.toggle('active', a.dataset.route === p); });
  document.querySelectorAll('.view').forEach(function (v) { v.classList.add('hidden'); });
  var mapa = { '/': 'view-home', '/comandos': 'view-comandos', '/grupos': 'view-grupos', '/soporte': 'view-soporte' };
  var id = mapa[p] || 'view-home';
  var vista = document.getElementById(id);
  if (vista) vista.classList.remove('hidden');
  if (p === '/comandos') cargarComandos();
  if (p === '/grupos') cargarGrupos();
}
document.addEventListener('click', function (e) {
  var a = e.target.closest('a[data-route]');
  if (a) {
    e.preventDefault();
    history.pushState({}, '', a.getAttribute('href'));
    route();
  }
});
window.addEventListener('popstate', route);

async function refreshMe() {
  try {
    var d = await apiGet('/api/me');
    var antesConectado = me.conectado;
    me = {
      autenticado: Boolean(d && d.autenticado),
      conectado: Boolean(d && d.conectado),
      numeroCensurado: (d && d.numeroCensurado) || '',
      isAdminGlobal: Boolean(d && d.isAdminGlobal),
      pausado: Boolean(d && d.pausado),
      sesionGuardada: Boolean(d && d.sesionGuardada),
      principalPausado: Boolean(d && d.principalPausado)
    };
    listaAdmin = d && Array.isArray(d.subbots) ? d.subbots : [];
    pintarScopeSelect();
    pintarMaster();
    pintarAdminSubs();
    if (TOKEN && !me.autenticado && !me.isAdminGlobal) {
      TOKEN = '';
      localStorage.removeItem('subbotToken');
      setRecoverState('Tu sesión ya no está disponible. Vinculá tu sub-bot de nuevo para desbloquear el panel.');
    }
    aplicarBloqueo();
    actualizarMiSubbot(antesConectado);
    if (me.conectado) {
      avisoSesion = '';
      if (esperaTimer) { clearInterval(esperaTimer); esperaTimer = null; }
      var st = document.getElementById('pairState');
      if (st && st.dataset.esperando === '1') {
        st.textContent = '✅ Sub-bot conectado. Panel desbloqueado.';
        st.dataset.esperando = '0';
        toast('✅ Panel desbloqueado');
      }
    }
    return me;
  } catch (e) {
    return me;
  }
}
function actualizarMiSubbot(antes) {
  var badge = document.getElementById('miEstado');
  // Sesión cerrada = no está conectado, no está pausado y ya no hay sesión
  // guardada (WhatsApp la cerró desde el teléfono o venció el código).
  var cerrada = !me.conectado && !me.pausado && !me.sesionGuardada;
  if (badge) {
    badge.className = 'badge ' + (me.pausado ? 'yellow' : (me.conectado ? 'green' : (cerrada ? 'red' : 'yellow')));
    badge.textContent = me.pausado
      ? '⏸️ Pausado'
      : (me.conectado ? '● Conectado' : (cerrada ? '🔴 Sesión cerrada' : '◌ Reconectando'));
  }
  var ayuda = document.getElementById('miAyuda');
  if (ayuda) {
    ayuda.textContent = cerrada
      ? 'Tu sesión se cerró desde tu WhatsApp (o venció el código). No se reconecta sola: vinculá tu sub-bot de nuevo con un código nuevo desde «Generador de Código de Vinculación».'
      : 'Pausar NO borra tu sesión: al darle Encender vuelve a responder sin vincular de nuevo. Estas acciones afectan SOLO a tu sub-bot.';
  }
  pintarMiBotones();
  if (antes && !me.conectado) {
    limpiarVinculacion();
    var stP = document.getElementById('pairState');
    if (stP) stP.textContent = cerrada
      ? 'Tu sub-bot cerró la sesión. Vinculalo de nuevo con un código nuevo.'
      : 'Tu sub-bot se desconectó. El panel quedó bloqueado.';
  }
  if (antes && !me.conectado && !me.pausado && TOKEN) {
    toast(cerrada ? '🔴 Tu sub-bot cerró la sesión: vinculá de nuevo' : '🔒 Tu sub-bot se desconectó: panel bloqueado');
  }
  if (antes !== me.conectado) {
    if (rutaActual() === '/comandos') cargarComandos();
    if (rutaActual() === '/grupos') cargarGrupos();
  }
}

function limpiarVinculacion() {
  if (esperaTimer) { clearInterval(esperaTimer); esperaTimer = null; }
  var st = document.getElementById('pairState');
  if (st) {
    st.dataset.esperando = '0';
    st.textContent = 'Guía rápida: 1) Ingresá el número con código de país. 2) Tocá Generar Código. 3) En WhatsApp: Dispositivos vinculados → Vincular con número de teléfono → pegá el código de 8 dígitos.';
  }
  var box = document.getElementById('codeBox');
  if (box) { box.textContent = '--------'; box.classList.add('hidden'); }
  var copySt = document.getElementById('copyStatus');
  if (copySt) copySt.textContent = '';
}

// Interruptor maestro del Bot Principal (solo admin global).
function pintarMaster() {
  var badge = document.getElementById('masterEstado');
  var btn = document.getElementById('masterBtn');
  if (!badge || !btn) return;
  badge.className = 'badge ' + (me.principalPausado ? 'yellow' : 'green');
  badge.textContent = me.principalPausado ? '⏸️ Pausado' : '● Encendido';
  btn.className = 'btn' + (me.principalPausado ? ' primary' : '');
  btn.textContent = me.principalPausado ? 'Encender ▶️' : 'Pausar ⏸️';
}

// Encender / Pausar de "Mi Sub-Bot" según la pausa real.
function pintarMiBotones() {
  var encender = document.getElementById('miEncender');
  var pausar = document.getElementById('miPausar');
  var sinSesion = !me.conectado && !me.pausado && !me.sesionGuardada;
  if (encender) encender.classList.toggle('hidden', !me.pausado);
  if (pausar) pausar.classList.toggle('hidden', Boolean(me.pausado) || sinSesion);
}

// Lista de TODOS los sub-bots (conectados y pausados) para el admin.
function pintarAdminSubs() {
  var tbody = document.getElementById('adminSubsBody');
  if (!tbody) return;
  if (!me.isAdminGlobal) {
    tbody.innerHTML = '';
    return;
  }
  if (!listaAdmin.length) {
    tbody.innerHTML = '<tr><td colspan="3" style="color:var(--muted)">Sin sub-bots registrados</td></tr>';
    return;
  }
  tbody.innerHTML = listaAdmin.map(function (s) {
    var estado = s.pausado
      ? '<span class="badge yellow">⏸️ Pausado</span>'
      : (s.conectado ? '<span class="badge green">● Conectado</span>' : '<span class="badge yellow">◌ Reconectando</span>');
    var numero = esc(s.numero);
    var acciones = s.pausado
      ? '<button class="btn primary" data-ctl-action="resume" data-numero="' + numero + '">Encender ▶️</button> <button class="btn danger" data-ctl-action="delete" data-numero="' + numero + '">Eliminar</button>'
      : '<button class="btn" data-ctl-action="pause" data-numero="' + numero + '">Pausar ⏸️</button> <button class="btn" data-ctl-action="restart" data-numero="' + numero + '">Reconectar</button> <button class="btn danger" data-ctl-action="delete" data-numero="' + numero + '">Eliminar</button>';
    return '<tr><td class="mono">+' + numero + '</td><td>' + estado + '</td><td><div class="row">' + acciones + '</div></td></tr>';
  }).join('');
}

function formatearUptimeSeg(s) {
  if (s < 60) return s + 's';
  var d = Math.floor(s / 86400);
  var h = Math.floor((s % 86400) / 3600);
  var m = Math.floor((s % 3600) / 60);
  if (d > 0) return d + 'd:' + String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
  if (h > 0) return h + 'h ' + m + 'm';
  return m + 'm';
}

async function cargarStatus() {
  try {
    var d = await fetch('/api/status', { credentials: 'include' }).then(function (r) { return r.json(); });
    document.getElementById('mBot').textContent = (d.botPrincipal === 'Online' ? 'Online 🟢' : 'Offline 🔴');
    document.getElementById('mSubs').textContent = d.totalSubbots + ' / ' + d.maxSubbots;
    document.getElementById('mUp').textContent = formatearUptimeSeg(d.uptimeSeg);
    document.getElementById('mRam').textContent = d.ramMB + ' MB';
    document.getElementById('subsCount').textContent = d.totalSubbots;
    listaSubbots = Array.isArray(d.subbots) ? d.subbots : [];
    var tbody = document.getElementById('subsBody');
    if (!listaSubbots.length) {
      tbody.innerHTML = '<tr><td colspan="5" style="color:var(--muted)">Sin sub-bots conectados</td></tr>';
      return;
    }
    tbody.innerHTML = listaSubbots.map(function (s) {
      var badge = s.pausado
        ? '<span class="badge yellow">⏸️ Pausado</span>'
        : (s.conectado ? '<span class="badge green">● Conectado</span>' : '<span class="badge yellow">◌ Reconectando</span>');
      var connTime = s.pausado ? '—' : new Date(s.conectadoDesde).toLocaleTimeString('es-AR');
      var acciones = me.isAdminGlobal
        ? (s.pausado
          ? '<button class="btn primary" data-action="resume" data-idx="' + s.index + '">Encender ▶️</button> <button class="btn danger" data-action="delete" data-idx="' + s.index + '">Eliminar</button>'
          : '<button class="btn" data-action="restart" data-idx="' + s.index + '">Reconectar</button> <button class="btn" data-action="pause" data-idx="' + s.index + '">Pausar ⏸️</button> <button class="btn danger" data-action="delete" data-idx="' + s.index + '">Eliminar</button>')
        : '';
      var uptime = s.pausado ? 'pausado' : formatearUptimeSeg(s.uptimeSeg);
      return '<tr><td class="mono">' + esc(s.numero) + '</td><td>' + badge + '</td><td>' + connTime + '</td><td class="mono" data-since="' + (s.pausado ? 0 : s.conectadoDesde) + '">' + uptime + '</td><td class="admin-only">' + acciones + '</td></tr>';
    }).join('');
    tbody.querySelectorAll('button[data-action]').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        var action = btn.dataset.action;
        var idx = btn.dataset.idx;
        if (action === 'delete' && !confirm('¿Eliminar esa sesión de sub-bot?')) return;
        btn.disabled = true;
        var ruta = (action === 'pause' || action === 'resume') ? '/api/control' : '/api/session/action';
        var r = await apiPost(ruta, { action: action, index: idx });
        btn.disabled = false;
        if (r && r.ok) toast('Acción aplicada');
        else toast((r && r.error) || 'No se pudo ejecutar');
        await refreshMe();
        await cargarStatus();
      });
    });
    pintarAdminSubs();
  } catch (e) { console.error(e); }
}

function pintarScopeSelect() {
  var selects = [document.getElementById('cmdScope'), document.getElementById('grpScope')];
  // Dueño de un sub-bot: el selector muestra SOLO su propio sub-bot.
  if (!me.isAdminGlobal) {
    var etiqueta = 'Mi Sub-Bot ' + (me.numeroCensurado || '(sin vincular)');
    selects.forEach(function (sel) {
      if (!sel) return;
      sel.innerHTML = '<option value="">' + esc(etiqueta) + '</option>';
      sel.value = '';
      sel.disabled = true;
    });
    scopeAdmin = '';
    return;
  }
  // Admin global: Bot Principal + todos los sub-bots (conectados y registrados).
  if (!listaAdmin.length) {
    selects.forEach(function (sel) {
      if (!sel) return;
      sel.disabled = false;
      sel.innerHTML = '<option value="">Bot Principal</option>';
    });
    return;
  }
  selects.forEach(function (sel) {
    if (!sel) return;
    sel.disabled = false;
    var valor = sel.value || scopeAdmin;
    var opciones = ['<option value="">Bot Principal</option>'];
    listaAdmin.forEach(function (s) {
      if (!s.numero) return;
      opciones.push('<option value="' + esc(s.numero) + '">Sub-Bot +' + esc(s.numero) + (s.conectado ? ' (conectado)' : ' (off)') + '</option>');
    });
    sel.innerHTML = opciones.join('');
    var existe = listaAdmin.some(function (s) { return s.numero === valor; });
    sel.value = existe ? valor : '';
    if (!existe) scopeAdmin = '';
  });
}

async function copiarCodigo() {
  var box = document.getElementById('codeBox');
  var code = (box.textContent || '').trim();
  if (!code || code === '--------' || code === 'YA VINCULADO') return;
  try {
    await navigator.clipboard.writeText(code);
  } catch (e) {
    try {
      var r = document.createRange();
      r.selectNode(box);
      window.getSelection().removeAllRanges();
      window.getSelection().addRange(r);
      document.execCommand('copy');
      window.getSelection().removeAllRanges();
    } catch (err) {}
  }
  var st = document.getElementById('copyStatus');
  if (st) {
    st.textContent = '✓ Código copiado';
    setTimeout(function () { if (st.textContent === '✓ Código copiado') st.textContent = ''; }, 2000);
  }
}
function setPairState(texto) {
  var st = document.getElementById('pairState');
  if (st) st.textContent = texto;
}
function setRecoverState(texto) {
  var st = document.getElementById('recoverState');
  if (st) st.textContent = texto;
}

function iniciarEspera() {
  if (esperaTimer) clearInterval(esperaTimer);
  var limite = Date.now() + 3 * 60 * 1000;
  var st = document.getElementById('pairState');
  if (st) st.dataset.esperando = '1';
  esperaTimer = setInterval(async function () {
    if (Date.now() > limite) {
      clearInterval(esperaTimer);
      esperaTimer = null;
      if (st) st.dataset.esperando = '0';
      setPairState('El código venció sin vincular. Generá uno nuevo.');
      return;
    }
    await refreshMe();
    if (me.conectado) {
      clearInterval(esperaTimer);
      esperaTimer = null;
      if (st) st.dataset.esperando = '0';
      setPairState('✅ Sub-bot conectado. Panel desbloqueado.');
      cargarStatus();
    }
  }, 3000);
}

document.getElementById('codeBox').addEventListener('click', copiarCodigo);
document.getElementById('copyCodeBtn').addEventListener('click', copiarCodigo);

document.getElementById('pairBtn').addEventListener('click', async function () {
  var btn = document.getElementById('pairBtn');
  var number = (document.getElementById('pairNumber').value || '').replace(/[^0-9]/g, '');
  if (!/^[0-9]{10,15}$/.test(number)) { toast('Número inválido (usá código de país, sin +)'); return; }
  btn.disabled = true;
  setPairState('Generando código...');
  var d = await apiPost('/api/pair', { number: number });
  btn.disabled = false;
  var box = document.getElementById('codeBox');
  if (d && d.webToken) {
    TOKEN = d.webToken;
    localStorage.setItem('subbotToken', TOKEN);
  }
  if (d && d.code) {
    box.textContent = d.code;
    box.classList.remove('hidden');
    setPairState('Código generado. En WhatsApp: Dispositivos vinculados → Vincular con número de teléfono.');
    iniciarEspera();
  } else if (d && d.yaVinculado) {
    box.textContent = 'YA VINCULADO';
    box.classList.remove('hidden');
    setPairState('El sub-bot ya estaba vinculado: esperando que se conecte...');
    iniciarEspera();
  } else {
    box.textContent = (d && d.error) || 'Sin código';
    box.classList.remove('hidden');
    setPairState((d && d.error) || 'No se pudo generar el código');
  }
  await refreshMe();
  await cargarStatus();
});

document.getElementById('recoverBtn').addEventListener('click', async function () {
  var number = (document.getElementById('recoverNumber').value || '').replace(/[^0-9]/g, '');
  if (!/^[0-9]{10,15}$/.test(number)) { toast('Número inválido'); return; }
  var btn = document.getElementById('recoverBtn');
  btn.disabled = true;
  setRecoverState('Pidiendo el código a tu sub-bot...');
  var d = await apiPost('/api/recover/request', { number: number });
  btn.disabled = false;
  if (d && d.ok) {
    document.getElementById('recoverNumberSave').value = number;
    document.getElementById('recoverStep2').classList.remove('hidden');
    document.getElementById('recoverCode').focus();
    setRecoverState('Te mandamos un código de 6 dígitos por WhatsApp. Vence en 5 minutos.');
  } else {
    setRecoverState((d && d.error) || 'No se pudo enviar el código');
  }
});

document.getElementById('recoverVerifyBtn').addEventListener('click', async function () {
  var number = document.getElementById('recoverNumberSave').value;
  var code = (document.getElementById('recoverCode').value || '').replace(/[^0-9]/g, '');
  if (code.length !== 6) { toast('El código tiene 6 dígitos'); return; }
  var d = await apiPost('/api/recover/verify', { number: number, code: code });
  if (d && d.ok && d.webToken) {
    TOKEN = d.webToken;
    localStorage.setItem('subbotToken', TOKEN);
    setRecoverState('✅ Acceso recuperado.');
    document.getElementById('recoverStep2').classList.add('hidden');
    document.getElementById('recoverCode').value = '';
    await refreshMe();
    await cargarStatus();
    toast('✅ Acceso recuperado');
  } else {
    setRecoverState((d && d.error) || 'Código incorrecto');
  }
});

document.addEventListener('click', async function (e) {
  var btn = e.target.closest('button[data-mi-action]');
  if (!btn) return;
  var action = btn.dataset.miAction;
  if (action === 'delete' && !confirm('¿Eliminar la sesión de tu sub-bot? Después vas a tener que vincularlo de nuevo.')) return;
  btn.disabled = true;
  // Pausar/Encender pasa por /api/control: NO borra la sesión.
  var ruta = (action === 'pause' || action === 'resume') ? '/api/control' : '/api/session/action';
  var r = await apiPost(ruta, { action: action });
  btn.disabled = false;
  if (r && r.ok) {
    var aviso = action === 'delete'
      ? 'Sesión eliminada'
      : (action === 'pause' ? 'Sub-bot pausado (sesión guardada)' : (action === 'resume' ? 'Sub-bot encendido' : 'Listo'));
    toast(aviso);
    if (action === 'delete') {
      TOKEN = '';
      localStorage.removeItem('subbotToken');
      avisoSesion = 'Tu sesión fue eliminada. Vinculá tu sub-bot de nuevo con un código nuevo para desbloquear el panel.';
      limpiarVinculacion();
      me = { autenticado: false, conectado: false, numeroCensurado: '', isAdminGlobal: false, pausado: false, sesionGuardada: false, principalPausado: false };
      listaAdmin = [];
      pintarScopeSelect();
      aplicarBloqueo();
      pintarAdminSubs();
    }
  } else {
    toast((r && r.error) || 'No se pudo ejecutar');
  }
  await refreshMe();
  await cargarStatus();
  await cargarFeed();
  if (rutaActual() === '/comandos') cargarComandos();
  if (rutaActual() === '/grupos') cargarGrupos();
});

// Interruptor maestro del Bot Principal (solo se ve con la clave admin).
document.getElementById('masterBtn').addEventListener('click', async function () {
  var btn = this;
  var pausar = !me.principalPausado;
  btn.disabled = true;
  var r = await apiPost('/api/control', { action: pausar ? 'pause' : 'resume', scope: 'principal' });
  btn.disabled = false;
  if (r && r.ok) toast(pausar ? 'Bot Principal pausado (sesión intacta)' : 'Bot Principal encendido');
  else toast((r && r.error) || 'No se pudo cambiar el estado');
  await refreshMe();
  await cargarStatus();
});

// Acciones por sub-bot de la tabla de administrador.
document.addEventListener('click', async function (e) {
  var btn = e.target.closest('button[data-ctl-action]');
  if (!btn) return;
  var action = btn.dataset.ctlAction;
  var numero = btn.dataset.numero || '';
  if (action === 'delete' && !confirm('¿Eliminar la sesión de +' + numero + '? Se borra la carpeta y hay que vincular de nuevo.')) return;
  btn.disabled = true;
  var r;
  if (action === 'pause' || action === 'resume') {
    r = await apiPost('/api/control', { action: action, numero: numero });
  } else {
    r = await apiPost('/api/session/action', { action: action, numero: numero });
  }
  btn.disabled = false;
  if (r && r.ok) {
    toast(action === 'delete' ? 'Sesión eliminada' : (action === 'pause' ? 'Sub-bot pausado (sesión guardada)' : 'Listo'));
  } else {
    toast((r && r.error) || 'No se pudo ejecutar');
  }
  await refreshMe();
  await cargarStatus();
});

async function cargarComandos() {
  try {
    var ruta = '/api/commands';
    if (me.isAdminGlobal && scopeAdmin) ruta += '?scope=' + encodeURIComponent(scopeAdmin);
    var d = await apiGet(ruta);
    var disabled = {};
    (d && d.disabled ? d.disabled : []).forEach(function (c) { disabled[String(c).toLowerCase()] = true; });
    var cmds = d && Array.isArray(d.commands) ? d.commands.map(String) : [];
    var ok = desbloqueado();
    var busq = (document.getElementById('cmdSearch').value || '').toLowerCase();
    var filtrados = cmds.filter(function (c) { return c.toLowerCase().indexOf(busq) >= 0; }).sort();
    var cont = document.getElementById('cmdList');
    if (!filtrados.length) {
      cont.innerHTML = '<div class="footer-note">Sin comandos para mostrar</div>';
      return;
    }
    cont.innerHTML = filtrados.map(function (c) {
      var name = c.replace(/^#/, '');
      var prendido = !disabled[name.toLowerCase()];
      return '<div class="card"><div class="row" style="justify-content:space-between"><div><strong class="mono">#' + esc(name) + '</strong></div>' +
        '<label class="switch"><input type="checkbox" ' + (prendido ? 'checked' : '') + (ok ? '' : ' disabled') + ' data-cmd="' + esc(name) + '" /><span class="slider"></span></label></div></div>';
    }).join('');
    cont.querySelectorAll('input[data-cmd]').forEach(function (inp) {
      inp.addEventListener('change', async function () {
        inp.disabled = true;
        var cuerpo = { command: inp.dataset.cmd, enabled: inp.checked };
        if (me.isAdminGlobal && scopeAdmin) cuerpo.numero = scopeAdmin;
        var r = await apiPost('/api/commands/toggle', cuerpo);
        inp.disabled = false;
        if (!r || !r.ok) {
          inp.checked = !inp.checked;
          toast((r && r.error) || 'No se pudo guardar');
        }
      });
    });
  } catch (e) { console.error(e); }
}

async function cargarGrupos() {
  try {
    var ruta = '/api/groups';
    if (me.isAdminGlobal && scopeAdmin) ruta += '?scope=' + encodeURIComponent(scopeAdmin);
    var d = await apiGet(ruta);
    var tbody = document.getElementById('groupsBody');
    if (d && d.locked) {
      tbody.innerHTML = '<tr><td colspan="5" style="color:var(--muted)">🔒 Panel bloqueado</td></tr>';
      return;
    }
    if (!d || !d.grupos || !d.grupos.length) {
      tbody.innerHTML = '<tr><td colspan="5" style="color:var(--muted)">Sin grupos o sub-bot no conectado</td></tr>';
      return;
    }
    var q = (document.getElementById('groupSearch').value || '').toLowerCase();
    var ok = desbloqueado();
    var filtrados = d.grupos.filter(function (g) {
      return (g.subject || '').toLowerCase().indexOf(q) >= 0 || (g.id || '').toLowerCase().indexOf(q) >= 0;
    });
    tbody.innerHTML = filtrados.map(function (g) {
      var checked = g.botOff ? '' : 'checked';
      var toggle = '<label class="switch"><input type="checkbox" ' + checked + (ok ? '' : ' disabled') + ' data-gid="' + esc(g.id) + '" /><span class="slider"></span></label>';
      return '<tr><td>' + esc(g.subject) + '</td><td class="mono" style="font-size:11px">' + esc(g.id) + '</td><td>' + g.size + '</td><td>' +
        (g.botOff ? '<span class="badge red">Pausado</span>' : '<span class="badge green">Activo</span>') + '</td><td>' + toggle + '</td></tr>';
    }).join('');
    tbody.querySelectorAll('input[data-gid]').forEach(function (inp) {
      inp.addEventListener('change', async function () {
        inp.disabled = true;
        var cuerpo = { groupId: inp.dataset.gid, enabled: inp.checked };
        if (me.isAdminGlobal && scopeAdmin) cuerpo.numero = scopeAdmin;
        var r = await apiPost('/api/groups/toggle', cuerpo);
        inp.disabled = false;
        if (!r || !r.ok) {
          inp.checked = !inp.checked;
          toast((r && r.error) || 'No se pudo guardar');
        } else {
          cargarGrupos();
        }
      });
    });
  } catch (e) { console.error(e); }
}

document.getElementById('groupSearch').addEventListener('input', cargarGrupos);
document.getElementById('cmdSearch').addEventListener('input', cargarComandos);
['cmdScope', 'grpScope'].forEach(function (id) {
  var el = document.getElementById(id);
  if (!el) return;
  el.addEventListener('change', function () {
    scopeAdmin = el.value || '';
    var otro = document.getElementById(id === 'cmdScope' ? 'grpScope' : 'cmdScope');
    if (otro) otro.value = scopeAdmin;
    if (rutaActual() === '/comandos') cargarComandos();
    if (rutaActual() === '/grupos') cargarGrupos();
  });
});

document.getElementById('adminBtn').addEventListener('click', function () {
  if (me.isAdminGlobal) {
    if (confirm('¿Cerrar sesión admin?')) {
      localStorage.removeItem('panelAdmin');
      localStorage.removeItem('panelPass');
      var fila = document.getElementById('adminRow');
      if (fila) fila.classList.add('hidden');
      refreshMe();
      toast('Sesión admin cerrada');
    }
    return;
  }
  var modal = document.getElementById('adminModal');
  document.getElementById('adminError').textContent = '';
  modal.style.display = 'flex';
  document.getElementById('adminPass').focus();
});
document.getElementById('adminCancel').addEventListener('click', function () {
  document.getElementById('adminModal').style.display = 'none';
});
document.getElementById('adminOk').addEventListener('click', async function () {
  var pass = document.getElementById('adminPass').value;
  var h = { 'x-panel-pass': pass };
  if (TOKEN) h['x-subbot-token'] = TOKEN;
  try {
    var d = await fetch('/api/me', { headers: h, credentials: 'include' }).then(function (r) { return r.json(); });
    if (d && d.isAdminGlobal) {
      localStorage.setItem('panelPass', pass);
      localStorage.setItem('panelAdmin', '1');
      document.getElementById('adminModal').style.display = 'none';
      document.getElementById('adminPass').value = '';
      await refreshMe();
      await cargarStatus();
      toast('Sesión admin iniciada');
    } else {
      document.getElementById('adminError').textContent = 'Clave incorrecta';
    }
  } catch (e) {
    document.getElementById('adminError').textContent = 'No se pudo validar la clave';
  }
});

function pintarFeed(d) {
  var body = document.getElementById('feedBody');
  if (!body) return;
  var total = document.getElementById('feedTotal');
  if (total) total.textContent = (d && d.executed) ? d.executed : 0;
  var nota = document.getElementById('feedTop');
  if (nota) {
    var top = (d && Array.isArray(d.top)) ? d.top : [];
    nota.textContent = top.length
      ? 'Más usados: ' + top.map(function (x) { return '.' + x.cmd + ' (' + x.veces + ')'; }).join(' · ')
      : 'Todavía no hay comandos contados.';
  }
  if (!d || d.ok === false) {
    body.innerHTML = '<tr><td colspan="4" style="color:var(--muted)">Vinculá y conectá tu Sub-Bot para ver tu actividad.</td></tr>';
    return;
  }
  var lista = Array.isArray(d.feed) ? d.feed : [];
  if (!lista.length) {
    body.innerHTML = '<tr><td colspan="4" style="color:var(--muted)">Sin actividad todavía.</td></tr>';
    return;
  }
  body.innerHTML = lista.map(function (e) {
    var hora = new Date(e.t).toLocaleTimeString('es-AR');
    var quien = (me.isAdminGlobal && e.numero) ? '+' + e.numero : (e.de || 'Principal');
    return '<tr><td class="mono">' + esc(hora) + '</td><td class="mono">.' + esc(e.cmd) + '</td>' +
      '<td class="mono">' + esc(quien) + '</td><td>' + esc(e.grupo || '—') + '</td></tr>';
  }).join('');
}

async function cargarFeed() {
  try {
    var d = await apiGet('/api/feed');
    pintarFeed(d);
  } catch (e) { console.error(e); }
}

setInterval(function () {
  document.querySelectorAll('td[data-since]').forEach(function (td) {
    var since = parseInt(td.dataset.since, 10);
    if (!since) return;
    td.textContent = formatearUptimeSeg(Math.floor((Date.now() - since) / 1000));
  });
}, 1000);

(async function iniciar() {
  await refreshMe();
  entradaAdmin();
  route();
  await cargarStatus();
  await cargarFeed();
  setInterval(refreshMe, 2000);
  setInterval(async function () {
    await cargarStatus();
    await cargarFeed();
  }, 5000);
})();
</script>
</body>
</html>`

export function iniciarPanelWeb(sockProvider, comandosProvider) {
  getSockFn = sockProvider
  if (typeof comandosProvider === "function") getComandosFn = comandosProvider
  migrarEstadoPanel()
  if (servidor) return servidor
  const port = Number(process.env.SERVER_PORT || 3019)
  servidor = http.createServer((req, res) => {
    blindar(res)
    // Ninguna peticion puede colgar el servidor: si pasa del tope se corta.
    const tope = setTimeout(() => {
      if (res.writableEnded || res.headersSent) return
      try {
        responder(res, 503, { ok: false, error: "El panel esta lento. Intenta otra vez." })
      } catch {
        try { res.destroy() } catch {}
      }
    }, 25000)
    if (typeof tope.unref === "function") tope.unref()
    res.on("close", () => clearTimeout(tope))
    manejarRequest(req, res).catch((error) => {
      try { console.error("[PANEL WEB] error no capturado en", req.method, req.url, ":", error && (error.stack || error.message || error)) } catch {}
      try {
        if (!res.headersSent) responder(res, 500, { ok: false, error: "Error interno." })
        else res.end()
      } catch {}
    })
  })
  servidor.headersTimeout = 15000
  servidor.requestTimeout = 25000
  servidor.keepAliveTimeout = 5000
  servidor.maxHeadersCount = 60
  servidor.on("clientError", (err, socket) => {
    try { socket.destroy() } catch {}
  })
  servidor.listen(port, "0.0.0.0", () => {
    console.log("[PANEL WEB] escuchando en http://0.0.0.0:" + port)
    console.log("[PANEL WEB] ORIGIN_SECRET:", process.env.ORIGIN_SECRET ? "definido" : "VACIO (no se verifica origen)")
    console.log("[PANEL WEB] PANEL_PASS:", process.env.PANEL_PASS ? "definido" : "VACIO (admin deshabilitado)")
    publicarAlArrancar()
    // Abre un tunel publico https y publica ese enlace en el gist.
    startTunnel({ port, onUrl: (url) => publicarEnlace(url) })
  })
  return servidor
}

export default { iniciarPanelWeb }
