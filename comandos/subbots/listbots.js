import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"
import { numeroBotOficial } from "../../lib/handler.js"

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..")

const TOP = "┌─💙 𝗝𝗨𝗩𝗜𝗔𝗕𝗢𝗧-𝗠𝗗"
const BOTTOM = "└─⬇️ 𝗝𝗨𝗩𝗜𝗔𝗕𝗢𝗧-𝗠𝗗"

// Grupos en el orden pedido. Si un grupo queda vacío no se muestra.
const GRUPOS = [
  { clave: "conectado", titulo: "✅ 𝗖𝗢𝗡𝗘𝗖𝗧𝗔𝗗𝗢𝗦" },
  { clave: "reconectando", titulo: "🔄 𝗥𝗘𝗖𝗢𝗡𝗘𝗖𝗧𝗔𝗡𝗗𝗢" },
  { clave: "conectando", titulo: "⏳ 𝗖𝗢𝗡𝗘𝗖𝗧𝗔𝗡𝗗𝗢" },
  { clave: "conflicto", titulo: "⚠️ 𝗖𝗢𝗡𝗙𝗟𝗜𝗖𝗧𝗢" },
  { clave: "sesion_muerta", titulo: "❌ 𝗦𝗘𝗦𝗜𝗢́𝗡 𝗠𝗨𝗘𝗥𝗧𝗔" },
  { clave: "pausado", titulo: "⏸️ 𝗣𝗔𝗨𝗦𝗔𝗗𝗢𝗦" },
  { clave: "desconectado", titulo: "⚫ 𝗗𝗘𝗦𝗖𝗢𝗡𝗘𝗖𝗧𝗔𝗗𝗢𝗦" }
]

function duracion(segundos) {
  const total = Math.max(0, Math.floor(Number(segundos) || 0))
  const horas = Math.floor(total / 3600)
  const minutos = Math.floor((total % 3600) / 60)
  const segundosRestantes = total % 60
  if (horas > 0) return `${horas}h ${minutos}m`
  if (minutos > 0) return `${minutos}m ${segundosRestantes}s`
  return `${segundosRestantes}s`
}

function hace(desde) {
  if (!desde) return "0s"
  return duracion(Math.max(0, (Date.now() - Number(desde)) / 1000))
}

function soloDigitos(valor) {
  return String(valor || "").split(":")[0].split("@")[0].replace(/[^0-9]/g, "")
}

function leerImagenSubbots() {
  try {
    const ruta = path.join(RAIZ, "media", "menus", "subbots.jpg")
    if (fs.existsSync(ruta)) return fs.readFileSync(ruta)
  } catch {}
  return undefined
}

async function enviar(sock, m, texto) {
  const imagen = leerImagenSubbots()
  const opciones = { quoted: m.mensaje || undefined }
  if (imagen) {
    await sock.sendMessage(m.chat, { image: imagen, caption: texto }, opciones)
  } else {
    await sock.sendMessage(m.chat, { text: texto }, opciones)
  }
}

// Clasifica para agrupar. Solo presentación: los estados vienen del gestor.
function grupoDe(item) {
  const estado = String(item?.estado || "").toLowerCase()
  if (item?.pausado) return "pausado"
  if (item?.cerrada || estado === "cerrada" || estado === "sesion_muerta") return "sesion_muerta"
  if (item?.conectado || estado === "conectado" || estado === "abierto") return "conectado"
  if (estado === "reconectando") return "reconectando"
  if (estado === "conectando") return "conectando"
  if (estado === "conflicto") return "conflicto"
  return "desconectado"
}

function emojiPrincipal(principal) {
  if (principal?.conectado) return "✅"
  const estado = String(principal?.estado || "").toLowerCase()
  if (estado === "reconectando") return "🔄"
  if (estado === "conectando") return "⏳"
  if (estado === "conflicto") return "⚠️"
  if (estado === "sesion_muerta" || estado === "cerrada" || estado === "cerrado") return "❌"
  return "⚫"
}

// Detalle cortito de cada sub-bot según su grupo.
function detalleDe(clave, item) {
  if (clave === "conectado") return `· ${duracion(item.segundos ?? ((Date.now() - (item.conectadoDesde || item.desde || Date.now())) / 1000))}`
  if (clave === "reconectando") {
    const tiempo = `hace ${hace(item.estadoDesde || item.desde)}`
    const reintentos = Number(item.intentos) || 0
    return reintentos > 0 ? `· ${tiempo} · ${reintentos} ${reintentos === 1 ? "reintento" : "reintentos"}` : `· ${tiempo}`
  }
  if (clave === "conectando") return `· hace ${hace(item.estadoDesde || item.desde)}`
  if (clave === "sesion_muerta") return `· ${item.codigoCierre ?? "sin código"}`
  if (clave === "conflicto") return `· ${item.codigoCierre ?? 440}`
  if (clave === "pausado") return "· pausado"
  return "· sin conexión"
}

export function armarTextoBots({ principal, numeroPrincipal, lista, prefix }) {
  const lineas = [TOP, "├ 🤖 𝗦𝗨𝗕-𝗕𝗢𝗧𝗦", "├"]
  const numeroP = principal?.numero || numeroPrincipal || "desconocido"
  const tiempoP = principal?.conectado ? ` ${duracion(principal.segundos)}` : ""
  lineas.push(`├ 👑 Principal: +${numeroP} ${emojiPrincipal(principal)}${tiempoP}`)

  if (!lista.length) {
    lineas.push("├")
    lineas.push("├ ✨ No hay sub-bots vinculados todavía")
    lineas.push(`├ 💡 Vinculá uno con ${prefix}code <número>`)
    lineas.push(BOTTOM)
    return lineas.join("\n")
  }

  const conectados = lista.filter((sub) => grupoDe(sub) === "conectado").length
  lineas.push(`├ 📊 Conectados: ${conectados}/${lista.length}`)

  let numero = 0
  for (const grupo of GRUPOS) {
    const items = lista.filter((sub) => grupoDe(sub) === grupo.clave)
    if (!items.length) continue
    lineas.push("├")
    lineas.push(`├ ${grupo.titulo}`)
    for (const item of items) {
      numero += 1
      lineas.push(`├ ${numero}. +${item.numero} ${detalleDe(grupo.clave, item)}`)
    }
  }

  lineas.push("├")
  lineas.push(`├ 💡 Revincular: ${prefix}code <número>`)
  lineas.push(`├ 🗑️ Borrar: ${prefix}delbot <número>`)
  lineas.push(BOTTOM)
  return lineas.join("\n")
}

export default {
  command: ["listbots", "bots", "sockets"],
  category: "subbots",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Muestra el estado real de los sub-bots y del bot principal",
  async execute(sock, m, args, ctx) {
    if (!ctx.subbotManager) {
      await enviar(sock, m, [
        TOP,
        "├ 🤖 𝗦𝗨𝗕-𝗕𝗢𝗧𝗦",
        "├",
        "├ ✦ El gestor de sub-bots no está disponible",
        BOTTOM
      ].join("\n"))
      return
    }

    const mgr = ctx.subbotManager
    const numeroPrincipal = numeroBotOficial() || soloDigitos(sock.user?.id) || "desconocido"
    const lista = (typeof mgr.listarConCerrados === "function" ? mgr.listarConCerrados() : mgr.listar())
      .filter((sub) => String(sub.numero) !== numeroPrincipal)

    // Estado del principal: mismo registro que usan los sub-bots, actualizado
    // en connection.update. No se adivina mirando el socket.
    const principal = typeof mgr.estadoPrincipal === "function"
      ? mgr.estadoPrincipal()
      : { numero: numeroPrincipal, conectado: false, estado: "desconocido", reconexiones: 0, ultimoError: null, segundos: 0 }

    const texto = armarTextoBots({ principal, numeroPrincipal, lista, prefix: ctx.prefix || "." })
    await enviar(sock, m, texto)
  }
}
