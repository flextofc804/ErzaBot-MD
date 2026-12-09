import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"

// ---------- ESCUDO DEL PANEL WEB ----------
// Se ejecuta antes de cada ruta: rate limit por IP y por ruta, limite por
// segundo, bloqueo temporal de IPs abusivas, deteccion de picos (modo bajo
// ataque), cache corto para no tocar la base y cabeceras de seguridad.
const RAIZ = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const ARCHIVO_LOG = path.join(RAIZ, "sessions", "seguridad-web.log")
const MAX_LOG = 256 * 1024

const REGLAS = [
  { tipo: "publico", prueba: (p) => p === "/api/public", max: 180, ventanaMs: 60000, porSegundo: 10 },
  { tipo: "estado", prueba: (p) => p === "/api/status", max: 120, ventanaMs: 60000, porSegundo: 8 },
  { tipo: "sensible", prueba: (p) => p === "/api/pair" || p.startsWith("/api/recover"), max: 10, ventanaMs: 60000, porSegundo: 3 },
  { tipo: "api", prueba: (p) => p.startsWith("/api/"), max: 60, ventanaMs: 60000, porSegundo: 12 },
  { tipo: "pagina", prueba: () => true, max: 240, ventanaMs: 60000, porSegundo: 20 }
]

const ventanas = new Map() // ip -> Map(tipo -> [marcas])
const segundos = new Map() // ip -> { segundo, cuenta }
const fallas = new Map() // ip -> [marcas]
const bloqueados = new Map() // ip -> hasta
const picos = [] // marcas globales de los ultimos segundos
const memorias = new Map() // cache corto

const CONFIG = {
  fallasMax: 6,
  fallasVentanaMs: 10 * 60 * 1000,
  bloqueoMs: 15 * 60 * 1000,
  picoUmbral: 120, // peticiones globales en 10s -> modo bajo ataque
  picoDuracionMs: 60000
}

let ataqueHasta = 0

function ahora() {
  return Date.now()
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

function ipDe(req) {
  const crudo = String(req.headers["cf-connecting-ip"] || "")
    || String(req.headers["x-forwarded-for"] || "").split(",")[0]
    || String(req.headers["x-real-ip"] || "")
    || String(req.socket?.remoteAddress || "")
  return crudo.trim().replace(/^::ffff:/, "") || "desconocida"
}

function marcarPico() {
  const t = ahora()
  picos.push(t)
  while (picos.length && t - picos[0] > 10000) picos.shift()
  if (picos.length >= CONFIG.picoUmbral && t > ataqueHasta) {
    ataqueHasta = t + CONFIG.picoDuracionMs
    anotarLog(`MODO ATAQUE activado: ${picos.length} peticiones en 10s`)
  }
}

export function modoAtaque() {
  return ahora() < ataqueHasta
}

function fallar(ip, motivo, ruta) {
  const t = ahora()
  const lista = (fallas.get(ip) || []).filter((marca) => t - marca < CONFIG.fallasVentanaMs)
  lista.push(t)
  fallas.set(ip, lista)
  if (fallas.size > 5000) fallas.clear()
  if (lista.length >= CONFIG.fallasMax) {
    bloqueados.set(ip, t + CONFIG.bloqueoMs)
    fallas.delete(ip)
    anotarLog(`BLOQUEO ${ip} motivo=${motivo} ruta=${ruta} minutos=${Math.round(CONFIG.bloqueoMs / 60000)}`)
    return true
  }
  anotarLog(`SOSPECHOSO ${ip} motivo=${motivo} ruta=${ruta} fallas=${lista.length}`)
  return false
}

function reglaPara(pathname) {
  for (const regla of REGLAS) {
    if (regla.prueba(pathname)) return regla
  }
  return REGLAS[REGLAS.length - 1]
}

// { ok, estado, retry, motivo, ip, tipo }
export function revisar(req, pathname) {
  const ip = ipDe(req)
  const t = ahora()
  marcarPico()

  const hasta = bloqueados.get(ip)
  if (hasta) {
    if (hasta > t) {
      return {
        ok: false,
        estado: 429,
        retry: Math.ceil((hasta - t) / 1000),
        motivo: "ip-bloqueada",
        ip,
        tipo: "bloqueo"
      }
    }
    bloqueados.delete(ip)
  }

  const ataque = modoAtaque()
  const regla = reglaPara(pathname)
  const factor = ataque ? 3 : 1
  const maximo = Math.max(3, Math.floor(regla.max / factor))
  const porSegundo = Math.max(1, Math.floor((regla.porSegundo || 20) / factor))

  // Limite por segundo.
  const marcaSegundo = segundos.get(ip)
  const segundoActual = Math.floor(t / 1000)
  if (!marcaSegundo || marcaSegundo.segundo !== segundoActual) {
    segundos.set(ip, { segundo: segundoActual, cuenta: 1 })
  } else {
    marcaSegundo.cuenta += 1
    if (marcaSegundo.cuenta > porSegundo) {
      const bloqueo = fallar(ip, "demasiadas peticiones por segundo", pathname)
      if (segundos.size > 8000) segundos.clear()
      return {
        ok: false,
        estado: bloqueo ? 403 : 429,
        retry: bloqueo ? Math.round(CONFIG.bloqueoMs / 1000) : 1,
        motivo: "por-segundo",
        ip,
        tipo: regla.tipo
      }
    }
  }
  if (segundos.size > 8000) segundos.clear()

  let porTipo = ventanas.get(ip)
  if (!porTipo) {
    porTipo = new Map()
    ventanas.set(ip, porTipo)
  }
  const lista = (porTipo.get(regla.tipo) || []).filter((marca) => t - marca < regla.ventanaMs)
  if (lista.length >= maximo) {
    porTipo.set(regla.tipo, lista)
    fallar(ip, `limite ${regla.tipo}`, pathname)
    return {
      ok: false,
      estado: 429,
      retry: Math.ceil(regla.ventanaMs / 1000),
      motivo: `limite-${regla.tipo}`,
      ip,
      tipo: regla.tipo
    }
  }
  lista.push(t)
  porTipo.set(regla.tipo, lista)
  if (ventanas.size > 5000) ventanas.clear()

  return { ok: true, ip, tipo: regla.tipo, ataque }
}

// Cache corto en memoria para responder igual si la base esta lenta.
export async function recordar(clave, ttlMs, generar) {
  const t = ahora()
  const guardado = memorias.get(clave)
  const vida = modoAtaque() ? ttlMs * 3 : ttlMs
  if (guardado && t - guardado.at < vida) return guardado.valor
  const valor = await generar()
  memorias.set(clave, { at: t, valor })
  if (memorias.size > 300) {
    const sobrantes = memorias.size - 300
    let borrados = 0
    for (const k of memorias.keys()) {
      memorias.delete(k)
      borrados += 1
      if (borrados >= sobrantes) break
    }
  }
  return valor
}

export const CABECERAS_SEGURIDAD = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "DENY",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-site",
  "Permissions-Policy": "geolocation=(), microphone=(), camera=(), payment=()",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains"
}

const CSP_HTML = [
  "default-src 'self'",
  "img-src 'self' data: https:",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "script-src 'self' 'unsafe-inline'",
  "connect-src 'self'",
  "form-action 'self'",
  "base-uri 'none'",
  "frame-ancestors 'none'"
].join("; ")

// Agrega las cabeceras a TODA respuesta del panel.
export function blindar(res) {
  const original = res.writeHead.bind(res)
  res.writeHead = (estado, cabeceras) => {
    const base = { ...CABECERAS_SEGURIDAD }
    const tipo = String((cabeceras && cabeceras["Content-Type"]) || "").toLowerCase()
    if (tipo.includes("text/html")) base["Content-Security-Policy"] = CSP_HTML
    return original(estado, { ...base, ...(cabeceras || {}) })
  }
  return res
}

export function estadoEscudo() {
  const t = ahora()
  let bloqueadas = 0
  for (const hasta of bloqueados.values()) if (hasta > t) bloqueadas += 1
  return {
    modoAtaque: modoAtaque(),
    ipsBloqueadas: bloqueadas,
    ipsVigiladas: ventanas.size,
    peticiones10s: picos.length
  }
}

export function registrarSospechoso(linea) {
  anotarLog(linea)
}

export default {
  revisar,
  recordar,
  blindar,
  modoAtaque,
  estadoEscudo,
  registrarSospechoso,
  CABECERAS_SEGURIDAD
}
