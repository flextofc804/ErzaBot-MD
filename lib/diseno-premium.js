// Diseño premium de ficha de comandos (ErzaBot-MD/OFC) - estilo suave.
// Sección aparte: código y estilos propios. No comparte nada con el menú,
// ni con las fichas de PLAY, PLAY2 o TIKTOK. Solo lee los datos de menus.js.
//
// Uso:
//   renderSeccionPremium("descargas")        -> una categoría
//   renderCatalogoPremium()                  -> todas las categorías
//   renderSeccionPremium("descargas", { prefijo: "#" })

import { menuCategories, menuOrder } from "../menus.js"

const ESTILO = {
  estrella: "✧",
  flor: "❀",
  corazon: "♡",
  raya: "───",
  separador: "—",
  marca: "ErzaBot-MD",
  prefijo: "."
}

function choice(valor, porDefecto) {
  return valor === undefined || valor === null || valor === "" ? porDefecto : valor
}

function cabecera(emoji, titulo, estilo) {
  return `${estilo.estrella} ${emoji} ${titulo} ${estilo.estrella}`
}

function lineaComando(item, estilo) {
  const nombre = String(item?.cmd || "").trim()
  if (!nombre) return ""
  const desc = String(item?.desc || "").replace(/\s+/g, " ").trim()
  const base = `  ${estilo.corazon} ${estilo.prefijo}${nombre}`
  return desc ? `${base} ${estilo.separador} ${desc}` : base
}

function bloqueCategoria(clave, estilo, conCabecera) {
  const categoria = menuCategories[clave]
  if (!categoria) return ""
  const total = categoria.sections.reduce((suma, s) => suma + s.items.length, 0)
  const lineas = []
  if (conCabecera) lineas.push(cabecera(categoria.emoji, categoria.title, estilo))
  lineas.push(`  ${total} comandos`)
  for (const seccion of categoria.sections) {
    const titulo = String(seccion.title || "").replace(/^[^\p{L}\p{N}]+/u, "").trim()
    lineas.push("")
    if (titulo) lineas.push(`  ${estilo.flor} ${titulo}`)
    for (const item of seccion.items) {
      const fila = lineaComando(item, estilo)
      if (fila) lineas.push(fila)
    }
  }
  return lineas.join("\n")
}

function pie(estilo) {
  return `${estilo.raya} ${estilo.estrella} ${estilo.raya}\n   ${estilo.marca}`
}

// Ficha de una categoría (una categoría por vez).
export function renderSeccionPremium(clave, opciones = {}) {
  const estilo = { ...ESTILO, prefijo: choice(opciones?.prefijo, ESTILO.prefijo) }
  const categoria = menuCategories[clave]
  if (!categoria) return ""
  return [cabecera(categoria.emoji, categoria.title, estilo), bloqueCategoria(clave, estilo, false), "", pie(estilo)].join("\n")
}

// Ficha con todas las categorías.
export function renderCatalogoPremium(opciones = {}) {
  const estilo = { ...ESTILO, prefijo: choice(opciones?.prefijo, ESTILO.prefijo) }
  const bloques = menuOrder.map((clave) => bloqueCategoria(clave, estilo, true)).filter(Boolean)
  const inicio = cabecera("✿", "ErzaBot-MD", estilo)
  return [inicio, "", bloques.join(`\n\n${estilo.raya} ${estilo.estrella} ${estilo.raya}\n\n`), "", pie(estilo)].join("\n")
}

export { ESTILO as ESTILO_PREMIUM }
