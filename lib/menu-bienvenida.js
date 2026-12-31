// Tarjeta de bienvenida del menú JuviaBot-MD dibujada con Canvas.
// Toma una imagen base local, recorta la foto de perfil del usuario en un
// círculo con borde celeste brillante y escribe su nombre debajo.
import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

// ========================= AJUSTES RÁPIDOS =========================
// Archivos (relativos a la carpeta del bot). Si la base no existe, el menú
// usa la imagen fija de siempre.
const BASE_REL = "media/menu-base.jpg"
const AVATAR_DEFECTO_REL = "media/default-avatar.jpg"
const MARCO_REL = "media/avatar-frame.jpg" // marco decorativo opcional

// Coordenadas y tamaño del círculo de la foto de perfil (en píxeles de la
// imagen base, que mide 1600x1600). Cambiá estos tres valores para mover o
// agrandar el círculo: X e Y son el centro, RADIO es la mitad del diámetro.
// Ahora está en la esquina inferior izquierda, sin tapar el título ni a Juvia.
const AVATAR_X = 215
const AVATAR_Y = 1350
const AVATAR_RADIO = 120

// Nombre del usuario debajo de la foto (centro horizontal y línea base).
const NOMBRE_X = AVATAR_X
const NOMBRE_Y = 1552
const NOMBRE_TAM = 46
const NOMBRE_MAX = 18

// Fecha del día (ej. "29 de Diciembre de 2026"), arriba a la derecha del todo.
const FECHA_X = 1070
const FECHA_Y = 66
const FECHA_TAM = 34

// Actividad del bot (uptime, ej. "Activo » 2h 15m"), justo debajo de la fecha.
const UPTIME_X = 1070
const UPTIME_Y = 134
const UPTIME_TAM = 28

// Colores del borde brillante y del texto.
const COLOR_BORDE = "#00d4ff"
const COLOR_BORDE_OSCURO = "#062a55"
const COLOR_NOMBRE = "#ffffff"
const COLOR_NOMBRE_BORDE = "#0b2a5b"

// Proporción del círculo interno del marco decorativo (205 de 368).
const MARCO_RADIO_INTERNO = 205 / 368
// ===================================================================

let canvasLib
let fuentesListas = false

async function cargarCanvas() {
  if (canvasLib !== undefined) return canvasLib
  try {
    canvasLib = await import("@napi-rs/canvas")
  } catch (e) {
    console.log(`[MENU-CARD] @napi-rs/canvas no disponible: ${String(e?.message || e).slice(0, 140)}`)
    canvasLib = null
  }
  return canvasLib
}

function registrarFuentes(canvas) {
  if (fuentesListas) return
  fuentesListas = true
  for (const archivo of ["Poppins-Bold.ttf", "Poppins-SemiBold.ttf", "Poppins-Regular.ttf"]) {
    const ruta = path.join(RAIZ, "assets", "fonts", archivo)
    if (!fs.existsSync(ruta)) continue
    try {
      const alias = archivo.includes("Bold") && !archivo.includes("Semi") ? "MenuCardBold" : archivo.includes("Semi") ? "MenuCardSemi" : "MenuCardRegular"
      canvas.GlobalFonts.registerFromPath(ruta, alias)
    } catch {}
  }
}

function buscarArchivo(relativa) {
  const candidatos = [
    path.isAbsolute(relativa) ? relativa : path.join(process.cwd(), relativa),
    path.join(RAIZ, relativa),
    path.join("/home/container", relativa)
  ]
  return candidatos.find((ruta) => fs.existsSync(ruta)) || ""
}

function fechaDelDia() {
  try {
    const partes = new Intl.DateTimeFormat("es-AR", {
      timeZone: "America/Argentina/Buenos_Aires",
      day: "numeric",
      month: "long",
      year: "numeric"
    }).formatToParts(new Date())
    const dato = (tipo) => partes.find((p) => p.type === tipo)?.value || ""
    const mes = dato("month")
    const mesBonito = mes ? mes.charAt(0).toUpperCase() + mes.slice(1) : ""
    return `${dato("day")} de ${mesBonito} de ${dato("year")}`.trim()
  } catch {
    return new Date().toLocaleDateString("es-AR")
  }
}

function uptimeDelBot() {
  const total = Math.max(0, Math.floor(process.uptime()))
  const dias = Math.floor(total / 86400)
  const horas = Math.floor((total % 86400) / 3600)
  const minutos = Math.floor((total % 3600) / 60)
  const segundos = total % 60
  if (dias > 0) return `${dias}d ${String(horas).padStart(2, "0")}h ${String(minutos).padStart(2, "0")}m`
  if (horas > 0) return `${horas}h ${minutos}m`
  if (minutos > 0) return `${minutos}m ${segundos}s`
  return `${segundos}s`
}

// Dibuja un texto dentro de una cápsula azul oscuro semitransparente.
function dibujarPildora(ctx, texto, x, y, tam) {
  ctx.save()
  ctx.font = `700 ${tam}px MenuCardBold`
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"
  const ancho = ctx.measureText(texto).width
  const padX = 26
  const alto = tam + 26
  const x0 = x - ancho / 2 - padX
  const y0 = y - alto / 2
  const radio = alto / 2
  ctx.beginPath()
  ctx.moveTo(x0 + radio, y0)
  ctx.lineTo(x0 + ancho + padX * 2 - radio, y0)
  ctx.arcTo(x0 + ancho + padX * 2, y0, x0 + ancho + padX * 2, y0 + alto, radio)
  ctx.arcTo(x0 + ancho + padX * 2, y0 + alto, x0, y0 + alto, radio)
  ctx.arcTo(x0, y0 + alto, x0, y0, radio)
  ctx.arcTo(x0, y0, x0 + ancho + padX * 2, y0, radio)
  ctx.closePath()
  ctx.fillStyle = "rgba(6, 30, 70, 0.66)"
  ctx.fill()
  ctx.shadowColor = COLOR_BORDE
  ctx.shadowBlur = 10
  ctx.strokeStyle = COLOR_BORDE
  ctx.lineWidth = 2.5
  ctx.stroke()
  ctx.shadowBlur = 0
  ctx.fillStyle = "#ffffff"
  ctx.fillText(texto, x, y + 1)
  ctx.restore()
}

function recortarNombre(nombre) {
  const limpio = String(nombre || "").replace(/\s+/g, " ").trim()
  if (!limpio) return "Usuario"
  return limpio.length > NOMBRE_MAX ? `${limpio.slice(0, NOMBRE_MAX - 1)}…` : limpio
}

// Descarga la foto de perfil de WhatsApp. Devuelve Buffer o null.
async function bajarAvatar(sock, jid, numero) {
  if (!sock) return null
  const candidatos = [jid, numero ? `${String(numero).replace(/[^0-9]/g, "")}@s.whatsapp.net` : ""]
    .map((v) => String(v || "").trim())
    .filter(Boolean)
  for (const candidato of [...new Set(candidatos)]) {
    try {
      const url = await Promise.race([
        sock.profilePictureUrl(candidato, "image"),
        new Promise((_, rechazar) => setTimeout(() => rechazar(new Error("timeout")), 6000))
      ])
      if (!url) continue
      const respuesta = await fetch(url, { signal: AbortSignal.timeout(8000) })
      if (!respuesta.ok) continue
      const datos = Buffer.from(await respuesta.arrayBuffer())
      if (datos.length > 200) return datos
    } catch {}
  }
  return null
}

async function cargarImagen(canvas, fuente) {
  if (!fuente) return null
  try {
    return await canvas.loadImage(fuente)
  } catch {
    return null
  }
}

// Dibuja una imagen ocupando todo el círculo (recorte tipo "cover").
function dibujarEnCirculo(ctx, imagen, x, y, radio) {
  const lado = radio * 2
  const escala = Math.max(lado / imagen.width, lado / imagen.height)
  const w = imagen.width * escala
  const h = imagen.height * escala
  ctx.save()
  ctx.beginPath()
  ctx.arc(x, y, radio, 0, Math.PI * 2)
  ctx.closePath()
  ctx.clip()
  ctx.drawImage(imagen, x - w / 2, y - h / 2, w, h)
  ctx.restore()
}

/**
 * Genera la imagen de bienvenida del menú.
 * @param {object} opciones
 * @param {object} opciones.sock       Socket de Baileys (para la foto de perfil).
 * @param {string} opciones.jid        JID del usuario que pidió el menú.
 * @param {string} opciones.nombre     Nombre visible (pushName).
 * @returns {Promise<Buffer|null>} JPEG listo para enviar, o null si falla.
 */
export async function generarTarjetaMenu({ sock, jid, nombre, numero } = {}) {
  const canvas = await cargarCanvas()
  if (!canvas) return null
  registrarFuentes(canvas)

  const rutaBase = buscarArchivo(BASE_REL)
  if (!rutaBase) return null

  try {
    const base = await cargarImagen(canvas, rutaBase)
    if (!base) return null

    const ancho = base.width || 735
    const alto = base.height || 490
    const lienzo = canvas.createCanvas(ancho, alto)
    const ctx = lienzo.getContext("2d")
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = "high"

    // 1. Fondo con el personaje de Juvia.
    ctx.drawImage(base, 0, 0, ancho, alto)

    // 2. Foto de perfil del BOT (no la del usuario que pide el menú): en el
    //    oficial la del oficial, en el sub-bot la del sub-bot. Se toma del
    //    socket de la conexión que está enviando el menú.
    const botNumero = String(sock?.user?.id || "").split(":")[0].replace(/[^0-9]/g, "")
    const avatarBuffer = (await bajarAvatar(sock, sock?.user?.id, botNumero)) || null
    let avatar = avatarBuffer ? await cargarImagen(canvas, avatarBuffer) : null
    if (!avatar) {
      const rutaDefecto = buscarArchivo(AVATAR_DEFECTO_REL)
      if (rutaDefecto) avatar = await cargarImagen(canvas, rutaDefecto)
    }
    if (!avatar) {
      // Último recurso: círculo celeste con la inicial del usuario.
      const marcador = canvas.createCanvas(AVATAR_RADIO * 2, AVATAR_RADIO * 2)
      const mctx = marcador.getContext("2d")
      const grad = mctx.createLinearGradient(0, 0, marcador.width, marcador.height)
      grad.addColorStop(0, "#2aa8ff")
      grad.addColorStop(1, "#0b4a8f")
      mctx.fillStyle = grad
      mctx.fillRect(0, 0, marcador.width, marcador.height)
      mctx.fillStyle = "#ffffff"
      mctx.font = `700 ${Math.floor(AVATAR_RADIO * 1.1)}px MenuCardBold`
      mctx.textAlign = "center"
      mctx.textBaseline = "middle"
      mctx.fillText((recortarNombre(nombre)[0] || "J").toUpperCase(), AVATAR_RADIO, AVATAR_RADIO + 4)
      avatar = marcador
    }

    // 3. Marco decorativo (si existe), detrás de la foto. Se dibuja con
    // mezcla "screen" para que el fondo negro del JPG desaparezca.
    const rutaMarco = buscarArchivo(MARCO_REL)
    if (rutaMarco) {
      const marco = await cargarImagen(canvas, rutaMarco)
      if (marco) {
        const medio = AVATAR_RADIO / MARCO_RADIO_INTERNO
        ctx.save()
        ctx.globalCompositeOperation = "screen"
        ctx.drawImage(marco, AVATAR_X - medio, AVATAR_Y - medio, medio * 2, medio * 2)
        ctx.restore()
      }
    }

    // 4. Sombra suave y foto recortada en círculo.
    ctx.save()
    ctx.shadowColor = "rgba(0, 0, 0, 0.55)"
    ctx.shadowBlur = 20
    ctx.shadowOffsetY = 6
    ctx.fillStyle = "#0b2a5b"
    ctx.beginPath()
    ctx.arc(AVATAR_X, AVATAR_Y, AVATAR_RADIO, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
    dibujarEnCirculo(ctx, avatar, AVATAR_X, AVATAR_Y, AVATAR_RADIO)

    // 5. Borde brillante celeste alrededor de la foto.
    ctx.save()
    ctx.shadowColor = COLOR_BORDE
    ctx.shadowBlur = 16
    ctx.strokeStyle = COLOR_BORDE
    ctx.lineWidth = 5
    ctx.beginPath()
    ctx.arc(AVATAR_X, AVATAR_Y, AVATAR_RADIO, 0, Math.PI * 2)
    ctx.stroke()
    ctx.restore()
    // Línea interna oscura para dar contraste al borde.
    ctx.strokeStyle = COLOR_BORDE_OSCURO
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.arc(AVATAR_X, AVATAR_Y, AVATAR_RADIO - 2, 0, Math.PI * 2)
    ctx.stroke()

    // 6. Fecha del día y actividad del bot arriba, sin tapar el logo ni el título.
    dibujarPildora(ctx, fechaDelDia(), FECHA_X, FECHA_Y, FECHA_TAM)
    dibujarPildora(ctx, `Activo » ${uptimeDelBot()}`, UPTIME_X, UPTIME_Y, UPTIME_TAM)

    // 7. Nombre del usuario debajo de la foto.
    const texto = recortarNombre(nombre)
    ctx.save()
    ctx.font = `700 ${NOMBRE_TAM}px MenuCardBold`
    ctx.textAlign = "center"
    ctx.textBaseline = "alphabetic"
    ctx.lineJoin = "round"
    ctx.lineWidth = 5
    ctx.strokeStyle = COLOR_NOMBRE_BORDE
    ctx.shadowColor = "rgba(0, 0, 0, 0.45)"
    ctx.shadowBlur = 8
    ctx.strokeText(texto, NOMBRE_X, NOMBRE_Y)
    ctx.shadowBlur = 0
    ctx.fillStyle = COLOR_NOMBRE
    ctx.fillText(texto, NOMBRE_X, NOMBRE_Y)
    ctx.restore()

    return lienzo.toBuffer("image/jpeg", 90)
  } catch (e) {
    console.log(`[MENU-CARD] falló el dibujo de la tarjeta: ${String(e?.message || e).slice(0, 140)}`)
    return null
  }
}
