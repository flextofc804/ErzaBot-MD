// Imagen del menú dibujada con Canvas a partir de los comandos REALES que el
// bot tiene cargados (lib/handler.js). No hay lista de comandos escrita a mano
// en la imagen: si se agrega, cambia o borra un comando, se redibuja sola.
//
// Uso:
//   import { generarImagenMenu } from "./menu-imagen.js"
//   const png = await generarImagenMenu("descargas", { prefijo: "." }) // Buffer | null
//
// Si @napi-rs/canvas no está instalado, devuelve null y el menú sigue usando
// las imágenes fijas de media/menus/.

import fs from "fs"
import path from "path"
import crypto from "crypto"
import { fileURLToPath } from "url"
import { MAX_PIXELES_CANVAS } from "./semaforo-pesado.js"
import { menuCategories } from "../menus.js"
import { catalogoComandos } from "./handler.js"
import { PREFIJO } from "../config.js"

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const CARPETA_CACHE = path.join(RAIZ, "assets", "menu-auto")
const CARPETA_FUENTES = path.join(RAIZ, "assets", "fonts")
const ANCHO = 1080
const PAD = 54
const ALTO_FILA = 66
const VERSION_DISENO = 3

let canvasLib
let fuentesListas = false
const memoria = new Map()

async function cargarCanvas() {
  if (canvasLib !== undefined) return canvasLib
  try {
    canvasLib = await import("@napi-rs/canvas")
  } catch (e) {
    console.log(`[MENU-IMG] @napi-rs/canvas no disponible: ${String(e?.message || e).slice(0, 140)}`)
    canvasLib = null
  }
  return canvasLib
}

function registrarFuentes(canvas) {
  if (fuentesListas) return
  fuentesListas = true
  const fuentes = [
    ["MenuRegular", "Poppins-Regular.ttf"],
    ["MenuSemi", "Poppins-SemiBold.ttf"],
    ["MenuBold", "Poppins-Bold.ttf"]
  ]
  for (const [alias, archivo] of fuentes) {
    const ruta = path.join(CARPETA_FUENTES, archivo)
    if (!fs.existsSync(ruta)) continue
    try {
      canvas.GlobalFonts.registerFromPath(ruta, alias)
    } catch (e) {
      console.log(`[MENU-IMG] no pude cargar la fuente ${archivo}: ${String(e?.message || e).slice(0, 100)}`)
    }
  }
}

function limpiarEmoji(texto) {
  return String(texto || "")
    .replace(/[\p{Extended_Pictographic}\uFE0F\u200D\u20E3]/gu, "")
    .replace(/\s+/g, " ")
    .trim()
}

function normalizarPrefijo(valor) {
  const p = String(valor || ".").trim()
  return p || "."
}

// Descripciones lindas que ya están escritas en menus.js (si existen). Los
// nombres y la existencia de cada comando salen igual del registro real.
const descripcionesMenu = new Map()
for (const categoria of Object.values(menuCategories)) {
  for (const seccion of categoria.sections || []) {
    for (const item of seccion.items || []) {
      const nombre = String(item?.cmd || "").trim().toLowerCase()
      const desc = String(item?.desc || "").replace(/\s+/g, " ").trim()
      if (!nombre || !desc) continue
      const base = nombre.split(/\s+/)[0]
      if (!descripcionesMenu.has(nombre)) descripcionesMenu.set(nombre, desc)
      if (!descripcionesMenu.has(base)) descripcionesMenu.set(base, desc)
      for (const alias of item.aliases || []) {
        const a = String(alias || "").trim().toLowerCase()
        if (a && !descripcionesMenu.has(a)) descripcionesMenu.set(a, desc)
      }
    }
  }
}

function descripcionDe(plugin) {
  for (const nombre of plugin.command || []) {
    const desc = descripcionesMenu.get(String(nombre || "").toLowerCase())
    if (desc) return desc
  }
  const cruda = String(plugin.description || "").replace(/\s+/g, " ").trim()
  // Los comandos migrados traen una descripción técnica que no sirve en el menú.
  if (!cruda || /^migrado de index-legacy/i.test(cruda)) return ""
  return cruda
}

// Qué categorías reales del registro entran en cada menú.
const EXTRAS_ADMIN = new Set(["warn", "warns", "delwarn", "setwarnlimit", "bot", "economy", "gacha", "nsfw", "testwelcome"])
const EXTRAS_OWNER = new Set(["givechar", "giveallharem", "deletewaifu", "setclaimmsg", "delclaimmsg", "ytdebug", "menufoto"])
const esUno = (nombre) => /^uno/.test(nombre)

function pertenece(clave, plugin) {
  const nombre = String(plugin.command?.[0] || "").toLowerCase()
  const cat = String(plugin.category || "").toLowerCase()
  switch (clave) {
    case "owner":
      return cat === "owner" || cat === "admin" || plugin.owner === true || EXTRAS_OWNER.has(nombre)
    case "economia":
      return cat === "economia"
    case "stickers":
      return cat === "stickers"
    case "gacha":
      return cat === "gacha"
    case "descargas":
      return cat === "descargas"
    case "perfil":
      return cat === "perfil"
    case "subbots":
      return cat === "subbots"
    case "admin":
      return cat === "grupos" || (cat === "utilidades" && EXTRAS_ADMIN.has(nombre))
    case "utilidades":
      return cat === "utilidades" && !EXTRAS_ADMIN.has(nombre) && nombre !== "ani" && !esUno(nombre)
    case "reacciones":
      return cat === "reacciones"
    case "uno":
      return cat === "utilidades" && esUno(nombre)
    case "anime":
      return nombre === "ani"
    default:
      return cat === clave
  }
}

// Lista que se dibuja: nombre real, alias reales y descripción.
export function comandosDeMenu(clave) {
  const plugins = catalogoComandos()
  const vistos = new Set()
  const items = []
  for (const plugin of plugins) {
    const nombre = String(plugin.command?.[0] || "").trim().toLowerCase()
    if (!nombre || vistos.has(nombre) || !pertenece(clave, plugin)) continue
    vistos.add(nombre)
    const aliases = (plugin.command || [])
      .slice(1)
      .map((a) => String(a || "").trim().toLowerCase())
      .filter((a) => a && a !== nombre && a.length <= 14)
      .slice(0, 2)
    items.push({ nombre, aliases, desc: descripcionDe(plugin) })
  }
  items.sort((a, b) => a.nombre.localeCompare(b.nombre, "es"))
  return items
}

function buscarFondo() {
  for (const nombre of ["menu.jpg", "menu.png", "menu2.png", "menu-navidad.jpg"]) {
    for (const ruta of [path.join(RAIZ, nombre), path.join(process.cwd(), nombre)]) {
      if (fs.existsSync(ruta)) return ruta
    }
  }
  return ""
}

function truncar(ctx, texto, max) {
  const t = String(texto || "")
  if (!t || ctx.measureText(t).width <= max) return t
  let corte = t
  while (corte.length > 1 && ctx.measureText(corte + "…").width > max) corte = corte.slice(0, -1)
  return corte.trimEnd() + "…"
}

function dibujar(canvas, { titulo, items, prefijo, fondo }) {
  let columnas = items.length > 12 ? 2 : 1
  while (columnas < 4 && Math.ceil(items.length / columnas) * ALTO_FILA > 3500) columnas += 1
  const porColumna = Math.max(1, Math.ceil(items.length / columnas))
  const altoCabecera = 230
  const altoPie = 92
  const alto = Math.max(900, PAD + altoCabecera + porColumna * ALTO_FILA + altoPie)
  const altoMax = Math.floor(MAX_PIXELES_CANVAS / ANCHO)
  const altoFinal = Math.min(alto, altoMax)
  const lienzo = canvas.createCanvas(ANCHO, altoFinal)
  const ctx = lienzo.getContext("2d")

  // Fondo: la ilustración del menú, cubriendo todo el lienzo.
  if (fondo) {
    const escala = Math.max(ANCHO / fondo.width, alto / fondo.height)
    const w = fondo.width * escala
    const h = fondo.height * escala
    ctx.drawImage(fondo, (ANCHO - w) / 2, (alto - h) / 2, w, h)
  } else {
    const base = ctx.createLinearGradient(0, 0, ANCHO, alto)
    base.addColorStop(0, "#1a0f2b")
    base.addColorStop(1, "#0c0716")
    ctx.fillStyle = base
    ctx.fillRect(0, 0, ANCHO, alto)
  }

  // Oscurecido para que el texto se lea bien sobre cualquier fondo.
  const sombra = ctx.createLinearGradient(0, 0, 0, alto)
  sombra.addColorStop(0, "rgba(11,6,20,0.84)")
  sombra.addColorStop(0.4, "rgba(11,6,20,0.88)")
  sombra.addColorStop(1, "rgba(7,4,14,0.95)")
  ctx.fillStyle = sombra
  ctx.fillRect(0, 0, ANCHO, alto)

  // Luces de color suaves en las esquinas.
  const luz1 = ctx.createRadialGradient(ANCHO - 80, 40, 10, ANCHO - 80, 40, 460)
  luz1.addColorStop(0, "rgba(255,105,180,0.22)")
  luz1.addColorStop(1, "rgba(255,105,180,0)")
  ctx.fillStyle = luz1
  ctx.fillRect(0, 0, ANCHO, alto)
  const luz2 = ctx.createRadialGradient(60, alto - 60, 10, 60, alto - 60, 420)
  luz2.addColorStop(0, "rgba(120,120,255,0.18)")
  luz2.addColorStop(1, "rgba(120,120,255,0)")
  ctx.fillStyle = luz2
  ctx.fillRect(0, 0, ANCHO, alto)

  // Borde interior fino.
  ctx.strokeStyle = "rgba(255,255,255,0.14)"
  ctx.lineWidth = 2
  ctx.strokeRect(22, 22, ANCHO - 44, alto - 44)

  // Cabecera: marca, título y cantidad de comandos.
  ctx.textBaseline = "alphabetic"
  ctx.fillStyle = "#9fdcff"
  ctx.beginPath()
  ctx.arc(PAD + 7, PAD + 16, 7, 0, Math.PI * 2)
  ctx.fill()
  ctx.font = '600 24px MenuSemi'
  ctx.fillStyle = "#cdefff"
  ctx.fillText("JUVIABOT-MD", PAD + 26, PAD + 25)

  ctx.font = '400 22px MenuRegular'
  ctx.fillStyle = "rgba(255,255,255,0.62)"
  ctx.textAlign = "right"
  ctx.fillText(items.length === 1 ? "1 comando" : `${items.length} comandos`, ANCHO - PAD, PAD + 24)

  let tamTitulo = 72
  ctx.font = `700 ${tamTitulo}px MenuBold`
  const maxTitulo = ANCHO - PAD * 2
  while (tamTitulo > 40 && ctx.measureText(titulo).width > maxTitulo) {
    tamTitulo -= 4
    ctx.font = `700 ${tamTitulo}px MenuBold`
  }
  ctx.textAlign = "left"
  ctx.fillStyle = "#ffffff"
  ctx.fillText(titulo, PAD, PAD + 108)

  const barra = ctx.createLinearGradient(PAD, 0, PAD + 170, 0)
  barra.addColorStop(0, "#5fb8ff")
  barra.addColorStop(1, "rgba(255,111,181,0)")
  ctx.fillStyle = barra
  ctx.fillRect(PAD, PAD + 132, 170, 6)

  ctx.font = '400 21px MenuRegular'
  ctx.fillStyle = "rgba(255,255,255,0.6)"
  ctx.fillText("Comandos disponibles", PAD, PAD + 176)

  // Lista de comandos en columnas.
  const anchoUtil = ANCHO - PAD * 2
  const separacion = 34
  const anchoCol = (anchoUtil - separacion * (columnas - 1)) / columnas
  const inicioY = PAD + altoCabecera

  items.forEach((item, indice) => {
    const col = Math.floor(indice / porColumna)
    const fila = indice % porColumna
    const x = PAD + col * (anchoCol + separacion)
    const y = inicioY + fila * ALTO_FILA

    ctx.fillStyle = "#7fd4ff"
    ctx.beginPath()
    ctx.arc(x + 6, y + 13, 4, 0, Math.PI * 2)
    ctx.fill()

    const comando = `${prefijo}${item.nombre}`
    ctx.font = '700 26px MenuBold'
    ctx.fillStyle = "#ffffff"
    const anchoComando = ctx.measureText(comando).width
    ctx.fillText(comando, x + 22, y + 22)

    if (item.aliases.length) {
      ctx.font = '400 17px MenuRegular'
      ctx.fillStyle = "rgba(190,230,255,0.72)"
      const espacio = anchoCol - 22 - anchoComando - 12
      if (espacio > 70) {
        ctx.fillText(truncar(ctx, `· ${item.aliases.join(" · ")}`, espacio), x + 22 + anchoComando + 10, y + 22)
      }
    }

    if (item.desc) {
      ctx.font = '400 18px MenuRegular'
      ctx.fillStyle = "rgba(232,224,244,0.8)"
      ctx.fillText(truncar(ctx, item.desc, anchoCol - 24), x + 22, y + 48)
    }
  })

  // Pie.
  const lineaY = alto - 62
  ctx.fillStyle = "rgba(255,255,255,0.14)"
  ctx.fillRect(PAD, lineaY, anchoUtil, 1)
  ctx.font = '400 21px MenuRegular'
  ctx.fillStyle = "rgba(255,255,255,0.66)"
  ctx.textAlign = "left"
  ctx.fillText(`${prefijo}menu  ›  volver al inicio`, PAD, alto - 30)
  ctx.fillStyle = "#cdefff"
  ctx.textAlign = "right"
  ctx.fillText("JuviaBot-MD", ANCHO - PAD, alto - 30)

  return lienzo.toBuffer("image/jpeg", 90)
}

// Miniatura cuadrada de una imagen de menú (para la vista previa del link en
// WhatsApp): la imagen completa se ve centrada sobre un fondo de la misma
// imagen desenfocado y oscurecido. JPEG liviano de 300x300 por defecto. Si
// algo falla devuelve la misma imagen que recibió.
export async function miniaturaMenu(buffer, opciones = {}) {
  if (!buffer) return null
  const lado = Number(opciones?.lado) || 300
  const calidad = Number(opciones?.calidad) || 78
  const canvas = await cargarCanvas()
  if (!canvas) return buffer
  try {
    const img = await canvas.loadImage(buffer)
    const w = img.width || ANCHO
    const h = img.height || ANCHO
    const lienzo = canvas.createCanvas(lado, lado)
    const ctx = lienzo.getContext("2d")
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = "high"
    // Fondo: la misma imagen cubriendo el cuadrado, desenfocada y oscurecida.
    const escalaFondo = Math.max(lado / w, lado / h)
    const fw = w * escalaFondo
    const fh = h * escalaFondo
    try {
      ctx.filter = "blur(8px)"
    } catch {}
    ctx.drawImage(img, (lado - fw) / 2, (lado - fh) / 2, fw, fh)
    try {
      ctx.filter = "none"
    } catch {}
    ctx.fillStyle = "rgba(10,6,18,0.55)"
    ctx.fillRect(0, 0, lado, lado)
    // Imagen completa centrada, sin recortar.
    const escala = Math.min(lado / w, lado / h)
    const iw = w * escala
    const ih = h * escala
    ctx.drawImage(img, (lado - iw) / 2, (lado - ih) / 2, iw, ih)
    return lienzo.toBuffer("image/jpeg", calidad)
  } catch {
    return buffer
  }
}

export async function generarImagenMenu(clave, opciones = {}) {
  const categoria = menuCategories[clave]
  if (!categoria) return null
  const items = comandosDeMenu(clave)
  if (!items.length) return null

  const canvas = await cargarCanvas()
  if (!canvas) return null
  registrarFuentes(canvas)

  const prefijo = normalizarPrefijo(opciones?.prefijo ?? PREFIJO)
  const titulo = limpiarEmoji(categoria.title || clave) || String(clave).toUpperCase()
  const fondoRuta = buscarFondo()
  let fondoMtime = 0
  try {
    if (fondoRuta) fondoMtime = fs.statSync(fondoRuta).mtimeMs
  } catch {}

  const hash = crypto
    .createHash("sha1")
    .update(JSON.stringify({ v: VERSION_DISENO, clave, titulo, prefijo, items, fondoMtime }))
    .digest("hex")
    .slice(0, 12)

  const previa = memoria.get(clave)
  if (previa && previa.hash === hash) return previa.buffer

  try {
    fs.mkdirSync(CARPETA_CACHE, { recursive: true })
  } catch {}
  const archivo = path.join(CARPETA_CACHE, `${clave}-${hash}.jpg`)
  let buffer = null
  try {
    if (fs.existsSync(archivo)) buffer = fs.readFileSync(archivo)
  } catch {
    buffer = null
  }

  if (!buffer) {
    let fondo = null
    if (fondoRuta) {
      try {
        fondo = await canvas.loadImage(fondoRuta)
      } catch {
        fondo = null
      }
    }
    buffer = dibujar(canvas, { titulo, items, prefijo, fondo })
    try {
      fs.writeFileSync(archivo, buffer)
    } catch (e) {
      console.log(`[MENU-IMG] no pude guardar la caché: ${String(e?.message || e).slice(0, 120)}`)
    }
  }

  // Borrar imágenes viejas de esta misma categoría.
  try {
    for (const nombre of fs.readdirSync(CARPETA_CACHE)) {
      if (nombre.startsWith(`${clave}-`) && /\.[a-z]+$/.test(nombre) && nombre !== `${clave}-${hash}.jpg`) {
        try {
          fs.unlinkSync(path.join(CARPETA_CACHE, nombre))
        } catch {}
      }
    }
  } catch {}

  memoria.set(clave, { hash, buffer })
  return buffer
}
