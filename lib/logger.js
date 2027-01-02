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

const ANCHO = 64
const ANCHO_ETIQUETA = 10
const ANSI_RE = /\u001b\[[0-9;]*m/g

// Paletas neon (de claro a intenso) para gradientes en texto real (24 bits).
const PALETAS = {
  [ANSI.cian]: [[0, 255, 255], [0, 150, 255]],
  [ANSI.magenta]: [[255, 80, 220], [170, 0, 255]],
  [ANSI.rojo]: [[255, 90, 90], [255, 0, 130]],
  [ANSI.verde]: [[0, 255, 170], [0, 190, 90]],
  [ANSI.amarillo]: [[255, 235, 60], [255, 140, 0]],
  [ANSI.azul]: [[80, 190, 255], [90, 80, 255]],
  [ANSI.gris]: [[220, 220, 220], [130, 130, 130]]
}

export function horaActual() {
  const ahora = new Date()
  const dosDigitos = (valor) => String(valor).padStart(2, "0")
  return `${dosDigitos(ahora.getHours())}:${dosDigitos(ahora.getMinutes())}:${dosDigitos(ahora.getSeconds())}`
}

// Modo debug apagado por defecto: solo se activa con LOG_LEVEL=debug o DEBUG_BOT=1.
export function depuracionActiva() {
  const nivel = String(process.env.LOG_LEVEL || "").trim().toLowerCase()
  if (nivel === "debug" || nivel === "verbose") return true
  return /^(1|true|on|si|sí)$/i.test(String(process.env.DEBUG_BOT || "").trim())
}

export function recortar(valor, maximo = 400) {
  const texto = String(valor ?? "").replace(/\s+/g, " ").trim()
  if (texto.length <= maximo) return texto
  return texto.slice(0, maximo) + "…"
}

function longitudVisible(texto) {
  return String(texto ?? "").replace(ANSI_RE, "").length
}

function mezclarColor(a, b, t) {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t)
  ]
}

function colorRGB(color) {
  const paleta = PALETAS[color] || PALETAS[ANSI.cian]
  const [r, g, b] = paleta[0]
  return `\u001b[38;2;${r};${g};${b}m`
}

// Pinta cada caracter con un degradado entre los colores de la paleta.
function gradiente(texto, color) {
  const paleta = PALETAS[color] || PALETAS[ANSI.cian]
  const chars = Array.from(String(texto ?? ""))
  const total = Math.max(1, chars.length - 1)
  let salida = ""
  chars.forEach((ch, i) => {
    if (ch === " ") {
      salida += ch
      return
    }
    const t = i / total
    const pos = t * (paleta.length - 1)
    const idx = Math.min(paleta.length - 2, Math.floor(pos))
    const [r, g, b] = mezclarColor(paleta[idx], paleta[idx + 1], pos - idx)
    salida += `\u001b[38;2;${r};${g};${b}m${ANSI.bold}${ch}`
  })
  return salida + ANSI.reset
}

function neon(texto, color) {
  return `\u001b[38;2;${(PALETAS[color] || PALETAS[ANSI.cian])[0].join(";")}m${ANSI.bold}${texto}${ANSI.reset}`
}

function recortarVisible(texto, ancho) {
  const textoLimpio = String(texto ?? "")
  if (longitudVisible(textoLimpio) <= ancho) return textoLimpio
  let salida = ""
  let visibles = 0
  let i = 0
  while (i < textoLimpio.length && visibles < ancho) {
    if (textoLimpio[i] === "\u001b") {
      const m = textoLimpio.slice(i).match(/^\u001b\[[0-9;]*m/)
      if (m) {
        salida += m[0]
        i += m[0].length
        continue
      }
    }
    salida += textoLimpio[i]
    visibles += 1
    i += 1
  }
  return salida + ANSI.reset
}

function partirPalabra(palabra, ancho) {
  const trozos = []
  let actual = ""
  let largo = 0
  let i = 0
  while (i < palabra.length) {
    if (palabra[i] === "\u001b") {
      const m = palabra.slice(i).match(/^\u001b\[[0-9;]*m/)
      if (m) {
        actual += m[0]
        i += m[0].length
        continue
      }
    }
    if (largo >= ancho) {
      trozos.push(actual)
      actual = ""
      largo = 0
    }
    actual += palabra[i]
    largo += 1
    i += 1
  }
  if (actual) trozos.push(actual)
  return trozos.length ? trozos : [""]
}

function envolver(texto, ancho) {
  const limpio = String(texto ?? "").replace(/\r/g, "").replace(/\t/g, " ")
  const lineas = []
  for (const parrafo of limpio.split("\n")) {
    const palabras = parrafo.split(/ +/).filter((p) => p.length > 0)
    if (palabras.length === 0) {
      lineas.push("")
      continue
    }
    let actual = ""
    let largo = 0
    for (const palabra of palabras) {
      const vis = longitudVisible(palabra)
      if (largo > 0 && largo + 1 + vis > ancho) {
        lineas.push(actual)
        actual = ""
        largo = 0
      }
      if (vis > ancho) {
        if (actual) {
          lineas.push(actual)
          actual = ""
          largo = 0
        }
        const trozos = partirPalabra(palabra, ancho)
        for (let j = 0; j < trozos.length - 1; j++) lineas.push(trozos[j])
        actual = trozos[trozos.length - 1]
        largo = longitudVisible(actual)
      } else {
        if (actual) {
          actual += ` ${palabra}`
          largo += 1 + vis
        } else {
          actual = palabra
          largo = vis
        }
      }
    }
    if (actual) lineas.push(actual)
  }
  return lineas.length ? lineas : [""]
}

const ICONOS = {
  INSTANCIA: "🛰️",
  ORIGEN: "🏠",
  USUARIO: "👤",
  TIPO: "🏷️",
  CONTENIDO: "💬",
  COMANDO: "⌘",
  ARGS: "📎",
  ESTADO: "🟢",
  NUMERO: "📱",
  VERSION: "🧩",
  "SUB-BOTS": "🤖",
  NODE: "⚙️",
  PLATAFORMA: "💻",
  PREFIJOS: "🎯",
  COMANDOS: "📚",
  CODIGO: "🔑",
  VENCE: "⏳",
  CONTEXTO: "📍",
  ERROR: "❌",
  DETALLE: "🧵"
}

function iconoDe(etiqueta) {
  return ICONOS[String(etiqueta || "").toUpperCase()] || "▸"
}

function fila(etiqueta, valor) {
  const etiquetaLimpia = String(etiqueta || "").toUpperCase().padEnd(ANCHO_ETIQUETA)
  const icono = iconoDe(etiqueta)
  const anchoValor = ANCHO - 4 - 4 - ANCHO_ETIQUETA - 1
  const lineasValor = envolver(valor, anchoValor)
  return lineasValor.map((linea, i) => {
    if (i === 0) return `   ${icono}  ${ANSI.gris}${etiquetaLimpia}${ANSI.reset} ${linea}`
    return `       ${" ".repeat(ANCHO_ETIQUETA)} ${linea}`
  })
}

function bloque(titulo, filas, color) {
  let hora = ""
  const cuerpo = (filas || []).filter(([etiqueta, valor]) => {
    if (String(etiqueta).toUpperCase() === "HORA" && !hora) {
      hora = String(valor ?? "").trim()
      return false
    }
    return true
  })
  const tituloLimpio = String(titulo || "").toUpperCase()
  const adorno = "✦ "
  const cabecera = `  ${gradiente(adorno + tituloLimpio, color)}${hora ? `  ${ANSI.gris}${hora}${ANSI.reset}` : ""}`
  const partes = [cabecera]
  for (const [etiqueta, valor] of cuerpo) partes.push(...fila(etiqueta, valor))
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
  escribir(`${gradiente("✦ JUVIA", ANSI.cian)} ${mensaje}`)
}

export function logEvento(instancia, mensaje, nivel = "info") {
  const color = nivel === "error" ? ANSI.rojo : nivel === "warn" ? ANSI.amarillo : nivel === "ok" ? ANSI.verde : ANSI.azul
  const marca = nivel === "error" ? "✖" : nivel === "warn" ? "▲" : nivel === "ok" ? "✔" : "◆"
  escribir(`${ANSI.gris}[${horaActual()}]${ANSI.reset} ${neon(marca, color)} ${ANSI.bold}${instancia}${ANSI.reset} ${mensaje}`)
}

export function logEventoDebug(instancia, mensaje, nivel = "info") {
  if (!depuracionActiva()) return
  logEvento(instancia, mensaje, nivel)
}

export function logMensaje({ instancia, origen, usuario, tipo, contenido, hora }) {
  return
}

export function logEntrante({ instancia, mensaje }) {
  if (!depuracionActiva()) return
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
  const usuario = `${pushName || "Sin nombre"} · ${numeroRemitente ? `+${numeroRemitente}` : "sin número"}`
  const origen = esGrupo ? `GRUPO · ${from.split("@")[0]}` : "PRIVADO"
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
    ["USUARIO", `${ANSI.bold}${pushName || "Sin nombre"}${ANSI.reset}${numeroRemitente ? ` ${ANSI.gris}· +${numeroRemitente}${ANSI.reset}` : ` ${ANSI.gris}· sin número${ANSI.reset}`}`],
    ["TIPO", `${neon("◆ " + tipo, color)}`],
    ["CONTENIDO", recortar(texto || `${ANSI.gris}[multimedia sin texto]${ANSI.reset}`, 500)]
  ]
  escribir("")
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
  if (!depuracionActiva()) return
  const tipo = tipoDeEnvio(contenido)
  const color = colorDeTipo(tipo)
  const detalle = recortar(
    contenido?.text ||
      contenido?.caption ||
      contenido?.fileName ||
      contenido?.react?.text ||
      contenido?.poll?.name ||
      "",
    120
  )
  const hacia = String(destino || "desconocido")
  escribir(
    `  ${ANSI.gris}${horaActual()}${ANSI.reset}  ${gradiente("➤ " + tipo, color)}  ${ANSI.bold}${instancia}${ANSI.reset} ${ANSI.gris}→ ${hacia}${ANSI.reset}${detalle ? `  ${detalle}` : ""}`
  )
}

export function logComando({ instancia, origen, usuario, comando, argumentos }) {
  const filas = [
    ["HORA", horaActual()],
    ["INSTANCIA", `${ANSI.bold}${instancia}${ANSI.reset}`],
    ["ORIGEN", origen],
    ["USUARIO", usuario],
    ["COMANDO", `${neon(comando, ANSI.magenta)}`],
    ["ARGS", recortar(argumentos, 300) || `${ANSI.gris}(ninguno)${ANSI.reset}`]
  ]
  escribir("")
  escribir(bloque("COMANDO EJECUTADO", filas, ANSI.magenta))
}

export function logSubbot(instancia, mensaje) {
  escribir(`${ANSI.gris}[${horaActual()}]${ANSI.reset} ${gradiente("◈ SUB-BOT", ANSI.verde)} ${ANSI.bold}${instancia}${ANSI.reset} ${mensaje}`)
}

export function logSubbotDebug(instancia, mensaje) {
  if (!depuracionActiva()) return
  logSubbot(instancia, mensaje)
}

export function logCodigo(numero, codigo) {
  const filas = [
    ["HORA", horaActual()],
    ["NUMERO", `+${numero}`],
    ["CODIGO", `${neon(codigo, ANSI.amarillo)}`],
    ["VENCE", "60 segundos"]
  ]
  escribir("")
  escribir(bloque("CÓDIGO DE VINCULACIÓN", filas, ANSI.amarillo))
}

// Errores de red normales de WhatsApp/Baileys que no rompen nada.
// Se ignoran en los manejadores globales para no ensuciar la consola.
const RUIDO_BAILEYS = /bad-request|stream errored|connection closed|connection terminated|timed out|timeout|econnreset|epipe|enotfound|eai_again|socket|rate-overlimit|precondition|conflict/i

export function esErrorIgnorable(error) {
  const texto = `${error?.message || error || ""} ${error?.code || ""} ${error?.data || ""}`
  return RUIDO_BAILEYS.test(texto)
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
  escribir("")
  escribir(bloque("ERROR CONTROLADO", filas, ANSI.rojo))
}

// Arte ASCII de 3 filas para el cartel de bienvenida.
const ARTE_JUVIA = [
  "  ██ █ █ █ █ █  █ ▄▀█",
  "  ██ █ █ █ █ █  █ █▀█",
  "██   ▀ ▀  █ █  █ ▀ ▀"
]

// Cartel de bienvenida: se ve apenas arranca el proceso.
export function logBanner() {
  escribir("")
  for (const linea of ARTE_JUVIA) escribir(`  ${gradiente(linea, ANSI.magenta)}`)
  escribir(`      ${gradiente("▰▰▰  M D  ·  V 2  ▰▰▰", ANSI.cian)}`)
  escribir("")
}

// Aviso de que el bot ya está activo, con el número conectado.
export function logActivo({ numero, version, subbots }) {
  const filas = [
    ["HORA", horaActual()],
    ["ESTADO", `${neon("● ACTIVO", ANSI.verde)}`],
    ["NUMERO", numero ? `+${numero}` : "sin numero"],
    ["VERSION", String(version || "")],
    ["SUB-BOTS", String(subbots ?? 0)]
  ]
  escribir("")
  escribir(bloque("BOT ACTIVO", filas, ANSI.verde))
}

export function logArranque({ version, prefijos, comandos, subbots }) {
  const filas = [
    ["HORA", horaActual()],
    ["VERSION", version],
    ["PREFIJOS", prefijos],
    ["COMANDOS", String(comandos)],
    ["SUB-BOTS", String(subbots)],
    ["NODE", process.version],
    ["PLATAFORMA", `${process.platform} ${process.arch}`]
  ]
  escribir("")
  escribir(bloque("JUVIA INICIADO", filas, ANSI.verde))
}

export const colores = ANSI
