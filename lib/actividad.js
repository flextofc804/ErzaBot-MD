// ---------- ACTIVIDAD EN VIVO ----------
// Guarda SOLO esto de cada comando: el nombre, la hora y (si fue en grupo) el
// nombre del grupo. Nunca el texto del mensaje, nunca el contenido del chat.
//
// Los sub-bots corren en procesos hijos. Cuando el registro ocurre dentro de
// un sub-bot, el evento viaja al proceso maestro por IPC y se guarda allá, que
// es el mismo proceso que atiende el panel. Todo queda en memoria: cero
// escrituras a disco y cero consultas a la base por cada comando.
const MAX_EVENTOS = 40
const MAX_TOP = 5

const eventos = []
const totales = new Map()
let total = 0

function limpiarComando(valor) {
  return String(valor ?? "")
    .replace(/^[^a-zA-Z0-9_]+/, "")
    .toLowerCase()
    .trim()
    .slice(0, 24)
}

function soloDigitos(valor) {
  return String(valor ?? "").replace(/[^0-9]/g, "")
}

function recortar(valor, maximo = 30) {
  const limpio = String(valor ?? "").replace(/\s+/g, " ").trim()
  if (!limpio) return ""
  return limpio.length > maximo ? `${limpio.slice(0, maximo - 1)}…` : limpio
}

function etiqueta(numero) {
  return numero ? `+…${numero.slice(-4)}` : "Principal"
}

// Guardado real en memoria. Lo usa este proceso y también el maestro cuando
// recibe un evento de un sub-bot por IPC.
export function registrarLocal(evento) {
  if (!evento || typeof evento !== "object") return null
  const cmd = limpiarComando(evento.cmd)
  if (!cmd) return null
  const entrada = {
    t: Number(evento.t) || Date.now(),
    cmd,
    de: soloDigitos(evento.de),
    grupo: recortar(evento.grupo)
  }
  eventos.push(entrada)
  if (eventos.length > MAX_EVENTOS) eventos.splice(0, eventos.length - MAX_EVENTOS)
  total += 1
  totales.set(cmd, (totales.get(cmd) || 0) + 1)
  return entrada
}

// Se llama desde el comando ya autorizado (después de permisos y defensas).
export function registrar({ comando = "", instancia = "", grupo = "", esGrupo = false } = {}) {
  const cmd = limpiarComando(comando)
  if (!cmd) return null
  const evento = {
    t: Date.now(),
    cmd,
    de: soloDigitos(instancia),
    grupo: esGrupo ? recortar(grupo) : ""
  }
  // Dentro de un sub-bot: que lo guarde el proceso maestro (el del panel).
  if (typeof process.send === "function" && process.env.SUBBOT_NUM) {
    try {
      process.send({ type: "actividad", evento })
      return evento
    } catch {}
  }
  return registrarLocal(evento)
}

// Los últimos comandos, del más nuevo al más viejo.
//   numero: ""  -> todos (admin)  /  "549..." -> solo ese sub-bot
//   grupo: true -> incluye el nombre del grupo (solo para el dueño de la vista)
export function listaEnVivo({ numero = "", grupo = false, limite = 25 } = {}) {
  const filtro = soloDigitos(numero)
  const salida = []
  const tope = Math.max(1, Math.min(MAX_EVENTOS, Number(limite) || 25))
  for (let i = eventos.length - 1; i >= 0 && salida.length < tope; i -= 1) {
    const e = eventos[i]
    if (filtro && e.de !== filtro) continue
    salida.push({
      t: e.t,
      cmd: e.cmd,
      numero: e.de,
      de: etiqueta(e.de),
      grupo: grupo ? e.grupo : ""
    })
  }
  return salida
}

export function topComandos(cantidad = MAX_TOP) {
  return [...totales.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, Math.max(1, Number(cantidad) || MAX_TOP))
    .map(([cmd, veces]) => ({ cmd, veces }))
}

export function totalEjecutados() {
  return total
}

export function reiniciarActividad() {
  eventos.length = 0
  totales.clear()
  total = 0
}

export default {
  registrar,
  registrarLocal,
  listaEnVivo,
  topComandos,
  totalEjecutados,
  reiniciarActividad
}
