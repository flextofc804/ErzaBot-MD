import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"
import makeWASocket, {
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  DisconnectReason,
  Browsers,
  makeCacheableSignalKeyStore,
  proto
} from "@whiskeysockets/baileys"
import pino from "pino"
import { obtenerDB, guardarDB } from "./db.js"
import { envolverEnvioCanal } from "./canal.js"
import { procesarMensaje } from "./handler.js"
import { logSubbot, logEvento, logError, logCodigo, horaActual } from "./logger.js"
import { registrarEventosGrupo } from "./eventos-grupo.js"

const RAIZ = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const CARPETA_SESIONES = path.join(RAIZ, "sessions", "subbots")
const MAX_SUBBOTS = 100
const ESPERA_ESTABILIZACION_MS = 1800
const STAGGER_ARRANQUE_MS = 1000
const VENTANA_CODIGO_MS = 600000
const MAX_INTENTOS = 12
const REINTENTO_LARGO_MS = 5 * 60 * 1000
const VIGILANCIA_MS = 3 * 60 * 1000

const SUBBOTS = new Map()
const DETENIDOS_MANUALMENTE = new Set()
let versionBaileysCache = null
let sockAvisos = null
let apagando = false
let vigilanciaTimer = null

function esperar(ms) {
  return new Promise((resolver) => setTimeout(resolver, ms))
}

async function obtenerVersionBaileys() {
  if (versionBaileysCache) return versionBaileysCache
  try {
    const resultado = await Promise.race([
      fetchLatestBaileysVersion(),
      new Promise((_, rechazar) => setTimeout(() => rechazar(new Error("timeout version")), 8000))
    ])
    versionBaileysCache = resultado?.version
    return versionBaileysCache
  } catch {
    return undefined
  }
}

export function soloDigitos(valor) {
  return String(valor ?? "").replace(/[^0-9]/g, "")
}

export function numeroParaPairing(valor) {
  let numero = soloDigitos(valor).replace(/^0+/, "")
  if (/^549\d+$/.test(numero)) numero = "54" + numero.slice(3)
  else if (/^540\d+$/.test(numero)) numero = "54" + numero.slice(3)
  return numero
}

export function formatearCodigo(codigo) {
  const limpio = String(codigo || "").replace(/[^0-9A-Za-z]/g, "")
  const partes = limpio.match(/.{1,4}/g)
  return partes ? partes.join("-") : limpio
}

export function registrarSockAvisos(sock) {
  if (sock) sockAvisos = sock
}

export function existeSesion(numero) {
  try {
    const credenciales = path.join(CARPETA_SESIONES, soloDigitos(numero), "creds.json")
    const datos = JSON.parse(fs.readFileSync(credenciales, "utf8"))
    return Boolean(datos?.registered || datos?.me?.id || datos?.me?.lid)
  } catch {
    return false
  }
}

function borrarSesion(numero) {
  try {
    fs.rmSync(path.join(CARPETA_SESIONES, soloDigitos(numero)), { recursive: true, force: true })
    return true
  } catch {
    return false
  }
}

function avisado(numero) {
  const actual = obtenerDB()
  return (actual.settings.subbotsAvisados || []).map(String).includes(String(numero))
}

function marcarAvisado(numero) {
  const actual = obtenerDB()
  const conjunto = new Set((actual.settings.subbotsAvisados || []).map(String))
  if (conjunto.has(String(numero))) return
  conjunto.add(String(numero))
  actual.settings.subbotsAvisados = [...conjunto]
  guardarDB()
}

function desmarcarAvisado(numero) {
  const actual = obtenerDB()
  const lista = (actual.settings.subbotsAvisados || []).map(String).filter((n) => n !== String(numero))
  actual.settings.subbotsAvisados = lista
  guardarDB()
}

async function avisar(numero, texto, jidDestino) {
  const candidatos = []
  if (jidDestino) candidatos.push(jidDestino)
  const entrada = SUBBOTS.get(soloDigitos(numero))
  if (entrada?.silencioso) return false
  if (entrada?.avisoJid) candidatos.push(entrada.avisoJid)
  candidatos.push(`${soloDigitos(numero)}@s.whatsapp.net`)
  const sock = entrada?.avisoSock || sockAvisos
  if (!sock?.sendMessage) return
  for (const jid of [...new Set(candidatos.filter(Boolean))]) {
    try {
      await sock.sendMessage(jid, { text: texto })
      return true
    } catch {}
  }
  return false
}

function nuevoEstado(numero, extra = {}) {
  return {
    numero: soloDigitos(numero),
    sock: null,
    conectado: false,
    desde: Date.now(),
    intentos: 0,
    conectando: false,
    token: `t${Date.now()}${Math.random().toString(36).slice(2, 8)}`,
    codigo: null,
    venceCodigo: 0,
    timer: null,
    avisoSock: extra.avisoSock || null,
    avisoJid: extra.avisoJid || `${soloDigitos(numero)}@s.whatsapp.net`,
    silencioso: Boolean(extra?.silencioso),
    mensajes: new Map(),
    metaGrupos: new Map()
  }
}

function esMortal(codigo) {
  return (
    codigo === DisconnectReason.loggedOut ||
    codigo === 401 ||
    codigo === DisconnectReason.badSession
  )
}

function esTransitorio(codigo) {
  return (
    codigo === DisconnectReason.restartRequired ||
    codigo === 515 ||
    codigo === DisconnectReason.connectionClosed ||
    codigo === 428 ||
    codigo === DisconnectReason.timedOut ||
    codigo === 408 ||
    codigo === DisconnectReason.connectionLost ||
    codigo === 503 ||
    codigo === 403 ||
    codigo === DisconnectReason.forbidden ||
    codigo === 429
  )
}

// WhatsApp no entrega mensajes de grupos a un dispositivo vinculado que todavía
// no conoce esos grupos. Al abrir la conexión se piden todos los grupos del
// sub-bot para que quede habilitado a recibirlos (y para responder con metadata).
async function sincronizarGrupos(numero, entrada) {
  const sock = entrada.sock
  if (!sock?.groupFetchAllParticipating) return
  try {
    const grupos = await sock.groupFetchAllParticipating()
    const lista = Object.values(grupos || {}).filter((meta) => meta?.id)
    entrada.metaGrupos.clear()
    for (const meta of lista) entrada.metaGrupos.set(meta.id, meta)
    if (lista.length) logSubbot(`+${numero}`, `grupos sincronizados: ${lista.length}`)
  } catch (error) {
    logError(`SUB-BOT +${numero}`, error, "sincronizando grupos")
  }
}

async function manejarConexion(numero, entrada, token, actualizacion, yaRegistrada) {
  const { connection, lastDisconnect } = actualizacion || {}
  if (entrada.token !== token) return
  if (actualizacion?.qr) {
    entrada.qr = actualizacion.qr
    return
  }
  if (connection === "open") {
    entrada.conectado = true
    entrada.intentos = 0
    entrada.desde = Date.now()
    logSubbot(`+${numero}`, "conectado correctamente ✅")
    // Sin esto el sub-bot queda sin grupos y WhatsApp no le manda sus mensajes.
    sincronizarGrupos(numero, entrada)
    if (!entrada.silencioso && !yaRegistrada && !avisado(numero)) {
      marcarAvisado(numero)
      await avisar(
        numero,
        [
          "╭" + "─".repeat(26) + "╮",
          "  ⋆ ୲୳ ⋆ SUB-BOT CONECTADO ⋆ ୲୳ ⋆",
          "╰" + "─".repeat(26) + "╯",
          "",
          `✅ +${numero} ya está en línea`,
          `🕐 Hora: ${horaActual()}`,
          "⚡ Usa los mismos comandos que el bot principal"
        ].join("\n")
      )
    }
    return
  }
  if (connection !== "close") return
  entrada.conectado = false
  const codigo = lastDisconnect?.error?.output?.statusCode
  const motivo = lastDisconnect?.error?.message || "sin detalle"
  logSubbot(`+${numero}`, `desconectado (${codigo ?? "sin código"}) ${motivo}`)

  if (esMortal(codigo)) {
    clearTimeout(entrada.timer)
    try {
      entrada.sock?.end(undefined)
    } catch {}
    entrada.sock = null
    SUBBOTS.delete(numero)
    borrarSesion(numero)
    desmarcarAvisado(numero)
    logSubbot(`+${numero}`, "sesión desvinculada: carpeta eliminada, sin reconexión")
    await avisar(numero, [
      "╭" + "─".repeat(26) + "╮",
      "  ⋆ ୲୳ ⋆ SUB-BOT DESVINCULADO ⋆ ୲୳ ⋆",
      "╰" + "─".repeat(26) + "╯",
      "",
      `🚪 +${numero} cerró sesión desde el celular`,
      "🧹 Su sesión fue eliminada del servidor",
      `🔗 Para volver a vincularlo: .code ${numero}`
    ].join("\n"))
    return
  }

  if (apagando) return

  // Libera el socket cerrado antes de reintentar (evita sockets colgados).
  try {
    entrada.sock?.end(undefined)
  } catch {}
  entrada.sock = null

  entrada.intentos = (entrada.intentos || 0) + 1
  let espera = esTransitorio(codigo) ? Math.min(3000 + entrada.intentos * 1000, 8000) : Math.min(5000 * entrada.intentos, 60000)
  if (entrada.intentos > MAX_INTENTOS) {
    logSubbot(`+${numero}`, `se agotaron los ${MAX_INTENTOS} intentos rápidos; reintento largo en ${Math.round(REINTENTO_LARGO_MS / 60000)} min`)
    await avisar(numero, `⚠️ +${numero} no pudo reconectarse tras ${MAX_INTENTOS} intentos. Reintento automático en ${Math.round(REINTENTO_LARGO_MS / 60000)} minutos.`)
    entrada.intentos = 0
    espera = REINTENTO_LARGO_MS
  }
  logSubbot(`+${numero}`, `reconectando en ${Math.round(espera / 1000)}s (intento ${entrada.intentos}/${MAX_INTENTOS})`)
  clearTimeout(entrada.timer)
  entrada.timer = setTimeout(() => {
    if (entrada.token !== token) return
    conectar(numero, entrada, { reconexion: true }).catch((error) => logError(`SUB-BOT +${numero}`, error, "reconexión"))
  }, espera)
}

async function conectar(numero, entrada, opciones = {}) {
  if (entrada.conectando) {
    logSubbot(`+${numero}`, "ya está conectando; se omite conexión duplicada")
    return entrada
  }
  // Cierra cualquier socket anterior antes de abrir uno nuevo para evitar
  // conexiones duplicadas/conflictos (440) que desconectan el sub-bot.
  if (entrada.sock) {
    try {
      entrada.sock.end(undefined)
    } catch {}
    entrada.sock = null
  }
  entrada.conectado = false
  const token = entrada.token
  entrada.conectando = true
  try {
  const carpeta = path.join(CARPETA_SESIONES, numero)
  fs.mkdirSync(carpeta, { recursive: true })
  const { state, saveCreds } = await useMultiFileAuthState(carpeta)
  const yaRegistrada = Boolean(state.creds?.registered)
  const version = await obtenerVersionBaileys()

  const sock = makeWASocket({
    ...(version ? { version } : {}),
    auth: {
      creds: state.creds,
      keys: makeCacheableSignalKeyStore(state.keys, pino({ level: "silent" }))
    },
    logger: pino({ level: "silent" }),
    browser: Browsers.ubuntu("Chrome"),
    markOnlineOnConnect: false,
    // syncFullHistory: false evita bajar todo el archivo de chats, pero también
    // apaga el sync inicial (LID y participación en grupos) salvo que se pase
    // shouldSyncHistoryMessage: sin ese sync WhatsApp NO manda mensajes de grupos.
    syncFullHistory: false,
    shouldSyncHistoryMessage: (notificacion) =>
      Boolean(notificacion) && notificacion.syncType !== proto.HistorySync.HistorySyncType.FULL,
    cachedGroupMetadata: async (jid) => entrada.metaGrupos.get(jid),
    keepAliveIntervalMs: 30000,
    connectTimeoutMs: 90000,
    defaultQueryTimeoutMs: 60000,
    retryRequestDelayMs: 2000,
    maxMsgRetryCount: 5,
    getMessage: async (key) => {
      const id = key?.id
      if (!id) return undefined
      return entrada.mensajes.get(id)
    }
  })

  entrada.sock = sock
  // Cache de mensajes para que Baileys pueda reenviar mensajes faltantes
  // (evita el "esperando mensaje" en los chats del sub-bot).
  const envioBase = sock.sendMessage.bind(sock)
  sock.sendMessage = async (...args) => {
    const resultado = await envioBase(...args)
    if (resultado?.key?.id) {
      entrada.mensajes.set(resultado.key.id, args[1] || {})
      if (entrada.mensajes.size > 500) {
        const primero = entrada.mensajes.keys().next().value
        entrada.mensajes.delete(primero)
      }
    }
    return resultado
  }
  registrarEventosGrupo(sock, `SUB-BOT +${numero}`)
  // Igual que el bot principal: cada sub-bot muestra el canal en sus envíos.
  envolverEnvioCanal(sock)
  sock.ev.on("creds.update", saveCreds)

  sock.ev.on("messages.upsert", async (evento) => {
    if (evento?.type !== "notify") return
    for (const mensaje of evento.messages || []) {
      if (mensaje?.key?.id && mensaje?.message) {
        entrada.mensajes.set(mensaje.key.id, mensaje.message)
        if (entrada.mensajes.size > 500) {
          const primero = entrada.mensajes.keys().next().value
          entrada.mensajes.delete(primero)
        }
      }
      procesarMensaje(sock, mensaje, { instancia: `SUB-BOT +${numero}`, subbotManager: modulo }).catch((error) =>
        logError(`SUB-BOT +${numero}`, error, "mensajes.upsert")
      )
    }
  })

  sock.ev.on("connection.update", (actualizacion) => {
    manejarConexion(numero, entrada, token, actualizacion, yaRegistrada).catch((error) =>
      logError(`SUB-BOT +${numero}`, error, "connection.update")
    )
  })

  if (yaRegistrada) {
    logSubbot(`+${numero}`, "sesión existente: reconectando sin pedir código")
    return entrada
  }

  if (entrada.modoQr) {
    const limite = Date.now() + 30000
    while (!entrada.qr && Date.now() < limite && entrada.token === token) await esperar(300)
    return entrada
  }

  await esperar(ESPERA_ESTABILIZACION_MS)
  if (entrada.token !== token) return entrada
  if (sock.authState?.creds?.registered) return entrada
  if (!sock.user?.id && entrada.codigo) return entrada

  let ultimoError = null
  for (let intento = 1; intento <= 3; intento += 1) {
    try {
      const codigo = await sock.requestPairingCode(numeroParaPairing(numero))
      const formateado = formatearCodigo(codigo)
      entrada.codigo = formateado
      entrada.venceCodigo = Date.now() + VENTANA_CODIGO_MS
      logCodigo(numero, formateado)
      if (opciones.reconexion) {
        await avisar(
          numero,
          [
            `🔁 +${numero} se desconectó antes de vincularse`,
            `📋 Nuevo código: *${formateado}*`,
            "⏳ Vence en 10 minutos",
            "📲 WhatsApp > Dispositivos vinculados > Vincular con el número de teléfono"
          ].join("\n")
        )
      }
      return entrada
    } catch (error) {
      ultimoError = error
      logSubbot(`+${numero}`, `intento ${intento}/3 de pairing falló: ${error?.message || error}`)
      if (intento < 3) await esperar(2000)
    }
  }
  throw new Error(`No se pudo generar el código de vinculación: ${ultimoError?.message || "conexión cerrada"}`)
  } finally {
    entrada.conectando = false
  }
}

export async function crear(numero, opciones = {}) {
  const num = soloDigitos(numero)
  DETENIDOS_MANUALMENTE.delete(num)
  if (!/^\d{8,13}$/.test(num)) {
    throw new Error("Número inválido: usalo con código de país y sin + (ejemplo 5491127289595)")
  }
  if (SUBBOTS.get(num)?.conectado) {
    throw new Error("Ese número ya está conectado como sub-bot. Mirá la lista con .listbots")
  }
  if (SUBBOTS.size >= MAX_SUBBOTS && !SUBBOTS.has(num)) {
    throw new Error(`Límite alcanzado: este servidor soporta ${MAX_SUBBOTS} sub-bots`)
  }
  if (opciones.sock) sockAvisos = opciones.sock
  const previo = SUBBOTS.get(num)
  if (previo) {
    previo.token = `cancelado${Date.now()}`
    clearTimeout(previo.timer)
    try {
      previo.sock?.end(undefined)
    } catch {}
    SUBBOTS.delete(num)
  }
  const entrada = nuevoEstado(num, { avisoSock: opciones.sock || sockAvisos, avisoJid: opciones.jid || `${num}@s.whatsapp.net` })
  entrada.modoQr = Boolean(opciones.modoQr)
  SUBBOTS.set(num, entrada)
  logSubbot(`+${num}`, `creando sesión nueva en sessions/subbots/${num}`)
  try {
    await conectar(num, entrada)
  } catch (error) {
    SUBBOTS.delete(num)
    logError(`SUB-BOT +${num}`, error, "creando sub-bot")
    throw error
  }
  if (entrada.modoQr) {
    if (!entrada.qr) throw new Error("WhatsApp no devolvió el QR, intentá de nuevo en unos segundos")
    return { numero: num, qr: entrada.qr, codigo: null, vence: 0 }
  }

  if (!entrada.codigo) {
    if (existeSesion(num)) return { numero: num, codigo: null, vence: 0, yaVinculado: true }
    throw new Error("WhatsApp no devolvió el código, intentá de nuevo en unos segundos")
  }
  return { numero: num, codigo: entrada.codigo, vence: entrada.venceCodigo }
}

export async function eliminar(numero) {
  const num = soloDigitos(numero)
  const entrada = SUBBOTS.get(num)
  if (!entrada) {
    borrarSesion(num)
    desmarcarAvisado(num)
    return { numero: num, borrado: true, estabaActivo: false }
  }
  entrada.token = `eliminado${Date.now()}`
  clearTimeout(entrada.timer)
  try {
    await entrada.sock?.logout()
  } catch {}
  try {
    entrada.sock?.end(undefined)
  } catch {}
  SUBBOTS.delete(num)
  const borrado = borrarSesion(num)
  desmarcarAvisado(num)
  logSubbot(`+${num}`, "sesión eliminada por pedido del usuario")
  return { numero: num, borrado, estabaActivo: true }
}

export async function detener(numero) {
  const num = soloDigitos(numero)
  const entrada = SUBBOTS.get(num)
  if (!entrada) throw new Error("Ese número no tiene un sub-bot activo")
  entrada.token = `detenido${Date.now()}`
  DETENIDOS_MANUALMENTE.add(num)
  clearTimeout(entrada.timer)
  try {
    entrada.sock?.end(undefined)
  } catch {}
  SUBBOTS.delete(num)
  logSubbot(`+${num}`, "detenido sin borrar la sesión")
  return num
}

export function listar() {
  return [...SUBBOTS.values()]
    .map((entrada) => ({
      numero: entrada.numero,
      conectado: Boolean(entrada.conectado),
      desde: entrada.desde,
      segundos: Math.floor((Date.now() - entrada.desde) / 1000),
      codigo: entrada.codigo,
      intentos: entrada.intentos || 0
    }))
    .sort((a, b) => a.numero.localeCompare(b.numero))
}

export function obtener(numero) {
  return SUBBOTS.get(soloDigitos(numero)) || null
}

export function total() {
  return SUBBOTS.size
}

export function conectados() {
  return [...SUBBOTS.values()].filter((entrada) => entrada.conectado).length
}

async function vigilarSubbots() {
  if (apagando) return
  if (!fs.existsSync(CARPETA_SESIONES)) return
  const items = fs.readdirSync(CARPETA_SESIONES, { withFileTypes: true })
  let indiceVigilancia = 0
  for (const item of items) {
    if (!item.isDirectory()) continue
    const numero = soloDigitos(item.name)
    if (!/^\d{8,13}$/.test(numero)) continue
    if (!existeSesion(numero)) continue
    if (DETENIDOS_MANUALMENTE.has(numero)) continue
    let entrada = SUBBOTS.get(numero)
    if (!entrada) {
      entrada = nuevoEstado(numero)
      SUBBOTS.set(numero, entrada)
      logSubbot(`+${numero}`, "vigilancia: sesión encontrada, reconectando")
      const demora = indiceVigilancia * 500
      indiceVigilancia += 1
      setTimeout(() => {
        conectar(numero, entrada, { reconexion: true }).catch((error) => {
          logError(`SUB-BOT +${numero}`, error, "vigilancia")
          SUBBOTS.delete(numero)
        })
      }, demora)
      continue
    }
    if (entrada.conectado || entrada.conectando) continue
    if (entrada.timer) continue
    entrada.intentos = Math.min(entrada.intentos || 0, MAX_INTENTOS - 1)
    const demora = 5000 + indiceVigilancia * 500
    indiceVigilancia += 1
    entrada.timer = setTimeout(() => {
      entrada.timer = null
      conectar(numero, entrada, { reconexion: true }).catch((error) => {
        logError(`SUB-BOT +${numero}`, error, "vigilancia")
      })
    }, demora)
    logSubbot(`+${numero}`, "vigilancia: reconectando en 5s")
  }
}

function iniciarVigilancia() {
  if (vigilanciaTimer) return
  vigilanciaTimer = setInterval(() => {
    vigilarSubbots().catch((error) => logError("SUB-BOTS", error, "vigilancia"))
  }, VIGILANCIA_MS)
}

export async function autoarrancar() {
  try {
    if (!fs.existsSync(CARPETA_SESIONES)) {
      fs.mkdirSync(CARPETA_SESIONES, { recursive: true })
      iniciarVigilancia()
      return 0
    }
    let iniciados = 0
    const carpetas = fs.readdirSync(CARPETA_SESIONES, { withFileTypes: true })
    let indiceArranque = 0
    for (const entrada of carpetas) {
      if (!entrada.isDirectory()) continue
      const numero = soloDigitos(entrada.name)
      if (!/^\d{8,13}$/.test(numero)) continue
      if (!existeSesion(numero)) continue
      if (SUBBOTS.has(numero)) continue
      if (DETENIDOS_MANUALMENTE.has(numero)) continue
      const estado = nuevoEstado(numero, { silencioso: true })
      SUBBOTS.set(numero, estado)
      iniciados += 1
      const demora = indiceArranque * STAGGER_ARRANQUE_MS
      indiceArranque += 1
      setTimeout(() => {
        conectar(numero, estado, { reconexion: true }).catch((error) => {
          logError(`SUB-BOT +${numero}`, error, "autoarranque")
          SUBBOTS.delete(numero)
        })
      }, demora)
    }
    if (iniciados) logEvento("SUB-BOTS", `autoarranque: ${iniciados} sesión(es) reconectando`, "ok")
    iniciarVigilancia()
    return iniciados
  } catch (error) {
    logError("SUB-BOTS", error, "autoarranque")
    return 0
  }
}

export function prepararApagado() {
  apagando = true
  if (vigilanciaTimer) {
    clearInterval(vigilanciaTimer)
    vigilanciaTimer = null
  }
  for (const entrada of SUBBOTS.values()) {
    entrada.token = `apagado${Date.now()}`
    clearTimeout(entrada.timer)
    try {
      entrada.sock?.end(undefined)
    } catch {}
  }
  SUBBOTS.clear()
}

const modulo = {
  crear,
  eliminar,
  detener,
  listar,
  obtener,
  total,
  conectados,
  autoarrancar,
  registrarSockAvisos,
  existeSesion,
  prepararApagado
}

export default modulo
