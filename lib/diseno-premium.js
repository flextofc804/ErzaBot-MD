// Diseño premium de ficha de comandos (ErzaBot-MD/OFC) - minimal limpio.
// Sección aparte: código y estilos propios. No comparte nada con el menú,
// ni con las fichas de PLAY, PLAY2 o TIKTOK. Solo lee los datos de menus.js.
//
// Uso:
//   renderSeccionPremium("descargas")        -> una categoría
//   renderCatalogoPremium()                  -> todas las categorías
//   renderSeccionPremium("descargas", { prefijo: "#" })

import { menuCategories, menuOrder } from "../menus.js"

const ESTILO = {
  sangria: "",
  separador: "—",
  marca: "ErzaBot-MD",
  prefijo: "."
}

function choice(valor, porDefecto) {
  return valor === undefined || valor === null || valor === "" ? porDefecto : valor
}

function cabecera(emoji, titulo) {
  return `${emoji} ${titulo}`.trim()
}

function lineaComando(item, estilo) {
  const nombre = String(item?.cmd || "").trim()
  if (!nombre) return ""
  const desc = String(item?.desc || "").replace(/\s+/g, " ").trim()
  const base = `${estilo.prefijo}${nombre}`
  return desc ? `${base} ${estilo.separador} ${desc}` : base
}

function bloqueCategoria(clave, estilo, conCabecera) {
  const categoria = menuCategories[clave]
  if (!categoria) return ""
  const lineas = []
  if (conCabecera) lineas.push(cabecera(categoria.emoji, categoria.title))
  for (const seccion of categoria.sections) {
    const titulo = String(seccion.title || "").replace(/^[^\p{L}\p{N}]+/u, "").trim()
    if (lineas.length) lineas.push("")
    if (titulo) lineas.push(titulo)
    for (const item of seccion.items) {
      const fila = lineaComando(item, estilo)
      if (fila) lineas.push(fila)
    }
  }
  return lineas.join("\n")
}

function pie(estilo) {
  return `— ${estilo.marca}`
}

// Ficha de una categoría (una categoría por vez).
export function renderSeccionPremium(clave, opciones = {}) {
  const estilo = { ...ESTILO, prefijo: choice(opciones?.prefijo, ESTILO.prefijo) }
  const categoria = menuCategories[clave]
  if (!categoria) return ""
  return [cabecera(categoria.emoji, categoria.title), "", bloqueCategoria(clave, estilo, false), "", pie(estilo)].join("\n")
}

// Ficha con todas las categorías.
export function renderCatalogoPremium(opciones = {}) {
  const estilo = { ...ESTILO, prefijo: choice(opciones?.prefijo, ESTILO.prefijo) }
  const bloques = menuOrder.map((clave) => bloqueCategoria(clave, estilo, true)).filter(Boolean)
  return [`${estilo.marca} · Comandos`, "", bloques.join("\n\n"), "", pie(estilo)].join("\n")
}

export { ESTILO as ESTILO_PREMIUM }
