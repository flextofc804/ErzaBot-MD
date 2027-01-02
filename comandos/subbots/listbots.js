import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"
import { numeroBotOficial } from "../../lib/handler.js"

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..")

function duracion(segundos) {
  const total = Math.max(0, Math.floor(segundos))
  const horas = Math.floor(total / 3600)
  const minutos = Math.floor((total % 3600) / 60)
  const segundosRestantes = total % 60
  if (horas > 0) return `${horas}h ${minutos}m`
  if (minutos > 0) return `${minutos}m ${segundosRestantes}s`
  return `${segundosRestantes}s`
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

function textoEstado(item, prefix) {
  const cod = item.codigoCierre ? ` (código ${item.codigoCierre})` : ""
  if (item.cerrada || item.estado === "cerrada" || item.estado === "sesion_muerta") {
    if (item.motivoMuerta === "sesion_danada") {
      return `❌ sesión dañada${cod} — probar reiniciar con ${prefix}reiniciarbot o revincular con ${prefix}code`
    }
    return `❌ sesión muerta${cod} — borrar con ${prefix}delbot o revincular con ${prefix}code`
  }
  if (item.conectado) return "✅"
  if (item.estado === "reconectando") return `🔄 reconectando (intento ${item.intentos || 0})${cod}`
  if (item.estado === "conflicto") return `❌ conflicto: abierto en otro lado${cod}`
  if (item.estado === "cerrado") return `❌ cerrado${cod}`
  if (item.estado === "conectando") return "🔄 conectando"
  if (item.estado === "detenido") return "❌ detenido (sin proceso)"
  return "❌ sin conexión"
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
        "┌─💙 𝗝𝗨𝗩𝗜𝗔𝗕𝗢𝗧-𝗠𝗗",
        "├ 🤖 𝗦𝗨𝗕-𝗕𝗢𝗧𝗦 𝗔𝗖𝗧𝗜𝗩𝗢𝗦",
        "├ ✦ El gestor de sub-bots no está disponible",
        "└─⬇️ 𝗝𝗨𝗩𝗜𝗔𝗕𝗢𝗧-𝗠𝗗"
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
    const numeroP = principal.numero || numeroPrincipal


    const lineas = []
    lineas.push("┌─💙 𝗝𝗨𝗩𝗜𝗔𝗕𝗢𝗧-𝗠𝗗")
    lineas.push("├ 🤖 𝗦𝗨𝗕-𝗕𝗢𝗧𝗦 𝗔𝗖𝗧𝗜𝗩𝗢𝗦")
    lineas.push(`├ ✦ Bot principal: +${numeroP} — ${textoEstado(principal, ctx.prefix)}${principal.conectado ? ` (${duracion(principal.segundos)})` : ""}`)
    lineas.push("├")
    if (!lista.length) {
      lineas.push("├ ✦ Sub-bots: ninguno vinculado")
      lineas.push(`├ ✦ Conectá uno con ${ctx.prefix}code`)
    } else {
      const conectados = lista.filter((sub) => sub.conectado).length
      lineas.push(`├ ✦ Sub-bots: ${conectados} de ${lista.length} conectados`)
      lineas.push("├")
      lista.forEach((sub, indice) => {
        lineas.push(`├ ${indice + 1}. +${sub.numero} — ${textoEstado(sub, ctx.prefix)}${sub.conectado ? ` (${duracion(sub.segundos)})` : ""}`)
        if (!sub.conectado && sub.codigo) {
          lineas.push("├    🔒 vinculación en curso")
        }
        if (sub.conectado && sub.presenciaOk === false) {
          lineas.push("├    ⚠️ presencia reintentando (la conexión sigue activa)")
        }
        if (!sub.conectado && (sub.estado === "reconectando" || sub.estado === "conectando") && sub.ultimoError?.motivo) {
          lineas.push(`├    ↳ último motivo: ${sub.ultimoError.motivo}`)
        }
      })
    }
    lineas.push("├")
    lineas.push(`├ ✦ Borrar: ${ctx.prefix}delbot <número>`)
    lineas.push("└─⬇️ 𝗝𝗨𝗩𝗜𝗔𝗕𝗢𝗧-𝗠𝗗")
    await enviar(sock, m, lineas.join("\n"))
  }
}
