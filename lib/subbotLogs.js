// Consola pública de comandos de Sub-Bots.
// Solo memoria: no se escribe nada en disco. Máximo 50 eventos.
// Los sub-bots corren en procesos hijos (subbot-worker.js), así que además de
// guardar el evento localmente se reenvía al proceso maestro por IPC para que
// el panel web (que vive ahí) lo muestre. El maestro lo recibe en
// lib/subbotManager.js y llama a agregarLogSubbot().
const MAX_LOGS = 50
const LOGS = []

function dosDigitos(n) {
  return String(n).padStart(2, "0")
}

export function horaActual() {
  const ahora = new Date()
  return `${dosDigitos(ahora.getHours())}:${dosDigitos(ahora.getMinutes())}:${dosDigitos(ahora.getSeconds())}`
}

// Censura un número/JID dejando solo los extremos: 51925****501.
export function censurarNumero(valor) {
  const digitos = String(valor ?? "").replace(/[^0-9]/g, "")
  if (!digitos) return "—"
  if (digitos.length <= 8) return digitos.slice(0, 3) + "****" + digitos.slice(-2)
  return digitos.slice(0, 5) + "****" + digitos.slice(-3)
}

function normalizarComando(valor) {
  const limpio = String(valor ?? "")
    .replace(/^[#$%&./!?;]+/, "")
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "")
  return limpio ? "#" + limpio : ""
}

// Agrega un log YA censurado (lo usa el proceso maestro al recibirlo por IPC).
export function agregarLogSubbot(log) {
  if (!log || typeof log !== "object") return null
  const numeroBot = String(log.numeroBot || "").trim()
  const comando = String(log.comando || "").trim()
  if (!numeroBot || !comando) return null
  const evento = {
    hora: /^\d{2}:\d{2}:\d{2}$/.test(String(log.hora || "")) ? String(log.hora) : horaActual(),
    numeroBot,
    usuario: String(log.usuario || "—"),
    comando: comando.startsWith("#") ? comando : "#" + comando,
    tipo: log.tipo === "Grupo" ? "Grupo" : "Privado"
  }
  LOGS.push(evento)
  if (LOGS.length > MAX_LOGS) LOGS.splice(0, LOGS.length - MAX_LOGS)
  return evento
}

// Registra un comando ejecutado por un Sub-Bot. Nunca guarda argumentos ni
// nombres/IDs de grupos: solo comando, números censurados y Grupo/Privado.
// El Bot Principal (sin numeroBot) se ignora por completo.
export function registrarComandoSubbot({ numeroBot, usuario, comando, esGrupo } = {}) {
  const numero = String(numeroBot ?? "").replace(/[^0-9]/g, "")
  const comandoLimpio = normalizarComando(comando)
  if (!numero || !comandoLimpio) return null
  const evento = agregarLogSubbot({
    hora: horaActual(),
    numeroBot: censurarNumero(numero),
    usuario: censurarNumero(usuario),
    comando: comandoLimpio,
    tipo: esGrupo ? "Grupo" : "Privado"
  })
  // Proceso hijo de un sub-bot: mandarlo al maestro para el panel web.
  try {
    if (evento && typeof process.send === "function") {
      process.send({ type: "comandoSubbot", log: evento })
    }
  } catch {}
  return evento
}

export function logsSubbots() {
  return LOGS.slice(-MAX_LOGS)
}
