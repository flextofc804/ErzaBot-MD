import { PREFIJO } from "../config.js"

function soloDigitos(valor) {
  return String(valor || "").replace(/[^0-9]/g, "")
}

function numeroDeJid(jid) {
  return soloDigitos(String(jid || "").split("@")[0].split(":")[0])
}

function nombreGrupoFallback(jid) {
  return String(jid || "").split("@")[0] || "el grupo"
}

export function construirBienvenida(texto, numero, grupo) {
  const mencion = `@${numero}`
  const base = String(texto || "").trim() || "Bienvenid@ al grupo"
  const mensaje = base
    .replace(/\{usuario\}|\{user\}/gi, mencion)
    .replace(/\{grupo\}|\{group\}/gi, grupo)
  const cuerpo = mensaje
    .split("\n")
    .map((linea) => `│ ${linea || " "}`)
    .join("\n")
  return [
    "╭━━━━━━━━━━━━━━━━━━╮",
    "┃  ✦  BIENVENID@  ✦  ┃",
    "╰━━━━━━━━━━━━━━━━━━╯",
    "",
    `╭─❖ ${mencion}`,
    cuerpo,
    "│",
    `│ 🏠 Grupo » *${grupo}*`,
    `│ 📜 Menú » *${PREFIJO}menu*`,
    "╰──────────────────╯",
    "",
    "✦ ⊹ ୨୧ ⊹ Disfrutá tu estadía ⊹ ୨୧ ⊹ ✦"
  ].join("\n")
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
  const grupo = await nombreDelGrupo(sock, jid, ajustes.meta)
  const texto = construirBienvenida(ajustes.welcomeMsg, numero, grupo)

  let foto = ""
  try {
    foto = await sock.profilePictureUrl(participante, "image")
  } catch {}

  if (!foto) {
    // Si el participante no tiene foto, usar la foto del bot.
    try {
      foto = await sock.profilePictureUrl(sock.user?.id, "image")
    } catch {}
  }

  if (foto) {
    try {
      await sock.sendMessage(jid, { image: { url: foto }, caption: texto, mentions: [participante] })
      return
    } catch {
      foto = ""
    }
  }
  await sock.sendMessage(jid, { text: texto, mentions: [participante] })

  // El welcome solo indica el comando; no ejecuta el menú automáticamente.
}

export async function enviarDespedida(sock, jid, participante, ajustes = {}) {
  const numero = numeroDeJid(participante)
  if (!numero) return
  const grupo = await nombreDelGrupo(sock, jid, ajustes.meta)
  const texto = construirDespedida(ajustes.goodbyeMsg, numero, grupo)
  await sock.sendMessage(jid, { text: texto, mentions: [participante] })
}
