import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"
import { fork } from "child_process"
import { obtenerDB, guardarDB, guardarGruposCacheSubbot, olvidarAccesoWeb, gruposCacheSubbot, estadoInstancia } from "./db.js"
import { instanciaPausada, pausarInstancia } from "./panelState.js"
import { logSubbot, logEvento, logError, horaActual } from "./logger.js"
import { registrarLocal as registrarActividadLocal } from "./actividad.js"
import { leerCredsEnDisco } from "./auth-state-cifrado.js"
import { leerActividad } from "./actividadInstancia.js"

const RAIZ = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const CARPETA_SESIONES = path.join(RAIZ, "sessions", "subbots")
const WORKER_PATH = process.env.SUBBOT_WORKER || path.join(RAIZ, "subbot-worker.js")
const MAX_SUBBOTS = 30

const ZOMBIE_MS = 10 * 60 * 1000
const STAGGER_ARRANQUE_MS = 1500
const VIGILANCIA_MS = 60 * 1000
const ESPERA_RESPUESTA_MS = 45000

const RETARDO_REVIVIDA_BASE_MS = 3000
const RETARDO_REVIVIDA_MAX_MS = 60000

const SUBBOTS = new Map()
const DETENIDOS_MANUALMENTE = new Set()

// Estado del bot principal: se actualiza desde connection.update igual que los
// sub-bots. .bots NO mira el socket a mano: usa este registro.
const PRINCIPAL = {
  numero: "",
  conectado: false,
  estado: "conectando",
  codigoCierre: null,
  desde: Date.now(),
  reconexiones: 0,
  ultimoError: null,
  presenciaOk: false
}

export function estadoPrincipal() {
  return {
    ...PRINCIPAL,
    sesionGuardada: leerActividad("principal").sesionGuardada,
    segundos: Math.max(0, Math.floor((Date.now() - (PRINCIPAL.desde || Date.now())) / 1000))
  }
}

export function actualizarPrincipal(cambios = {}) {
  if (!cambios || typeof cambios !== "object") return estadoPrincipal()
  const antes = { ...PRINCIPAL }
  if (cambios.numero) PRINCIPAL.numero = soloDigitos(cambios.numero)
  const conecta = cambios.conectado === true && (cambios.estado === undefined || cambios.estado === "abierto")
  if (cambios.estado !== undefined) PRINCIPAL.estado = String(cambios.estado)
  else if (cambios.conectado !== undefined) PRINCIPAL.estado = conecta ? "abierto" : PRINCIPAL.estado
  if (cambios.conectado !== undefined) PRINCIPAL.conectado = conecta
  if (cambios.codigoCierre !== undefined) PRINCIPAL.codigoCierre = cambios.codigoCierre
  if (cambios.presenciaOk !== undefined) PRINCIPAL.presenciaOk = Boolean(cambios.presenciaOk)
  if (cambios.ultimoError !== undefined) PRINCIPAL.ultimoError = cambios.ultimoError
  if (cambios.reconexiones !== undefined) PRINCIPAL.reconexiones = Number(cambios.reconexiones) || 0
  if (cambios.reiniciarDesde) PRINCIPAL.desde = Date.now()
  else if (conecta && (!antes.conectado || antes.estado !== "abierto")) PRINCIPAL.desde = Date.now()
  return estadoPrincipal()
}

const peticionesPendientes = new Map()
let peticionSeq = 0
let sockAvisos = null
let apagando = false
let vigilanciaTimer = null

function esperar(ms) {
  return new Promise((resolver) => setTimeout(resolver, ms))
}
function enmascararNumero(valor) {
  const d = String(valor ?? "").replace(/[^0-9]/g, "")
  if (d.length <= 4) return "****"
  return "***" + d.slice(-4)
}

export function soloDigitos(valor) {
  return String(valor ?? "").replace(/[^0-9]/g, "")
}

export function registrarSockAvisos(sock) {
  if (sock) sockAvisos = sock
}

export function existeSesion(numero) {
  return leerCredsEnDisco(path.join(CARPETA_SESIONES, soloDigitos(numero))).vinculada
}

// Marca de "sesión cerrada por WhatsApp" (401/403/loggedOut). La carpeta de la
// sesión NO se borra: solo se anota para no reconectar en bucle y avisar que
// hay que volver a vincular con .code <número>.
function archivoCerrada(numero) {
  return path.join(CARPETA_SESIONES, `${soloDigitos(numero)}.cerrada.json`)
}

export function sesionCerrada(numero) {
  try {
    return fs.existsSync(archivoCerrada(numero))
  } catch {
    return false
  }
}

function marcarSesionCerrada(numero, codigo) {
  try {
    fs.mkdirSync(CARPETA_SESIONES, { recursive: true })
    fs.writeFileSync(archivoCerrada(numero), JSON.stringify({ codigo: codigo ?? null, t: Date.now() }), "utf8")
  } catch {}
}

function limpiarSesionCerrada(numero) {
  try {
    fs.rmSync(archivoCerrada(numero), { force: true })
  } catch {}
}

export function sesionRegistrada(numero) {
  return leerCredsEnDisco(path.join(CARPETA_SESIONES, soloDigitos(numero))).vinculada && !sesionCerrada(numero)
}

function leerSalida(numero) {
  try {
    const archivo = path.join(CARPETA_SESIONES, soloDigitos(numero), "salida.json")
    const datos = JSON.parse(fs.readFileSync(archivo, "utf8"))
    fs.rmSync(archivo, { force: true })
    return datos && typeof datos === "object" ? datos : null
  } catch {
    return null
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

const AVISO_TTL_MS = 10 * 60 * 1000
const avisosRecientes = new Map()

function guardarDuenoSubbot(numero, dueno) {
  try {
    const actual = obtenerDB()
    const clave = soloDigitos(numero)
    if (!actual.subbots || typeof actual.subbots !== "object") actual.subbots = {}
    if (!actual.subbots[clave] || typeof actual.subbots[clave] !== "object") actual.subbots[clave] = {}
    if (actual.subbots[clave].dueno) return
    actual.subbots[clave].dueno = soloDigitos(dueno)
    guardarDB()
  } catch (error) {
    logError(`SUB-BOT +${numero}`, error, "guardando dueño")
  }
}

function olvidarDuenoSubbot(numero) {
  try {
    const actual = obtenerDB()
    const clave = soloDigitos(numero)
    if (!actual.subbots?.[clave] || typeof actual.subbots[clave] !== "object") return
    if (!actual.subbots[clave].dueno) return
    delete actual.subbots[clave].dueno
    guardarDB()
  } catch {}
}

function avisado(numero) {
  const marca = avisosRecientes.get(String(numero)) || 0
  if (marca && Date.now() - marca < AVISO_TTL_MS) return true
  if (marca) avisosRecientes.delete(String(numero))
  return false
}

function marcarAvisado(numero) {
  if (avisosRecientes.size > 500) avisosRecientes.clear()
  avisosRecientes.set(String(numero), Date.now())
}

function desmarcarAvisado(numero) {
  avisosRecientes.delete(String(numero))
}

async function avisar(numero, texto, jidDestino, sockOverride) {
  const sock = sockOverride || sockAvisos
  if (!sock?.sendMessage) return false
  const candidatos = []
  if (jidDestino) candidatos.push(jidDestino)
  candidatos.push(`${soloDigitos(numero)}@s.whatsapp.net`)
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
    pid: null,
    proceso: null,
    conectado: false,
    // Estado real del socket: "conectando" | "abierto" | "reconectando" | "cerrado" | "conflicto".
    estado: "conectando",
    codigoCierre: null,
    reconexiones: 0,
    ultimoError: null,
    presenciaOk: false,
    desde: Date.now(),
    desconectadoDesde: 0,
    intentos: 0,
    codigo: null,
    venceCodigo: 0,
    qr: null,
    ultimoIPC: Date.now(),
    silencioso: Boolean(extra?.silencioso),
    avisoSock: extra?.sock || sockAvisos || null,
    avisoJid: extra?.jid || `${soloDigitos(numero)}@s.whatsapp.net`,
    manual: false,
    revividas: 0,
    relanzando: false,
    relanzandoDesde: 0,
    _resolve: null,
    _early: null,
    _timer: null
  }
}

function enviarATodos(mensaje) {
  for (const entrada of SUBBOTS.values()) {
    try {
      if (entrada.proceso?.connected) entrada.proceso.send(mensaje)
    } catch {}
  }
}

function enviarSnapshot() {
  const lista = [...SUBBOTS.values()].map((entrada) => ({
    numero: entrada.numero,
    conectado: Boolean(entrada.conectado),
    estado: entrada.estado || (entrada.conectado ? "abierto" : "conectando"),
    desde: entrada.desde,
    intentos: entrada.intentos || 0,
    codigo: entrada.codigo || null,
    venceCodigo: entrada.venceCodigo || 0
  }))
  enviarATodos({ type: "snapshot", lista })
}

function peticionAWorker(numero, mensaje, timeoutMs = 20000) {
  const num = soloDigitos(numero)
  const entrada = SUBBOTS.get(num)
  if (!entrada?.proceso?.connected) return Promise.reject(new Error("Ese sub-bot no está conectado"))
  peticionSeq += 1
  const id = `peticion${peticionSeq}`
  return new Promise((resolver, rechazar) => {
    const timer = setTimeout(() => {
      peticionesPendientes.delete(id)
      rechazar(new Error("El sub-bot no respondió a tiempo"))
    }, timeoutMs)
    peticionesPendientes.set(id, { resolver, rechazar, timer })
    try {
      entrada.proceso.send({ ...mensaje, id })
    } catch (error) {
      clearTimeout(timer)
      peticionesPendientes.delete(id)
      rechazar(error)
    }
  })
}

function resolverPeticion(msg) {
  const pendiente = peticionesPendientes.get(msg.id)
  if (!pendiente) return
  peticionesPendientes.delete(msg.id)
  clearTimeout(pendiente.timer)
  pendiente.resolver(msg)
}

async function manejarRPC(num, msg, entrada) {
  const responder = (ok, data, error) => {
    try {
      if (entrada?.proceso?.connected) entrada.proceso.send({ type: "rpcResult", id: msg.id, ok, data, error })
    } catch {}
  }
  try {
    const args = Array.isArray(msg.args) ? msg.args : []
    switch (msg.method) {
      case "crear": {
        const numero = soloDigitos(args[0])
        const opciones = {
          jid: args[1]?.jid || entrada?.avisoJid,
          sock: sockAvisos,
          modoQr: Boolean(args[1]?.modoQr)
        }
        responder(true, await crear(numero, opciones))
        break
      }
      case "eliminar":
        responder(true, await eliminar(args[0]))
        break
      case "detener":
        responder(true, await detener(args[0]))
        break
      case "pausar":
        responder(true, await pausar(args[0]))
        break
      case "prender":
        responder(true, await prender(args[0]))
        break
      case "listar":
        responder(true, listar())
        break
      case "total":
        responder(true, total())
        break
      case "conectados":
        responder(true, conectados())
        break
      default:
        responder(false, null, "método desconocido")
    }
  } catch (error) {
    responder(false, null, String(error?.message || error))
  }
}

function resolverCreacion(num, entrada, data) {
  if (entrada._resolve) {
    const resolver = entrada._resolve
    entrada._resolve = null
    resolver(data)
    return
  }
  entrada._early = data
}

function handleIPC(num, entrada, msg) {
  if (!entrada) return
  if (!msg || typeof msg !== "object") return

  entrada.ultimoIPC = Date.now()
  if (msg.type === "rpc") {
    manejarRPC(num, msg, entrada)
    return
  }
  if (msg.type === "sendTextResult" || msg.type === "groupsResult") {
    resolverPeticion(msg)
    return
  }
  switch (msg.type) {
    case "actividad": {

      registrarActividadLocal(msg.evento)
      break
    }
    case "groups": {
      try {
        guardarGruposCacheSubbot(num, Array.isArray(msg.lista) ? msg.lista : [])
      } catch (error) {
        logError(`SUB-BOT +${num}`, error, "guardando grupos del sub-bot")
      }
      break
    }
    case "status": {
      const conectado = Boolean(msg.conectado)
      const estado = String(msg.estado || (conectado ? "abierto" : "reconectando"))
      if (!conectado) {
        if (!entrada.desconectadoDesde) entrada.desconectadoDesde = Date.now()
        entrada.codigoCierre = msg.codigo ?? entrada.codigoCierre ?? null
        entrada.presenciaOk = false
      }
      if (msg.reconexiones !== undefined) entrada.reconexiones = Number(msg.reconexiones) || 0
      if (msg.ultimoError !== undefined) entrada.ultimoError = msg.ultimoError || null
      entrada.estado = estado
      entrada.conectado = conectado && estado === "abierto"
      enviarSnapshot()
      if (entrada.conectado) {

        const ahora = Date.now()
        const corteMs = entrada.desconectadoDesde ? ahora - entrada.desconectadoDesde : 0
        if (!entrada.desde || corteMs > 60 * 1000) entrada.desde = ahora
        entrada.desconectadoDesde = 0
        entrada.intentos = 0
        entrada.algunaVezConectado = true

        try { entrada.proceso?.send?.({ type: "joinOfficialGroup" }) } catch {}
        if (!entrada.silencioso && !avisado(num)) {
          marcarAvisado(num)
          avisar(num, [
            "╭" + "─".repeat(26) + "╮",
            "  ⋆ ୲୳ ⋆ ᴇʀᴢᴀʙᴏᴛ-ᴍᴅ/OFC ⋆ ୲୳ ⋆",
            "╰" + "─".repeat(26) + "╯",
            "",
            "┌─ ◆ SUB-BOT CONECTADO ◆ ─┐",
            "",
            `> ✅ +${num} ya está en línea`,
            `> 🕐 Hora: ${horaActual()}`,
            "> ⚡ Usa los mismos comandos que el bot principal",
            "> └" + "─".repeat(15) + "┘"
          ].join("\n"), entrada.avisoJid, entrada.avisoSock).catch(() => {})
        }
      }
      break
    }
    case "pairing": {
      const codigoAnterior = entrada.codigo

      entrada.codigo = msg.code
      entrada.venceCodigo = msg.vence || Date.now() + 120000
      enviarSnapshot()
      if (codigoAnterior && codigoAnterior !== msg.code) {
        avisar(num, msg.code, entrada.avisoJid, entrada.avisoSock).catch(() => {})
      }
      resolverCreacion(num, entrada, { numero: num, codigo: msg.code, vence: entrada.venceCodigo })
      break
    }
    case "qr": {

      if (!entrada.modoQr) break
      entrada.qr = msg.qr
      resolverCreacion(num, entrada, { numero: num, qr: msg.qr, codigo: null, vence: 0 })
      break
    }
    case "ready": {
      if (msg.registered) resolverCreacion(num, entrada, { numero: num, codigo: null, vence: 0, yaVinculado: true })
      break
    }
    case "loggedOut": {
      entrada.cerrada = true
      SUBBOTS.delete(num)
      marcarSesionCerrada(num, msg.codigo)
      desmarcarAvisado(num)
      DETENIDOS_MANUALMENTE.add(num)
      resolverCreacion(num, entrada, { numero: num, codigo: null, vence: 0, yaVinculado: false, motivo: "whatsapp_rechazo_la_sesion" })
      logSubbot(
        `+${num}`,
        `SESIÓN CERRADA POR WHATSAPP${msg.codigo ? ` (código ${msg.codigo})` : ""}: no se reconecta más. La sesión queda guardada. Vinculalo de nuevo con .code ${num}`
      )
      enviarSnapshot()

      if (!Boolean(entrada.algunaVezConectado)) break
      avisar(num, [
        "╭" + "─".repeat(26) + "╮",
        "  ⋆ ୲୳ ⋆ SUB-BOT DESVINCULADO ⋆ ୲୳ ⋆",
        "╰" + "─".repeat(26) + "╯",
        "",
        `🚪 +${num} cerró sesión desde el celular`,
        "⛔ No se reconecta solo (evita bucles)",
        `🔗 Para volver a vincularlo: .code ${num}`
      ].join("\n"), entrada.avisoJid, entrada.avisoSock).catch(() => {})
      break
    }
    case "presencia": {
      entrada.presenciaOk = Boolean(msg.ok)
      if (msg.reconexiones !== undefined) entrada.reconexiones = Number(msg.reconexiones) || 0
      break
    }
    case "conflicto": {
      // Sesión abierta en otro lado (440): no se reconecta en bucle. Se queda
      // el registro visible en .bots con el motivo, sin borrar la sesión.
      entrada.manual = true
      entrada.conectado = false
      entrada.presenciaOk = false
      entrada.estado = "conflicto"
      entrada.codigoCierre = msg.codigo ?? 440
      entrada.ultimoError = msg.ultimoError || { codigo: 440, motivo: "sesión abierta en otro lado (conflicto)", hora: horaActual(), t: Date.now() }
      entrada.reconexiones = Number(msg.reconexiones) || entrada.reconexiones || 0
      logSubbot(`+${num}`, "conflicto (código 440): la sesión se abrió en otro lado; no reconecto para no pelear. Cerrá la otra sesión y usá .prenderbot " + num)
      enviarSnapshot()
      break
    }
    case "latido": {
      if (msg.ultimoMensaje) entrada.ultimoMensaje = msg.ultimoMensaje
      if (msg.ultimaRespuesta) entrada.ultimaRespuesta = msg.ultimaRespuesta
      if (msg.reconexiones !== undefined) entrada.reconexiones = Number(msg.reconexiones) || 0
      if (msg.ultimoError !== undefined) entrada.ultimoError = msg.ultimoError || null
      // El latido trae el estado real del socket del worker. Si dice que ya no
      // está abierto, .bots deja de mostrar ✅ aunque no haya llegado el status.
      if (msg.conectado === false && entrada.conectado) {
        entrada.conectado = false
        entrada.estado = "reconectando"
        if (!entrada.desconectadoDesde) entrada.desconectadoDesde = Date.now()
        enviarSnapshot()
      } else if (msg.conectado === true && !entrada.conectado) {
        entrada.conectado = true
        entrada.estado = "abierto"
        entrada.desconectadoDesde = 0
        enviarSnapshot()
      }
      break
    }
    case "expired": {
      entrada.cerrada = true
      SUBBOTS.delete(num)
      borrarSesion(num)
      desmarcarAvisado(num)
      DETENIDOS_MANUALMENTE.add(num)
      resolverCreacion(num, entrada, { numero: num, codigo: null, vence: 0, yaVinculado: false, expirado: true })
      avisar(num, [
        "╭" + "─".repeat(26) + "╮",
        "  ⋆ ୲୳ ⋆ SUB-BOT NO VINCULADO ⋆ ୲୳ ⋆",
        "╰" + "─".repeat(26) + "╯",
        "",
        `⏳ +${num} no completó la vinculación a tiempo`,
        "🧹 Su sesión temporal fue eliminada del servidor",
        `🔗 Pedí un código nuevo con: .code ${num}`
      ].join("\n"), entrada.avisoJid, entrada.avisoSock).catch(() => {})
      break
    }
    default:
      break
  }
}

function handleExit(num, worker = null, entradaRef = null) {
  const entrada = entradaRef || SUBBOTS.get(num)
  if (!entrada) return

  const salida = leerSalida(num)
  if (salida || entrada.cerrada) {
    const motivo = String(salida?.motivo || entrada.motivoCierre || "cerrada")
    SUBBOTS.delete(num)
    if (motivo === "cerrada") {
      marcarSesionCerrada(num, salida?.codigo)
      logSubbot(
        `+${num}`,
        `SESIÓN CERRADA POR WHATSAPP${salida?.codigo ? ` (código ${salida.codigo})` : ""}: no se reconecta más. La sesión queda guardada. Vinculalo de nuevo con .code ${num}`
      )
    } else {
      borrarSesion(num)
      logSubbot(`+${num}`, "sesión no vinculada: se cierra sin reconectar")
    }
    DETENIDOS_MANUALMENTE.add(num)
    try {
      desmarcarAvisado(num)
    } catch {}
    enviarSnapshot()
    return
  }

  if (instanciaPausada(num)) return

  if (worker && entrada.proceso !== worker) return
  if (entrada.manual || apagando) return
  entrada.proceso = null
  entrada.conectado = false
  entrada.estado = "detenido"
  enviarSnapshot()
  if (DETENIDOS_MANUALMENTE.has(num)) return

  const conectadoMs = Date.now() - (entrada.desde || 0)
  if (conectadoMs > 5 * 60 * 1000) entrada.revividas = 0

  const carpeta = path.join(CARPETA_SESIONES, num)
  if (!sesionRegistrada(num)) {

    setTimeout(() => {
      if (apagando || DETENIDOS_MANUALMENTE.has(num)) return
      if (SUBBOTS.get(num)?.proceso) return
      if (!sesionRegistrada(num)) {
        const disco = leerCredsEnDisco(carpeta)
        if (disco.existe && !disco.legible) {

          const relanzada = lanzarWorker(num, { silencioso: true, avisoSock: entrada.avisoSock, avisoJid: entrada.avisoJid })
          relanzada.revividas = entrada.revividas
          return
        }
        borrarSesion(num)
        SUBBOTS.delete(num)
        logSubbot(`+${enmascararNumero(num)}`, "sesión sin registrar tras la caída: se limpia para poder revincular")
        return
      }
      const relanzada = lanzarWorker(num, { silencioso: true, avisoSock: entrada.avisoSock, avisoJid: entrada.avisoJid })
      relanzada.revividas = entrada.revividas
    }, 1500)
    return
  }
  if (!fs.existsSync(carpeta)) {
    SUBBOTS.delete(num)
    return
  }
  entrada.revividas = (entrada.revividas || 0) + 1

  // Espera creciente entre relanzamientos (3s, 6s, 12s... hasta 60s) para no
  // entrar en un bucle apretado si el worker se cae una y otra vez.
  const retardo = Math.min(RETARDO_REVIVIDA_MAX_MS, RETARDO_REVIVIDA_BASE_MS * Math.pow(2, Math.min(entrada.revividas - 1, 5)))
  logSubbot(`+${num}`, `proceso caído: se relanza en ${Math.round(retardo / 1000)}s (intento ${entrada.revividas})`)

  entrada.relanzando = true
  entrada.relanzandoDesde = Date.now()
  setTimeout(() => {
    if (apagando) return
    if (DETENIDOS_MANUALMENTE.has(num)) return
    const actual = SUBBOTS.get(num)
    if (actual?.proceso) {
      actual.relanzando = false
      actual.relanzandoDesde = 0
      return
    }
    const nueva = lanzarWorker(num, { silencioso: true, avisoSock: entrada.avisoSock, avisoJid: entrada.avisoJid })
    nueva.revividas = entrada.revividas
    nueva.relanzando = false
    nueva.relanzandoDesde = 0
  }, retardo)
}

function lanzarWorker(num, opciones = {}) {
  const numero = soloDigitos(num)
  DETENIDOS_MANUALMENTE.delete(numero)
  const silencioso = Boolean(opciones.silencioso)
  const avisoSock = opciones.avisoSock || opciones.sock || sockAvisos
  const avisoJid = opciones.jid || opciones.avisoJid || `${numero}@s.whatsapp.net`
  const modoQr = Boolean(opciones.modoQr)

  const entradaExistente = SUBBOTS.get(numero)
  if (entradaExistente?.proceso) {

    entradaExistente.manual = true
    try {
      entradaExistente.proceso.kill("SIGTERM")
    } catch {}
  }

  const anterior = SUBBOTS.get(numero)
  const entrada = nuevoEstado(numero, { silencioso, sock: avisoSock, jid: avisoJid })

  if (anterior?.desde && anterior.algunaVezConectado) {
    entrada.desde = anterior.desde
    entrada.desconectadoDesde = anterior.desconectadoDesde || Date.now()
    entrada.algunaVezConectado = true
  }
  entrada.silencioso = silencioso
  entrada.avisoSock = avisoSock
  entrada.avisoJid = avisoJid
  entrada.modoQr = modoQr
  SUBBOTS.set(numero, entrada)

  let worker
  try {
    worker = fork(WORKER_PATH, [numero], {
      env: {
        ...process.env,
        SUBBOT_NUM: numero,
        MODO_QR: modoQr ? "1" : "0",
        SILENCIOSO: silencioso ? "1" : "0",
        RESPUESTA_JID: avisoJid
      },
      stdio: ["ignore", "inherit", "inherit", "ipc"]
    })
  } catch (error) {
    SUBBOTS.delete(numero)
    throw error
  }
  entrada.proceso = worker
  entrada.pid = worker.pid

  worker.on("message", (msg) => handleIPC(numero, entrada, msg))
  worker.on("exit", () => handleExit(numero, worker, entrada))
  worker.on("error", (err) => logError(`SUB-BOT +${numero}`, err, "worker"))
  worker.on("spawn", () => enviarSnapshot())

  return entrada
}

export async function crear(numero, opciones = {}) {
  const num = soloDigitos(numero)
  if (!/^\d{10,15}$/.test(num)) {
    throw new Error("Número inválido: usalo con código de país y sin + (ejemplo 5491127289595)")
  }

  pausarInstancia(num, false)

  const dueno = soloDigitos(opciones.dueno || opciones.owner || "")
  if (/^\d{10,15}$/.test(dueno)) guardarDuenoSubbot(num, dueno)
  const existente = SUBBOTS.get(num)

  if (existente?.conectado && existente?.proceso && existente.proceso.exitCode === null) {
    throw new Error("YA_CONECTADO")
  }

  if (existente?.proceso) {
    existente.manual = true
    try {
      existente.proceso.kill("SIGTERM")
    } catch {}
  }
  SUBBOTS.delete(num)

  if (!sesionRegistrada(num)) {
    borrarSesion(num)
    limpiarSesionCerrada(num)
  }
  if (SUBBOTS.size >= MAX_SUBBOTS && !SUBBOTS.has(num)) {
    throw new Error(`Límite alcanzado: este servidor soporta ${MAX_SUBBOTS} sub-bots`)
  }
  if (opciones.sock) sockAvisos = opciones.sock

  const entrada = lanzarWorker(num, {
    sock: opciones.sock || sockAvisos,
    jid: opciones.jid || `${num}@s.whatsapp.net`,
    modoQr: Boolean(opciones.modoQr),
    silencioso: false
  })

  entrada._resolve = null
  const promesa = new Promise((resolver, rechazar) => {
    if (entrada._early) {
      const temprano = entrada._early
      entrada._early = null
      resolver(temprano)
      return
    }
    entrada._resolve = resolver
    entrada._timer = setTimeout(() => {
      if (entrada._resolve) {
        entrada._resolve = null
        if (sesionRegistrada(num)) resolver({ numero: num, codigo: null, vence: 0, yaVinculado: true })
        else rechazar(new Error("Timeout esperando respuesta del sub-bot"))
      }
    }, ESPERA_RESPUESTA_MS)
  })

  try {
    const resultado = await promesa
    clearTimeout(entrada._timer)
    entrada._timer = null
    if (resultado?.codigo) entrada._early = null
    if (resultado?.codigo) {
      entrada.codigo = resultado.codigo
      entrada.venceCodigo = resultado.vence
    }
    if (resultado?.qr && entrada.modoQr) entrada.qr = resultado.qr
    return resultado
  } catch (error) {
    clearTimeout(entrada._timer)
    entrada._timer = null
    if (sesionRegistrada(num)) {
      return { numero: num, codigo: null, vence: 0, yaVinculado: true }
    }
    try {
      entrada.manual = true
      entrada.proceso?.kill("SIGTERM")
    } catch {}
    if (!existeSesion(num)) borrarSesion(num)
    SUBBOTS.delete(num)
    throw error
  }
}

export async function eliminar(numero) {
  const num = soloDigitos(numero)

  pausarInstancia(num, false)
  const entrada = SUBBOTS.get(num)
  if (entrada) {
    entrada.manual = true
    const proceso = entrada.proceso
    try {
      proceso?.kill("SIGTERM")
    } catch {}

    if (proceso && proceso.exitCode === null) {
      await new Promise((resolver) => {
        const tope = setTimeout(resolver, 2000)
        proceso.once("exit", () => {
          clearTimeout(tope)
          resolver()
        })
      })
      await esperar(300)
    }
    SUBBOTS.delete(num)
  }
  DETENIDOS_MANUALMENTE.add(num)
  const borrado = borrarSesion(num)
  limpiarSesionCerrada(num)
  olvidarDuenoSubbot(num)

  try {
    olvidarAccesoWeb(num)
  } catch {}
  desmarcarAvisado(num)
  enviarSnapshot()
  logSubbot(`+${enmascararNumero(num)}`, "sesión eliminada por pedido del usuario")
  return { numero: num, borrado, estabaActivo: Boolean(entrada) }
}

export async function detener(numero) {
  const num = soloDigitos(numero)
  const entrada = SUBBOTS.get(num)
  if (!entrada) throw new Error("Ese número no tiene un sub-bot activo")
  entrada.manual = true
  DETENIDOS_MANUALMENTE.add(num)

  pausarInstancia(num, true)
  try {
    entrada.proceso?.kill("SIGTERM")
  } catch {}
  entrada.proceso = null
  SUBBOTS.delete(num)
  enviarSnapshot()
  logSubbot(`+${enmascararNumero(num)}`, "pausado sin borrar la sesión")
  return num
}

export async function pausar(numero) {
  const num = soloDigitos(numero)
  if (!/^\d{10,15}$/.test(num)) throw new Error("Número inválido: usalo con código de país y sin +")
  pausarInstancia(num, true)
  const entrada = SUBBOTS.get(num)
  if (entrada) {
    entrada.manual = true
    try {
      entrada.proceso?.kill("SIGTERM")
    } catch {}
    entrada.proceso = null
    entrada.conectado = false
    SUBBOTS.delete(num)
  }
  DETENIDOS_MANUALMENTE.add(num)
  enviarSnapshot()
  logSubbot(`+${enmascararNumero(num)}`, "pausado desde el panel: sesión conservada")
  return { numero: num, pausado: true, sesionGuardada: sesionRegistrada(num) }
}

export async function prender(numero) {
  const num = soloDigitos(numero)
  if (!/^\d{10,15}$/.test(num)) throw new Error("Número inválido: usalo con código de país y sin +")

  pausarInstancia(num, false)
  if (sesionCerrada(num)) {
    DETENIDOS_MANUALMENTE.delete(num)
    throw new Error(`La sesión de +${num} fue cerrada por WhatsApp: vinculalo de nuevo con .code ${num}`)
  }
  if (!sesionRegistrada(num)) {
    DETENIDOS_MANUALMENTE.delete(num)
    throw new Error(`Ese número no tiene una sesión guardada: vinculalo con .code ${num}`)
  }
  DETENIDOS_MANUALMENTE.delete(num)
  const existente = SUBBOTS.get(num)
  if (existente?.proceso && existente.proceso.exitCode === null) {
    existente.manual = false
    return { numero: num, pausado: false, conectado: Boolean(existente.conectado), yaActivo: true }
  }
  if (SUBBOTS.size >= MAX_SUBBOTS && !SUBBOTS.has(num)) {
    throw new Error(`Límite alcanzado: este servidor soporta ${MAX_SUBBOTS} sub-bots`)
  }
  const entrada = lanzarWorker(num, { silencioso: true, avisoSock: sockAvisos, avisoJid: `${num}@s.whatsapp.net` })
  logSubbot(`+${enmascararNumero(num)}`, "encendido: se reutiliza la sesión guardada")
  return { numero: num, pausado: false, conectado: Boolean(entrada?.conectado), sesionReutilizada: true }
}

export async function enviarTexto(numero, jid, texto) {
  const num = soloDigitos(numero)
  if (!num) throw new Error("Número inválido")
  const destino = jid || `${num}@s.whatsapp.net`
  const data = await peticionAWorker(num, { type: "sendText", jid: destino, texto: String(texto || "") }, 20000)
  if (!data?.ok) throw new Error(data?.error || "No se pudo enviar el mensaje")
  return true
}

export async function grupos(numero) {
  const num = soloDigitos(numero)
  if (!num) throw new Error("Número inválido")
  const data = await peticionAWorker(num, { type: "getGroups" }, 25000)
  const lista = Array.isArray(data?.grupos) ? data.grupos : []
  if (lista.length) {
    try {
      guardarGruposCacheSubbot(num, lista)
    } catch {}
  }
  return lista
}

export function listar() {
  const enMemoria = new Map([...SUBBOTS.values()].map((e) => [e.numero, e]))
  try {
    if (fs.existsSync(CARPETA_SESIONES)) {
      for (const item of fs.readdirSync(CARPETA_SESIONES, { withFileTypes: true })) {
        if (!item.isDirectory()) continue
        const numero = soloDigitos(item.name)
        if (!/^\d{10,15}$/.test(numero)) continue
        if (enMemoria.has(numero)) continue
        if (!sesionRegistrada(numero)) continue

        if (DETENIDOS_MANUALMENTE.has(numero) && !instanciaPausada(numero)) continue
        enMemoria.set(numero, {
          numero,
          conectado: false,
          estado: "detenido",
          desde: Date.now(),
          intentos: 0,
          codigo: null
        })
      }
    }
  } catch {}
  return [...enMemoria.values()]
    .map((entrada) => {
      let grupos = 0
      try {
        grupos = gruposCacheSubbot(entrada.numero).length
      } catch {}
      let gruposApagados = 0
      try {
        gruposApagados = Object.keys(estadoInstancia(entrada.numero).gruposOff || {}).length
      } catch {}
      return {
        numero: entrada.numero,
        conectado: Boolean(entrada.conectado),
        estado: entrada.estado || (entrada.conectado ? "abierto" : "detenido"),
        codigoCierre: entrada.codigoCierre ?? null,
        desde: entrada.desde,
        segundos: Math.floor((Date.now() - entrada.desde) / 1000),
        codigo: entrada.codigo,
        intentos: entrada.intentos || 0,
        pausado: instanciaPausada(entrada.numero),
        reconexiones: entrada.reconexiones || 0,
        ultimoError: entrada.ultimoError || null,
        presenciaOk: Boolean(entrada.presenciaOk),
        grupos,
        gruposApagados,
        sesionGuardada: leerActividad(entrada.numero).sesionGuardada
      }
    })
    .sort((a, b) => a.numero.localeCompare(b.numero))
}

// Como listar(), pero incluye las sesiones marcadas como cerradas por WhatsApp
// (.cerrada.json): antes quedaban invisibles en .bots.
export function listarConCerrados() {
  const base = listar()
  const vistos = new Set(base.map((e) => e.numero))
  try {
    if (fs.existsSync(CARPETA_SESIONES)) {
      for (const item of fs.readdirSync(CARPETA_SESIONES, { withFileTypes: true })) {
        if (!item.isDirectory()) continue
        const numero = soloDigitos(item.name)
        if (!/^\d{10,15}$/.test(numero) || vistos.has(numero)) continue
        if (!existeSesion(numero)) continue
        let codigo = null
        try {
          codigo = JSON.parse(fs.readFileSync(archivoCerrada(numero), "utf8"))?.codigo ?? null
        } catch {}
        base.push({
          numero,
          conectado: false,
          estado: "cerrada",
          cerrada: true,
          codigoCierre: codigo,
          desde: Date.now(),
          segundos: 0,
          codigo: null,
          intentos: 0,
          pausado: false,
          reconexiones: 0,
          ultimoError: null,
          presenciaOk: false,
          grupos: 0,
          gruposApagados: 0
        })
      }
    }
  } catch {}
  return base.sort((a, b) => a.numero.localeCompare(b.numero))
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

export function saludWorker(entrada) {
  if (!entrada?.proceso || entrada.conectado) return "ok"
  if (entrada.venceCodigo > Date.now()) return "ok"
  const referencia = entrada.ultimoIPC || entrada.desde
  return Date.now() - referencia > ZOMBIE_MS ? "reiniciar" : "ok"
}

async function vigilarSubbots() {
  if (apagando) return
  if (!fs.existsSync(CARPETA_SESIONES)) return
  let indice = 0
  let items = []
  try {
    items = fs.readdirSync(CARPETA_SESIONES, { withFileTypes: true })
  } catch {
    return
  }
  for (const item of items) {
    if (!item.isDirectory()) continue
    const numero = soloDigitos(item.name)
    if (!/^\d{10,15}$/.test(numero)) continue
    if (!sesionRegistrada(numero)) continue
    if (DETENIDOS_MANUALMENTE.has(numero)) continue

    if (instanciaPausada(numero)) continue
    const entrada = SUBBOTS.get(numero)

    if (entrada?.proceso && entrada.proceso.exitCode !== null) {
      entrada.proceso = null
      entrada.conectado = false
    }
    if (!entrada || !entrada.proceso) {

      if (entrada?.relanzando && Date.now() - (entrada.relanzandoDesde || 0) < 120000) continue
      const demora = indice * 500
      indice += 1
      setTimeout(() => {
        if (apagando || DETENIDOS_MANUALMENTE.has(numero)) return
        const actual = SUBBOTS.get(numero)
        if (actual?.proceso) return
        lanzarWorker(numero, { silencioso: true, avisoSock: sockAvisos, avisoJid: `${numero}@s.whatsapp.net` })
      }, demora)
      continue
    }

    if (saludWorker(entrada) === "reiniciar") {
      logSubbot(
        `+${enmascararNumero(numero)}`,
        `chequeo de salud: worker sin señales hace ${Math.round((Date.now() - (entrada.ultimoIPC || entrada.desde)) / 1000)}s, reiniciando`
      )
      entrada.manual = true
      try {
        entrada.proceso.kill("SIGTERM")
      } catch {}

      entrada.proceso = null
      entrada.conectado = false
      entrada.relanzando = true
      entrada.relanzandoDesde = Date.now()
      setTimeout(() => {
        if (apagando || DETENIDOS_MANUALMENTE.has(numero)) return
        if (SUBBOTS.get(numero)?.proceso) return
        lanzarWorker(numero, { silencioso: true, avisoSock: sockAvisos, avisoJid: `${numero}@s.whatsapp.net` })
        logSubbot(`+${enmascararNumero(numero)}`, "chequeo de salud: worker colgado relanzado")
      }, 3000)
    }
  }
}

function iniciarVigilancia() {
  if (vigilanciaTimer) return
  vigilanciaTimer = setInterval(() => {
    vigilarSubbots().catch((error) => logError("SUB-BOTS", error, "vigilancia"))
  }, VIGILANCIA_MS)
}

export async function autoarrancar() {

  iniciarVigilancia()
  try {
    fs.mkdirSync(CARPETA_SESIONES, { recursive: true })
    if (!fs.existsSync(CARPETA_SESIONES)) {
      iniciarVigilancia()
      return 0
    }
    let iniciados = 0
    const carpetas = fs.readdirSync(CARPETA_SESIONES, { withFileTypes: true })
    for (const entrada of carpetas) {
      if (!entrada.isDirectory()) continue
      const numero = soloDigitos(entrada.name)
      if (!/^\d{10,15}$/.test(numero)) continue
      if (!sesionRegistrada(numero)) continue
      if (SUBBOTS.has(numero)) continue
      if (DETENIDOS_MANUALMENTE.has(numero)) continue

      if (instanciaPausada(numero)) continue
      lanzarWorker(numero, { silencioso: true, avisoSock: sockAvisos, avisoJid: `${numero}@s.whatsapp.net` })
      iniciados += 1
      await esperar(STAGGER_ARRANQUE_MS)
    }
    iniciarVigilancia()
    return iniciados
  } catch (error) {
    logError("SUB-BOTS", error, "autoarranque")
    iniciarVigilancia()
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
    entrada.manual = true
    try {
      entrada.proceso?.kill("SIGTERM")
    } catch {}
  }
  SUBBOTS.clear()
}

// Todos los números con sesión en disco (aunque estén cerrados o caídos), para
// el comando de estado del dueño.
export function listarTodos() {
  const mapa = new Map()
  for (const e of SUBBOTS.values())
    mapa.set(e.numero, {
      numero: e.numero,
      conectado: Boolean(e.conectado),
      estado: e.estado || (e.conectado ? "abierto" : "conectando"),
      codigoCierre: e.codigoCierre ?? null
    })
  try {
    if (fs.existsSync(CARPETA_SESIONES)) {
      for (const item of fs.readdirSync(CARPETA_SESIONES, { withFileTypes: true })) {
        if (!item.isDirectory()) continue
        const numero = soloDigitos(item.name)
        if (!/^\d{10,15}$/.test(numero) || mapa.has(numero)) continue
        if (!existeSesion(numero)) continue
        mapa.set(numero, { numero, conectado: false, estado: "detenido", codigoCierre: null })
      }
    }
  } catch {}
  return [...mapa.values()].sort((a, b) => a.numero.localeCompare(b.numero))
}

// Estado completo de un sub-bot para el comando del dueño: conectado o no,
// última vez que recibió un mensaje, última vez que respondió y sus grupos.
export async function estadoDetallado(numero) {
  const num = soloDigitos(numero)
  const entrada = SUBBOTS.get(num)
  const base = {
    numero: num,
    conectado: Boolean(entrada?.conectado),
    estado: entrada?.estado || (entrada?.conectado ? "abierto" : "detenido"),
    codigoCierre: entrada?.codigoCierre ?? null,
    conProceso: Boolean(entrada?.proceso && entrada.proceso.exitCode === null),
    cerrada: sesionCerrada(num),
    pausado: instanciaPausada(num),
    codigo: entrada?.codigo || null,
    ultimoMensaje: entrada?.ultimoMensaje || 0,
    ultimaRespuesta: entrada?.ultimaRespuesta || 0,
    conectadoDesde: entrada?.desde || 0,
    reconexiones: entrada?.reconexiones || 0,
    ultimoError: entrada?.ultimoError || null,
    presenciaOk: Boolean(entrada?.presenciaOk),
    sesionGuardada: 0,
    grupos: []
  }
  try {
    const guardada = leerActividad(num)
    base.ultimoMensaje = Math.max(base.ultimoMensaje, guardada.ultimoMensaje || 0)
    base.ultimaRespuesta = Math.max(base.ultimaRespuesta, guardada.ultimaRespuesta || 0)
    base.sesionGuardada = guardada.sesionGuardada || 0
  } catch {}
  if (base.conProceso && base.conectado) {
    try {
      const est = await peticionAWorker(num, { type: "estado" }, 8000)
      const datos = est?.data || {}
      if (datos.ultimoMensaje) base.ultimoMensaje = Math.max(base.ultimoMensaje, datos.ultimoMensaje)
      if (datos.ultimaRespuesta) base.ultimaRespuesta = Math.max(base.ultimaRespuesta, datos.ultimaRespuesta)
      if (datos.conectadoDesde) base.conectadoDesde = datos.conectadoDesde
      if (datos.reconexiones !== undefined) base.reconexiones = Number(datos.reconexiones) || 0
      if (datos.ultimoError !== undefined) base.ultimoError = datos.ultimoError || base.ultimoError
      if (datos.presenciaOk !== undefined) base.presenciaOk = Boolean(datos.presenciaOk)
      // El propio worker dice si su socket sigue abierto.
      if (datos.conectado === false) {
        base.conectado = false
        base.estado = datos.reconectando || datos.conectando ? "reconectando" : "desconectado"
      }
    } catch {}
    try {
      const g = await peticionAWorker(num, { type: "getGroups" }, 15000)
      if (Array.isArray(g?.grupos)) base.grupos = g.grupos
    } catch {}
  }
  if (!base.grupos.length) {
    try {
      base.grupos = gruposCacheSubbot(num)
    } catch {}
  }
  return base
}

// Reinicia UN solo sub-bot por número: mata su worker y lo relanza con la
// misma sesión guardada. No toca al bot principal ni a los demás sub-bots.
export async function reiniciar(numero) {
  const num = soloDigitos(numero)
  if (!/^\d{10,15}$/.test(num)) throw new Error("Número inválido: usalo con código de país y sin + (ejemplo 5491127289595)")
  if (sesionCerrada(num)) throw new Error(`La sesión de +${num} está cerrada por WhatsApp: hay que vincularlo de nuevo con .code ${num}`)
  if (!sesionRegistrada(num)) throw new Error(`+${num} no tiene sesión guardada: vinculalo con .code ${num}`)
  if (instanciaPausada(num)) throw new Error(`+${num} está pausado: encendelo con .prenderbot ${num}`)
  const entrada = SUBBOTS.get(num)
  if (entrada?.proceso) {
    entrada.manual = true
    try {
      entrada.proceso.kill("SIGTERM")
    } catch {}
    await esperar(1200)
    try {
      if (entrada.proceso.exitCode === null) entrada.proceso.kill("SIGKILL")
    } catch {}
    await esperar(300)
  }
  SUBBOTS.delete(num)
  const nueva = lanzarWorker(num, { silencioso: true, avisoSock: sockAvisos, avisoJid: `${num}@s.whatsapp.net` })
  logSubbot(`+${num}`, "reinicio manual pedido por el dueño (solo este sub-bot)")
  return { numero: num, conectado: Boolean(nueva?.conectado), pid: nueva?.pid || null }
}

const modulo = {
  crear,
  eliminar,
  detener,
  pausar,
  prender,
  reiniciar,
  listar,
  listarConCerrados,
  estadoPrincipal,
  actualizarPrincipal,
  listarTodos,
  estadoDetallado,
  enviarTexto,
  grupos,
  obtener,
  total,
  conectados,
  autoarrancar,
  registrarSockAvisos,
  existeSesion,
  sesionRegistrada,
  sesionCerrada,
  prepararApagado
}

export default modulo
