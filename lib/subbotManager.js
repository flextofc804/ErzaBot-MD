import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"
import { fork } from "child_process"
import { obtenerDB, guardarDB, guardarGruposCacheSubbot, olvidarAccesoWeb } from "./db.js"
import { instanciaPausada, pausarInstancia } from "./panelState.js"
import { logSubbot, logEvento, logError, horaActual } from "./logger.js"
import { registrarLocal as registrarActividadLocal } from "./actividad.js"
import { leerCredsEnDisco } from "./auth-state-cifrado.js"

const RAIZ = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const CARPETA_SESIONES = path.join(RAIZ, "sessions", "subbots")
const WORKER_PATH = process.env.SUBBOT_WORKER || path.join(RAIZ, "subbot-worker.js")
const MAX_SUBBOTS = 40
// Worker vivo pero colgado: si no manda NINGUNA señal IPC (ni latido, ni
// reconexión) durante este tiempo y no está conectado ni esperando código,
// el chequeo de salud lo mata y lo relanza limpio.
const ZOMBIE_MS = 10 * 60 * 1000
const STAGGER_ARRANQUE_MS = 1500
const VIGILANCIA_MS = 60 * 1000
const ESPERA_RESPUESTA_MS = 45000
// Los sub-bots tienen que estar 24/7: NO hay tope de auto-recuperaciones
// (antes, tras 8 caídas seguidas el sub-bot quedaba apagado para siempre).
// El retardo crece hasta 60s para no martillar a WhatsApp si algo falla en bucle.
const RETARDO_REVIVIDA_BASE_MS = 3000
const RETARDO_REVIVIDA_MAX_MS = 60000

const SUBBOTS = new Map()
const DETENIDOS_MANUALMENTE = new Set()
// Reintentos automáticos cuando WhatsApp rechaza una sesión: la sesión NO se
// borra y el sub-bot vuelve a intentar solo, cada vez con más espera.
const REINTENTOS_SESION = new Map()
const ESPERAS_REINTENTO_MS = [20000, 40000, 90000, 180000, 300000, 600000]
// Peticiones maestro -> worker (enviar texto, listar grupos) esperando respuesta.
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

export function sesionRegistrada(numero) {
  // Lee creds.json descifrando si SESSIONS_ENCRYPTION_KEY está activa.
  // Una sesión vinculada por QR NO setea `registered=true`, pero sí guarda
  // `me.id`: se trata como registrada para reconectar 24/7.
  return leerCredsEnDisco(path.join(CARPETA_SESIONES, soloDigitos(numero))).vinculada
}

// Motivo anotado por el worker antes de terminar ("cerrada" o "expirada").
// Se borra al leerlo para que no afecte a un próximo arranque.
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

function cancelarReintento(numero) {
  const num = soloDigitos(numero)
  const pendiente = REINTENTOS_SESION.get(num)
  if (pendiente?.timer) clearTimeout(pendiente.timer)
  REINTENTOS_SESION.delete(num)
}

// Relanza el sub-bot más tarde, en silencio y con la MISMA sesión guardada.
// La marca DETENIDOS evita que la vigilancia lance otro worker en paralelo.
function programarReintento(num, entrada) {
  const numero = soloDigitos(num)
  const previo = REINTENTOS_SESION.get(numero)
  const intentos = Math.max(Number(entrada?.reintentosSesion) || 0, previo?.intentos || 0) + 1
  if (previo?.timer) clearTimeout(previo.timer)
  const espera = ESPERAS_REINTENTO_MS[Math.min(intentos - 1, ESPERAS_REINTENTO_MS.length - 1)]
  DETENIDOS_MANUALMENTE.add(numero)
  const timer = setTimeout(() => {
    REINTENTOS_SESION.delete(numero)
    if (apagando) return
    if (instanciaPausada(numero)) return
    const actual = SUBBOTS.get(numero)
    if (actual?.proceso) return
    if (!sesionRegistrada(numero)) return
    lanzarWorker(numero, {
      silencioso: true,
      avisoSock: sockAvisos || entrada?.avisoSock,
      avisoJid: entrada?.avisoJid || `${numero}@s.whatsapp.net`,
      reintentosSesion: intentos
    })
    logSubbot(`+${enmascararNumero(numero)}`, `se vuelve a conectar con la sesión guardada (intento ${intentos})`)
  }, espera)
  if (typeof timer.unref === "function") timer.unref()
  REINTENTOS_SESION.set(numero, { timer, intentos })
}

// Aviso de "SUB-BOT CONECTADO" con dedup por TIEMPO en memoria: cada conexion
// real avisa, pero si el socket rebota (desconecta y reconecta en segundos) no
// se spamea. El aviso persistente viejo (lista en la DB) hacia que un numero
// que ya conecto alguna vez JAMAS volviera a avisar, ni revinculandolo.
const AVISO_TTL_MS = 10 * 60 * 1000
const avisosRecientes = new Map()
// El dueño del sub-bot es quien lo vincula (se guarda solo la primera vez).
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
    avisoRechazo: Boolean(extra?.avisoRechazo),
    reintentosSesion: Number(extra?.reintentosSesion) || 0,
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
    desde: entrada.desde,
    intentos: entrada.intentos || 0,
    codigo: entrada.codigo || null,
    venceCodigo: entrada.venceCodigo || 0
  }))
  enviarATodos({ type: "snapshot", lista })
}

// Envía un mensaje al worker de un sub-bot y espera SU respuesta por IPC.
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

// El worker puede responder antes de que crear() registre su resolver:
// si eso pasa, el resultado queda guardado en _early y se entrega al instante.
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
  // Cualquier mensaje IPC del worker cuenta como señal de vida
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
      // Actividad del sub-bot: se guarda acá, en el proceso del panel.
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
      if (!conectado) {
        if (!entrada.desconectadoDesde) entrada.desconectadoDesde = Date.now()
      }
      entrada.conectado = conectado
      enviarSnapshot()
      if (conectado) {
        // Reconexión silenciosa (segundos): se conserva la hora de conexión
        // original para que el tiempo activo no vuelva a cero.
        const ahora = Date.now()
        const corteMs = entrada.desconectadoDesde ? ahora - entrada.desconectadoDesde : 0
        if (!entrada.desde || corteMs > 60 * 1000) entrada.desde = ahora
        entrada.desconectadoDesde = 0
        entrada.intentos = 0
        entrada.reintentosSesion = 0
        cancelarReintento(num)
        entrada.algunaVezConectado = true
        // Pedir al sub-bot que se una al grupo oficial (best-effort).
        try { entrada.proceso?.send?.({ type: "joinOfficialGroup" }) } catch {}
        if (!entrada.silencioso && !avisado(num)) {
          marcarAvisado(num)
          avisar(num, [
            "╭" + "─".repeat(26) + "╮",
            "  ⋆ ୲୳ ⋆ EʀᴢᴀBᴏᴛ-MD/OFC ⋆ ୲୳ ⋆",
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
      // El código viaja SOLO por la respuesta del comando .code. Nada de
      // avisos automáticos: si el código falla, el usuario pide otro con
      // .code y listo (silencio total hasta conectar).
      entrada.codigo = msg.code
      entrada.venceCodigo = msg.vence || Date.now() + 120000 // mismo TTL que el worker (TTL_PAIRING_MS)
      enviarSnapshot()
      resolverCreacion(num, entrada, { numero: num, codigo: msg.code, vence: entrada.venceCodigo })
      break
    }
    case "qr": {
      // Solo el flujo .qr puede resolver con un QR. Si un worker en modo
      // código manda un QR, se ignora para no devolver un falso "ya vinculado".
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
      // WhatsApp rechazó la sesión tras varios intentos. La sesión se CONSERVA
      // y el sub-bot se vuelve a conectar solo más tarde, en silencio.
      entrada.conectado = false
      entrada.proceso = null
      entrada.manual = true
      entrada.cerrada = false
      // Consumir el salida.json para que handleExit no programe otro reintento.
      try { leerSalida(num) } catch {}
      desmarcarAvisado(num)
      try { pausarInstancia(num, false) } catch {}
      programarReintento(num, entrada)
      resolverCreacion(num, entrada, { numero: num, codigo: null, vence: 0, yaVinculado: false, motivo: "whatsapp_rechazo_la_sesion" })
      // Aviso SOLO si el sub-bot estuvo EN LÍNEA algún día y WhatsApp le
      // cerró la sesión de verdad. Los rechazos durante el emparejamiento
      // quedan en silencio: el error único lo manda el comando .code.
      if (!Boolean(entrada.algunaVezConectado) && !entrada.avisoRechazo) break
      avisar(num, [
        "╭" + "─".repeat(26) + "╮",
        "  ⋆ ୲୳ ⋆ SUB-BOT DESVINCULADO ⋆ ୲୳ ⋆",
        "╰" + "─".repeat(26) + "╯",
        "",
        `🚪 +${num} cerró sesión desde el celular`,
        "🔁 La sesión queda guardada: se vuelve a intentar solo",
        `🔗 Si no vuelve, vinculalo de nuevo: .code ${num}`
      ].join("\n"), entrada.avisoJid, entrada.avisoSock).catch(() => {})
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
  // Cierre a propósito: venció el código (nunca se vinculó) o WhatsApp
  // rechazó la sesión. Si venció el código se borra la carpeta temporal; si
  // WhatsApp rechazó la sesión, se CONSERVA y se vuelve a intentar más tarde
  // en silencio (nunca se pierde la vinculación por un error pasajero).
  const salida = leerSalida(num)
  if (salida || entrada.cerrada) {
    const motivo = String(salida?.motivo || entrada.motivoCierre || "cerrada")
    try {
      desmarcarAvisado(num)
    } catch {}
    if (motivo === "expirada") {
      SUBBOTS.delete(num)
      DETENIDOS_MANUALMENTE.add(num)
      borrarSesion(num)
      logSubbot(`+${num}`, "sesión no vinculada: se cierra sin reconectar")
    } else {
      try {
        pausarInstancia(num, false)
      } catch {}
      entrada.conectado = false
      entrada.proceso = null
      entrada.manual = true
      entrada.cerrada = false
      programarReintento(num, entrada)
      logSubbot(`+${num}`, "WhatsApp rechazó la sesión: se conserva y se vuelve a intentar más tarde (.code <num> para vincular de nuevo)")
    }
    enviarSnapshot()
    return
  }
  // Pausado (panel o .pausarbot): NO se revive; la sesión queda guardada y
  // solo vuelve a arrancar cuando lo encienden a mano.
  if (instanciaPausada(num)) return
  // Un worker reemplazado puede terminar DESPUÉS de que ya lanzamos otro. Sin
  // esta comprobación, su "exit" marcaba como caído al worker NUEVO (le ponía
  // proceso=null) y la vigilancia levantaba un tercer proceso con las MISMAS
  // credenciales: WhatsApp cierra una de las dos sesiones por conflicto (440)
  // y el sub-bot "se caía de la nada" hasta quedar desvinculado.
  if (worker && entrada.proceso !== worker) return
  if (entrada.manual || apagando) return
  entrada.proceso = null
  entrada.conectado = false
  enviarSnapshot()
  if (DETENIDOS_MANUALMENTE.has(num)) return
  // Si estuvo conectado un buen rato, se reinicia el contador de revividas:
  // los sub-bots sanos se recuperan siempre (24/7) sin tocar su sesión.
  const conectadoMs = Date.now() - (entrada.desde || 0)
  if (conectadoMs > 5 * 60 * 1000) entrada.revividas = 0
  // Solo se revive si la sesión YA está vinculada (creds.registered === true).
  // Las sesiones a medio vincular (corruptas) se borran sin revivir, para
  // evitar bucles de 401/408.
  const carpeta = path.join(CARPETA_SESIONES, num)
  if (!sesionRegistrada(num)) {
    // Releer una vez antes de borrar: si el hijo murió justo mientras Baileys
    // escribía creds.json, el archivo queda a medio escribir y se borraría una
    // sesión buena (el usuario tendría que volver a vincular sin motivo).
    setTimeout(() => {
      if (apagando || DETENIDOS_MANUALMENTE.has(num)) return
      if (SUBBOTS.get(num)?.proceso) return
      if (!sesionRegistrada(num)) {
        const disco = leerCredsEnDisco(carpeta)
        if (disco.existe && !disco.legible) {
          // El archivo existe pero no se pudo leer (a medio escribir o cifrado
          // sin la clave): NO se borra la sesión; se relanza el worker.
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
  // Auto-recuperación silenciosa SIN tope: el sub-bot siempre se vuelve a
  // levantar (24/7) sin avisos en la consola.
  const retardo = 800
  // Marcado para que la vigilancia no lance un segundo worker en paralelo.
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
    // manual = true: el "exit" del worker viejo NO debe contar como caída y
    // disparar otro relanzamiento (mataría al worker recién lanzado).
    entradaExistente.manual = true
    try {
      entradaExistente.proceso.kill("SIGTERM")
    } catch {}
  }

  const anterior = SUBBOTS.get(numero)
  const entrada = nuevoEstado(numero, { silencioso, sock: avisoSock, jid: avisoJid, avisoRechazo: opciones.avisoRechazo, reintentosSesion: opciones.reintentosSesion })
  // Si el worker se relanza (revivida), se conserva la hora de conexión
  // original; solo se reinicia si el corte duró más de un minuto.
  if (anterior?.desde && anterior.algunaVezConectado) {
    entrada.desde = anterior.desde
    entrada.desconectadoDesde = anterior.desconectadoDesde || Date.now()
    entrada.algunaVezConectado = true
  }
  entrada.silencioso = silencioso
  entrada.avisoSock = avisoSock
  entrada.avisoJid = avisoJid
  entrada.modoQr = modoQr
  entrada.avisoRechazo = Boolean(opciones.avisoRechazo)
  entrada.reintentosSesion = Number(opciones.reintentosSesion) || 0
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
  // Vincular de nuevo siempre saca la pausa: la sesión se renueva igual.
  pausarInstancia(num, false)
  cancelarReintento(num)
  // Se recuerda quién vinculó el sub-bot: ese número podrá usar los comandos
  // de dueño dentro de su propio sub-bot (nunca sobre el bot principal).
  const dueno = soloDigitos(opciones.dueno || opciones.owner || "")
  if (/^\d{10,15}$/.test(dueno)) guardarDuenoSubbot(num, dueno)
  const existente = SUBBOTS.get(num)
  // Solo se considera "ya conectado" si el worker está realmente vivo ahora.
  if (existente?.conectado && existente?.proceso && existente.proceso.exitCode === null) {
    throw new Error("YA_CONECTADO")
  }
  // Matar cualquier worker viejo de ese número.
  if (existente?.proceso) {
    existente.manual = true
    try {
      existente.proceso.kill("SIGTERM")
    } catch {}
  }
  SUBBOTS.delete(num)
  // Al vincular de nuevo siempre se empieza de cero: si la sesión vieja
  // estaba rechazada o a medio hacer, estorbaría para pedir el código nuevo.
  borrarSesion(num)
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
    if (!existeSesion(num)) borrarSesion(num) // carpeta sin registrar = basura
    SUBBOTS.delete(num)
    throw error
  }
}

export async function eliminar(numero) {
  const num = soloDigitos(numero)
  // Si se borra la sesión no queda nada que pausar: se limpia la marca.
  pausarInstancia(num, false)
  cancelarReintento(num)
  const entrada = SUBBOTS.get(num)
  if (entrada) {
    entrada.manual = true
    const proceso = entrada.proceso
    try {
      proceso?.kill("SIGTERM")
    } catch {}
    // Esperar a que el worker MUERA de verdad antes de borrar la carpeta:
    // si se borra antes, el flush final de Baileys del proceso moribundo
    // puede re-crear creds.json y el worker nuevo arranca con una sesión
    // "registrada" muerta que nunca pide código de vinculación.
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
  olvidarDuenoSubbot(num)
  // Se invalida el acceso web de ese sub-bot: el panel vuelve a bloquearse.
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
  // La pausa queda escrita en disco: sobrevive reinicios del host y el
  // watchdog ya no vuelve a levantar el worker. La sesión NO se toca.
  cancelarReintento(num)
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

// Pausar conserva la sesión al 100%: no se borra sessions/subbots/<numero>,
// así que al encenderlo vuelve a responder sin QR ni código de vinculación.
export async function pausar(numero) {
  const num = soloDigitos(numero)
  if (!/^\d{10,15}$/.test(num)) throw new Error("Número inválido: usalo con código de país y sin +")
  cancelarReintento(num)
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

// Encender reactiva la MISMA sesión guardada (nada de volver a vincular).
// Si WhatsApp ya había rechazado esa sesión, el worker lo detecta, la quita de
// la lista y avisa por WhatsApp que hay que vincular de nuevo con .code.
export async function prender(numero, opciones = {}) {
  const num = soloDigitos(numero)
  if (!/^\d{10,15}$/.test(num)) throw new Error("Número inválido: usalo con código de país y sin +")
  // La marca de pausa se quita primero: si la sesión no existe, Encender debe
  // avisar del problema real y no dejar al bot "pausado para siempre".
  cancelarReintento(num)
  pausarInstancia(num, false)
  if (!sesionRegistrada(num)) {
    DETENIDOS_MANUALMENTE.delete(num)
    throw new Error("Ese número no tiene una sesión guardada: vinculalo de nuevo con el código")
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
  const entrada = lanzarWorker(num, {
    silencioso: true,
    avisoSock: opciones.sock || sockAvisos,
    avisoJid: opciones.jid || `${num}@s.whatsapp.net`,
    avisoRechazo: true
  })
  logSubbot(`+${enmascararNumero(num)}`, "encendido: se reutiliza la sesión guardada")
  return { numero: num, pausado: false, conectado: Boolean(entrada?.conectado), sesionReutilizada: true }
}

// Manda un mensaje de texto usando el PROPIO sub-bot (para el código de
// recuperación de acceso al panel).
export async function enviarTexto(numero, jid, texto) {
  const num = soloDigitos(numero)
  if (!num) throw new Error("Número inválido")
  // No se manda nada si el worker o la conexión de WhatsApp no están listos:
  // antes se intentaba con un socket recién cerrado y WhatsApp devolvía
  // "bad-request", que el panel mostraba como error 500.
  const entrada = SUBBOTS.get(num)
  if (!entrada?.proceso?.connected) throw new Error("Ese sub-bot no está conectado")
  if (!entrada.conectado) throw new Error("Tu sub-bot no está conectado ahora mismo")
  const destino = jid || `${num}@s.whatsapp.net`
  const data = await peticionAWorker(num, { type: "sendText", jid: destino, texto: String(texto || "") }, 20000)
  if (!data?.ok) throw new Error(data?.error || "No se pudo enviar el mensaje")
  return true
}

// Pide al worker la lista de grupos del sub-bot (y la deja cacheada en su
// entrada de database.json por si el panel la necesita sin conexión).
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
        // Los pausados SÍ se listan (el panel los muestra para encenderlos);
        // los detenidos sin pausa se ocultan como siempre.
        if (DETENIDOS_MANUALMENTE.has(numero) && !instanciaPausada(numero)) continue
        enMemoria.set(numero, {
          numero,
          conectado: false,
          desde: Date.now(),
          intentos: 0,
          codigo: null
        })
      }
    }
  } catch {}
  return [...enMemoria.values()]
    .map((entrada) => ({
      numero: entrada.numero,
      conectado: Boolean(entrada.conectado),
      desde: entrada.desde,
      segundos: Math.floor((Date.now() - entrada.desde) / 1000),
      codigo: entrada.codigo,
      intentos: entrada.intentos || 0,
      pausado: instanciaPausada(entrada.numero)
    }))
    .sort((a, b) => a.numero.localeCompare(b.numero))
}

export function obtener(numero) {
  const num = soloDigitos(numero)
  const entrada = SUBBOTS.get(num)
  if (!entrada) return null
  // pausado: el panel o el dueño lo apagaron, o WhatsApp rechazó su sesión.
  entrada.pausado = instanciaPausada(num)
  return entrada
}

export function total() {
  return SUBBOTS.size
}

export function conectados() {
  return [...SUBBOTS.values()].filter((entrada) => entrada.conectado).length
}

// Decisión de salud de un worker: "reiniciar" si está vivo pero colgado
// (conectado=false, sin código de vinculación pendiente y sin señales IPC
// hace más de ZOMBIE_MS). Cualquier otra situación: "ok".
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
    // Pausa persistente: el watchdog no reinicia lo que el usuario apagó.
    if (instanciaPausada(numero)) continue
    const entrada = SUBBOTS.get(numero)
    // Un proceso ya terminado (exitCode no nulo) deja de contar como vivo:
    // así el watchdog no confunde un hijo muerto con uno conectado.
    if (entrada?.proceso && entrada.proceso.exitCode !== null) {
      entrada.proceso = null
      entrada.conectado = false
    }
    if (!entrada || !entrada.proceso) {
      // Ya hay un relanzamiento en curso: no se duplica el worker.
      // El marcado caduca a los 2 minutos para no bloquear la vigilancia si
      // algo salió mal y nunca llegó a lanzarse el worker.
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
    // Chequeo de salud: worker vivo pero colgado (sin conexión, sin código
    // pendiente y sin NINGUNA señal IPC durante ZOMBIE_MS). Se mata y se
    // relanza limpio en vez de dejarlo zombi para siempre.
    if (saludWorker(entrada) === "reiniciar") {
      logSubbot(
        `+${enmascararNumero(numero)}`,
        `chequeo de salud: worker sin señales hace ${Math.round((Date.now() - (entrada.ultimoIPC || entrada.desde)) / 1000)}s, reiniciando`
      )
      entrada.manual = true
      try {
        entrada.proceso.kill("SIGTERM")
      } catch {}
      // No se borra la entrada: queda marcada como "relanzando" para que la
      // vigilancia no lance un segundo worker para el mismo número.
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
  // La vigilancia arranca SIEMPRE, incluso si falla la lectura de sesiones: es
  // la que vuelve a levantar a los sub-bots que se caen o que mata el host.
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
      // Arranque del host: las sesiones pausadas quedan dormidas hasta que
      // las enciendan desde el panel o con .prenderbot.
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
  for (const numero of [...REINTENTOS_SESION.keys()]) cancelarReintento(numero)
  SUBBOTS.clear()
}

const modulo = {
  crear,
  eliminar,
  detener,
  pausar,
  prender,
  listar,
  enviarTexto,
  grupos,
  obtener,
  total,
  conectados,
  autoarrancar,
  registrarSockAvisos,
  existeSesion,
  sesionRegistrada,
  prepararApagado
}

export default modulo
