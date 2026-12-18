// Diseño premium de ficha de comandos (ErzaBot-MD/OFC) - estilo barra.
// Sección aparte: código y estilos propios. No comparte nada con el menú,
// ni con las fichas de PLAY, PLAY2 o TIKTOK. Solo lee los datos de menus.js.
//
// Uso:
//   renderSeccionPremium("descargas")        -> una categoría
//   renderCatalogoPremium()                  -> todas las categorías
//   renderSeccionPremium("descargas", { prefijo: "#" })

import { menuCategories, menuOrder } from "../menus.js"

const ESTILO = {
  esquinaSup: "┏━",
  barra: "┃",
  esquinaInf: "┗━",
  abertura: "〔",
  cierre: "〕",
  seccion: "▸",
  vineta: "›",
  separador: "—",
  marca: "ᴇʀᴢᴀʙᴏᴛ-ᴍᴅ  ·  ᴏꜰᴄ",
  prefijo: "."
}

function choice(valor, porDefecto) {
  return valor === undefined || valor === null || valor === "" ? porDefecto : valor
}

function cabecera(categoria, estilo) {
  return `${estilo.esquinaSup}${estilo.abertura} ${categoria.emoji} ${categoria.title} ${estilo.cierre}`
}

function lineaComando(item, estilo) {
  const nombre = String(item?.cmd || "").trim()
  if (!nombre) return ""
  const desc = String(item?.desc || "").replace(/\s+/g, " ").trim()
  const base = `${estilo.barra}  ${estilo.vineta} ${estilo.prefijo}${nombre}`
  return desc ? `${base} ${estilo.separador} ${desc}` : base
}

function bloqueCategoria(clave, estilo, conSubcabecera) {
  const categoria = menuCategories[clave]
  if (!categoria) return ""
  const total = categoria.sections.reduce((suma, s) => suma + s.items.length, 0)
  const secciones = categoria.sections.length
  const lineas = []
  if (conSubcabecera) {
    lineas.push(`${estilo.esquinaSup}${estilo.abertura} ${categoria.emoji} ${categoria.title} ${estilo.cierre}`)
  }
  lineas.push(
    `${estilo.barra}  ${total} comandos  ·  ${secciones} ${secciones === 1 ? "sección" : "secciones"}`
  )
  for (const seccion of categoria.sections) {
    lineas.push(estilo.barra)
    const titulo = String(seccion.title || "").replace(/^[^\p{L}\p{N}]+/u, "").trim()
    if (titulo) lineas.push(`${estilo.barra}  ${estilo.seccion} ${titulo}`)
    for (const item of seccion.items) {
      const fila = lineaComando(item, estilo)
      if (fila) lineas.push(fila)
    }
  }
  return lineas.join("\n")
}

function pie(estilo) {
  return `${estilo.esquinaInf} ${estilo.marca}`
}

// Ficha de una categoría (una categoría por vez).
export function renderSeccionPremium(clave, opciones = {}) {
  const estilo = { ...ESTILO, prefijo: choice(opciones?.prefijo, ESTILO.prefijo) }
  const categoria = menuCategories[clave]
  if (!categoria) return ""
  return [cabecera(categoria, estilo), bloqueCategoria(clave, estilo, false), pie(estilo)].join("\n")
}

// Ficha con todas las categorías.
export function renderCatalogoPremium(opciones = {}) {
  const estilo = { ...ESTILO, prefijo: choice(opciones?.prefijo, ESTILO.prefijo) }
  const bloques = menuOrder.map((clave) => bloqueCategoria(clave, estilo, true)).filter(Boolean)
  const inicio = `${estilo.esquinaSup}${estilo.abertura} ✦ ERZABOT-MD · COMANDOS ✦ ${estilo.cierre}`
  return [inicio, bloques.join("\n\n"), pie(estilo)].join("\n\n")
}

export { ESTILO as ESTILO_PREMIUM }
