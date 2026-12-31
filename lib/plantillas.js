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

// Escribe un texto centrado, achicando la letra hasta que entre en maxAncho.
function dibujarTexto(ctx, texto, cx, cy, opciones = {}) {
  const {
    maxAncho = 400,
    tamMax = 48,
    tamMin = 16,
    familia = "PlantillaBold",
    color = "#ffffff",
    sombra = true,
    alfa = 1
  } = opciones
  const limpio = String(texto ?? "").replace(/\s+/g, " ").trim()
  if (!limpio) return
  let tam = tamMax
  ctx.save()
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"
  while (tam > tamMin) {
    ctx.font = `700 ${Math.round(tam)}px ${familia}`
    if (ctx.measureText(limpio).width <= maxAncho) break
    tam -= 2
  }
  ctx.font = `700 ${Math.round(tam)}px ${familia}`
  ctx.globalAlpha = alfa
  if (sombra) {
    ctx.shadowColor = "rgba(0, 0, 0, 0.75)"
    ctx.shadowBlur = 12
    ctx.shadowOffsetY = 3
  }
  ctx.fillStyle = color
  ctx.fillText(limpio, cx, cy)
  ctx.restore()
}

function lineaCaja(ctx, cx, cy, ancho, etiqueta, valor, s, opciones = {}) {
  dibujarTexto(ctx, etiqueta, cx, cy - 32 * s, {
    maxAncho: ancho,
    tamMax: 24 * s,
    tamMin: 12 * s,
    familia: "PlantillaSemi",
    color: "#bfe6ff",
    ...opciones
  })
  dibujarTexto(ctx, valor, cx, cy + 18 * s, {
    maxAncho: ancho,
    tamMax: 42 * s,
    tamMin: 16 * s,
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

    // 3. Cajita de arriba a la derecha.
    dibujarTexto(ctx, "BIENVENIDO", 1260 * s, 170 * s, {
      maxAncho: 410 * s,
      tamMax: 52 * s,
      tamMin: 22 * s,
      color: "#eaf8ff"
    })

    // 4. Espacio grande del medio a la derecha: nombre y grupo.
    const numero = soloDigitos(String(participante || "").split("@")[0].split(":")[0])
    const nombreVisible = String(nombre || "").trim() || (numero ? `+${numero}` : "Nuevo miembro")
    dibujarTexto(ctx, nombreVisible, 1450 * s, 520 * s, {
      maxAncho: 860 * s,
      tamMax: 86 * s,
      tamMin: 34 * s,
      color: "#ffffff"
    })
    dibujarTexto(ctx, String(grupo || "el grupo"), 1450 * s, 655 * s, {
      maxAncho: 860 * s,
      tamMax: 54 * s,
      tamMin: 24 * s,
      familia: "PlantillaSemi",
      color: "#a9e4ff"
    })

    // 5. Tres cajitas de abajo: miembro número, fecha y total de miembros.
    const miembroTexto = numeroMiembro ? `#${numeroMiembro}` : `+${numero.slice(-4)}`
    const totalTexto = String(Number(totalMiembros) || 0)
    lineaCaja(ctx, 1115 * s, 890 * s, 270 * s, "MIEMBRO", miembroTexto, s)
    lineaCaja(ctx, 1430 * s, 890 * s, 220 * s, "HOY", fechaCorta(), s)
    lineaCaja(ctx, 1745 * s, 890 * s, 270 * s, "TOTAL", totalTexto, s)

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

    // 3. Pastilla de arriba: nombre (o JuviaBot-MD).
    dibujarTexto(ctx, String(nombre || "").trim() || "JuviaBot-MD", 505 * s, 312 * s, {
      maxAncho: 280 * s,
      tamMax: 34 * s,
      tamMin: 14 * s,
      color: "#ffffff"
    })

    // 4. Cajita izquierda: nivel y XP (la barra ya está en la plantilla).
    const nivelNum = Math.max(1, Number(nivel) || 1)
    const xpNum = Math.max(0, Number(xp) || 0)
    const xpNec = Math.max(1, Number(xpNecesario) || 100)
    dibujarTexto(ctx, `Nivel ${nivelNum}`, 350 * s, 1118 * s, {
      maxAncho: 220 * s,
      tamMax: 40 * s,
      tamMin: 18 * s,
      color: "#ffffff"
    })
    dibujarTexto(ctx, `XP ${xpNum}/${xpNec}`, 350 * s, 1178 * s, {
      maxAncho: 220 * s,
      tamMax: 24 * s,
      tamMin: 12 * s,
      familia: "PlantillaSemi",
      color: "#bfe6ff"
    })

    // 5. Cajita derecha: coins, a la derecha del ícono.
    let coinsTexto = "0"
    try {
      coinsTexto = (Number(coins) || 0).toLocaleString("es-AR")
    } catch {
      coinsTexto = String(Number(coins) || 0)
    }
    dibujarTexto(ctx, coinsTexto, 885 * s, 1140 * s, {
      maxAncho: 300 * s,
      tamMax: 52 * s,
      tamMin: 20 * s,
      color: "#ffffff"
    })

    // 6. Cuadrado del personaje favorito y textos a la derecha.
    const favTexto = String(favorito || "").trim()
    const personaje = buscarPersonaje(favTexto)
    if (personaje?.foto) {
      const imagenFav = await cargarImagen(canvas, personaje.foto)
      if (imagenFav) {
        dibujarEnRectangulo(
          ctx,
          imagenFav,
          95 * s,
          1280 * s,
          295 * s,
          460 * s,
          22 * s
        )
      }
    }

    const nombreFav = personaje?.nombre || favTexto || "Sin favorito"
    const serieFav = personaje?.serie || (favTexto ? "" : "Usá .setfavourite")
    dibujarTexto(ctx, nombreFav, 730 * s, 1360 * s, {
      maxAncho: 590 * s,
      tamMax: 44 * s,
      tamMin: 16 * s,
      color: "#ffffff"
    })
    if (serieFav) {
      dibujarTexto(ctx, serieFav, 730 * s, 1435 * s, {
        maxAncho: 590 * s,
        tamMax: 32 * s,
        tamMin: 14 * s,
        familia: "PlantillaSemi",
        color: "#a9e4ff"
      })
    }

    return lienzo.toBuffer("image/jpeg", 92)
  } catch (e) {
    console.log(`[PLANTILLA] falló el perfil: ${String(e?.message || e).slice(0, 140)}`)
    return null
  }
}
