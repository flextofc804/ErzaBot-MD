// Tarjetas de BIENVENIDA y PERFIL dibujadas con Canvas sobre las plantillas
// oficiales de JuviaBot-MD. Las coordenadas están en píxeles del diseño
// original y se escalan con el tamaño real de la plantilla.
import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"
import { personajesGacha } from "../plugins/gacha/personajes.js"

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

const PLANTILLA_BIENVENIDA = "media/plantilla-bienvenida.jpg"
const PLANTILLA_PERFIL = "media/plantilla-perfil.jpg"
const AVATAR_DEFECTO = "media/default-avatar.jpg"

// Diseño original de cada plantilla y factor de escala uniforme.
const DISENO_BIENVENIDA = { ancho: 2096, alto: 1184 }
const DISENO_PERFIL = { ancho: 1152, alto: 2016 }

// Barra de XP ya dibujada en la plantilla de perfil (píxeles del diseño).
// "cobertura" tapa la barra original y su punto brillante antes de pintar.
const BARRA_XP = {
  x: 268,
  y: 1186,
  ancho: 240,
  alto: 20,
  cobertura: { x: 252, y: 1172, ancho: 306, alto: 44 }
}

// Interior del marco cuadrado del favorito (medido en la plantilla real).
// El borde brillante queda afuera: x≈114..490, y≈1338..1715.
const FAVORITO_CUADRO = { x: 114, y: 1338, ancho: 376, alto: 377, radio: 24 }
const FAVORITO_TEXTO_X = 540
const FAVORITO_TEXTO_ANCHO = 500

const SOMBRA_AZUL = "rgba(0, 20, 70, 0.85)"

let canvasLib
let fuentesListas = false

async function cargarCanvas() {
  if (canvasLib !== undefined) return canvasLib
  try {
    canvasLib = await import("@napi-rs/canvas")
  } catch (e) {
    console.log(`[PLANTILLA] @napi-rs/canvas no disponible: ${String(e?.message || e).slice(0, 140)}`)
    canvasLib = null
  }
  return canvasLib
}

function registrarFuentes(canvas) {
  if (fuentesListas) return
  fuentesListas = true
  const fuentes = [
    ["PlantillaBold", "Poppins-Bold.ttf"],
    ["PlantillaSemi", "Poppins-SemiBold.ttf"],
    ["PlantillaRegular", "Poppins-Regular.ttf"]
  ]
  for (const [alias, archivo] of fuentes) {
    const ruta = path.join(RAIZ, "assets", "fonts", archivo)
    if (!fs.existsSync(ruta)) continue
    try {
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

async function cargarImagen(canvas, fuente) {
  if (!fuente) return null
  try {
    if (Buffer.isBuffer(fuente)) return await canvas.loadImage(fuente)
    const texto = String(fuente)
    if (/^https?:\/\//i.test(texto)) {
      const respuesta = await fetch(texto, { signal: AbortSignal.timeout(8000) })
      if (!respuesta.ok) return null
      const datos = Buffer.from(await respuesta.arrayBuffer())
      return await canvas.loadImage(datos)
    }
    return await canvas.loadImage(texto)
  } catch {
    return null
  }
}

async function bajarAvatar(sock, jid) {
  if (!sock || !jid) return null
  const numero = String(jid).split("@")[0].split(":")[0].replace(/[^0-9]/g, "")
  const candidatos = [jid, numero ? `${numero}@s.whatsapp.net` : ""].filter(Boolean)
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

// Dibuja una imagen recortada (cover, centrada) dentro de un rectángulo
// redondeado, sin salirse del área.
function dibujarEnRectangulo(ctx, imagen, x, y, w, h, radio) {
  const escala = Math.max(w / imagen.width, h / imagen.height)
  const iw = imagen.width * escala
  const ih = imagen.height * escala
  ctx.save()
  if (radio > 0) {
    const r = Math.min(radio, w / 2, h / 2)
    ctx.beginPath()
    ctx.moveTo(x + r, y)
    ctx.arcTo(x + w, y, x + w, y + h, r)
    ctx.arcTo(x + w, y + h, x, y + h, r)
    ctx.arcTo(x, y + h, x, y, r)
    ctx.arcTo(x, y, x + w, y, r)
    ctx.closePath()
    ctx.clip()
  }
  ctx.drawImage(imagen, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih)
  ctx.restore()
}

// Escribe un texto con alineación horizontal (center/left/right), centrado
// verticalmente en cy, achicando la letra hasta que entre en maxAncho.
function dibujarTexto(ctx, texto, cx, cy, opciones = {}) {
  const {
    maxAncho = 400,
    tamMax = 48,
    tamMin = 16,
    familia = "PlantillaBold",
    color = "#ffffff",
    sombra = true,
    alfa = 1,
    alinear = "center"
  } = opciones
  const limpio = String(texto ?? "").replace(/\s+/g, " ").trim()
  if (!limpio) return
  let tam = tamMax
  ctx.save()
  ctx.textAlign = alinear
  ctx.textBaseline = "middle"
  while (tam > tamMin) {
    ctx.font = `700 ${Math.round(tam)}px ${familia}`
    if (ctx.measureText(limpio).width <= maxAncho) break
    tam -= 1
  }
  ctx.font = `700 ${Math.round(tam)}px ${familia}`
  // Si ni al tamaño mínimo entra, recorta con puntos suspensivos.
  let visible = limpio
  if (ctx.measureText(visible).width > maxAncho) {
    while (visible.length > 1 && ctx.measureText(`${visible}…`).width > maxAncho) {
      visible = visible.slice(0, -1).trimEnd()
    }
    visible = `${visible}…`
  }
  ctx.globalAlpha = alfa
  if (sombra) {
    ctx.shadowColor = SOMBRA_AZUL
    ctx.shadowBlur = 10
    ctx.shadowOffsetY = 3
  }
  ctx.fillStyle = color
  ctx.fillText(visible, cx, cy)
  ctx.restore()
}

// Fila título chiquito + dato grande, centrada en cx, con líneas base
// centradas en las coordenadas y indicadas.
function dibujarCaja(ctx, cx, yTitulo, yDato, ancho, titulo, dato, opciones = {}) {
  const { tamTitulo = 34, tamDato = 58, tamDatoMin = 24 } = opciones
  dibujarTexto(ctx, titulo, cx, yTitulo, {
    maxAncho: ancho,
    tamMax: tamTitulo,
    tamMin: 16,
    familia: "PlantillaSemi",
    color: "#bfe6ff"
  })
  dibujarTexto(ctx, dato, cx, yDato, {
    maxAncho: ancho,
    tamMax: tamDato,
    tamMin: tamDatoMin,
    familia: "PlantillaBold",
    color: "#ffffff"
  })
}

function fechaCorta() {
  try {
    return new Date().toLocaleDateString("es-AR", {
      timeZone: "America/Argentina/Buenos_Aires",
      day: "2-digit",
      month: "2-digit",
      year: "2-digit"
    })
  } catch {
    return new Date().toLocaleDateString("es-AR")
  }
}

function soloDigitos(valor) {
  return String(valor || "").replace(/[^0-9]/g, "")
}

/**
 * Genera la tarjeta de BIENVENIDA.
 * @returns {Promise<Buffer|null>}
 */
export async function generarImagenBienvenida({
  sock,
  participante,
  nombre,
  grupo,
  numeroMiembro,
  totalMiembros
} = {}) {
  const canvas = await cargarCanvas()
  if (!canvas) return null
  registrarFuentes(canvas)
  const rutaPlantilla = buscarArchivo(PLANTILLA_BIENVENIDA)
  if (!rutaPlantilla) return null

  try {
    const plantilla = await cargarImagen(canvas, rutaPlantilla)
    if (!plantilla) return null
    const ancho = plantilla.width || DISENO_BIENVENIDA.ancho
    const alto = plantilla.height || DISENO_BIENVENIDA.alto
    const s = ancho / DISENO_BIENVENIDA.ancho
    const lienzo = canvas.createCanvas(ancho, alto)
    const ctx = lienzo.getContext("2d")
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = "high"

    // 1. Plantilla primero.
    ctx.drawImage(plantilla, 0, 0, ancho, alto)

    // 2. Foto de perfil recortada en círculo, 10 px menor para no tapar el borde.
    let avatar = await cargarImagen(canvas, await bajarAvatar(sock, participante))
    if (!avatar) avatar = await cargarImagen(canvas, buscarArchivo(AVATAR_DEFECTO))
    if (avatar) {
      const radio = ((730 - 10) / 2) * s
      dibujarEnCirculo(ctx, avatar, 505 * s, 560 * s, radio)
    }

    // 3. BIENVENIDO arriba.
    dibujarTexto(ctx, "BIENVENIDO", 1260 * s, 170 * s, {
      maxAncho: 410 * s,
      tamMax: 54 * s,
      tamMin: 22 * s,
      color: "#eaf8ff"
    })

    // 4. Nombre de la persona y grupo.
    // El texto ya viene resuelto (teléfono real o nombre): nunca se usa el LID
    // del participante como si fuera un teléfono.
    const nombreVisible = String(nombre || "").trim() || "Nuevo miembro"
    dibujarTexto(ctx, nombreVisible, 1450 * s, 545 * s, {
      maxAncho: 880 * s,
      tamMax: 110 * s,
      tamMin: 36 * s,
      color: "#ffffff"
    })
    dibujarTexto(ctx, `al grupo ${String(grupo || "el grupo").trim()}`, 1450 * s, 675 * s, {
      maxAncho: 880 * s,
      tamMax: 56 * s,
      tamMin: 24 * s,
      familia: "PlantillaSemi",
      color: "#a9e4ff"
    })

    // 5. Tres cajitas de abajo: miembro, fecha y bot. Sin teléfonos.
    const miembroTexto = numeroMiembro ? `#${numeroMiembro}` : String(Number(totalMiembros) || 0)
    dibujarCaja(ctx, 1115 * s, 868 * s, 928 * s, 270 * s, "MIEMBROS", miembroTexto, {
      tamTitulo: 34 * s,
      tamDato: 58 * s,
      tamDatoMin: 24 * s
    })
    dibujarCaja(ctx, 1430 * s, 868 * s, 928 * s, 230 * s, "FECHA", fechaCorta(), {
      tamTitulo: 34 * s,
      tamDato: 58 * s,
      tamDatoMin: 24 * s
    })
    dibujarCaja(ctx, 1745 * s, 868 * s, 928 * s, 290 * s, "BOT", "JuviaBot-MD", {
      tamTitulo: 34 * s,
      tamDato: 46 * s,
      tamDatoMin: 20 * s
    })

    // 6. Firma abajo a la derecha, alineada a la derecha.
    dibujarTexto(ctx, "JuviaBot-MD", 1980 * s, 1090 * s, {
      maxAncho: 520 * s,
      tamMax: 52 * s,
      tamMin: 24 * s,
      color: "#7FDBFF",
      alinear: "right"
    })

    return lienzo.toBuffer("image/jpeg", 92)
  } catch (e) {
    console.log(`[PLANTILLA] falló la bienvenida: ${String(e?.message || e).slice(0, 140)}`)
    return null
  }
}

function normalizar(valor) {
  return String(valor || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
}

function buscarPersonaje(favorito) {
  const buscado = normalizar(favorito)
  if (!buscado) return null
  const lista = Array.isArray(personajesGacha) ? personajesGacha : []
  return (
    lista.find((p) => normalizar(p?.nombre) === buscado) ||
    lista.find((p) => normalizar(`${p?.nombre} ${p?.serie}`) === buscado) ||
    lista.find((p) => normalizar(p?.serie) === buscado) ||
    lista.find((p) => normalizar(p?.nombre).includes(buscado) || buscado.includes(normalizar(p?.nombre))) ||
    null
  )
}

// Pinta el progreso sobre la barra de XP de la plantilla: tapa la barra
// original (y su punto brillante) con el fondo de la cajita, dibuja la pista
// azul oscuro y rellena desde la izquierda según el porcentaje.
function dibujarBarraXp(ctx, progreso, s) {
  const x = BARRA_XP.x * s
  const y = BARRA_XP.y * s
  const w = BARRA_XP.ancho * s
  const h = BARRA_XP.alto * s
  const r = h / 2
  const pct = Math.max(0, Math.min(1, Number(progreso) || 0))
  ctx.save()
  const c = BARRA_XP.cobertura
  ctx.beginPath()
  ctx.roundRect(c.x * s, c.y * s, c.ancho * s, c.alto * s, 10 * s)
  ctx.fillStyle = "#043a8a"
  ctx.fill()
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
  ctx.fillStyle = "rgba(6, 34, 88, 0.95)"
  ctx.fill()
  if (pct > 0) {
    const anchoLleno = Math.min(w, Math.max(h, w * pct))
    const grad = ctx.createLinearGradient(x, y, x + anchoLleno, y)
    grad.addColorStop(0, "#1f7dff")
    grad.addColorStop(0.6, "#35b5ff")
    grad.addColorStop(1, "#8fe9ff")
    ctx.beginPath()
    ctx.roundRect(x, y, anchoLleno, h, r)
    ctx.fillStyle = grad
    ctx.shadowColor = "rgba(90, 200, 255, 0.85)"
    ctx.shadowBlur = 8 * s
    ctx.fill()
  }
  ctx.restore()
}

/**
 * Genera la tarjeta de PERFIL.
 * @returns {Promise<Buffer|null>}
 */
export async function generarImagenPerfil({
  sock,
  jid,
  nombre,
  nivel = 1,
  xp = 0,
  xpNecesario = 100,
  coins = 0,
  favorito = ""
} = {}) {
  const canvas = await cargarCanvas()
  if (!canvas) return null
  registrarFuentes(canvas)
  const rutaPlantilla = buscarArchivo(PLANTILLA_PERFIL)
  if (!rutaPlantilla) return null

  try {
    const plantilla = await cargarImagen(canvas, rutaPlantilla)
    if (!plantilla) return null
    const ancho = plantilla.width || DISENO_PERFIL.ancho
    const alto = plantilla.height || DISENO_PERFIL.alto
    const s = ancho / DISENO_PERFIL.ancho
    const lienzo = canvas.createCanvas(ancho, alto)
    const ctx = lienzo.getContext("2d")
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = "high"

    // 1. Plantilla primero.
    ctx.drawImage(plantilla, 0, 0, ancho, alto)

    // 2. Foto de perfil recortada en círculo, 10 px menor para no tapar el borde.
    let avatar = await cargarImagen(canvas, await bajarAvatar(sock, jid))
    if (!avatar) avatar = await cargarImagen(canvas, buscarArchivo(AVATAR_DEFECTO))
    if (avatar) {
      const radio = ((570 - 10) / 2) * s
      dibujarEnCirculo(ctx, avatar, 576 * s, 675 * s, radio)
    }

    // 3. Pastilla de arriba: nombre (o JuviaBot-MD), centrado en la pastilla
    // real de la plantilla (x≈408..746, y≈294..357).
    dibujarTexto(ctx, String(nombre || "").trim() || "JuviaBot-MD", 577 * s, 325 * s, {
      maxAncho: 330 * s,
      tamMax: 46 * s,
      tamMin: 28 * s,
      color: "#ffffff"
    })

    // 4. Cajita izquierda: nivel centrado y barra de XP con progreso.
    const nivelNum = Math.max(1, Number(nivel) || 1)
    const xpNum = Math.max(0, Number(xp) || 0)
    const xpNec = Math.max(1, Number(xpNecesario) || 100)
    // Centrado en el espacio libre a la derecha del ícono (≈250..556).
    dibujarTexto(ctx, `Nivel ${nivelNum}`, 400 * s, 1120 * s, {
      maxAncho: 300 * s,
      tamMax: 54 * s,
      tamMin: 26 * s,
      color: "#ffffff"
    })
    dibujarBarraXp(ctx, xpNum / xpNec, s)

    // 5. Cajita derecha: coins, a la derecha del ícono.
    let coinsTexto = "0"
    try {
      coinsTexto = (Number(coins) || 0).toLocaleString("es-AR")
    } catch {
      coinsTexto = String(Number(coins) || 0)
    }
    // Centrado en el espacio libre a la derecha del ícono (≈755..1055).
    dibujarTexto(ctx, coinsTexto, 905 * s, 1140 * s, {
      maxAncho: 285 * s,
      tamMax: 64 * s,
      tamMin: 24 * s,
      color: "#ffffff"
    })

    // 6. Favorito: foto recortada dentro del marco y texto a la derecha.
    const favTexto = String(favorito || "").trim()
    const personaje = buscarPersonaje(favTexto)
    if (personaje?.foto) {
      const imagenFav = await cargarImagen(canvas, personaje.foto)
      if (imagenFav) {
        const q = FAVORITO_CUADRO
        dibujarEnRectangulo(ctx, imagenFav, q.x * s, q.y * s, q.ancho * s, q.alto * s, q.radio * s)
      }
    }
    const nombreFav = personaje?.nombre || favTexto || "Sin favorito"
    const serieFav = personaje?.serie || (favTexto ? "" : "Usá .setfavourite")
    dibujarTexto(ctx, nombreFav, FAVORITO_TEXTO_X * s, 1370 * s, {
      maxAncho: FAVORITO_TEXTO_ANCHO * s,
      tamMax: 52 * s,
      tamMin: 28 * s,
      color: "#ffffff",
      alinear: "left"
    })
    if (serieFav) {
      dibujarTexto(ctx, serieFav, FAVORITO_TEXTO_X * s, 1445 * s, {
        maxAncho: FAVORITO_TEXTO_ANCHO * s,
        tamMax: 40 * s,
        tamMin: 22 * s,
        familia: "PlantillaSemi",
        color: "#7FDBFF",
        alinear: "left"
      })
    }

    return lienzo.toBuffer("image/jpeg", 92)
  } catch (e) {
    console.log(`[PLANTILLA] falló el perfil: ${String(e?.message || e).slice(0, 140)}`)
    return null
  }
}
