import fs from "fs"
import path from "path"
import { pathToFileURL, fileURLToPath } from "url"
import { obtenerDB, guardarDB, ajustesGrupo, estaDesactivado, numerosOwner, reclamarReel, duenoDeSubbot, modoSubbotsDeGrupo, estadoInstancia, registrarMapaLid } from "./db.js"
import { instanciaPausada } from "./panelState.js"
import { leerCredsEnDisco } from "./auth-state-cifrado.js"
import { logMensaje, logComando, logEvento, logError } from "./logger.js"
import { REACCIONES } from "./reacciones.js"
import { reaccionarConSticker } from "./reaccion-sticker.js"
import { CANAL_JID } from "../config.js"
import { downloadMediaMessage } from "@whiskeysockets/baileys"
import pino from "pino"
import { SPACK_PENDIENTES } from "./sticker-pack.js"
import { imageToSticker } from "./media-tools.js"
import { revisarComando, ejecutarEnCola, saturado, TEXTO_SATURADO } from "./defensas.js"
import { registrar as registrarActividad } from "./actividad.js"
import { contarMensaje, contarComando } from "./msgcount.js"

const PREFIJOS_BASE = ["#", "$", "%", "&", "/", ".", "!", "?", ";"]

// Prefijos efectivos para una instancia: base + extras guardados en db.
// El bot principal lee db.settings.prefijosExtra; cada sub-bot lee
// db.subbots[<numero>].prefijosExtra (para que pueda tener su propio prefijo).
function prefijosPara(instancia, numeroBot) {
  const base = [...PREFIJOS_BASE]
  try {
    const db = obtenerDB()
    const esSub = /^SUB-BOT/i.test(String(instancia || ""))
    let extras = []
    if (esSub && numeroBot) {
      extras = Array.isArray(db?.subbots?.[numeroBot]?.prefijosExtra)
        ? db.subbots[numeroBot].prefijosExtra
        : []
    } else {
      extras = Array.isArray(db?.settings?.prefijosExtra) ? db.settings.prefijosExtra : []
    }
    // Si hay extras, SOLO esos son los prefijos activos (los defaults se borran).
    if (Array.isArray(extras) && extras.length) {
      const out = []
      for (const c of extras) {
        if (typeof c === "string" && c.length === 1 && !out.includes(c)) out.push(c)
      }
      if (out.length) return out
    }
  } catch {}
  return base
}
const COOLDOWN_MS = 3000
const TTL_VISTOS_MS = 60000
const TTL_META_MS = 60000
const TIMEOUT_COMANDO_MS = 180000
const MAX_VISTOS = 20000
const ENLACE_REGEX = /https?:\/\/[^\s]*whatsapp/i

const PANEL_TOP = "╭" + "─".repeat(26) + "╮\n  ⋆ ୲୳ ⋆ EʀᴢᴀBᴏᴛ-MD/OFC ⋆ ୲୳ ⋆\n╰" + "─".repeat(26) + "╯"
const PANEL_FOOTER = "└" + "─".repeat(15) + "┘"

const RAIZ_LIB = path.dirname(fileURLToPath(import.meta.url))
const LOGGER_SILENCIOSO = pino({ level: "silent" })
const CARPETA_PLUGINS = path.join(RAIZ_LIB, "..", "plugins")
const TTL_VISTA_UNICA_MS = 600000

let comandosCargados = []
let pluginsExternos = []
let ejecutarPluginExterno = null
const indiceComandos = new Map()
const vistos = new Map()
const cooldowns = new Map()
const metaGrupos = new Map()
const vistaUnica = new Map()

export function panel(titulo, cuerpo) {
  const nombre = String(titulo || "").trim().toUpperCase()
  const etiqueta = !nombre || nombre === "USO DEL COMANDO" ? "USO DEL COMANDO" : String(titulo).trim()
  return ["🦋 EʀᴢᴀBᴏᴛ-ᴍᴅ 🦋", `ʚ ${etiqueta} ɞ`, cuerpo].join("\n")
}

export function desenvuelto(mensaje) {
  let actual = mensaje
  let vueltas = 0
  while (actual && vueltas < 6) {
    vueltas += 1
    const siguiente =
      actual.ephemeralMessage?.message ||
      actual.viewOnceMessage?.message ||
      actual.viewOnceMessageV2?.message ||
      actual.viewOnceMessageV2Extension?.message ||
      actual.documentWithCaptionMessage?.message ||
      actual.editedMessage?.message
    if (!siguiente) break
    actual = siguiente
  }
  return actual
}

export function jidBase(jid) {
  if (typeof jid !== "string" || !jid) return ""
  const arroba = jid.lastIndexOf("@")
  if (arroba === -1) return jid.split(":")[0]
  return jid.slice(0, arroba).split(":")[0] + jid.slice(arroba)
}

export function variantesJid(jids) {
  const conjunto = new Set()
  for (const jid of jids) {
    const base = jidBase(jid)
    if (!base) continue
    conjunto.add(base)
    const arroba = base.lastIndexOf("@")
    if (arroba === -1) continue
    const numero = base.slice(0, arroba)
    if (!numero) continue
    conjunto.add(numero)
    conjunto.add(`${numero}@s.whatsapp.net`)
    conjunto.add(`${numero}@lid`)
  }
  return conjunto
}

// Compara por dígitos: WhatsApp a veces manda el mismo usuario como @lid,
// como teléfono o como phoneNumber suelto dentro de los participantes.
export function digitosJid(jid) {
  return String(jid ?? "")
    .split("@")[0]
    .split(":")[0]
    .replace(/[^0-9]/g, "")
}

function participanteCoincide(participante, variantes) {
  const buscados = new Set([...variantes].map(digitosJid).filter(Boolean))
  if (buscados.size === 0) return false
  const candidatos = [participante?.id, participante?.lid, participante?.phoneNumber, participante?.jid, participante?.userJid]
  return candidatos.some((jid) => {
    const digitos = digitosJid(jid)
    return Boolean(digitos) && buscados.has(digitos)
  })
}

const SESION_OFICIAL = path.join(RAIZ_LIB, "..", "sessions", "principal", "creds.json")
const SESION_OFICIAL_VIEJA = path.join(RAIZ_LIB, "..", "zenith_session", "creds.json")
const TTL_OFICIAL_MS = 60000
let cacheOficial = { numero: "", tiempo: 0 }

// Número del bot oficial: se lee de su sesión guardada en disco para que
// los sub-bots lo conozcan aunque se levanten antes de que conecte el oficial.
export function numeroBotOficial() {
  if (cacheOficial.numero && Date.now() - cacheOficial.tiempo < TTL_OFICIAL_MS) return cacheOficial.numero
  for (const carpeta of [path.dirname(SESION_OFICIAL), path.dirname(SESION_OFICIAL_VIEJA)]) {
    try {
      const datos = leerCredsEnDisco(carpeta).creds
      const numero = digitosJid(datos?.me?.id || datos?.me?.lid || "")
      if (numero) {
        cacheOficial = { numero, tiempo: Date.now() }
        return numero
      }
    } catch {}
  }
  return ""
}

function grupoTieneAlOficial(meta, numeroOficial) {
  if (!meta || !numeroOficial) return false
  const variantes = variantesJid([`${numeroOficial}@s.whatsapp.net`])
  return (meta?.participants || []).some((p) => participanteCoincide(p, variantes))
}

function normalizarRemitente(msg) {
  const clave = msg?.key || {}
  const candidatos = [
    clave.participant,
    clave.participantAlt,
    clave.participantPn,
    clave.senderPn,
    clave.senderLid,
    clave.remoteJidAlt,
    clave.remoteJid
  ]
    .filter((jid) => typeof jid === "string" && jid.length > 0)
  const telefono = candidatos.find((jid) => jid.endsWith("@s.whatsapp.net"))
  return telefono || candidatos[0] || ""
}

function soloDigitos(valor) {
  return String(valor ?? "").replace(/[^0-9]/g, "")
}

function contextoDe(message) {
  if (!message) return {}
  return (
    message.extendedTextMessage?.contextInfo ||
    message.imageMessage?.contextInfo ||
    message.videoMessage?.contextInfo ||
    message.audioMessage?.contextInfo ||
    message.documentMessage?.contextInfo ||
    message.stickerMessage?.contextInfo ||
    {}
  )
}

// Autor del mensaje citado (para comandos como .kick que aceptan responder).
// En grupos con @lid WhatsApp manda el numero real en participantPn/participantAlt:
// se prefiere ese telefono y se descartan JIDs de grupo, canal y estados.
function participanteCitadoDe(contexto) {
  const candidatos = [contexto?.participantPn, contexto?.participantAlt, contexto?.participant, contexto?.remoteJidAlt, contexto?.remoteJid]
    .filter((jid) => typeof jid === "string" && jid.includes("@"))
    .filter((jid) => !jid.endsWith("@g.us") && jid !== "status@broadcast" && !jid.endsWith("@newsletter"))
  return candidatos.find((jid) => jid.endsWith("@s.whatsapp.net")) || candidatos[0] || null
}

export function extraerTexto(message) {
  if (!message) return ""
  const directo =
    message.conversation ||
    message.extendedTextMessage?.text ||
    message.imageMessage?.caption ||
    message.videoMessage?.caption ||
    message.documentMessage?.caption ||
    message.audioMessage?.caption ||
    ""
  if (directo) return String(directo)
  if (message.interactiveResponseMessage) {
    try {
      const params = JSON.parse(message.interactiveResponseMessage.nativeFlowResponseMessage?.paramsJson || "{}")
      if (params.id) return String(params.id)
    } catch {
      return ""
    }
  }
  if (message.listResponseMessage?.singleSelectReply?.selectedRowId) {
    return String(message.listResponseMessage.singleSelectReply.selectedRowId)
  }
  if (message.buttonsResponseMessage?.selectedButtonId) return String(message.buttonsResponseMessage.selectedButtonId)
  if (message.templateButtonReplyMessage?.selectedId) return String(message.templateButtonReplyMessage.selectedId)
  return ""
}

function detectarTipo(message, esComando) {
  if (esComando) return "COMANDO"
  if (message?.stickerMessage) return "STICKER"
  if (message?.imageMessage) return "IMAGEN"
  if (message?.videoMessage) return "VIDEO"
  if (message?.audioMessage) return "AUDIO"
  if (message?.documentMessage) return "DOCUMENTO"
  if (message?.reactionMessage) return "REACCION"
  if (message?.conversation || message?.extendedTextMessage) return "TEXTO"
  return "OTRO"
}

export async function obtenerMetaGrupo(sock, jid) {
  const cacheado = metaGrupos.get(jid)
  if (cacheado && Date.now() - cacheado.tiempo < TTL_META_MS) return cacheado.meta
  const meta = await sock.groupMetadata(jid)
  metaGrupos.set(jid, { meta, tiempo: Date.now() })
  if (metaGrupos.size > 200) {
    const masViejo = [...metaGrupos.entries()].sort((a, b) => a[1].tiempo - b[1].tiempo)[0]
    if (masViejo) metaGrupos.delete(masViejo[0])
  }
  return meta
}

export async function esAdminDeGrupo(sock, jid, variantes) {
  const buscados = variantes instanceof Set ? variantes : new Set(variantes || [])
  if (buscados.size === 0) return false
  const esAdmin = (meta) =>
    (meta?.participants || []).some(
      (p) => participanteCoincide(p, buscados) && (p?.admin === "admin" || p?.admin === "superadmin")
    )
  try {
    const meta = await obtenerMetaGrupo(sock, jid)
    if (esAdmin(meta)) return true
    // Igual que con el bot: si la lista en cache tiene el rol viejo, se pide de nuevo.
    const fresca = await sock.groupMetadata(jid)
    metaGrupos.set(jid, { meta: fresca, tiempo: Date.now() })
    return esAdmin(fresca)
  } catch {
    return false
  }
}

export async function botEsAdminDeGrupo(sock, jid, extras = []) {
  const ids = [
    sock.user?.id,
    sock.user?.lid,
    sock.user?.phoneNumber,
    sock.authState?.creds?.me?.id,
    sock.authState?.creds?.me?.lid,
    ...(Array.isArray(extras) ? extras : [extras])
  ].filter(Boolean)
  const variantes = variantesJid(ids)
  if (variantes.size === 0) return false
  const esAdmin = (meta) =>
    (meta?.participants || []).some(
      (p) => participanteCoincide(p, variantes) && (p?.admin === "admin" || p?.admin === "superadmin")
    )
  try {
    const meta = await obtenerMetaGrupo(sock, jid)
    if (esAdmin(meta)) return true
    // La lista puede estar en cache con el rol viejo (por ejemplo, justo
    // despues de ascender al bot). Se pide de nuevo y se reemplaza.
    const fresca = await sock.groupMetadata(jid)
    metaGrupos.set(jid, { meta: fresca, tiempo: Date.now() })
    return esAdmin(fresca)
  } catch {
    return false
  }
}

// Teléfonos reales que vienen en las claves del mensaje (siempre @s.whatsapp.net).
function telefonosDeClave(msg) {
  const clave = msg?.key || {}
  const campos = [clave.participantPn, clave.senderPn, clave.participantAlt, clave.remoteJidAlt, clave.participant, clave.remoteJid]
  const salida = []
  for (const jid of campos) {
    if (typeof jid !== "string" || !jid.endsWith("@s.whatsapp.net")) continue
    const numero = soloDigitos(jid.split("@")[0].split(":")[0])
    if (/^\d{8,13}$/.test(numero) && !salida.includes(numero)) salida.push(numero)
  }
  return salida
}

// LIDs (@lid) presentes en el mensaje: pueden venir como remitente, participante
// o en senderLid/participantLid. Sirven para buscar el teléfono en settings.mapLid.
function lidsDeClave(msg, sender) {
  const clave = msg?.key || {}
  const campos = [sender, clave.participant, clave.senderLid, clave.participantLid, clave.remoteJid]
  const salida = []
  for (const jid of campos) {
    if (typeof jid !== "string" || !jid.endsWith("@lid")) continue
    const lid = soloDigitos(jid.split("@")[0].split(":")[0])
    if (lid && !salida.includes(lid)) salida.push(lid)
  }
  return salida
}

export async function resolverNumeroReal(sock, msg, from, esGrupo) {
  const remitente = normalizarRemitente(msg)
  const lids = lidsDeClave(msg, remitente)
  // 1) La clave ya trae el teléfono real (participantPn / senderPn / etc.).
  const telefonos = telefonosDeClave(msg)
  if (telefonos.length) {
    for (const lid of lids) registrarMapaLid(lid, telefonos[0])
    return telefonos[0]
  }
  // 2) Mapa guardado LID -> teléfono (database.json: settings.mapLid).
  const actual = obtenerDB()
  for (const lid of lids) {
    const guardado = soloDigitos(actual.settings.mapLid?.[lid] || "")
    if (/^\d{8,13}$/.test(guardado)) return guardado
  }
  if (lids.length === 0 && typeof remitente === "string" && remitente.endsWith("@s.whatsapp.net")) {
    const directo = soloDigitos(remitente.split("@")[0].split(":")[0])
    if (/^\d{8,13}$/.test(directo)) return directo
  }
  // 3) En grupos, los participantes traen phoneNumber aunque el mensaje venga @lid.
  if (esGrupo && lids.length) {
    try {
      const meta = await obtenerMetaGrupo(sock, from)
      let cambios = false
      const variantes = variantesJid(lids.map((lid) => `${lid}@lid`))
      for (const participante of meta?.participants || []) {
        const telefono = soloDigitos(participante?.phoneNumber || "")
        const idParticipante = String(participante?.id || "")
        if (/^\d{8,13}$/.test(telefono) && idParticipante.endsWith("@lid")) {
          const lidParticipante = digitosJid(idParticipante)
          if (lidParticipante && lidParticipante !== telefono && registrarMapaLid(lidParticipante, telefono, { guardar: false })) cambios = true
        }
      }
      if (cambios) guardarDB()
      const encontrado = (meta?.participants || []).find((p) => participanteCoincide(p, variantes))
      const numeroEncontrado = soloDigitos(encontrado?.phoneNumber || "")
      if (/^\d{8,13}$/.test(numeroEncontrado)) {
        for (const lid of lids) registrarMapaLid(lid, numeroEncontrado)
        return numeroEncontrado
      }
    } catch {}
  }
  // 4) Último recurso: consultar WhatsApp con un JID de teléfono real (nunca con @lid).
  try {
    if (typeof remitente === "string" && remitente.endsWith("@s.whatsapp.net")) {
      const respuesta = await sock.onWhatsApp(remitente)
      const hallado = Array.isArray(respuesta) ? respuesta.find((r) => r?.exists && String(r.jid).endsWith("@s.whatsapp.net")) : null
      if (hallado) {
        const numero = soloDigitos(hallado.jid)
        if (/^\d{8,13}$/.test(numero)) return numero
      }
    }
  } catch {}
  return ""
}

function recorrerArchivos(directorio) {
  const archivos = []
  let entradas = []
  try {
    entradas = fs.readdirSync(directorio, { withFileTypes: true })
  } catch {
    return archivos
  }
  for (const entrada of entradas) {
    const completo = path.join(directorio, entrada.name)
    if (entrada.isDirectory()) {
      archivos.push(...recorrerArchivos(completo))
      continue
    }
    if (entrada.name.endsWith(".js")) archivos.push(completo)
  }
  return archivos.sort()
}

function normalizarPlugin(modulo, archivo, raizCategorias) {
  const crudo = modulo?.default || modulo
  if (!crudo || typeof crudo.execute !== "function") return null
  const nombres = (Array.isArray(crudo.command) ? crudo.command : [crudo.command])
    .map((c) => String(c || "").toLowerCase().trim().replace(/^[#$%/&.!?;]+/, ""))
    .filter(Boolean)
  if (!nombres.length) return null
  const relativa = path.relative(raizCategorias, path.dirname(archivo))
  const categoria = String(crudo.category || relativa.split(path.sep)[0] || "general").toLowerCase()
  return {
    command: [...new Set(nombres)],
    category: categoria,
    group: crudo.group === true,
    admin: crudo.admin === true,
    botAdmin: crudo.botAdmin === true,
    owner: crudo.owner === true,
    description: String(crudo.description || ""),
    file: `${categoria}/${path.basename(archivo)}`,
    execute: crudo.execute
  }
}

export async function cargarComandos(raizCategorias, opciones = {}) {
  const fresco = Boolean(opciones.fresco)
  const archivos = recorrerArchivos(raizCategorias)
  const cargados = []
  const nuevos = new Map()
  for (const archivo of archivos) {
    try {
      const url = pathToFileURL(archivo).href + (fresco ? `?v=${Date.now()}` : "")
      const modulo = await import(url)
      const plugin = normalizarPlugin(modulo, archivo, raizCategorias)
      if (!plugin) continue
      for (const nombre of plugin.command) {
        if (!nuevos.has(nombre)) nuevos.set(nombre, plugin)
      }
      cargados.push(plugin)
    } catch (error) {
      logError("PLUGINS", error, `cargando ${path.basename(archivo)}`)
    }
  }
  indiceComandos.clear()
  for (const [nombre, plugin] of nuevos) indiceComandos.set(nombre, plugin)
  comandosCargados = cargados
  try {
    const url = pathToFileURL(path.join(CARPETA_PLUGINS, "loader.js")).href + (fresco ? `?v=${Date.now()}` : "")
    const moduloPlugins = await import(url)
    pluginsExternos = Array.isArray(moduloPlugins.PLUGINS) ? moduloPlugins.PLUGINS : []
    ejecutarPluginExterno = typeof moduloPlugins.ejecutarPlugin === "function" ? moduloPlugins.ejecutarPlugin : null
  } catch (error) {
    pluginsExternos = []
    ejecutarPluginExterno = null
    logError("PLUGINS", error, "cargando plugins/")
  }
  return cargados
}

export function recargarComandos(raizCategorias) {
  return cargarComandos(raizCategorias, { fresco: true })
}

export function listarComandos() {
  const agrupado = new Map()
  for (const plugin of comandosCargados) {
    if (!agrupado.has(plugin.category)) agrupado.set(plugin.category, [])
    agrupado.get(plugin.category).push(plugin)
  }
  for (const externo of pluginsExternos) {
    const categoria = String(externo.categoria || String(externo.archivo || "").split("/")[0] || "general").toLowerCase()
    if (!agrupado.has(categoria)) agrupado.set(categoria, [])
    agrupado.get(categoria).push({ command: externo.comandos, category: categoria })
  }
  return [...agrupado.entries()]
    .map(([categoria, lista]) => ({
      categoria,
      comandos: lista.flatMap((p) => p.command).sort()
    }))
    .sort((a, b) => a.categoria.localeCompare(b.categoria))
}

export function comandosDisponibles() {
  const nombres = new Set(indiceComandos.keys())
  for (const externo of pluginsExternos) for (const nombre of externo.comandos) nombres.add(nombre)
  return [...nombres].sort()
}

export function buscarComando(nombre) {
  return indiceComandos.get(String(nombre || "").toLowerCase()) || null
}

function limpiarVistos() {
  const ahora = Date.now()
  for (const [clave, tiempo] of vistos) {
    if (ahora - tiempo > TTL_VISTOS_MS) vistos.delete(clave)
  }
  if (vistos.size > MAX_VISTOS) vistos.clear()
}

function conLimite(promesa, milisegundos) {
  let temporizador = null
  const limite = new Promise((_, rechazar) => {
    temporizador = setTimeout(() => rechazar(new Error("El comando tardó demasiado y se canceló")), milisegundos)
  })
  // La promesa subyacente puede terminar (y rechazar) después del límite:
  // se le adjunta un catch para que ese rechazo no quede sin manejar.
  if (typeof promesa?.catch === "function") promesa.catch(() => {})
  return Promise.race([promesa, limite]).finally(() => clearTimeout(temporizador))
}

async function reaccionar(sock, from, msg, emojis) {
  try {
    const elegido = emojis[Math.floor(Math.random() * emojis.length)]
    await sock.sendMessage(from, { react: { text: elegido, key: msg.key } })
  } catch {}
}

// ---------- AUTO-REEL (Instagram) ----------
// Un link de Instagram (reel/reels/p/tv) mandado SIN comando -> el bot baja el
// media (video real del reel o imagen) y lo manda reproducible, en vez de que
// quede la vista previa estatica del link.
const IG_LINK_RE = /https?:\/\/(?:www\.)?(?:instagram\.com|instagr\.am)\/(?:[A-Za-z0-9_.]+\/)?(?:reel|reels|p|tv)\/[A-Za-z0-9_-]+/i
const REEL_COOLDOWN_MS = 10000
const reelUltimos = new Map()

async function autoReelInstagram(sock, from, msg, cuerpo, { instancia, numeroRemitente, esOwner }) {
  const enlace = cuerpo.match(IG_LINK_RE)?.[0]
  if (!enlace) return
  const ahora = Date.now()
  const ultimo = reelUltimos.get(from) || 0
  if (ahora - ultimo < REEL_COOLDOWN_MS) return
  if (reelUltimos.size > 500) reelUltimos.clear()
  reelUltimos.set(from, ahora)
  // Reclamo compartido entre procesos: el principal y los sub-bots reciben el
  // mismo mensaje; solo el primero que llega lo descarga (no se duplica).
  if (!reclamarReel(`${from}|${msg.key?.id || enlace}`)) return
  try {
    const { default: cmdIg } = await import("../comandos/descargas/instagram.js")
    const mReel = {
      key: msg.key,
      id: msg.key?.id,
      chat: from,
      from,
      mensaje: msg,
      prefix: ".",
      sender: numeroRemitente ? `${numeroRemitente}@s.whatsapp.net` : msg.key?.participant || from,
      senderNumber: numeroRemitente,
      pushName: msg.pushName || "",
      isGroup: from.endsWith("@g.us"),
      esOwner: Boolean(esOwner),
      esAdmin: Boolean(esOwner),
      botEsAdmin: false,
      texto: cuerpo,
      args: [enlace],
      quoted: null,
      mentioned: [],
      reply: async (textoRespuesta, extra = {}) => {
        await sock.sendMessage(from, { text: textoRespuesta, ...extra }, { quoted: msg })
      },
      replyMencion: async (textoRespuesta, menciones) => {
        await sock.sendMessage(from, { text: textoRespuesta, mentions: menciones }, { quoted: msg })
      },
      reaccionar: (emojis) => reaccionar(sock, from, msg, emojis)
    }
    const ctxReel = { prefix: ".", db: obtenerDB(), guardarDB }
    await cmdIg.execute(sock, mReel, [enlace], ctxReel)
  } catch (error) {
    logError(instancia, error, "auto-reel instagram")
  }
}

// Actividad por mensaje: cada 30 s por usuario suma XP y coins.
// Antes el nivel y las coins solo subian con pocos comandos y el perfil
// quedaba siempre en Nivel 0 / Coins 0.
const ACTIVIDAD_COOLDOWN_MS = 30000
function premiarActividad(userId) {
  try {
    const actual = obtenerDB()
    const clave = String(userId || "")
    if (!clave) return
    const ahora = Date.now()
    if (!actual.profiles[clave] || typeof actual.profiles[clave] !== "object") {
      actual.profiles[clave] = { xp: 0, level: 1, description: "", birthday: "", genre: "", favourite: "", married: null, marryHistory: [], lastXp: 0 }
    }
    const perfil = actual.profiles[clave]
    if (ahora - (Number(perfil.lastXp) || 0) < ACTIVIDAD_COOLDOWN_MS) return
    perfil.lastXp = ahora
    let nivel = Math.max(1, Math.floor(Number(perfil.level) || 1))
    let xp = Math.max(0, Number(perfil.xp) || 0) + 5 + Math.floor(Math.random() * 11)
    while (xp >= nivel * 100) {
      xp -= nivel * 100
      nivel += 1
    }
    perfil.level = nivel
    perfil.xp = xp
    if (!actual.economy[clave] || typeof actual.economy[clave] !== "object") {
      actual.economy[clave] = { coins: 0, bank: 0, lastDaily: 0, lastWork: 0, lastCrime: 0, lastSlut: 0, inventory: {} }
    }
    const econ = actual.economy[clave]
    econ.coins = (Number(econ.coins) || 0) + 5 + Math.floor(Math.random() * 16)
    guardarDB()
  } catch {}
}

export async function procesarMensaje(sock, entrante, opciones = {}) {
  const instancia = opciones.instancia || "BOT PRINCIPAL"
  const subbotManager = opciones.subbotManager || null
  try {
    const contenido = desenvuelto(entrante?.message)
    if (!contenido) return
    const msg = { ...entrante, message: contenido }
    const from = msg.key?.remoteJid
    if (!from) return
    if (from === "status@broadcast" || from.endsWith("@newsletter")) return
    const deMiCuenta = Boolean(msg.key?.fromMe)
    const idMensaje = msg.key?.id
    // Los sub-bots comparten este mismo handler y la misma tabla de comandos:
    // el anti-duplicado se guarda por instancia (bot principal / cada sub-bot)
    // para que un sub-bot responda aunque el mensaje tambien le llegue al principal.
    const claveVisto = `${instancia}|${idMensaje}`
    if (idMensaje) {
      if (vistos.has(claveVisto)) return
      vistos.set(claveVisto, Date.now())
      limpiarVistos()
    }
    const esGrupo = from.endsWith("@g.us")
    // Mensajes escritos desde la propia cuenta del bot (el sub-bot mandando el
    // comando en sus chats o en "mensajes a mi mismo"): el remitente es el bot.
    const sender = jidBase(deMiCuenta ? String(sock.user?.id || normalizarRemitente(msg)) : normalizarRemitente(msg))
    if (!sender) return
    const numeroRemitente = soloDigitos(sender.split("@")[0].split(":")[0])
    // WhatsApp identifica cada vez más cuentas por LID (@lid, también al usar
    // nombre de usuario): ese número NO es un teléfono y no sirve para vincular.
    const senderEsLid = String(sender).endsWith("@lid")
    const cuerpo = extraerTexto(contenido)
    if (esGrupo) {
      try {
        const dbActual = obtenerDB()
        if (!dbActual.settings) dbActual.settings = {}
        if (!dbActual.settings.miembrosGrupo) dbActual.settings.miembrosGrupo = {}
        if (!Array.isArray(dbActual.settings.miembrosGrupo[from])) dbActual.settings.miembrosGrupo[from] = []
        if (!dbActual.settings.miembrosGrupo[from].includes(sender)) {
          dbActual.settings.miembrosGrupo[from].push(sender)
          guardarDB()
        }
      } catch {}
    }

    if (contenido?.videoMessage?.viewOnce === true) {
      const ahora = Date.now()
      for (const [clave, registro] of vistaUnica) if (ahora > registro.vence) vistaUnica.delete(clave)
      const registro = { videoMessage: contenido.videoMessage, key: msg.key, vence: ahora + TTL_VISTA_UNICA_MS }
      vistaUnica.set(`${from}|${sender}`, registro)
      vistaUnica.set(`${from}|${numeroRemitente}`, registro)
    }

    // Cache de videos/documentos recientes del chat (indexados por id del
    // mensaje): cuando alguien responde a un video, WhatsApp puede mandar
    // el citado como stub (sin mediaKey/url) y .s2 recupera el original por
    // su stanzaId usando este cache. TTL 30 min.
    try {
      const vid = contenido?.videoMessage
      const doc = contenido?.documentMessage
      if (idMensaje && (vid || doc)) {
        const ahora = Date.now()
        for (const [clave, registro] of vistaUnica) if (ahora > registro.vence) vistaUnica.delete(clave)
        const registro = {
          videoMessage: vid || null,
          documentMessage: doc || null,
          key: msg.key,
          vence: ahora + 30 * 60 * 1000
        }
        vistaUnica.set(`${from}|${idMensaje}`, registro)
      }
    } catch {}

    const PREFIJOS = prefijosPara(instancia, opciones.numeroBot)
    const prefijoUsado = cuerpo ? PREFIJOS.find((p) => cuerpo.startsWith(p)) : null
    const argsBrutos = prefijoUsado ? cuerpo.slice(prefijoUsado.length).trim().split(/ +/) : []
    const comando = prefijoUsado ? String(argsBrutos.shift() || "").toLowerCase() : ""
    const args = argsBrutos
    const texto = args.join(" ")
    // PAUSA REVERSIBLE + INTERRUPTORES POR INSTANCIA
    // Se resuelve ANTES de tocar la red: un bot pausado (panel o .pausarbot) o
    // un grupo apagado para ESTA instancia no responde absolutamente nada. La
    // unica excepcion: que su dueno escriba .prenderbot o .bot on para
    // encenderlo de nuevo (la sesion guardada no se borra nunca).
    const instanciaId = opciones?.numeroBot ? String(opciones.numeroBot).replace(/[^0-9]/g, "") : "principal"
    const estadoInst = estadoInstancia(instanciaId)
    const pausadoGlobal = instanciaPausada(instanciaId)
    const grupoSilenciado = Boolean(esGrupo && estadoInst.gruposOff[from] === true)
    const comandoSilenciado = Boolean(comando) && estadoInst.comandosOff.includes(comando)
    if (pausadoGlobal || grupoSilenciado || comandoSilenciado) {
      const accionPedida = String(args[0] || "").toLowerCase()
      // Un sub-bot apagado solo en este grupo puede volver con .subon <numero>.
      const esSubOn = ["subon", "subprender", "prendersub"].includes(comando)
      const destinoSub = String(args[0] || "").replace(/[^0-9]/g, "")
      const propioSub = soloDigitos(opciones.numeroBot || "")
      const enciendeGrupo = esSubOn && grupoSilenciado && propioSub && (!destinoSub || destinoSub === propioSub)
      const enciende =
        comando === "prenderbot" || enciendeGrupo || (comando === "bot" && ["on", "activar", "encender", "1"].includes(accionPedida))
      const duenoRapido =
        numerosOwner().has(numeroRemitente) ||
        Boolean(opciones.numeroBot && soloDigitos(duenoDeSubbot(opciones.numeroBot) || "") === numeroRemitente)
      if (!(enciende && duenoRapido)) return
    }

    // Los mensajes propios sin comando NO vuelven por aca: caen al bloque
    // AUTO-REEL de abajo, que solo los procesa si son reenvios de canal de otra
    // newsletter (modo self). Cualquier otro mensaje propio se ignora ahi.
    const contexto = contextoDe(contenido)
    const mentioned = Array.isArray(contexto.mentionedJid) ? contexto.mentionedJid : []
    const quoted = contexto.quotedMessage || null
    const citado = participanteCitadoDe(contexto)

    const meta = esGrupo ? await obtenerMetaGrupo(sock, from).catch(() => null) : null
    // Modo sub-bots del grupo (lo cambia el comando .subbots):
    //   "on"   -> responden el bot oficial y los sub-bots (los dos)
    //   "off"  -> responde solamente el bot oficial
    //   "auto" -> sin configurar: comportamiento de siempre (los sub-bots
    //             callan solo cuando el bot oficial está en el grupo)
    const modoSubbots = esGrupo ? modoSubbotsDeGrupo(from) : "auto"
    const esComandoSubbots = comando === "subbots"
    const tieneAlOficial = esGrupo ? grupoTieneAlOficial(meta, numeroBotOficial()) : false
    // Modo "auto" (de siempre): si el bot oficial también está en este grupo,
    // los sub-bots no responden nada (así solo el oficial entrega el código de
    // vinculación). En los grupos donde el oficial no está, funcionan normal.
    // EXCEPCIONES: se responde igual cuando el mensaje viene de la PROPIA
    // cuenta del sub-bot (fromMe: el chat con uno mismo o lo mandado desde ese
    // teléfono) y cuando el comando lo escribe el dueño que vinculó el
    // sub-bot, así puede usar su sub-bot aunque el oficial esté en el grupo.
    const duenoDelSubbot = opciones.numeroBot ? soloDigitos(duenoDeSubbot(opciones.numeroBot) || "") : ""
    const esDuenoDelSubbot =
      Boolean(duenoDelSubbot) &&
      [...variantesJid([
        sender,
        msg.key?.participant,
        msg.key?.participantAlt,
        msg.key?.participantPn,
        msg.key?.senderPn,
        msg.key?.senderLid,
        msg.key?.remoteJidAlt
      ])].some((jid) => digitosJid(jid) === duenoDelSubbot)
    // En modo "on" contestan los dos: el oficial (esta instancia) y los
    // sub-bots del grupo. Ya no se calla el oficial.
    if (esGrupo && opciones.numeroBot) {
      if (modoSubbots === "off") {
        // Solo responde el oficial; de .subbots se encarga él si está.
        if (!esComandoSubbots || tieneAlOficial) return
      } else if (modoSubbots === "on") {
        // Los sub-bots responden siempre. El comando .subbots lo maneja el
        // oficial si está presente, para no contestar dos veces lo mismo.
        if (esComandoSubbots && tieneAlOficial) return
      } else if (!deMiCuenta && !esDuenoDelSubbot && tieneAlOficial) {
        return
      }
    }
    // Contador de mensajes del grupo (para .topcount, .msgcount y .topinactive).
    // Si el bot oficial está en el grupo, cuenta solo él: así no se cuenta doble.
    if (esGrupo && !deMiCuenta && (!opciones.numeroBot || !tieneAlOficial)) {
      contarMensaje(from, sender)
    }
    const nombreGrupo = meta?.subject || from.split("@")[0]
    const origen = esGrupo ? `GRUPO (${nombreGrupo})` : "PRIVADO"
    const nombreUsuario = msg.pushName || numeroRemitente || "desconocido"
    const usuario = `${nombreUsuario} (+${numeroRemitente || "sin número"})`

    logMensaje({
      instancia,
      origen,
      usuario,
      tipo: detectarTipo(contenido, Boolean(prefijoUsado)),
      contenido: cuerpo || "[multimedia sin texto]"
    })

    if (!prefijoUsado || !comando) {
      // SPACK: si el usuario activo el modo pack (.spack N) y manda una imagen
      // SIN comando, se colecta hasta completar la cuenta y se devuelven todas
      // como stickers. Antes este consumidor solo existia en index-legacy.js
      // (que no se usa): el comando activaba el modo y nadie juntaba las fotos.
      const packPendiente = SPACK_PENDIENTES.get(`${from}|${sender}`)
      if (packPendiente && contenido?.imageMessage) {
        if (Date.now() > packPendiente.vence) {
          SPACK_PENDIENTES.delete(`${from}|${sender}`)
        } else {
          try {
            const bufferPack = await downloadMediaMessage(msg, "buffer", {}, { logger: LOGGER_SILENCIOSO })
            packPendiente.buffers.push(bufferPack)
            packPendiente.restantes -= 1
            if (packPendiente.restantes > 0) {
              await sock.sendMessage(from, { text: `*${packPendiente.buffers.length}/${packPendiente.total}* recibidas — faltan *${packPendiente.restantes}*` }, { quoted: msg })
              return
            }
            SPACK_PENDIENTES.delete(`${from}|${sender}`)
            await sock.sendMessage(from, { text: "������ Creando el pack de stickers..." }, { quoted: msg })
            for (const imagenPack of packPendiente.buffers) {
              try {
                await sock.sendMessage(from, { sticker: await imageToSticker(imagenPack) }, { quoted: msg })
              } catch {}
            }
          } catch (errorSpack) {
            logError(instancia, errorSpack, "spack multi-imagen")
            await sock.sendMessage(from, { text: "❌ Error al bajar una imagen del pack, mandala de nuevo" }, { quoted: msg })
          }
          return
        }
      }
      // AUTO-REEL: un link de Instagram/reel mandado SIN comando -> el bot baja
      // el media (video real del reel o imagen) y lo manda reproducible, en vez
      // de que quede la vista previa estatica del link.
      // Tambien cubre el modo self: el dueño reenvia el post del canal desde la
      // cuenta del bot (fromMe) y el reel baja igual. La guardia anti-bucle usa
      // el JID del canal: el wrap de canal.js SIEMPRE firma con CANAL_JID, un
      // reenvio real de canal trae el JID del canal de origen (distinto).
      const esOwnerRapido = numerosOwner().has(numeroRemitente)
      const antilinkActivo = esGrupo && ajustesGrupo(from)?.antilink && !esOwnerRapido
      const contextoMsg = contenido?.extendedTextMessage?.contextInfo
        || contenido?.imageMessage?.contextInfo
        || contenido?.videoMessage?.contextInfo
        || contenido?.documentMessage?.contextInfo
        || null
      const jidCanalOrigen = contextoMsg?.forwardedNewsletterMessageInfo?.newsletterJid || ""
      const esReenvioCanalReal = Boolean(jidCanalOrigen) && jidCanalOrigen !== CANAL_JID
      if (cuerpo && !antilinkActivo && (!deMiCuenta || esReenvioCanalReal)) {
        await autoReelInstagram(sock, from, msg, cuerpo, { instancia, numeroRemitente, esOwner: esOwnerRapido })
      }
      if (!deMiCuenta) premiarActividad(sender)
      return
    }

    if (REACCIONES[comando]) reaccionar(sock, from, msg, REACCIONES[comando]).catch(() => {})

    const plugin = indiceComandos.get(comando)
    const actual = obtenerDB()
    const propietarios = numerosOwner()
    // En un sub-bot, quien lo vinculó también es dueño de ese sub-bot: puede
    // usar los comandos de dueño sin tener permisos sobre el bot principal.
    if (opciones.numeroBot) {
      const duenoSubbot = duenoDeSubbot(opciones.numeroBot)
      if (duenoSubbot) propietarios.add(duenoSubbot)
    }
    const numeroBot = soloDigitos((sock.user?.id || "").split(":")[0])
    if (numeroBot) propietarios.add(numeroBot)
    const variantesRemitente = variantesJid([
      msg.key?.participant,
      msg.key?.participantAlt,
      msg.key?.participantPn,
      msg.key?.senderPn,
      msg.key?.senderLid,
      msg.key?.remoteJidAlt,
      sender
    ])
    let esOwner = propietarios.has(numeroRemitente)
    if (!esOwner) {
      for (const jid of variantesRemitente) {
        if (propietarios.has(digitosJid(jid))) {
          esOwner = true
          break
        }
      }
    }
    if (!esOwner) {
      // WhatsApp puede mandar solo el @lid: se resuelve con el mapa guardado
      // o con los participantes del grupo para comparar con el número dueño.
      const lid = digitosJid(sender)
      const mapeado = soloDigitos(actual.settings.mapLid?.[lid] || "")
      if (mapeado && propietarios.has(mapeado)) esOwner = true
    }
    if (!esOwner && esGrupo) {
      const numeroReal = await resolverNumeroReal(sock, msg, from, esGrupo).catch(() => "")
      if (numeroReal && propietarios.has(soloDigitos(numeroReal))) esOwner = true
    }
    const esAdminDelGrupo = esGrupo ? await esAdminDeGrupo(sock, from, variantesRemitente) : false
    const esAdmin = esAdminDelGrupo || esOwner
    const botEsAdmin = esGrupo ? await botEsAdminDeGrupo(sock, from, [opciones.numeroBot, numeroBotOficial()]) : false

    const reply = async (textoRespuesta, extra = {}) => {
      try {
        let texto = textoRespuesta
        if (typeof texto === "string" && /^\s*uso:\s*/i.test(texto)) {
          const lineas = texto.trim().split("\n")
          const primera = lineas[0].replace(/^\s*uso:\s*/i, "").replace(/^#/, prefijoUsado || "#")
          const resto = lineas.slice(1).map((linea) => {
            const limpia = linea.trim().replace(/^>\s*/, "").replace(/^#/, prefijoUsado || "#")
            return `> ${limpia}`
          })
          texto = ["🦋 EʀᴢᴀBᴏᴛ-ᴍᴅ 🦋", "ʚ USO DEL COMANDO ɞ", `> ${primera}`, ...resto].join("\n")
        } else if (typeof texto === "string") {
          const limpio = texto.trim()
          const yaFormateado = /^🦋\s*EʀᴢᴀBᴏᴛ-M[ᗪD]\s*🦋/iu.test(limpio) || /^ʚ\s+.+\s+ɞ\s*$/mu.test(limpio)
          if (limpio && !yaFormateado) {
            const cuerpo = limpio.split("\n").map((linea) => {
              const l = linea.trim().replace(/^>\s*/, "")
              return l ? `> ${l}` : ">"
            }).join("\n")
            texto = ["🦋 EʀᴢᴀBᴏᴛ-ᴍᴅ 🦋", "ʚ USO DEL COMANDO ɞ", cuerpo].join("\n")
          }
        }
        await sock.sendMessage(from, { text: texto, ...extra }, { quoted: msg })
      } catch (error) {
        logError(instancia, error, "enviando respuesta")
      }
    }

    const replyMencion = async (textoRespuesta, menciones) => {
      await reply(textoRespuesta, { mentions: menciones })
    }

    if (esGrupo && !esOwner) {
      const ajustes = ajustesGrupo(from)
      if (ajustes.onlyadmin && !esAdmin) return
    }

    if (esGrupo) {
      const ajustes = ajustesGrupo(from)
      if (ajustes.antilink && !esOwner && !esAdmin && ENLACE_REGEX.test(cuerpo) && from !== "status@broadcast") {
        if (botEsAdmin) {
          try {
            await sock.sendMessage(from, { delete: msg.key })
            await reply(panel("ANTI-LINK", `> @${numeroRemitente} los enlaces no están permitidos en este grupo 🔗🚫`), {
              mentions: [`${numeroRemitente}@s.whatsapp.net`]
            })
          } catch (error) {
            logError(instancia, error, "borrando enlace")
          }
          return
        }
      }
    }

    if (esGrupo && !opciones.numeroBot) {
      const ajustes = ajustesGrupo(from)
      if (ajustes.botOff && !esOwner) {
        const quierePrender = (comando === "bot" || comando === "grupo") && ["on", "activar", "encender", "1"].includes(String(args[0] || "").toLowerCase())
        if (!quierePrender || !esAdmin) return
      }
    }

    if (!opciones.numeroBot && estaDesactivado(from, comando) && !esOwner && comando !== "comando") {
      return
    }

    // DEFENSAS: cooldown por comando y usuario, limite por chat y bloqueo
    // automatico de spammers. Si el bot esta saturado contesta "lento" en vez
    // de encolar mas trabajo.
    const permiso = revisarComando({ instancia, chat: from, sender, numero: numeroRemitente, comando, esOwner })
    if (!permiso.ok) {
      if (permiso.texto) await reply(panel("SEGURIDAD", permiso.texto))
      return
    }
    if (saturado()) {
      await reply(panel("UN MOMENTO", TEXTO_SATURADO))
      return
    }

    const pluginExterno = pluginsExternos.find((externo) => externo.comandos.includes(comando))
    if (pluginExterno && ejecutarPluginExterno) {
      const contextoExterno = {
        sock,
        from,
        msg,
        command: comando,
        text: texto,
        args,
        prefix: prefijoUsado,
        reply,
        replyWithMention: replyMencion,
        sender,
        senderNumber: numeroRemitente,
        isOwner: esOwner,
        isAdmin: esAdmin,
        isGroup: esGrupo,
        quoted,
        mentioned,
        vistaUnicaMap: vistaUnica,
        reaccionar: (emojis) => reaccionar(sock, from, msg, Array.isArray(emojis) ? emojis : [emojis])
      }
      registrarActividad({ comando, instancia, grupo: nombreGrupo, esGrupo })
      if (esGrupo && !deMiCuenta && (!opciones.numeroBot || !tieneAlOficial)) contarComando(from, sender)
      logComando({ instancia, origen, usuario, argumentos: texto, comando: prefijoUsado + comando })
      reaccionarConSticker(sock, from, msg, comando).catch(() => {})
      try {
        const corridaExterna = await ejecutarEnCola(() => conLimite(ejecutarPluginExterno(contextoExterno), TIMEOUT_COMANDO_MS))
        if (corridaExterna && corridaExterna.saturado) await reply(panel("UN MOMENTO", TEXTO_SATURADO))
      } catch (error) {
        logError(instancia, error, `plugin ${comando}`)
        await reply(panel("ERROR EN EL COMANDO", `> El comando *${prefijoUsado}${comando}* falló 😕\n> ${String(error?.message || error).slice(0, 200)}`))
      }
      return
    }

    if (!plugin) return

    if (plugin.owner && !esOwner) {
      await reply(panel("SOLO EL DUEÑO", "> Este comando es exclusivo del dueño del bot 🔒"))
      return
    }
    if (plugin.group && !esGrupo) {
      await reply(panel("SOLO GRUPOS", "> Este comando funciona únicamente dentro de un grupo 👥"))
      return
    }
    if (plugin.admin && !esOwner && !esAdmin) {
      await reply(panel("SOLO ADMINS", "> Necesitás ser admin del grupo para usar este comando 🛡️"))
      return
    }
    if (plugin.botAdmin && !botEsAdmin) {
      await reply(panel("NECESITO SER ADMIN", "> Para ejecutar eso necesito ser admin del grupo ⚙️"))
      return
    }

    const numeroReal = senderEsLid
      ? await resolverNumeroReal(sock, msg, from, esGrupo).catch(() => "")
      : numeroRemitente && numeroRemitente.length <= 13
        ? numeroRemitente
        : await resolverNumeroReal(sock, msg, from, esGrupo).catch(() => "")
    const numeroFinal = numeroReal || numeroRemitente

    const m = {
      key: msg.key,
      id: idMensaje,
      chat: from,
      from,
      mensaje: msg,
      prefix: prefijoUsado,
      sender,
      senderNumber: numeroFinal,
      numeroReal: numeroReal || "",
      senderEsLid,
      pushName: msg.pushName || "",
      isGroup: esGrupo,
      groupName: nombreGrupo,
      esOwner,
      esAdmin,
      botEsAdmin,
      texto: cuerpo,
      args,
      quoted,
      mentioned,
      citado,
      reply,
      replyMencion,
      reaccionar: (emojis) => reaccionar(sock, from, msg, emojis)
    }

    const entorno = {
      instancia,
      numeroBot: opciones.numeroBot || "",
      subbotManager,
      prefix: prefijoUsado,
      panel,
      db: actual,
      guardarDB,
      plugins: comandosCargados,
      comandos: comandosDisponibles(),
      listarCategorias: listarComandos,
      obtenerMeta: (jid) => obtenerMetaGrupo(sock, jid),
      numeroReal: (jidGrupo) => resolverNumeroReal(sock, msg, jidGrupo || from, esGrupo),
      esAdminDe: (jidGrupo) => esAdminDeGrupo(sock, jidGrupo, variantesRemitente),
      reaccionar: (emojis) => reaccionar(sock, from, msg, emojis)
    }

    registrarActividad({ comando, instancia, grupo: nombreGrupo, esGrupo })
    if (esGrupo && !deMiCuenta && (!opciones.numeroBot || !tieneAlOficial)) contarComando(from, sender)
    logComando({ instancia, origen, usuario, argumentos: texto, comando: prefijoUsado + comando })
    // Reacción automática con sticker de Erza al mensaje del comando.
    // Va después de los permisos y no se espera: si falla o tarda, el comando sigue igual.
    reaccionarConSticker(sock, from, msg, comando).catch(() => {})

    try {
      const corrida = await ejecutarEnCola(() => conLimite(Promise.resolve(plugin.execute(sock, m, args, entorno)), TIMEOUT_COMANDO_MS))
      if (corrida && corrida.saturado) await reply(panel("UN MOMENTO", TEXTO_SATURADO))
    } catch (error) {
      logError(instancia, error, `comando ${prefijoUsado}${comando}`)
      await reply(panel("ERROR EN EL COMANDO", `> El comando *${prefijoUsado}${comando}* falló 😕\n> ${String(error?.message || error).slice(0, 200)}`))
    }
  } catch (error) {
    logError(instancia, error, "procesando mensaje")
  }
}
