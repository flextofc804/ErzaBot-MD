// ============================================================
// JuviaBot - MENÚ SECRETO DE PRUEBAS (solo owner)
// Comando: .juviabot  (NO aparece en .menu ni en .help)
// Flow interactivo de WhatsApp (interactiveMessage + native flow)
// Tema Juvia: rojo #E53935 + edición navideña ❄️
//
// Diseño compacto:
//   • cabecera corta (una sola caja)
//   • resumen + grilla de categorías en 2 columnas (sin tirar
//     todos los comandos juntos)
//   • cada categoría se abre en una tarjeta con sus subsecciones
//   • botones ordenados: 1 selector de categorías, 1 selector de
//     acciones y, dentro de una categoría, 1 selector de comandos
//     + el botón de volver
// ============================================================
import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"
import { menuOrder, menuAliases, menuCategories } from "../../menus.js"
import { JUVIA_CLAVE_MENU } from "../../config.js"
import { contextoConCanal } from "../../lib/canal.js"

const DIR = path.dirname(fileURLToPath(import.meta.url))
const BANNER_LOCAL = path.join(DIR, "juvia-banner.jpg")
// Pegá acá el link de tu foto de Juvia 16:9 (si lo dejas vacío usa la imagen local de arriba)
const BANNER_URL = "" // ej: "https://i.ibb.co/xxxx/juvia.jpg"
// Botón de URL opcional dentro del Flow (dejá vacío para no mostrarlo)
const URL_EXTRA = ""

const PIEZO = "⚔️"
const CORAZON = "❤️‍🔥"
const ROJO = "🔴"

// ============================================================
// TEMA NAVIDEÑO: símbolos, adornos y letras de otro tipo
// (versalitas ᴀʙᴄ, script 𝓙𝓾𝓿𝓲𝓪, fullwidth, etc.)
// ============================================================
const ARBOL = "🎄"
const COPO = "❄️"
const REGALO = "🎁"
const SANTA = "🎅"
const MUNECO = "⛄"
const CAMPANA = "🔔"
const ESTRELLA = "✦"
const DESTELLO = "✧"
const LUZ = "❅"
const FELIZ = "Fᴇʟɪᴢ Nᴀᴠɪᴅᴀᴅ"
const DECOR = [ARBOL, COPO, REGALO, MUNECO, CAMPANA, SANTA]
const TITULO = `${ARBOL} ${ESTRELLA} *ᴊᴜᴠɪᴀʙᴏᴛ* ${ESTRELLA} ${ARBOL}`
const VOLVER = `${ARBOL} Vᴏʟᴠᴇʀ`

// Caja de una sola línea de ancho fijo: así los bordes siempre cierran igual.
const CAJA_TAPA = "╭━━━━━━━━━━━━━━━━━━━━━╮"
const CAJA_PIE = "╰━━━━━━━━━━━━━━━━━━━━━╯"
const SEC_TAPA = "╭─〔"
const SEC_PIE = "╰───────────────────────╯"

// ============================================================
// MODO FLOW FULL-SCREEN (experimental, estilo WaBot de las capturas)
// La pantalla completa nativa (pestañas + buscador de WhatsApp Flows)
// renderiza un Flow publicado en una cuenta WhatsApp Business (WABA):
// un número MD normal no puede bajar esa pantalla por sí solo.
// Si tenés un Flow propio, poné su ID acá (modo published):
//   const JUVIA_FLOW_ID = "1307913409923914"
// Vacío = payload comunitario de prueba (flow_id 1, mode draft) para
// TESTEAR si tu cliente de WhatsApp lo renderiza igual.
// ============================================================
const JUVIA_FLOW_URL = ""
const JUVIA_FLOW_ID = ""

// Pestañas del Flow (cada una abre una tarjeta aparte con sus comandos)
const TABS = [
  { key: "subbots", label: `${ARBOL} Sᴜʙʙᴏᴛs` },
  { key: "descargas", label: `${REGALO} Dᴇsᴄᴀʀɢᴀs` },
  { key: "admin", label: `🛡️ Aᴅᴍɪɴ` },
  { key: "gacha", label: `${MUNECO} Gᴀᴄʜᴀ` },
  { key: "utilidades", label: `${CAMPANA} Uᴛɪʟɪᴅᴀᴅᴇs` }
]

// Acciones directas: cada botón ejecuta su comando normal
const ACCIONES = [
  { id: ".code", display_text: `🔗 Vɪɴᴄᴜʟᴀʀ SᴜʙBᴏᴛ` },
  { id: ".setprefix", display_text: `⚙️ Cᴀᴍʙɪᴀʀ ᴘʀᴇғɪᴊᴏ` },
  { id: ".bot", display_text: `${SANTA} Aᴄᴛɪᴠᴀʀ ʙᴏᴛ` },
  { id: ".play", display_text: `🎵 Pᴇᴅɪʀ ᴍᴜ́sɪᴄᴀ` }
]

function bannerResuelto() {
  if (BANNER_URL && /^https?:\/\//i.test(BANNER_URL)) return BANNER_URL
  try {
    if (fs.existsSync(BANNER_LOCAL)) return BANNER_LOCAL
  } catch {}
  return ""
}

function catDe(nombre) {
  const alias = menuAliases[String(nombre || "").toLowerCase().trim()]
  if (menuCategories[alias]) return alias
  if (menuCategories[String(nombre || "").toLowerCase().trim()]) return String(nombre).toLowerCase().trim()
  return ""
}

// ---------- utilidades de formato compacto ----------

// Ancho visible aproximado: los emojis ocupan 2 columnas y el
// selector de variación (U+FE0F) no suma ancho.
function anchoVisible(texto) {
  let total = 0
  for (const ch of String(texto)) {
    const cp = ch.codePointAt(0)
    if (cp === 0xfe0f) continue
    total += cp >= 0x1f000 ? 2 : 1
  }
  return total
}

function pad(texto, ancho) {
  const visible = anchoVisible(texto)
  return visible >= ancho ? String(texto) : String(texto) + " ".repeat(ancho - visible)
}

function tituloCorto(texto) {
  const t = String(texto || "")
  return t ? t.charAt(0).toUpperCase() + t.slice(1).toLowerCase() : ""
}

function contarCategoria(key) {
  return (menuCategories[key].sections || []).reduce((total, seccion) => total + (seccion.items || []).length, 0)
}

function totalComandos() {
  return menuOrder.reduce((total, key) => total + contarCategoria(key), 0)
}

function columnas(items, porFila, ancho) {
  const lineas = []
  for (let i = 0; i < items.length; i += porFila) {
    const fila = items.slice(i, i + porFila).map((texto) => pad(texto, ancho)).join("").trimEnd()
    lineas.push(`┃ ${fila}`)
  }
  return lineas
}

function tituloSeccion(texto) {
  return `${SEC_TAPA} ${texto} 〕`
}

// Marca los alias extra sin estirar la línea: "▸ .play +6 › audio de YouTube"
function sufijoAlias(item) {
  const base = String(item?.cmd || "").trim().split(/\s+/)[0].toLowerCase()
  const extras = (Array.isArray(item?.aliases) ? item.aliases : []).filter(
    (alias) => String(alias).toLowerCase() !== base
  )
  return extras.length ? ` +${extras.length}` : ""
}

function lineasCategoria(key) {
  const cat = menuCategories[key]
  const out = []
  for (const seccion of cat.sections || []) {
    out.push(`┃`)
    out.push(`┃ ${DESTELLO} *${seccion.title}*`)
    for (const item of seccion.items || []) {
      const cmd = `▸ *.${item.cmd}*${sufijoAlias(item)}`
      out.push(item.desc ? `┃ ${cmd} ─ ${item.desc}` : `┃ ${cmd}`)
    }
  }
  return out
}

// ---------- textos ----------

function textoMenu() {
  const L = []
  L.push(CAJA_TAPA)
  L.push(`┃  ${ARBOL} ${ESTRELLA} *ᴊᴜᴠɪᴀʙᴏᴛ* ${ESTRELLA} ${ARBOL}`)
  L.push(`┃  ${COPO} Mᴇɴᴜ́ sᴇᴄʀᴇᴛᴏ · ᴏᴡɴᴇʀ`)
  L.push(CAJA_PIE)
  L.push(tituloSeccion(`${ESTRELLA} Rᴇsᴜᴍᴇɴ`))
  L.push(`┃ ${REGALO} Cᴏᴍᴀɴᴅᴏs ${DESTELLO} *${totalComandos()}*`)
  L.push(`┃ ${MUNECO} Cᴀᴛᴇɢᴏʀɪ́ᴀs ${DESTELLO} *${menuOrder.length}*`)
  L.push(`┃ ${LUZ} ᴛᴏᴄᴀ́ ᴜɴ ʙᴏᴛᴏ́ɴ ᴘᴀʀᴀ ᴀʙʀɪʀ ᴜɴ ɢʀᴜᴘᴏ`)
  L.push(SEC_PIE)
  L.push(tituloSeccion(`${CAMPANA} Cᴀᴛᴇɢᴏʀɪ́ᴀs`))
  L.push(
    ...columnas(
      menuOrder.map((key) => {
        const cat = menuCategories[key]
        return `${cat.emoji} ${tituloCorto(cat.title)} ${contarCategoria(key)}`
      }),
      2,
      18
    )
  )
  L.push(SEC_PIE)
  L.push(tituloSeccion(`${PIEZO} Aᴛᴀᴊᴏs`))
  L.push(`┃ ▸ *.juviabot <categoría>*`)
  L.push(`┃ ▸ *.juviabot flow* ${COPO} ᴘᴀɴᴛᴀʟʟᴀ ᴄᴏᴍᴘʟᴇᴛᴀ`)
  L.push(`┃ ▸ *+N* ${DESTELLO} ᴀʟɪᴀs ᴇxᴛʀᴀs ᴅᴇʟ ᴄᴏᴍᴀɴᴅᴏ`)
  L.push(SEC_PIE)
  L.push(`${ARBOL} *${FELIZ}* ${ARBOL}`)
  return L.join("\n")
}

function textoCategoria(key) {
  const cat = menuCategories[key]
  const L = []
  L.push(CAJA_TAPA)
  L.push(`┃  ${cat.emoji} ${ESTRELLA} *${cat.title}* ${DESTELLO} *${contarCategoria(key)}*`)
  L.push(`┃  ${COPO} ${FELIZ}`)
  L.push(CAJA_PIE)
  L.push(tituloSeccion(`${ARBOL} Cᴏᴍᴀɴᴅᴏs`))
  L.push(...lineasCategoria(key))
  L.push(SEC_PIE)
  L.push(tituloSeccion(`${PIEZO} Aᴛᴀᴊᴏs`))
  L.push(`┃ ▸ *.juviabot* ${DESTELLO} ᴠᴏʟᴠᴇʀ ᴀʟ ɪɴɪᴄɪᴏ`)
  L.push(`┃ ▸ *.juviabot flow* ${COPO} ᴘᴀɴᴛᴀʟʟᴀ ᴄᴏᴍᴘʟᴇᴛᴀ`)
  L.push(SEC_PIE)
  L.push(`${ARBOL} *${FELIZ}* ${ARBOL}`)
  return L.join("\n")
}

function CODA() {
  return `${ARBOL} ${FELIZ} ${COPO} ${CORAZON} ᴇʀᴢᴀʙᴏᴛ-ᴍᴅ/OFC`
}

// ---------- botones: un selector por función, nada amontonado ----------

const DESTACADAS = TABS.map((t) => t.key)

function filaCategoria(key) {
  const cat = menuCategories[key]
  return {
    id: `.juviabot ${key}`,
    title: `${cat.emoji} ${tituloCorto(cat.title)}`,
    description: `${contarCategoria(key)} ᴄᴏᴍᴀɴᴅᴏs`
  }
}

// Selector del menú principal: categorías destacadas + todas las demás
function seccionesCategorias() {
  const resto = menuOrder.filter((key) => !DESTACADAS.includes(key))
  return [
    { title: `${ESTRELLA} Dᴇsᴛᴀᴄᴀᴅᴀs`, rows: DESTACADAS.map(filaCategoria) },
    { title: `${CAMPANA} Tᴏᴅᴀs`, rows: resto.map(filaCategoria) }
  ]
}

// Selector de acciones rápidas (comandos sueltos que se ejecutan al tocar)
function seccionesAcciones() {
  const rows = ACCIONES.map((accion) => ({ id: accion.id, title: accion.display_text }))
  rows.push({ id: ".juviabot flow", title: `${ESTRELLA} Pʀᴏʙᴀʀ Fʟᴏᴡ 🧪`, description: "ᴘᴀɴᴛᴀʟʟᴀ ᴄᴏᴍᴘʟᴇᴛᴀ" })
  return [{ title: `${PIEZO} Aᴄᴄɪᴏɴᴇs`, rows }]
}

// Selector de comandos de la categoría abierta: bloques de 10 filas juntando
// subsecciones seguidas, así no quedan pestañas de 1 o 2 comandos.
function seccionesComandos(key) {
  const cat = menuCategories[key]
  const planos = []
  for (const seccion of cat.sections || []) {
    for (const item of seccion.items || []) planos.push({ item, seccion })
  }
  const secciones = []
  // reparto parejo: con 11 comandos salen bloques de 6 y 5, no de 10 y 1
  const bloques = Math.max(1, Math.ceil(planos.length / 10))
  const tamano = Math.max(1, Math.ceil(planos.length / bloques))
  for (let i = 0; i < planos.length; i += tamano) {
    const bloque = planos.slice(i, i + tamano)
    const base = bloque[0].seccion.title
    const continua = i > 0 && planos[i - 1].seccion.title === base
    secciones.push({
      title: `${ESTRELLA} ${base}${continua ? " …" : ""}`.slice(0, 24),
      rows: bloque.map(({ item, seccion }) => ({
        id: `.${item.cmd}`,
        title: `.${item.cmd}`.slice(0, 24),
        description: String(item.desc || seccion.title || "").slice(0, 72)
      }))
    })
  }
  return secciones
}

// ============================================================
// FLOW FULL-SCREEN EXPERIMENTAL (botón galaxy_message)
// Manda los datos del menú (pestañas + comandos) como payload del Flow
// para testear si tu cliente de WhatsApp los renderiza en pantalla completa
// ============================================================
function datosGalaxy(key) {
  const cat = key && menuCategories[key] ? menuCategories[key] : null
  return {
    titulo: `${ARBOL} ᴊᴜᴠɪᴀʙᴏᴛ ${COPO}`,
    subtitulo: "Elige una categoría, busca o toca un comando para ver los detalles",
    color: "#E53935",
    activos: [".code", ".setprefix", ".bot", ".play"],
    categoria_actual: cat ? `${cat.emoji} ${cat.title}` : "",
    pestañas: menuOrder.map((k) => ({
      id: `.juviabot ${k}`,
      label: `${DECOR[menuOrder.indexOf(k) % DECOR.length]} ${menuCategories[k].emoji} ${menuCategories[k].title}`
    })),
    categorías: menuOrder.map((k) => ({
      key: k,
      emoji: menuCategories[k].emoji,
      title: menuCategories[k].title,
      comandos: (menuCategories[k].sections || []).flatMap((s) =>
        (s.items || []).map((i) => ({ cmd: `.${i.cmd}`, desc: i.desc || s.title || "" }))
      )
    })),
    accion_rapida: ACCIONES.map((a) => ({ id: a.id, texto: a.display_text }))
  }
}

function botonesGalaxy(key) {
  const galaxy = {
    mode: JUVIA_FLOW_ID ? "published" : "draft",
    flow_message_version: "3",
    flow_token: `juvia-test-${Date.now()}`,
    flow_id: JUVIA_FLOW_ID || "1",
    flow_cta: `${ARBOL} Aʙʀɪʀ ᴍᴇɴᴜ́ ᴊᴜᴠɪᴀʙᴏᴛ ${COPO}`,
    flow_action: "navigate",
    flow_action_payload: {
      screen: key && menuCategories[key] ? `JUVIA_${String(key).toUpperCase()}` : "JUVIA_MENU",
      data: datosGalaxy(key)
    }
  }
  if (JUVIA_FLOW_URL && /^https?:\/\//i.test(JUVIA_FLOW_URL)) galaxy.flow_url = JUVIA_FLOW_URL
  return [
    { name: "galaxy_message", buttonParamsJson: JSON.stringify(galaxy) },
    ...ACCIONES.map((a) => ({ name: "quick_reply", buttonParamsJson: JSON.stringify(a) })),
    { name: "quick_reply", buttonParamsJson: JSON.stringify({ id: ".juviabot", display_text: `${ARBOL} ← Vᴏʟᴠᴇʀ ᴀʟ ɪɴɪᴄɪᴏ` }) }
  ]
}
async function mandarFlowGalaxy(ctx, key) {
  const { generateWAMessageFromContent, proto, prepareWAMessageMedia } = await import("@whiskeysockets/baileys")
  const { sock, from, msg } = ctx
  const banner = bannerResuelto()
  let media = null
  if (banner) {
    try {
      media = await prepareWAMessageMedia({ image: { url: banner } }, { upload: sock.waUploadToServer })
    } catch {}
  }
  const cat = key && menuCategories[key] ? menuCategories[key] : null
  const texto = cat
    ? `${TITULO}\n\n${cat.emoji} *${cat.title}* ${DESTELLO} ${contarCategoria(key)}\n${COPO} Eʟɪɢᴇ ᴜɴ ᴄᴏᴍᴀɴᴅᴏ ᴏ ᴠᴏʟᴠᴇ́ ᴀʟ ɪɴɪᴄɪᴏ 👇`
    : `${TITULO}\n\n${COPO} Mᴇɴᴜ́ sᴇᴄʀᴇᴛᴏ · ᴏᴡɴᴇʀ\n${REGALO} *${totalComandos()}* ᴄᴏᴍᴀɴᴅᴏs · *${menuOrder.length}* ᴄᴀᴛᴇɢᴏʀɪ́ᴀs\n${ESTRELLA} Eʟɪɢᴇ ᴜɴᴀ ᴄᴀᴛᴇɢᴏʀɪ́ᴀ ᴏ ᴜɴᴀ ᴀᴄᴄɪᴏ́ɴ 👇`
  const message = generateWAMessageFromContent(
    from,
    {
      viewOnceMessage: {
        message: {
          messageContextInfo: { deviceListMetadata: {}, deviceListMetadataVersion: 2 },
          interactiveMessage: proto.Message.InteractiveMessage.create({
            header: proto.Message.InteractiveMessage.Header.create({
              title: `${ARBOL} ᴊᴜᴠɪᴀʙᴏᴛ ${COPO}`,
              ...(media?.imageMessage ? { imageMessage: media.imageMessage } : {}),
              hasMediaAttachment: Boolean(media?.imageMessage)
            }),
            body: proto.Message.InteractiveMessage.Body.create({ text: texto }),
            footer: proto.Message.InteractiveMessage.Footer.create({ text: `${ARBOL} ${FELIZ} ${DESTELLO} flow full-screen 🧪 ${ROJO} #E53935` }),
            nativeFlowMessage: proto.Message.InteractiveMessage.NativeFlowMessage.create({
              buttons: botonesGalaxy(key),
              messageParamsJson: "{}"
            }),
            contextInfo: contextoConCanal()
          })
        }
      }
    },
    { quoted: msg, userJid: sock.user?.id }
  )
  const nodes = [
    {
      tag: "biz",
      attrs: {},
      content: [
        {
          tag: "interactive",
          attrs: { type: "native_flow", v: "1" },
          content: [{ tag: "native_flow", attrs: { v: "9", name: "mixed" } }]
        }
      ]
    }
  ]
  if (!from.endsWith("@g.us")) nodes.push({ tag: "bot", attrs: { biz_bot: "1" } })
  await sock.relayMessage(from, message.message, { messageId: message.key.id, additionalNodes: nodes })
}

function botonesMain() {
  const botones = [
    {
      name: "single_select",
      buttonParamsJson: JSON.stringify({
        title: `${CAMPANA} Aʙʀɪʀ ᴄᴀᴛᴇɢᴏʀɪ́ᴀ`,
        sections: seccionesCategorias()
      })
    },
    {
      name: "single_select",
      buttonParamsJson: JSON.stringify({
        title: `${ESTRELLA} Aᴄᴄɪᴏɴᴇs ʀᴀ́ᴘɪᴅᴀs`,
        sections: seccionesAcciones()
      })
    }
  ]
  if (URL_EXTRA && /^https?:\/\//i.test(URL_EXTRA)) {
    botones.push({
      name: "cta_url",
      buttonParamsJson: JSON.stringify({ display_text: `${ROJO} Aʙʀᴇ ᴇʟ Fʟᴏᴡ`, url: URL_EXTRA, merchant_url: URL_EXTRA })
    })
  }
  return botones
}

function botonesCategoria(key) {
  return [
    {
      name: "single_select",
      buttonParamsJson: JSON.stringify({
        title: `${COPO} Cᴏᴍᴀɴᴅᴏs`,
        sections: seccionesComandos(key)
      })
    },
    { name: "quick_reply", buttonParamsJson: JSON.stringify({ id: ".juviabot", display_text: VOLVER }) }
  ]
}

async function mandarFlow(ctx, texto, botones) {
  const { generateWAMessageFromContent, proto, prepareWAMessageMedia } = await import("@whiskeysockets/baileys")
  const { sock, from, msg } = ctx
  const banner = bannerResuelto()
  let media = null
  if (banner) {
    try {
      media = await prepareWAMessageMedia({ image: { url: banner } }, { upload: sock.waUploadToServer })
    } catch {}
  }
  const message = generateWAMessageFromContent(
    from,
    {
      viewOnceMessage: {
        message: {
          messageContextInfo: { deviceListMetadata: {}, deviceListMetadataVersion: 2 },
          interactiveMessage: proto.Message.InteractiveMessage.create({
            header: proto.Message.InteractiveMessage.Header.create({
              title: `${ARBOL} ᴊᴜᴠɪᴀʙᴏᴛ ${COPO}`,
              ...(media?.imageMessage ? { imageMessage: media.imageMessage } : {}),
              hasMediaAttachment: Boolean(media?.imageMessage)
            }),
            body: proto.Message.InteractiveMessage.Body.create({ text: texto }),
            footer: proto.Message.InteractiveMessage.Footer.create({ text: `${ARBOL} ${FELIZ} ${COPO} ${CORAZON} ${ROJO} #E53935` }),
            nativeFlowMessage: proto.Message.InteractiveMessage.NativeFlowMessage.create({ buttons: botones }),
            contextInfo: contextoConCanal()
          })
        }
      }
    },
    { quoted: msg, userJid: sock.user?.id }
  )
  const nodes = [
    {
      tag: "biz",
      attrs: {},
      content: [
        {
          tag: "interactive",
          attrs: { type: "native_flow", v: "1" },
          content: [{ tag: "native_flow", attrs: { v: "9", name: "mixed" } }]
        }
      ]
    }
  ]
  if (!from.endsWith("@g.us")) nodes.push({ tag: "bot", attrs: { biz_bot: "1" } })
  await sock.relayMessage(from, message.message, { messageId: message.key.id, additionalNodes: nodes })
}

// ============================================================
// Lista de owner persistente del menú: Whatsapp a veces manda los
// mensajes del dueño como @lid SIN el numero real (en chat privado no
// siempre es resolvible) y el gate general no lo reconoce. Cuando el
// owner pasa el gate una vez (o empareja con la clave de config.js) se
// guardan sus numeros/lids en plugins/secreto/juviabot-owners.json
// ============================================================
const ARCHIVO_OWNERS = path.join(DIR, "juviabot-owners.json")

function leerOwners() {
  try {
    const raw = JSON.parse(fs.readFileSync(ARCHIVO_OWNERS, "utf8"))
    return Array.isArray(raw.owners) ? new Set(raw.owners) : new Set()
  } catch {
    return new Set()
  }
}

function guardarOwners(setOwners) {
  fs.writeFileSync(ARCHIVO_OWNERS, JSON.stringify({ owners: [...setOwners] }, null, 2))
}

function clavesOwnerDeCtx(ctx) {
  const claves = new Set()
  const sumar = (jid) => {
    const n = String(jid || "").split("@")[0].split(":")[0].replace(/[^0-9]/g, "")
    if (n) claves.add(n)
  }
  sumar(ctx.senderNumber)
  sumar(ctx.sender)
  const key = ctx.msg?.key || {}
  for (const jid of [key.participant, key.participantAlt, key.participantPn, key.remoteJid, key.remoteJidAlt]) sumar(jid)
  return claves
}

function esOwnerJuvia(ctx) {
  if (ctx.isOwner) {
    // aprendido: guardar todas las claves de esta sesión del owner
    const actuales = leerOwners()
    const claves = clavesOwnerDeCtx(ctx)
    const nuevas = [...claves].filter((c) => !actuales.has(c))
    if (nuevas.length) {
      for (const c of nuevas) actuales.add(c)
      try {
        guardarOwners(actuales)
      } catch {}
    }
    return true
  }
  const actuales = leerOwners()
  for (const c of clavesOwnerDeCtx(ctx)) if (actuales.has(c)) return true
  return false
}

export default {
  comandos: ["juviabot"],
  ayuda: "juviabot - menú secreto de pruebas (solo owner)",
  secreto: true,
  ejecutar: async (ctx) => {
    // SEGURIDAD: solo el owner (con emparejamiento de emergencia por clave)
    if (!esOwnerJuvia(ctx)) {
      const clave = String(ctx.text || "").trim()
      const claveOk = clave && JUVIA_CLAVE_MENU && clave === JUVIA_CLAVE_MENU
      if (!claveOk) {
        await ctx.reply("*Este menú es privado* 🔒")
        return
      }
      // emparejamiento: la clave coincide, se registran todos los numeros/lids de este chat
      const actuales = leerOwners()
      for (const c of clavesOwnerDeCtx(ctx)) actuales.add(c)
      try {
        guardarOwners(actuales)
      } catch {}
    }
    const pedido = String(ctx.text || "").trim()
    const pedidoFlow = /^(flow|pantalla|fullscreen|full\s?screen|test)$/i.test(pedido)
    const pedidoFlowCat = /^(flow|pantalla|fullscreen|full\s?screen|test)\s+(.+)$/i.exec(pedido)
    const filtro = pedidoFlowCat ? catDe(pedidoFlowCat[2]) : catDe(ctx.text)
    try {
      if (pedidoFlow || (filtro && pedidoFlowCat)) {
        // MODO EXPERIMENTAL: flow full-screen con galaxy_message
        await mandarFlowGalaxy(ctx, pedidoFlowCat ? filtro : null)
      } else if (filtro) {
        await mandarFlow(ctx, textoCategoria(filtro), botonesCategoria(filtro))
      } else {
        // Mensaje de invitación antes del Flow
        const banner = bannerResuelto()
        const invitacion = `${TITULO}\n\n${COPO} *Mᴇɴᴜ́ sᴇᴄʀᴇᴛᴏ · ᴏᴡɴᴇʀ*\n${REGALO} *${totalComandos()}* ᴄᴏᴍᴀɴᴅᴏs · *${menuOrder.length}* ᴄᴀᴛᴇɢᴏʀɪ́ᴀs\n${ESTRELLA} Toca aquí para abrirlo 👇`
        if (banner) {
          await ctx.sock.sendMessage(
            ctx.from,
            { image: { url: banner }, caption: invitacion },
            { quoted: ctx.msg }
          ).catch(() => {})
        } else {
          await ctx.reply(invitacion)
        }
        await mandarFlow(ctx, textoMenu(), botonesMain())
      }
    } catch (e) {
      // Sin soporte de Flow en ese chat: menú en texto
      try {
        await ctx.reply(filtro ? `${textoCategoria(filtro)}\n\n${ROJO} (sin botones: ${String(e?.message || e).slice(0, 60)})` : `${textoMenu()}\n\n${ROJO} (sin botones: ${String(e?.message || e).slice(0, 60)})`)
      } catch {}
    }
  }
}
