// Diseño premium de ficha de comandos (ErzaBot-MD/OFC) - aesthetic soft.
// Sección aparte: código y estilos propios. No comparte nada con el menú,
// ni con las fichas de PLAY, PLAY2 o TIKTOK. Solo lee los datos de menus.js.
//
// Uso:
//   renderSeccionPremium("descargas")        -> una categoría
//   renderCatalogoPremium()                  -> todas las categorías
//   renderSeccionPremium("descargas", { prefijo: "#" })

import { menuCategories, menuOrder } from "../menus.js"

const ESTILO = {
  marcoIzq: "✦ ˚₊‧",
  marcoDer: "‧₊˚ ✦",
  separador: "─── ⋆⋅☆⋅⋆ ───",
  estrella: "⋆",
  vineta: "✦",
  raya: "—",
  union: " • ",
  marca: "✦ ˚₊‧ ErzaBot-MD ‧₊˚ ✦",
  prefijo: "."
}

// Letras bonitas (negrita cursiva) para los títulos.
const BONITAS = {
  A: "𝓐", B: "𝓑", C: "𝓒", D: "𝓓", E: "𝓔", F: "𝓕", G: "𝓖", H: "𝓗", I: "𝓘",
  J: "𝓙", K: "𝓚", L: "𝓛", M: "𝓜", N: "𝓝", O: "𝓞", P: "𝓟", Q: "𝓠", R: "𝓡",
  S: "𝓢", T: "𝓣", U: "𝓤", V: "𝓥", W: "𝓦", X: "𝓧", Y: "𝓨", Z: "𝓩",
  0: "𝟎", 1: "𝟏", 2: "𝟐", 3: "𝟑", 4: "𝟒", 5: "𝟓", 6: "𝟔", 7: "𝟕", 8: "𝟖", 9: "𝟗"
}

function bonito(texto) {
  return String(texto || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .split("")
    .map((c) => BONITAS[c] || c)
    .join("")
}

function choice(valor, porDefecto) {
  return valor === undefined || valor === null || valor === "" ? porDefecto : valor
}

function cabecera(titulo, estilo) {
  return `${estilo.marcoIzq} ${bonito(titulo)} ${estilo.marcoDer}`
}

function nombresComando(item, estilo, aliasResolver) {
  const nombre = String(item?.cmd || "").trim()
  if (!nombre) return []
  const base = nombre.split(/\s+/)[0].toLowerCase()
  const extras = Array.isArray(item?.aliases)
    ? item.aliases
    : typeof aliasResolver === "function"
      ? aliasResolver(item)
      : []
  const lista = [nombre]
  for (const alias of extras || []) {
    const texto = String(alias || "").trim()
    if (!texto || texto.toLowerCase() === base) continue
    if (lista.some((n) => n.toLowerCase() === texto.toLowerCase())) continue
    lista.push(texto)
  }
  return lista.map((n) => `${estilo.prefijo}${n}`)
}

function lineaComando(item, estilo, aliasResolver) {
  const nombres = nombresComando(item, estilo, aliasResolver)
  if (!nombres.length) return ""
  const desc = String(item?.desc || "").replace(/\s+/g, " ").trim()
  const base = `${estilo.vineta} ${nombres.join(estilo.union)}`
  return desc ? `${base} ${estilo.raya} ${desc}` : base
}

function bloqueCategoria(clave, estilo, conCabecera, aliasResolver) {
  const categoria = menuCategories[clave]
  if (!categoria) return ""
  const lineas = []
  if (conCabecera) lineas.push(cabecera(categoria.title, estilo))
  for (const seccion of categoria.sections) {
    const titulo = String(seccion.title || "").replace(/^[^\p{L}\p{N}]+/u, "").trim()
    const emoji = String(seccion.title || "").match(/^[^\p{L}\p{N}]+/u)?.[0]?.trim() || ""
    if (lineas.length) lineas.push("")
    if (titulo) lineas.push(`${estilo.estrella} ${emoji ? emoji + " " : ""}${titulo} ${estilo.estrella}`)
    for (const item of seccion.items) {
      const fila = lineaComando(item, estilo, aliasResolver)
      if (fila) lineas.push(fila)
    }
  }
  return lineas.join("\n")
}

// Letras en negrita serif (𝐚𝐛𝐜) para títulos y descripciones.
function serif(texto) {
  return String(texto || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .split("")
    .map((c) => {
      const codigo = c.codePointAt(0)
      if (codigo >= 0x61 && codigo <= 0x7a) return String.fromCodePoint(0x1d41a + (codigo - 0x61))
      if (codigo >= 0x41 && codigo <= 0x5a) return String.fromCodePoint(0x1d400 + (codigo - 0x41))
      if (codigo >= 0x30 && codigo <= 0x39) return String.fromCodePoint(0x1d7ce + (codigo - 0x30))
      return c
    })
    .join("")
}

// Letras en negrita script (𝓔𝓻𝔃𝓪) para el nombre del bot.
function script(texto) {
  return String(texto || "")
    .split("")
    .map((c) => {
      const codigo = c.codePointAt(0)
      if (codigo >= 0x61 && codigo <= 0x7a) return String.fromCodePoint(0x1d4ea + (codigo - 0x61))
      if (codigo >= 0x41 && codigo <= 0x5a) return String.fromCodePoint(0x1d4d0 + (codigo - 0x41))
      return c
    })
    .join("")
}

const RAYA_SEPARADOR = "───────────────"
const LINEA_PUNTOS = "┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈"
const SELLO = "( :̲̅:̲̅:[̲̅:★:]̲̅:̲̅:̲̅:̲̅ )"

function nombresFila(item, estilo, aliasResolver) {
  return nombresComando(item, estilo, aliasResolver).join(" · ")
}

// Ficha de una categoría (una categoría por vez).
export function renderSeccionPremium(clave, opciones = {}) {
  const estilo = { ...ESTILO, prefijo: choice(opciones?.prefijo, ESTILO.prefijo) }
  const categoria = menuCategories[clave]
  if (!categoria) return ""
  const lineas = []
  lineas.push(`┌─ ✦ ${script("ErzaBot-MD")}`)
  lineas.push(`│  ${serif(categoria.title)}`)
  lineas.push(`└${RAYA_SEPARADOR}`)
  for (const seccion of categoria.sections) {
    const titulo = String(seccion.title || "").replace(/^[^\p{L}\p{N}]+/u, "").trim()
    lineas.push("")
    lineas.push(`╭─ ✦ ${serif(titulo)}`)
    lineas.push("│")
    for (const item of seccion.items) {
      const nombre = String(item?.cmd || "").trim()
      if (!nombre) continue
      lineas.push(`│ ${nombresFila(item, estilo, opciones?.aliasResolver)}`)
      const desc = String(item?.desc || "").replace(/\s+/g, " ").trim()
      if (desc) lineas.push(`│ ➜ ${serif(desc.charAt(0).toUpperCase() + desc.slice(1))}`)
      lineas.push("│")
    }
    lineas.push(`╰${RAYA_SEPARADOR}`)
  }
  lineas.push("")
  lineas.push(`✦ ➜ ${estilo.prefijo}menu ▸ ${serif("volver al inicio")}`)
  lineas.push(LINEA_PUNTOS)
  lineas.push(SELLO)
  lineas.push(`✦ ${serif("ErzaBot-MD/OFC")} ✦`)
  return lineas.join("\n")
}

// Ficha con todas las categorías.
export function renderCatalogoPremium(opciones = {}) {
  const estilo = { ...ESTILO, prefijo: choice(opciones?.prefijo, ESTILO.prefijo) }
  const bloques = menuOrder.map((clave) => bloqueCategoria(clave, estilo, true, opciones?.aliasResolver)).filter(Boolean)
  return [
    cabecera("ErzaBot-MD", estilo),
    estilo.separador,
    "",
    bloques.join(`\n\n${estilo.separador}\n\n`),
    "",
    estilo.marca
  ].join("\n")
}

export { ESTILO as ESTILO_PREMIUM }
