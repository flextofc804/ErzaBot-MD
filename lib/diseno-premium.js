// Diseño premium de ficha de comandos (ErzaBot-MD/OFC).
// Sección aparte: código y estilos propios. No comparte nada con el menú,
// ni con las fichas de PLAY, PLAY2 o TIKTOK. Solo lee los datos de menus.js.
//
// Uso:
//   renderSeccionPremium("descargas")        -> una categoría
//   renderCatalogoPremium()                  -> todas las categorías
//   renderSeccionPremium("descargas", { prefijo: "#" })

import { menuCategories, menuOrder } from "../menus.js"

const ESTILO = {
  marca: "✦  𝐄𝐑𝐙𝐀𝐁𝐎𝐓-𝐌𝐃  ✦",
  marcaFin: "ᴇʀᴢᴀʙᴏᴛ-ᴍᴅ / ᴏꜰᴄ",
  prefijo: ".",
  vineta: "✦",
  subvineta: "◢",
  linea: "━━━━━━━━━━━━━━━━━━",
  lineaFina: "┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈",
  adorno: "◈"
}

function choice(valor, porDefecto) {
  return valor === undefined || valor === null || valor === "" ? porDefecto : valor
}

function cabecera(estilo) {
  return `${estilo.adorno}  ${estilo.marca}  ${estilo.adorno}`
}

function pie(estilo) {
  return [estilo.lineaFina, `   ${estilo.adorno}  ${estilo.marcaFin}  ${estilo.adorno}`].join("\n")
}

function lineaComando(item, estilo) {
  const nombre = String(item?.cmd || "").trim()
  if (!nombre) return ""
  const desc = String(item?.desc || "").replace(/\s+/g, " ").trim()
  return desc
    ? `  ${estilo.vineta} ${estilo.prefijo}${nombre} — ${desc}`
    : `  ${estilo.vineta} ${estilo.prefijo}${nombre}`
}

function bloqueCategoria(clave, estilo, conIndice) {
  const categoria = menuCategories[clave]
  if (!categoria) return ""
  const total = categoria.sections.reduce((suma, s) => suma + s.items.length, 0)
  const lineas = []
  lineas.push(`${estilo.subvineta} ${categoria.emoji}  *${categoria.title}*  ·  ${total}`)
  for (const seccion of categoria.sections) {
    const titulo = String(seccion.title || "").replace(/^[^\p{L}\p{N}]+/u, "").trim()
    if (titulo) lineas.push(`  ├ ${titulo}`)
    for (const item of seccion.items) {
      const fila = lineaComando(item, estilo)
      if (fila) lineas.push(fila)
    }
  }
  return lineas.join("\n")
}

// Ficha de una categoría (una categoría por vez).
export function renderSeccionPremium(clave, opciones = {}) {
  const estilo = { ...ESTILO, prefijo: choice(opciones?.prefijo, ESTILO.prefijo) }
  if (!menuCategories[clave]) return ""
  return [cabecera(estilo), estilo.linea, "", bloqueCategoria(clave, estilo), "", pie(estilo)].join("\n")
}

// Ficha con todas las categorías, separadas por una línea fina.
export function renderCatalogoPremium(opciones = {}) {
  const estilo = { ...ESTILO, prefijo: choice(opciones?.prefijo, ESTILO.prefijo) }
  const bloques = menuOrder.map((clave) => bloqueCategoria(clave, estilo, true)).filter(Boolean)
  return [cabecera(estilo), estilo.linea, "", bloques.join(`\n\n${estilo.lineaFina}\n\n`), "", pie(estilo)].join("\n")
}

export { ESTILO as ESTILO_PREMIUM }
