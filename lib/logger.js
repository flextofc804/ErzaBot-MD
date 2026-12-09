const ANSI = {
  reset: "\u001b[0m",
  bold: "\u001b[1m",
  dim: "\u001b[2m",
  rojo: "\u001b[31m",
  verde: "\u001b[32m",
  amarillo: "\u001b[33m",
  azul: "\u001b[34m",
  magenta: "\u001b[35m",
  cian: "\u001b[36m",
  blanco: "\u001b[37m",
  gris: "\u001b[90m"
}

const ANCHO = 62

export function horaActual() {
  const ahora = new Date()
  const dosDigitos = (valor) => String(valor).padStart(2, "0")
  return `${dosDigitos(ahora.getHours())}:${dosDigitos(ahora.getMinutes())}:${dosDigitos(ahora.getSeconds())}`
}

export function recortar(valor, maximo = 400) {
  const texto = String(valor ?? "").replace(/\s+/g, " ").trim()
  if (texto.length <= maximo) return texto
  return texto.slice(0, maximo) + "…"
}

function fila(etiqueta, valor, color) {
  return `${color}│${ANSI.reset} ${ANSI.gris}${etiqueta}:${ANSI.reset} ${valor}`
}

function bloque(titulo, filas, color) {
  const partes = []
  partes.push(`${color}┌${"─".repeat(ANCHO)}┐${ANSI.reset}`)
  partes.push(`${color}│${ANSI.reset} ${ANSI.bold}${titulo}${ANSI.reset}`)
  partes.push(`${color}├${"─".repeat(ANCHO)}┤${ANSI.reset}`)
  for (const [etiqueta, valor] of filas) partes.push(fila(etiqueta, valor, color))
  partes.push(`${color}└${"─".repeat(ANCHO)}┘${ANSI.reset}`)
  return partes.join("\n")
}

function escribir(salida) {
  process.stdout.write(salida + "\n")
}

function colorDeTipo(tipo) {
  const mapa = {
    COMANDO: ANSI.magenta,
    TEXTO: ANSI.cian,
    IMAGEN: ANSI.azul,
    VIDEO: ANSI.azul,
    AUDIO: ANSI.amarillo,
    STICKER: ANSI.verde,
    DOCUMENTO: ANSI.amarillo,
    REACCION: ANSI.gris,
    OTRO: ANSI.gris
  }
  return mapa[tipo] || ANSI.cian
}

export function logSistema(mensaje) {
  escribir(`${ANSI.cian}${ANSI.bold}[ZENITH]${ANSI.reset} ${mensaje}`)
}

export function logEvento(instancia, mensaje, nivel = "info") {
  const color = nivel === "error" ? ANSI.rojo : nivel === "warn" ? ANSI.amarillo : nivel === "ok" ? ANSI.verde : ANSI.azul
  const marca = nivel === "error" ? "✖" : nivel === "warn" ? "▲" : nivel === "ok" ? "✔" : "◆"
  escribir(`${ANSI.gris}[${horaActual()}]${ANSI.reset} ${color}${marca}${ANSI.reset} ${ANSI.bold}${instancia}${ANSI.reset} ${mensaje}`)
}

export function logMensaje({ instancia, origen, usuario, tipo, contenido, hora }) {
  return
}

export function logEntrante({ instancia, mensaje }) {
  const m = mensaje || {}
  const from = String(m.key?.remoteJid || "")
  if (!from || from === "status@broadcast" || from.endsWith("@newsletter")) return
  const desenvolver = (obj) => {
    if (!obj || typeof obj !== "object") return obj
    return obj.ephemeralMessage?.message || obj.viewOnceMessage?.message || obj.viewOnceMessageV2?.message || obj
  }
  let contenido = desenvolver(m.message)
  contenido = desenvolver(contenido)
  const esGrupo = from.endsWith("@g.us")
  const pushName = m.pushName || ""
  const remitenteRaw = m.key?.fromMe
    ? from.split("@")[0]
    : String(m.key?.participant || m.key?.participantAlt || m.key?.senderPn || from).split("@")[0]
  const numeroRemitente = remitenteRaw.replace(/[^0-9]/g, "")
  const usuario = `${pushName || numeroRemitente || "desconocido"} (+${numeroRemitente || "sin numero"})`
  const origen = esGrupo ? `GRUPO (${from.split("@")[0]})` : "PRIVADO"
  let texto = ""
  let tipo = "OTRO"
  if (contenido?.conversation || contenido?.extendedTextMessage) {
    texto = contenido.conversation || contenido.extendedTextMessage?.text || ""
    tipo = "TEXTO"
  } else if (contenido?.imageMessage) {
    tipo = "IMAGEN"
    texto = contenido.imageMessage?.caption || ""
  } else if (contenido?.videoMessage) {
    tipo = "VIDEO"
    texto = contenido.videoMessage?.caption || ""
  } else if (contenido?.audioMessage) {
    tipo = "AUDIO"
  } else if (contenido?.stickerMessage) {
    tipo = "STICKER"
  } else if (contenido?.documentMessage) {
    tipo = "DOCUMENTO"
    texto = contenido.documentMessage?.caption || contenido.documentMessage?.fileName || ""
  } else if (contenido?.reactionMessage) {
    tipo = "REACCION"
    texto = contenido.reactionMessage?.text || ""
  }
  const prefijos = ["#", "$", "%", "&", "/", ".", "!", "?", ";"]
  const esComando = Boolean(texto && prefijos.some((p) => texto.startsWith(p)))
  if (esComando) tipo = "COMANDO"
  const color = colorDeTipo(tipo)
  const filas = [
    ["HORA", horaActual()],
    ["INSTANCIA", `${ANSI.bold}${instancia}${ANSI.reset}`],
    ["ORIGEN", origen],
    ["USUARIO", usuario],
    ["TIPO", `${color}${ANSI.bold}${tipo}${ANSI.reset}`],
    ["CONTENIDO", recortar(texto || "[multimedia sin texto]", 500)]
  ]
  escribir(bloque("MENSAJE ENTRANTE", filas, color))
}

function tipoDeEnvio(contenido) {
  if (!contenido || typeof contenido !== "object") return "OTRO"
  if (contenido.react) return "REACCION"
  if (contenido.sticker) return "STICKER"
  if (contenido.image) return "IMAGEN"
  if (contenido.video) return "VIDEO"
  if (contenido.audio) return "AUDIO"
  if (contenido.document) return "DOCUMENTO"
  if (contenido.poll) return "ENCUESTA"
  if (contenido.contacts || contenido.contact) return "CONTACTO"
  if (contenido.text || contenido.caption) return "TEXTO"
  return "OTRO"
}

export function logEnvio({ instancia, destino, contenido }) {
  const tipo = tipoDeEnvio(contenido)
  const color = colorDeTipo(tipo)
  const detalle = recortar(
    contenido?.text ||
      contenido?.caption ||
      contenido?.fileName ||
      contenido?.react?.text ||
      contenido?.poll?.name ||
      "",
    160
  )
  const hacia = String(destino || "desconocido")
  escribir(
    `${ANSI.gris}[${horaActual()}]${ANSI.reset} ${ANSI.verde}${ANSI.bold}➤${ANSI.reset} ${ANSI.bold}${instancia}${ANSI.reset} ${ANSI.gris}→ ${hacia}${ANSI.reset} ${color}${ANSI.bold}${tipo}${ANSI.reset}${detalle ? ` ${ANSI.gris}${detalle}${ANSI.reset}` : ""}`
  )
}

export function logComando({ instancia, origen, usuario, comando, argumentos }) {
  const filas = [
    ["HORA", horaActual()],
    ["INSTANCIA", `${ANSI.bold}${instancia}${ANSI.reset}`],
    ["ORIGEN", origen],
    ["USUARIO", usuario],
    ["COMANDO", `${ANSI.magenta}${ANSI.bold}${comando}${ANSI.reset}`],
    ["ARGS", recortar(argumentos, 300) || `${ANSI.gris}(ninguno)${ANSI.reset}`]
  ]
  escribir(bloque("COMANDO EJECUTADO", filas, ANSI.magenta))
}

export function logSubbot(instancia, mensaje) {
  escribir(`${ANSI.gris}[${horaActual()}]${ANSI.reset} ${ANSI.verde}${ANSI.bold}[SUB-BOT]${ANSI.reset} ${ANSI.bold}${instancia}${ANSI.reset} ${mensaje}`)
}

export function logCodigo(numero, codigo) {
  const filas = [
    ["HORA", horaActual()],
    ["NUMERO", `+${numero}`],
    ["CODIGO", `${ANSI.bold}${ANSI.amarillo}${codigo}${ANSI.reset}`],
    ["VENCE", "60 segundos"]
  ]
  escribir(bloque("CODIGO DE VINCULACION GENERADO", filas, ANSI.amarillo))
}

export function logError(instancia, error, contexto = "") {
  const mensaje = String(error?.message || error || "error desconocido")
  const pila = String(error?.stack || "").split("\n").slice(1, 4).join("\n")
  const filas = [
    ["HORA", horaActual()],
    ["INSTANCIA", `${ANSI.bold}${instancia}${ANSI.reset}`],
    ["CONTEXTO", recortar(contexto, 200) || `${ANSI.gris}(sin contexto)${ANSI.reset}`],
    ["ERROR", `${ANSI.rojo}${recortar(mensaje, 400)}${ANSI.reset}`]
  ]
  if (pila) filas.push(["DETALLE", `${ANSI.gris}${pila.replace(/\n/g, " | ")}${ANSI.reset}`])
  escribir(bloque("ERROR CONTROLADO", filas, ANSI.rojo))
}

// Cartel de bienvenida: se ve apenas arranca el proceso.
export function logBanner() {
  escribir("")
  escribir(`${ANSI.magenta}${ANSI.bold}╭──────────────────────────────╮${ANSI.reset}`)
  escribir(`${ANSI.magenta}${ANSI.bold}│        ERZABOT-MD V2         │${ANSI.reset}`)
  escribir(`${ANSI.magenta}${ANSI.bold}╰──────────────────────────────╯${ANSI.reset}`)
  escribir("")
}

// Aviso de que el bot ya está activo, con el número conectado.
export function logActivo({ numero, version, subbots }) {
  const filas = [
    ["ESTADO", `${ANSI.verde}${ANSI.bold}ACTIVO${ANSI.reset}`],
    ["NUMERO", numero ? `+${numero}` : "sin numero"],
    ["VERSION", String(version || "")],
    ["SUB-BOTS", String(subbots ?? 0)],
    ["HORA", horaActual()]
  ]
  escribir(bloque("BOT ACTIVO", filas, ANSI.verde))
}

export function logArranque({ version, prefijos, comandos, subbots }) {
  const filas = [
    ["VERSION", version],
    ["PREFIJOS", prefijos],
    ["COMANDOS", String(comandos)],
    ["SUB-BOTS", String(subbots)],
    ["NODE", process.version],
    ["PLATAFORMA", `${process.platform} ${process.arch}`]
  ]
  escribir(bloque("ZENITH BOT INICIADO", filas, ANSI.verde))
}

export const colores = ANSI
