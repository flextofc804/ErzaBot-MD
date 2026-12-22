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

// Ancho interior del recuadro (sin los bordes). Total: 64 columnas.
const ANCHO = 62
const ANCHO_ETIQUETA = 10
const ANCHO_VALOR = ANCHO - ANCHO_ETIQUETA - 3
const ANSI_RE = /\u001b\[[0-9;]*m/g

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

function longitudVisible(texto) {
  return String(texto ?? "").replace(ANSI_RE, "").length
}

function rellenar(texto, ancho) {
  return texto + " ".repeat(Math.max(0, ancho - longitudVisible(texto)))
}

// Corta una palabra larga (con o sin códigos ANSI) en trozos visibles.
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
        actual = actual ? `${actual} ${palabra}` : palabra
        largo += actual ? (largo > 0 ? 1 : 0) + vis : vis
      }
    }
    if (actual) lineas.push(actual)
  }
  return lineas.length ? lineas : [""]
}

function fila(etiqueta, valor, color) {
  const etiquetaLimpia = String(etiqueta || "").toUpperCase().padEnd(ANCHO_ETIQUETA)
  const lineasValor = envolver(valor, ANCHO_VALOR)
  return lineasValor.map((linea, i) => {
    const izq = i === 0 ? `${ANSI.gris}${ANSI.bold}${etiquetaLimpia}${ANSI.reset}` : " ".repeat(ANCHO_ETIQUETA)
    return `${color}│${ANSI.reset} ${izq} ${rellenar(linea, ANCHO_VALOR)} ${color}│${ANSI.reset}`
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
  const izquierda = `${color}◆${ANSI.reset} ${color}${ANSI.bold}${String(titulo || "").toUpperCase()}${ANSI.reset}`
  const izquierdaVis = 2 + String(titulo || "").length
  const horaVis = longitudVisible(hora)
  const anchoCabecera = ANCHO - 2
  const espacio = Math.max(1, anchoCabecera - izquierdaVis - (hora ? horaVis : 0))
  const cabecera = hora
    ? `${izquierda}${" ".repeat(espacio)}${ANSI.gris}${hora}${ANSI.reset}`
    : `${izquierda}${" ".repeat(espacio)}`
  const partes = []
  partes.push(`${color}╭${"─".repeat(ANCHO)}╮${ANSI.reset}`)
  partes.push(`${color}│${ANSI.reset} ${rellenar(cabecera, anchoCabecera)} ${color}│${ANSI.reset}`)
  partes.push(`${color}├${"─".repeat(ANCHO)}┤${ANSI.reset}`)
  for (const [etiqueta, valor] of cuerpo) partes.push(...fila(etiqueta, valor, color))
  partes.push(`${color}╰${"─".repeat(ANCHO)}╯${ANSI.reset}`)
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
    ["USUARIO", usuario],
    ["TIPO", `${color}${ANSI.bold}● ${tipo}${ANSI.reset}`],
    ["CONTENIDO", recortar(texto || "[multimedia sin texto]", 500)]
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
    `${ANSI.gris}[${horaActual()}]${ANSI.reset} ${ANSI.verde}${ANSI.bold}➤${ANSI.reset} ${ANSI.bold}${instancia}${ANSI.reset} ${ANSI.gris}→ ${hacia}${ANSI.reset} ${color}${ANSI.bold}● ${tipo}${ANSI.reset}${detalle ? ` ${ANSI.gris}${detalle}${ANSI.reset}` : ""}`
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
  escribir("")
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
  escribir("")
  escribir(bloque("CÓDIGO DE VINCULACIÓN", filas, ANSI.amarillo))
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

// Cartel de bienvenida: se ve apenas arranca el proceso.
export function logBanner() {
  const ancho = 40
  const linea = "─".repeat(ancho)
  const titulo = "ERZABOT-MD V2"
  const padIzq = Math.floor((ancho - titulo.length) / 2)
  const padDer = ancho - titulo.length - padIzq
  escribir("")
  escribir(`${ANSI.magenta}${ANSI.bold}╭${linea}╮${ANSI.reset}`)
  escribir(`${ANSI.magenta}${ANSI.bold}│${" ".repeat(padIzq)}${ANSI.reset}${ANSI.blanco}${ANSI.bold}${titulo}${ANSI.reset}${ANSI.magenta}${ANSI.bold}${" ".repeat(padDer)}│${ANSI.reset}`)
  escribir(`${ANSI.magenta}${ANSI.bold}╰${linea}╯${ANSI.reset}`)
  escribir("")
}

// Aviso de que el bot ya está activo, con el número conectado.
export function logActivo({ numero, version, subbots }) {
  const filas = [
    ["ESTADO", `${ANSI.verde}${ANSI.bold}● ACTIVO${ANSI.reset}`],
    ["NUMERO", numero ? `+${numero}` : "sin numero"],
    ["VERSION", String(version || "")],
    ["SUB-BOTS", String(subbots ?? 0)],
    ["HORA", horaActual()]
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
  escribir(bloque("ERZABOT INICIADO", filas, ANSI.verde))
}

export const colores = ANSI
