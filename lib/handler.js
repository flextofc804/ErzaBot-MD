import fs from "fs"
import path from "path"
import { pathToFileURL, fileURLToPath } from "url"
import { obtenerDB, guardarDB, ajustesGrupo, estaDesactivado, numerosOwner, reclamarReel, duenoDeSubbot, modoSubbotsDeGrupo, estadoInstancia, registrarMapaLid, apagarGrupoInstancia } from "./db.js"
import { instanciaPausada } from "./panelState.js"
import { leerCredsEnDisco } from "./auth-state-cifrado.js"
import { logMensaje, logComando, logEvento, logError } from "./logger.js"
import { REACCIONES } from "./reacciones.js"
import { reaccionarConSticker } from "./reaccion-sticker.js"
import { downloadMediaMessage } from "@whiskeysockets/baileys"
import pino from "pino"
import { SPACK_PENDIENTES } from "./sticker-pack.js"
import { imageToSticker } from "./media-tools.js"
import { revisarComando, ejecutarEnCola, saturado, TEXTO_SATURADO } from "./defensas.js"
import { registrar as registrarActividad } from "./actividad.js"
import { GRUPO_ID, GRUPO_CODIGO } from "../config.js"

const PREFIJOS_BASE = ["#", "$", "%", "&", "/", ".", "!", "?", ";"]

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

const PANEL_TOP = "╭" + "─".repeat(26) + "╮\n  ⋆ ୲୳ ⋆ ᴇʀᴢᴀʙᴏᴛ-ᴍᴅ/OFC ⋆ ୲୳ ⋆\n╰" + "─".repeat(26) + "╯"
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
  const lineasCuerpo = String(cuerpo || "")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
    .map((l) => l.replace(/^>\s*/, ""))
  const salida = ["⋆｡°✩ 𝐉𝐮𝐯𝐢𝐚𝐁𝐨𝐭-𝐌𝐃 ✩°｡⋆", `ʚ ${etiqueta} ɞ`]
  for (const linea of lineasCuerpo) salida.push(`> ${linea}`)
  return salida.join("\n")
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
let cacheOficial = { numero: "", lid: "", tiempo: 0 }

function datosOficial() {
  if ((cacheOficial.numero || cacheOficial.lid) && Date.now() - cacheOficial.tiempo < TTL_OFICIAL_MS) return cacheOficial
  for (const carpeta of [path.dirname(SESION_OFICIAL), path.dirname(SESION_OFICIAL_VIEJA)]) {
    try {
      const datos = leerCredsEnDisco(carpeta).creds
      const numero = digitosJid(datos?.me?.id || datos?.me?.lid || "")
      const lid = digitosJid(datos?.me?.lid || "")
      if (numero || lid) {
        cacheOficial = { numero, lid, tiempo: Date.now() }
        return cacheOficial
      }
    } catch {}
  }
  return { numero: "", lid: "", tiempo: Date.now() }
}

export function numeroBotOficial() {
  return datosOficial().numero
}

function grupoTieneAlOficial(meta, numeroOficial) {
  if (!meta || !numeroOficial) return false
  const oficial = datosOficial()
  const variantes = variantesJid([`${numeroOficial}@s.whatsapp.net`, oficial.lid ? `${oficial.lid}@lid` : ""])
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
  try {
    const dbMap = obtenerDB()
    const mapLid = dbMap?.settings?.mapLid || {}
    for (const v of [...buscados]) {
      const d = digitosJid(v)
      if (mapLid[d]) buscados.add(mapLid[d])
      for (const [lid, num] of Object.entries(mapLid)) {
        if (digitosJid(num) === d && lid) buscados.add(lid)
      }
    }
  } catch {}
  if (buscados.size === 0) return false
  const esAdmin = (meta) =>
    (meta?.participants || []).some(
      (p) => participanteCoincide(p, buscados) && (p?.admin === "admin" || p?.admin === "superadmin")
    )
  try {
    const meta = await obtenerMetaGrupo(sock, jid)
    if (esAdmin(meta)) return true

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

    const fresca = await sock.groupMetadata(jid)
    metaGrupos.set(jid, { meta: fresca, tiempo: Date.now() })
    return esAdmin(fresca)
  } catch {
    return false
  }
}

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
  const trabajo = (async () => {
    const remitente = normalizarRemitente(msg)
  const lids = lidsDeClave(msg, remitente)

  const telefonos = telefonosDeClave(msg)
  if (telefonos.length) {
    for (const lid of lids) registrarMapaLid(lid, telefonos[0])
    return telefonos[0]
  }

  const actual = obtenerDB()
  for (const lid of lids) {
    const guardado = soloDigitos(actual.settings.mapLid?.[lid] || "")
    if (/^\d{8,13}$/.test(guardado)) return guardado
  }
  if (lids.length === 0 && typeof remitente === "string" && remitente.endsWith("@s.whatsapp.net")) {
    const directo = soloDigitos(remitente.split("@")[0].split(":")[0])
    if (/^\d{8,13}$/.test(directo)) return directo
  }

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
  })()
  const timeout = new Promise((resolve) => setTimeout(() => resolve(""), 4000))
  return Promise.race([trabajo, timeout])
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
    soloPrincipal: crudo.soloPrincipal === true,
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

export function catalogoComandos() {
  const lista = comandosCargados.map((plugin) => ({
    command: [...plugin.command],
    category: plugin.category,
    description: plugin.description,
    owner: Boolean(plugin.owner),
    admin: Boolean(plugin.admin),
    group: Boolean(plugin.group),
    soloPrincipal: Boolean(plugin.soloPrincipal),
    file: plugin.file
  }))
  for (const externo of pluginsExternos) {
    const category = String(externo.categoria || String(externo.archivo || "").split("/")[0] || "general").toLowerCase()
    lista.push({
      command: [...(externo.comandos || [])],
      category,
      description: String(externo.descripcion || ""),
      owner: false,
      admin: false,
      group: false,
      file: externo.archivo || ""
    })
  }
  return lista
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

  if (typeof promesa?.catch === "function") promesa.catch(() => {})
  return Promise.race([promesa, limite]).finally(() => clearTimeout(temporizador))
}

async function reaccionar(sock, from, msg, emojis) {
  try {
    const elegido = emojis[Math.floor(Math.random() * emojis.length)]
    await sock.sendMessage(from, { react: { text: elegido, key: msg.key } })
  } catch {}
}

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

async function enviarInvitacionGrupo(sock, chat) {
  const codigo = GRUPO_CODIGO
  if (!codigo || !GRUPO_ID || chat === GRUPO_ID) return
  let subject = GRUPO_ID
  try {
    const meta = await sock.groupMetadata(GRUPO_ID)
    if (meta?.subject) subject = meta.subject
  } catch {}
  const inviteExpiration = Math.floor(Date.now() / 1000) + 3 * 24 * 60 * 60
  let photoBytes = null
  for (const calidad of ["image", "preview"]) {
    if (photoBytes) break
    try {
      const url = await sock.profilePictureUrl(GRUPO_ID, calidad)
      if (!url) continue
      const res = await fetch(url)
      if (res.ok) photoBytes = Buffer.from(await res.arrayBuffer())
    } catch {}
  }
  const dataUri = photoBytes ? "data:image/jpeg;base64," + photoBytes.toString("base64") : null
  try {
    await sock.sendMessage(chat, {
      groupInvite: {
        jid: GRUPO_ID,
        inviteCode: codigo,
        inviteExpiration,
        subject,
        text: ""
      }
    }, {
      quoted: undefined,
      getProfilePicUrl: async () => dataUri
    })
  } catch (e) {
    console.warn("[invitacion] no se pudo enviar:", String(e?.message || e))
  }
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

    const claveVisto = `${instancia}|${idMensaje}`
    if (idMensaje) {
      if (vistos.has(claveVisto)) return
      vistos.set(claveVisto, Date.now())
      limpiarVistos()
    }
    const esGrupo = from.endsWith("@g.us")
    let permitirInvitacion = from !== GRUPO_ID

    const sender = jidBase(deMiCuenta ? String(sock.user?.id || normalizarRemitente(msg)) : normalizarRemitente(msg))
    if (!sender) return
    const numeroRemitente = soloDigitos(sender.split("@")[0].split(":")[0])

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

    const triggerJuviaOff = /^(juviabot|juviabot|juvia)\.off$/i.test(String(cuerpo).trim())

    const instanciaId = opciones?.numeroBot ? String(opciones.numeroBot).replace(/[^0-9]/g, "") : "principal"
    const estadoInst = estadoInstancia(instanciaId)
    const pausadoGlobal = instanciaPausada(instanciaId)
    const grupoSilenciado = Boolean(esGrupo && estadoInst.gruposOff[from] === true)
    const comandoSilenciado = Boolean(comando) && estadoInst.comandosOff.includes(comando)
    const accionPedida = String(args[0] || "").toLowerCase()
    const botOnPedido =
      (comando === "bot" || comando === "grupo") &&
      ["on", "activar", "encender", "1"].includes(accionPedida)

    // Anti-link: la proteccion sigue activa aunque el bot este apagado en el
    // grupo. Se revisa antes del corte de silencio y tambien para mensajes sin
    // prefijo. Nunca actua sobre el dueño ni sobre un admin del grupo.
    if (esGrupo && !deMiCuenta && !pausadoGlobal) {
      const ajustesProteccion = ajustesGrupo(from)
      if (ajustesProteccion?.antilink && ENLACE_REGEX.test(cuerpo) && from !== "status@broadcast") {
        const variantesProteccion = variantesJid([
          sender,
          msg.key?.participant,
          msg.key?.participantAlt,
          msg.key?.participantPn,
          msg.key?.senderPn,
          msg.key?.senderLid,
          msg.key?.remoteJidAlt
        ])
        const duenoProteccion =
          numerosOwner().has(numeroRemitente) ||
          Boolean(opciones.numeroBot && soloDigitos(duenoDeSubbot(opciones.numeroBot) || "") === numeroRemitente) ||
          soloDigitos((sock.user?.id || "").split(":")[0]) === numeroRemitente
        if (!duenoProteccion) {
          const esAdminProteccion = await esAdminDeGrupo(sock, from, variantesProteccion).catch(() => false)
          if (!esAdminProteccion) {
            const botAdminProteccion = await botEsAdminDeGrupo(sock, from, [opciones.numeroBot, numeroBotOficial()]).catch(() => false)
            if (botAdminProteccion) {
              try {
                await sock.sendMessage(from, { delete: msg.key })
                await sock.sendMessage(
                  from,
                  {
                    text: panel("ANTI-LINK", `> @${numeroRemitente} los enlaces no están permitidos en este grupo 🔗🚫`),
                    mentions: [`${numeroRemitente}@s.whatsapp.net`]
                  },
                  { quoted: msg }
                )
              } catch (error) {
                logError(instancia, error, "borrando enlace")
              }
              return
            }
          }
        }
      }
    }

    // Grupo apagado: silencio total. El UNICO comando que se escucha es
    // $bot on, y solo de un admin o del dueño: si lo pide otro, no se responde
    // nada (nada de avisos repetidos en un grupo apagado).
    if (grupoSilenciado) {
      if (!botOnPedido) return
      const variantesPrender = variantesJid([
        sender,
        msg.key?.participant,
        msg.key?.participantAlt,
        msg.key?.participantPn,
        msg.key?.senderPn,
        msg.key?.senderLid,
        msg.key?.remoteJidAlt
      ])
      const duenoPrender = opciones.numeroBot ? soloDigitos(duenoDeSubbot(opciones.numeroBot) || "") : ""
      const esOwnerPrender =
        numerosOwner().has(numeroRemitente) ||
        (Boolean(duenoPrender) && variantesPrender.some((jid) => digitosJid(jid) === duenoPrender)) ||
        soloDigitos((sock.user?.id || "").split(":")[0]) === numeroRemitente
      if (!esOwnerPrender) {
        const esAdminPrender = await esAdminDeGrupo(sock, from, variantesPrender).catch(() => false)
        if (!esAdminPrender) return
      }
    }

    if (pausadoGlobal || comandoSilenciado) {
      const enciende =
        ["prenderbot", "despertarbot", "encenderbot"].includes(comando) ||
        botOnPedido ||
        triggerJuviaOff
      const duenoRapido =
        deMiCuenta && !opciones.numeroBot ||
        numerosOwner().has(numeroRemitente) ||
        Boolean(opciones.numeroBot && soloDigitos(duenoDeSubbot(opciones.numeroBot) || "") === numeroRemitente) ||
        soloDigitos((sock.user?.id || "").split(":")[0]) === numeroRemitente
      if (!duenoRapido && !enciende) return
    }

    const contexto = contextoDe(contenido)
    const mentioned = Array.isArray(contexto.mentionedJid) ? contexto.mentionedJid : []
    const quoted = contexto.quotedMessage || null
    const citado = participanteCitadoDe(contexto)

    const meta = esGrupo ? await obtenerMetaGrupo(sock, from).catch(() => null) : null

    const modoSubbots = esGrupo ? modoSubbotsDeGrupo(from) : "auto"
    const esComandoSubbots = comando === "subbots" || comando === "subbot"
    const tieneAlOficial = esGrupo ? grupoTieneAlOficial(meta, numeroBotOficial()) : false

    if (esGrupo && !deMiCuenta) {
      const cuentaEsteBot = !(opciones.numeroBot && tieneAlOficial)
      if (cuentaEsteBot) {
        try {
          const dbCount = obtenerDB()
          if (!dbCount.msgCounts || typeof dbCount.msgCounts !== "object") dbCount.msgCounts = {}
          if (!dbCount.msgCounts[from] || typeof dbCount.msgCounts[from] !== "object") dbCount.msgCounts[from] = {}
          const hoy = new Date().toISOString().slice(0, 10)
          if (!dbCount.msgCounts[from][hoy] || typeof dbCount.msgCounts[from][hoy] !== "object") dbCount.msgCounts[from][hoy] = {}
          const uid = numeroRemitente || soloDigitos(sender.split("@")[0])
          if (!dbCount.msgCounts[from][hoy][uid]) dbCount.msgCounts[from][hoy][uid] = { m: 0, c: 0 }
          dbCount.msgCounts[from][hoy][uid].m += 1

          const limite = Date.now() - 9 * 24 * 60 * 60 * 1000
          for (const f of Object.keys(dbCount.msgCounts[from])) {
            if (new Date(f).getTime() < limite) delete dbCount.msgCounts[from][f]
          }
          guardarDB()
        } catch {}
      }
    }

    const duenoDelSubbot = opciones.numeroBot ? soloDigitos(duenoDeSubbot(opciones.numeroBot) || "") : ""
    const variantesDueno = variantesJid([
      sender,
      msg.key?.participant,
      msg.key?.participantAlt,
      msg.key?.participantPn,
      msg.key?.senderPn,
      msg.key?.senderLid,
      msg.key?.remoteJidAlt
    ])
    let esDuenoDelSubbot =
      Boolean(duenoDelSubbot) &&
      [...variantesDueno].some((jid) => digitosJid(jid) === duenoDelSubbot)
    if (!esDuenoDelSubbot && duenoDelSubbot) {
      // Si el dueño escribe como @lid (cuenta con nombre de usuario), se busca
      // su número real en la tabla LID -> teléfono antes de ignorarlo.
      try {
        const mapLid = obtenerDB()?.settings?.mapLid || {}
        esDuenoDelSubbot = [...variantesDueno].some((jid) => {
          const d = digitosJid(jid)
          return Boolean(d) && soloDigitos(mapLid[d] || "") === duenoDelSubbot
        })
      } catch {}
    }
    if (!esDuenoDelSubbot && duenoDelSubbot && (senderEsLid || !/^\d{8,13}$/.test(numeroRemitente))) {
      const realDueno = await resolverNumeroReal(sock, msg, from, esGrupo).catch(() => "")
      if (realDueno && soloDigitos(realDueno) === duenoDelSubbot) esDuenoDelSubbot = true
    }

    const ownerPrincipal = numerosOwner().has(numeroRemitente)
    if (esGrupo && opciones.numeroBot && !(grupoSilenciado && botOnPedido)) {

      if (triggerJuviaOff && (ownerPrincipal || esDuenoDelSubbot)) {

      } else if (modoSubbots === "off") {
        if (!esComandoSubbots || tieneAlOficial) return
      } else if (modoSubbots === "on") {
        if (esComandoSubbots && tieneAlOficial) return
      } else if (!deMiCuenta && !esDuenoDelSubbot && tieneAlOficial) {
        return
      }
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

      if (triggerJuviaOff) {
        const duenoOff = opciones.numeroBot ? soloDigitos(duenoDeSubbot(opciones.numeroBot) || "") : ""
        const variantesOff = variantesJid([
          sender,
          msg.key?.participant,
          msg.key?.participantAlt,
          msg.key?.participantPn,
          msg.key?.senderPn,
          msg.key?.senderLid,
          msg.key?.remoteJidAlt
        ])
        const ownersOff = numerosOwner()
        const botOff = soloDigitos((sock.user?.id || "").split(":")[0])
        let esOwnerOff =
          ownersOff.has(numeroRemitente) ||
          (Boolean(duenoOff) && digitosJid(sender) === duenoOff) ||
          [...variantesOff].some(
            (jid) => ownersOff.has(digitosJid(jid)) || (Boolean(duenoOff) && digitosJid(jid) === duenoOff)
          ) ||
          (deMiCuenta && Boolean(botOff) && botOff === numeroRemitente)
        if (!esOwnerOff && (senderEsLid || !/^\d{8,13}$/.test(numeroRemitente))) {
          const realOff = await resolverNumeroReal(sock, msg, from, esGrupo).catch(() => "")
          if (realOff && (ownersOff.has(soloDigitos(realOff)) || (Boolean(duenoOff) && soloDigitos(realOff) === duenoOff))) {
            esOwnerOff = true
          }
        }

        if (!esOwnerOff) return
        const idOff = instanciaId
        const yaApagado = estadoInstancia(idOff).gruposOff[from] === true
        if (yaApagado) {
          await sock.sendMessage(from, { text: panel("BOT APAGADO", "> El bot ya estaba apagado en este grupo ⏸️") }, { quoted: msg })
          return
        }
        apagarGrupoInstancia(idOff, from, true)
        guardarDB()
        await sock.sendMessage(from, { text: panel("BOT APAGADO", "> El bot no responderá comandos en este grupo ⏸️") }, { quoted: msg })
        return
      }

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

      const esOwnerRapido = numerosOwner().has(numeroRemitente)
      const antilinkActivo = esGrupo && ajustesGrupo(from)?.antilink && !esOwnerRapido
      const contextoMsg = contenido?.extendedTextMessage?.contextInfo
        || contenido?.imageMessage?.contextInfo
        || contenido?.videoMessage?.contextInfo
        || contenido?.documentMessage?.contextInfo
        || null
      const jidCanalOrigen = contextoMsg?.forwardedNewsletterMessageInfo?.newsletterJid || ""
      const esReenvioCanalReal = Boolean(jidCanalOrigen)

      if (!deMiCuenta) premiarActividad(sender)
      return
    }

    if (REACCIONES[comando]) reaccionar(sock, from, msg, REACCIONES[comando]).catch(() => {})

    const plugin = indiceComandos.get(comando)
    const SIN_INVITACION = new Set(["code", "qr", "recode", "reenviar", "bots", "listbots", "delbot", "pausarbot", "dormirbot", "prenderbot", "despertarbot", "encenderbot", "subon", "suboff", "subbots", "subbot", "sticker", "s", "s2", "toimg", "tosticker"])
    if (plugin) {
      const cat = String(plugin.category || "").toLowerCase()
      if (cat === "stickers" || cat === "reacciones" || cat === "subbots") permitirInvitacion = false
      if (REACCIONES[comando]) permitirInvitacion = false
      if (SIN_INVITACION.has(comando)) permitirInvitacion = false
    }
    const actual = obtenerDB()
    const propietarios = numerosOwner()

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
    if (deMiCuenta && !opciones.numeroBot) esOwner = true
    if (!esOwner) {
      for (const jid of variantesRemitente) {
        if (propietarios.has(digitosJid(jid))) {
          esOwner = true
          break
        }
      }
    }
    if (!esOwner) {

      const lid = digitosJid(sender)
      const mapeado = soloDigitos(actual.settings.mapLid?.[lid] || "")
      if (mapeado && propietarios.has(mapeado)) esOwner = true
    }
    if (!esOwner && (senderEsLid || !/^\d{8,13}$/.test(numeroRemitente))) {
      const numeroReal = await resolverNumeroReal(sock, msg, from, esGrupo).catch(() => "")
      if (numeroReal && propietarios.has(soloDigitos(numeroReal))) esOwner = true
    }
    const esAdminDelGrupo = esGrupo ? await esAdminDeGrupo(sock, from, variantesRemitente) : false
    const esAdmin = esAdminDelGrupo || esOwner
    const botEsAdmin = esGrupo ? await botEsAdminDeGrupo(sock, from, [opciones.numeroBot, numeroBotOficial()]) : false

    const reply = async (textoRespuesta, extra = {}) => {
      try {
        if (typeof textoRespuesta === "string" && (/USO DEL COMANDO/i.test(textoRespuesta) || /^\s*uso:/i.test(textoRespuesta))) {
          permitirInvitacion = false
        }
      } catch {}
      try {
        let texto = textoRespuesta
        const formatearCuerpo = (cuerpo) => {
          const lineas = String(cuerpo || "")
            .split("\n")
            .map((l) => l.trim())
            .filter((l) => l.length > 0)
            .map((l) => l.replace(/^>\s*/, ""))
          if (!lineas.length) return []
          return lineas.map((l) => `> ${l}`)
        }
        if (typeof texto === "string" && /^\s*uso:\s*/i.test(texto)) {
          const lineas = texto.trim().split("\n")
          const primera = lineas[0].replace(/^\s*uso:\s*/i, "").replace(/^#/, prefijoUsado || "#")
          const resto = lineas.slice(1).map((linea) => {
            const limpia = linea.trim().replace(/^>\s*/, "").replace(/^#/, prefijoUsado || "#")
            return limpia
          }).filter((l) => l.length > 0)
          const cuerpo = [primera, ...resto]
          texto = ["⋆｡°✩ 𝐉𝐮𝐯𝐢𝐚𝐁𝐨𝐭-𝐌𝐃 ✩°｡⋆", "ʚ USO DEL COMANDO ɞ", ...formatearCuerpo(cuerpo.join("\n"))].join("\n")
        } else if (typeof texto === "string") {
          const limpio = texto.trim()
          const yaFormateado = /^⋆｡°✩\s*𝐉𝐮𝐯𝐢𝐚𝐁𝐨𝐭-𝐌𝐃\s*✩°｡⋆/iu.test(limpio) || /^┌\s*ʚ\s+.+\s+ɞ\s*$/mu.test(limpio)
          if (limpio && !yaFormateado) {
            const cuerpo = limpio.split("\n").map((linea) => {
              const l = linea.trim().replace(/^>\s*/, "")
              return l
            }).filter((l) => l.length > 0).join("\n")
            texto = ["⋆｡°✩ 𝐉𝐮𝐯𝐢𝐚𝐁𝐨𝐭-𝐌𝐃 ✩°｡⋆", "ʚ USO DEL COMANDO ɞ", ...formatearCuerpo(cuerpo)].join("\n")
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
      if (ajustes.onlyadmin && !esAdmin) { await reply(panel("SOLO ADMINS", "> Este grupo esta en modo solo admins.\n> Solo los admins pueden usar comandos.")); return }
    }

    if (esGrupo && !opciones.numeroBot) {
      const ajustes = ajustesGrupo(from)
      if (ajustes.botOff && !esOwner) {
        const quierePrender = (comando === "bot" || comando === "grupo") && ["on", "activar", "encender", "1"].includes(String(args[0] || "").toLowerCase())
        if (!quierePrender || !esAdmin) { await reply(panel("BOT APAGADO", "> El bot esta apagado en este grupo.\n> Solo un admin puede prenderlo con .bot on")); return }
      }
    }

    if (!opciones.numeroBot && estaDesactivado(from, comando) && !esOwner && comando !== "comando") { await reply(panel("COMANDO DESACTIVADO", "> Este comando esta desactivado en este grupo.")); return }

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
      logComando({ instancia, origen, usuario, argumentos: texto, comando: prefijoUsado + comando })
      reaccionarConSticker(sock, from, msg, comando).catch(() => {})
      try {
        const corridaExterna = await ejecutarEnCola(() => conLimite(ejecutarPluginExterno(contextoExterno), TIMEOUT_COMANDO_MS))
        if (corridaExterna && corridaExterna.saturado) await reply(panel("UN MOMENTO", TEXTO_SATURADO))
      } catch (error) {
        logError(instancia, error, `plugin ${comando}`)
        permitirInvitacion = false
        await reply(panel("ERROR EN EL COMANDO", `> El comando *${prefijoUsado}${comando}* falló 😕\n> ${String(error?.message || error).slice(0, 200)}`))
      }
      if (permitirInvitacion && from !== GRUPO_ID) void enviarInvitacionGrupo(sock, from).catch(() => {})
      return
    }

    if (!plugin) {
      try { logError(instancia, new Error("comando no registrado en este proceso"), `${prefijoUsado}${comando} · remitente ${numeroRemitente || "sin número"}`) } catch {}
      return
    }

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
    if (plugin.soloPrincipal && opciones.numeroBot) {
      await reply(panel("SOLO EL BOT PRINCIPAL", "> Este comando solo se usa en el bot principal 🔒"))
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
    logComando({ instancia, origen, usuario, argumentos: texto, comando: prefijoUsado + comando })

    reaccionarConSticker(sock, from, msg, comando).catch(() => {})

    if (esGrupo && !deMiCuenta) {
      const cuentaEsteBot = !(opciones.numeroBot && tieneAlOficial)
      if (cuentaEsteBot) {
        try {
          const dbCmd = obtenerDB()
          if (!dbCmd.msgCounts || typeof dbCmd.msgCounts !== "object") dbCmd.msgCounts = {}
          if (!dbCmd.msgCounts[from] || typeof dbCmd.msgCounts[from] !== "object") dbCmd.msgCounts[from] = {}
          const hoy = new Date().toISOString().slice(0, 10)
          if (!dbCmd.msgCounts[from][hoy] || typeof dbCmd.msgCounts[from][hoy] !== "object") dbCmd.msgCounts[from][hoy] = {}
          const uid = numeroRemitente || soloDigitos(sender.split("@")[0])
          if (!dbCmd.msgCounts[from][hoy][uid]) dbCmd.msgCounts[from][hoy][uid] = { m: 0, c: 0 }
          dbCmd.msgCounts[from][hoy][uid].c += 1

          setTimeout(() => { try { guardarDB() } catch {} }, 0)
        } catch {}
      }
    }

    try {
      const limiteComando = Number(plugin.timeoutMs) > 0 ? Number(plugin.timeoutMs) : TIMEOUT_COMANDO_MS
      const corrida = await ejecutarEnCola(() => conLimite(Promise.resolve(plugin.execute(sock, m, args, entorno)), limiteComando))
      if (corrida && corrida.saturado) await reply(panel("UN MOMENTO", TEXTO_SATURADO))
    } catch (error) {
      logError(instancia, error, `comando ${prefijoUsado}${comando}`)
      permitirInvitacion = false
      await reply(panel("ERROR EN EL COMANDO", `> El comando *${prefijoUsado}${comando}* falló 😕\n> ${String(error?.message || error).slice(0, 200)}`))
    }
    if (permitirInvitacion && from !== GRUPO_ID) void enviarInvitacionGrupo(sock, from).catch(() => {})
  } catch (error) {
    logError(instancia, error, "procesando mensaje")
  }
}
