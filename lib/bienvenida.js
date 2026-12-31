import { OWNER_NUMERO } from "../config.js"
import { menuCategories, menuOrder } from "../menus.js"
import { generarImagenBienvenida } from "./plantillas.js"

// Link del grupo oficial: se usa solo si WhatsApp no nos deja leer el link del
// grupo donde entró el participante (por ejemplo, si el bot no es admin).
export const LINK_GRUPO_OFICIAL = "https://chat.whatsapp.com/HurikkSgXWbIdxH1S99MUz?s=cl&p=a&iam=2"

function soloDigitos(valor) {
  return String(valor || "").replace(/[^0-9]/g, "")
}

function numeroDeJid(jid) {
  return soloDigitos(String(jid || "").split("@")[0].split(":")[0])
}

function nombreGrupoFallback(jid) {
  return String(jid || "").split("@")[0] || "el grupo"
}

function horaArgentina() {
  try {
    return new Date().toLocaleString("es-AR", {
      timeZone: "America/Argentina/Buenos_Aires",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false
    })
  } catch {
    return new Date().toLocaleString("es-AR")
  }
}

let cacheComandos = 0
function totalComandos() {
  if (cacheComandos) return cacheComandos
  try {
    cacheComandos = menuOrder.reduce((total, clave) => {
      const secciones = menuCategories?.[clave]?.sections || []
      return total + secciones.reduce((suma, seccion) => suma + (seccion.items?.length || 0), 0)
    }, 0)
  } catch {
    cacheComandos = 0
  }
  return cacheComandos
}

function miembrosDe(meta) {
  const lista = Array.isArray(meta?.participants) ? meta.participants.length : 0
  return lista || Number(meta?.size) || 0
}

async function linkDelGrupo(sock, jid) {
  try {
    const codigo = await sock.groupInviteCode(jid)
    if (codigo) return `https://chat.whatsapp.com/${codigo}`
  } catch {}
  return LINK_GRUPO_OFICIAL
}

export function construirBienvenida(texto, numero, grupo, datos = {}) {
  const mencion = `@${numero}`
  const base = String(texto || "").trim() || "Bienvenid@ al grupo"
  const mensaje = base
    .replace(/\{usuario\}|\{user\}/gi, mencion)
    .replace(/\{grupo\}|\{group\}/gi, grupo)
  const cuerpo = mensaje
    .split("\n")
    .map((linea) => `│ ${linea || " "}`)
    .join("\n")
  const lineas = [
    "╭━━━━━━━━━━━━━━━━━━╮",
    "┃  ✦  BIENVENID@  ✦  ┃",
    "╰━━━━━━━━━━━━━━━━━━╯",
    "",
    `╭─❖ ${mencion}`,
    cuerpo,
    "│",
    `│ 🏠 Grupo » *${grupo}*`,
    `│ 👑 Owner » wa.me/${OWNER_NUMERO}`
  ]
  if (datos.link) lineas.push(`│ 🔗 Link » ${datos.link}`)
  if (datos.hora) lineas.push(`│ 🕒 Hora » *${datos.hora}* (Argentina)`)
  if (datos.miembros) lineas.push(`│ 👥 Miembros » *${datos.miembros}*`)
  if (datos.comandos) lineas.push(`│ 📜 Comandos » *${datos.comandos}*`)
  lineas.push("╰──────────────────╯")
  lineas.push("")
  lineas.push("✦ ⊹ ୨୧ ⊹ Disfrutá tu estadía ⊹ ୨୧ ⊹ ✦")
  return lineas.join("\n")
}

export function construirDespedida(texto, numero, grupo) {
  const mencion = `@${numero}`
  const base = String(texto || "").trim() || "Adiós"
  const mensaje = base
    .replace(/\{usuario\}|\{user\}/gi, mencion)
    .replace(/\{grupo\}|\{group\}/gi, grupo)
  return [
    "╭━━━━━━━━━━━━━━━━━━╮",
    "┃  ✦  HASTA PRONTO  ✦  ┃",
    "╰━━━━━━━━━━━━━━━━━━╯",
    "",
    `╭─❖ ${mencion}`,
    ...mensaje.split("\n").map((linea) => `│ ${linea || " "}`),
    "│",
    `│ 🏠 Grupo » *${grupo}*`,
    "╰──────────────────╯",
    "",
    "✦ ⊹ ୨୧ ⊹ Te deseamos lo mejor ⊹ ୨୧ ⊹ ✦"
  ].join("\n")
}

async function nombreDelGrupo(sock, jid, meta = null) {
  try {
    const datos = meta || (await sock.groupMetadata(jid))
    return datos?.subject || nombreGrupoFallback(jid)
  } catch {
    return nombreGrupoFallback(jid)
  }
}

export async function enviarBienvenida(sock, jid, participante, ajustes = {}) {
  const numero = numeroDeJid(participante)
  if (!numero) return
  const [grupo, link] = await Promise.all([
    nombreDelGrupo(sock, jid, ajustes.meta),
    linkDelGrupo(sock, jid)
  ])
  const texto = construirBienvenida(ajustes.welcomeMsg, numero, grupo, {
    link,
    hora: horaArgentina(),
    miembros: miembrosDe(ajustes.meta),
    comandos: totalComandos()
  })

  // Tarjeta con la plantilla oficial: foto del participante, nombre y grupo.
  const participantes = Array.isArray(ajustes.meta?.participants) ? ajustes.meta.participants : []
  const posicion = participantes.findIndex((p) => {
    const id = typeof p === "string" ? p : (p?.id || p?.jid || p?.participant || "")
    if (id === participante) return true
    const num = numeroDeJid(id)
    return Boolean(num && num === numero)
  })
  const totalMiembros = participantes.length || miembrosDe(ajustes.meta)
  const tarjeta = await generarImagenBienvenida({
    sock,
    participante,
    nombre: ajustes.nombre || "",
    grupo,
    numeroMiembro: posicion >= 0 ? posicion + 1 : 0,
    totalMiembros
  })
  if (tarjeta) {
    try {
      await sock.sendMessage(jid, { image: tarjeta, caption: texto, mentions: [participante] })
      return
    } catch {}
  }

  // Respaldo: foto del bot (Juvia) como antes.
  let foto = ""
  try {
    foto = await sock.profilePictureUrl(sock.user?.id, "image")
  } catch {}

  if (foto) {
    try {
      await sock.sendMessage(jid, { image: { url: foto }, caption: texto, mentions: [participante] })
      return
    } catch {
      foto = ""
    }
  }
  await sock.sendMessage(jid, { text: texto, mentions: [participante] })
}

export async function enviarDespedida(sock, jid, participante, ajustes = {}) {
  const numero = numeroDeJid(participante)
  if (!numero) return
  const grupo = await nombreDelGrupo(sock, jid, ajustes.meta)
  const texto = construirDespedida(ajustes.goodbyeMsg, numero, grupo)
  await sock.sendMessage(jid, { text: texto, mentions: [participante] })
}
