import { OWNER_NUMERO } from "../config.js"
import fs from "fs"
import path from "path"
import { menuCategories, menuOrder } from "../menus.js"
import { generarImagenBienvenida } from "./plantillas.js"
import { resolverParticipante, coincideParticipante, soloDigitos } from "./participante.js"

// Link del grupo oficial: se usa solo si WhatsApp no nos deja leer el link del
// grupo donde entró el participante (por ejemplo, si el bot no es admin).
export const LINK_GRUPO_OFICIAL = "https://chat.whatsapp.com/HurikkSgXWbIdxH1S99MUz?s=cl&p=a&iam=2"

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

export function construirDespedida(texto, numero, grupo, datos = {}) {
  const raw = String(numero || "").trim()
  const mencion = raw.startsWith("@") ? raw : (/^\d+$/.test(raw) ? `@${raw}` : (raw || "Alguien"))
  const estado = datos.expulsado ? "Fue expulsad@ del grupo" : "Se fue del grupo"
  const lineas = [
    "╭─ ✦ DESPEDID@ ✦ ─╮",
    mencion,
    estado,
    `│ 🏠 Grupo » *${grupo}*`,
    `│ 👑 Owner » wa.me/${OWNER_NUMERO}`
  ]
  if (datos.link) lineas.push(`│ 🔗 Link » ${datos.link}`)
  if (datos.hora) lineas.push(`│ 🕐 Hora » *${datos.hora}* (Argentina)`)
  if (datos.miembros !== undefined && datos.miembros !== null) lineas.push(`│ 👥 Miembros » *${datos.miembros}*`)
  if (datos.comandos !== undefined && datos.comandos !== null) lineas.push(`│ 📜 Comandos » *${datos.comandos}*`)
  lineas.push("╰──────────────────╯")
  lineas.push("")
  lineas.push("✦ ⊹ Te deseamos lo mejor ⊹ ✦")
  return lineas.join("\n")
}

async function nombreDelGrupo(sock, jid, meta = null) {
  try {
    const datos = meta || (await sock.groupMetadata(jid))
    return datos?.subject || nombreGrupoFallback(jid)
  } catch {
    return nombreGrupoFallback(jid)
  }
}

export async function enviarBienvenida(sock, jid, participanteRaw, ajustes = {}) {
  const perfil = await resolverParticipante(sock, jid, participanteRaw, ajustes.meta, {
    nombre: ajustes.nombre
  })
  if (!perfil.etiquetaMencion) return
  const [grupo, link] = await Promise.all([
    nombreDelGrupo(sock, jid, ajustes.meta),
    linkDelGrupo(sock, jid)
  ])
  const texto = construirBienvenida(ajustes.welcomeMsg, perfil.etiquetaMencion, grupo, {
    link,
    hora: horaArgentina(),
    miembros: miembrosDe(ajustes.meta),
    comandos: totalComandos()
  })

  // Tarjeta con la plantilla oficial: foto del participante, número real o
  // nombre (nunca el LID), y grupo.
  const participantes = Array.isArray(ajustes.meta?.participants) ? ajustes.meta.participants : []
  const posicion = participantes.findIndex((p) => coincideParticipante(perfil, p))
  const totalMiembros = participantes.length || miembrosDe(ajustes.meta)
  const tarjeta = await generarImagenBienvenida({
    sock,
    participante: perfil.jidMencion || perfil.jidOriginal,
    nombre: perfil.textoImagen,
    grupo,
    numeroMiembro: posicion >= 0 ? posicion + 1 : 0,
    totalMiembros
  })
  const menciones = perfil.menciones.length ? perfil.menciones : [perfil.jidMencion]
  if (tarjeta) {
    try {
      await sock.sendMessage(jid, { image: tarjeta, caption: texto, mentions: menciones })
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
      await sock.sendMessage(jid, { image: { url: foto }, caption: texto, mentions: menciones })
      return
    } catch {
      foto = ""
    }
  }
  await sock.sendMessage(jid, { text: texto, mentions: menciones })
}

export async function enviarDespedida(sock, jid, participanteRaw, ajustes = {}) {
  const perfil = await resolverParticipante(sock, jid, participanteRaw, ajustes.meta, {
    nombre: ajustes.nombre
  })
  if (!perfil) return
  const etiqueta = perfil.numeroReal ? perfil.etiquetaMencion : (perfil.nombre || "Alguien")
  if (!etiqueta) return
  const [grupo, link] = await Promise.all([
    nombreDelGrupo(sock, jid, ajustes.meta),
    linkDelGrupo(sock, jid).catch(() => "")
  ])
  const texto = construirDespedida(ajustes.goodbyeMsg, etiqueta, grupo, {
    link,
    hora: horaArgentina(),
    miembros: miembrosDe(ajustes.meta),
    comandos: totalComandos(),
    expulsado: Boolean(ajustes.expulsado)
  })
  const menciones = perfil.numeroReal
    ? (perfil.menciones.length ? perfil.menciones : [perfil.jidMencion])
    : []

  let foto = ""
  try {
    foto = await sock.profilePictureUrl(sock.user?.id, "image")
  } catch {}
  if (!foto) {
    const rutaDefault = path.join(process.cwd(), "media", "default-avatar.jpg")
    if (fs.existsSync(rutaDefault)) foto = rutaDefault
  }

  try {
    if (foto) {
      try {
        await sock.sendMessage(jid, { image: { url: foto }, caption: texto, mentions: menciones })
        return
      } catch (error) {
        console.error("[despedida] imagen:", error)
      }
    }
    await sock.sendMessage(jid, { text: texto, mentions: menciones })
  } catch (error) {
    console.error("[despedida]", error)
    throw error
  }
}

export { soloDigitos }
