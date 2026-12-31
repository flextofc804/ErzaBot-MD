import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"
import { menuCategories, menuOrder, menuAliases } from "../menus.js"
import { buscarComando, numeroBotOficial } from "./handler.js"
import { OWNER_NUMERO, PREFIJO } from "../config.js"
import { obtenerDB, usuariosRegistrados } from "./db.js"
import { rutaFotoNavidad } from "./foto-menu.js"
import { renderSeccionPremium, renderCatalogoPremium } from "./diseno-premium.js"

const RAIZ = path.dirname(fileURLToPath(import.meta.url))

function buscarAsset(nombres) {
  const candidatos = nombres.flatMap((nombre) => [
    path.join(process.cwd(), nombre),
    path.join(RAIZ, "..", nombre),
    path.join("/home/container", nombre)
  ])
  return candidatos.find((ruta) => fs.existsSync(ruta)) || ""
}

const MENU_IMAGEN = buscarAsset(["menu.jpg", "menu.png", "menu.jpeg", "descarga.jpg", "portada.jpg"])
const MENU_VIDEO = buscarAsset(["menu.mp4", "menu_video.mp4"])
const MENU_IMAGEN2 = buscarAsset(["menu2.png", "menu2.jpg", "menu2.jpeg"])
// Foto de menú por defecto (Navidad 2026): la mandan el bot oficial y los
// sub-bots cuando nadie configuró una imagen propia con .setmenu. Si el dueño
// deja menu-navidad.jpg en la carpeta del bot, esa tiene prioridad.
const MENU_NAVIDAD = buscarAsset(["menu-navidad.jpg", "menu-navidad.png", "menu-navidad.jpeg"]) || rutaFotoNavidad()

function resolverImagenMenu(valor) {
  if (!valor) return ""
  if (/^https?:\/\//i.test(valor)) return valor
  const candidatas = path.isAbsolute(valor)
    ? [valor]
    : [path.join(process.cwd(), valor), path.join(RAIZ, "..", valor)]
  return candidatas.find((ruta) => fs.existsSync(ruta)) || ""
}

// La imagen que cada bot guardó con setmenu queda en assets/menus/ (carpeta que
// no va al repo), así que el archivo sobrevive a las actualizaciones aunque el
// puntero de database.json se pierda. Esto recupera esa imagen sin que haya que
// volver a configurarla.
function imagenGuardadaEnDisco(numero, esSubBot) {
  if (!numero) return ""
  const nombre = `${esSubBot ? "sub" : "principal"}-${numero}.jpg`
  const candidatas = [
    path.join(RAIZ, "..", "assets", "menus", nombre),
    path.join(process.cwd(), "assets", "menus", nombre)
  ]
  return candidatas.find((archivo) => fs.existsSync(archivo)) || ""
}

// Lee database.json directo del disco (sin caché), porque el oficial y cada
// sub-bot cachean su propia copia: si cambiaste la imagen con .setmenu después
// de que el bot arrancó, igual tiene que verse.
function leerDBSinCache() {
  try {
    return JSON.parse(fs.readFileSync(path.join(RAIZ, "..", "database.json"), "utf8"))
  } catch {
    return null
  }
}

// Imagen de menú del bot oficial (la que el dueño guardó con .setmenu). Se lee
// del archivo porque el oficial y cada sub-bot cachean su propia copia de
// database.json: si la cambiaste después de que el sub-bot arrancó, igual la ve.
function imagenMenuDelOficial() {
  const crudo = leerDBSinCache()
  let valor = crudo?.settings?.menuImage || ""
  if (!valor) valor = obtenerDB().settings?.menuImage || ""
  return resolverImagenMenu(valor) || imagenGuardadaEnDisco(numeroBotOficial(), false) || MENU_NAVIDAD
}

// Imagen propia del bot que está enviando el menú: el principal usa la del dueño
// (db.settings.menuImage) y los sub-bots usan la MISMA del oficial (si no hay,
// la suya). Sin ninguna se mantiene el comportamiento anterior (menu.jpg/menu.mp4).
export function imagenMenuPropia(sock) {
  const numero = String(sock?.user?.id || "").split(":")[0].replace(/[^0-9]/g, "")
  const actual = obtenerDB()
  const enDisco = leerDBSinCache()
  const sub = numero && actual.subbots ? (enDisco?.subbots?.[numero] ?? actual.subbots[numero]) : null
  if (sub) {
    // El sub-bot que configuró su propia imagen con .setmenu tiene prioridad;
    // si no tiene, cae a la del oficial y, por último, a la guardada en disco.
    return (
      resolverImagenMenu(sub.menuImage) ||
      imagenGuardadaEnDisco(numero, true) ||
      imagenMenuDelOficial()
    )
  }
  const valorOficial = enDisco?.settings?.menuImage ?? actual.settings?.menuImage
  return resolverImagenMenu(valorOficial) || imagenGuardadaEnDisco(numero, false) || MENU_NAVIDAD
}

function normalizeMenuKey(valor) {
  return String(valor || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[_\s]+/g, " ")
    .trim()
}

function formatearUptime() {
  const total = Math.max(0, Math.floor(process.uptime()))
  const dias = Math.floor(total / 86400)
  const horas = Math.floor((total % 86400) / 3600)
  const minutos = Math.floor((total % 3600) / 60)
  const segundos = total % 60
  if (dias > 0) return `${dias}d:${String(horas).padStart(2, "0")}:${String(minutos).padStart(2, "0")}`
  return `${horas}h ${minutos}m ${segundos}s`
}

function fechaHoraArgentina() {
  try {
    return new Intl.DateTimeFormat("es-AR", {
      timeZone: "America/Argentina/Buenos_Aires",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false
    }).format(new Date())
  } catch {
    return new Date().toLocaleString("es-AR")
  }
}

function contarUsuariosBot() {
  const usuarios = new Set()
  const actual = obtenerDB()
  for (const coleccion of [actual.economy, actual.gacha, actual.profiles, actual.levels]) {
    for (const jid of Object.keys(coleccion || {})) usuarios.add(String(jid).split("@")[0].split(":")[0])
  }
  for (const numero of usuariosRegistrados()) {
    if (numero) usuarios.add(String(numero).split("@")[0].split(":")[0])
  }
  usuarios.delete("")
  return usuarios.size
}

// Los alias del mismo comando se muestran uno al lado del otro:
// ▸ #play ‪ #audio • #mp3 › audio de YouTube
function baseComando(cmd) {
  return String(cmd || "").trim().split(/\s+/)[0].toLowerCase()
}

function resolverAliases(item) {
  // Si el menú ya declara aliases explícitos, se respetan.
  if (Array.isArray(item?.aliases)) return item.aliases
  const base = baseComando(item?.cmd)
  if (!base) return []
  try {
    const plugin = buscarComando(base)
    const lista = Array.isArray(plugin?.command) ? plugin.command : []
    return lista.filter((nombre) => String(nombre).toLowerCase() !== base)
  } catch {
    return []
  }
}

function lineaComando(item) {
  const base = baseComando(item?.cmd)
  const cmdCompleto = String(item?.cmd || "").trim()
  const nombres = [cmdCompleto || base, ...resolverAliases(item)]
    .filter(Boolean)
    .map((nombre) => `${PREFIJO}${nombre}`)
    .join(" • ")
  return item.desc ? `│ ▸ ${nombres} › ${item.desc}` : `│ ▸ ${nombres}`
}

function countCategoryCommands(key) {
  return menuCategories[key].sections.reduce((total, section) => total + section.items.length, 0)
}

function countAllCommands() {
  return menuOrder.reduce((total, key) => total + countCategoryCommands(key), 0)
}

// Tema Juvia: azul suave, agua y detalles femeninos sin saturar de emojis.
const MENU_LINEA = "┈┈┈┈┈┈┈ 🫧⃢ ┈┈┈┈┈┈┈"
const MENU_LINEA_B = "┈┈┈┈┈┈┈ 🫧ᬿ ┈┈┈┈┈┈┈"
const SUFIJO_BOT_MENU = process.env.SUBBOT_NUM ? "/Subbot" : "/Oficial"
const MENU_CABECERA = `💧 ✧ 🌊 𝐉𝐮𝐯𝐢𝐚𝐁𝐨𝐭-𝐌𝐃${SUFIJO_BOT_MENU} 🌊 ✧ 💧`
const MENU_FIRMA = `💧 ✦ 🌊 𝐉𝐮𝐯𝐢𝐚𝐁𝐨𝐭-𝐌𝐃${SUFIJO_BOT_MENU} 🌊 ✦ 💧`

// Pasa las letras a negrita (𝐚𝐛𝐜) para las etiquetas y categorías.
function negrita(texto) {
  return [...String(texto || "")]
    .map((caracter) => {
      const codigo = caracter.codePointAt(0)
      if (codigo >= 0x61 && codigo <= 0x7a) return String.fromCodePoint(0x1d41a + (codigo - 0x61))
      if (codigo >= 0x41 && codigo <= 0x5a) return String.fromCodePoint(0x1d400 + (codigo - 0x41))
      if (codigo >= 0x30 && codigo <= 0x39) return String.fromCodePoint(0x1d7ce + (codigo - 0x30))
      return caracter
    })
    .join("")
}

function cabeceraMenu() {
  return [MENU_CABECERA, "⁺˚ 𝓜𝓮𝓷𝓾 𝓟𝓻𝓲𝓷𝓬𝓲𝓹𝓪𝓵 ˚⁺", MENU_LINEA].join("\n")
}

function pieSocialMenu() {
  return [
    MENU_LINEA,
    `💙「 ${negrita("REDES")} 」`,
    "│ 📸 Instagram » https://www.instagram.com/en_zowx._vase",
    "│ 💬 Grupo oficial » https://chat.whatsapp.com/HurikkSgXWbIdxH1S99MUz?s=cl&p=a&iam=2",
    MENU_LINEA,
    MENU_FIRMA
  ].join("\n")
}

// Nombre lindo para el saludo: ignora apodos raros (ej. "|", "~").
function nombreSaludo(valor) {
  const primero = String(valor || "").trim().split(/\s+/)[0] || ""
  if (!/[a-zA-Záéíóúüñ0-9]{2,}/i.test(primero)) return ""
  return primero.slice(0, 18)
}

// Cabecera + saludo + info del menú principal.
function renderMenuCabecera(nombre = "") {
  const saludo = String(nombre || "").trim() ? `, ${String(nombre).trim()}` : ""
  return [
    MENU_CABECERA,
    MENU_LINEA,
    `🌊 ¡Hola${saludo}! Soy Juvia 🫧 Aquí tienes mi lista de comandos:`,
    `✦ ${PREFIJO}menu <categoría> › comandos con foto`,
    `✦ ${PREFIJO}menu todos › catálogo completo`,
    MENU_LINEA_B,
    `💙「 ${negrita("INFO")}᭄ 」`,
    `✦ Prefijo » ${PREFIJO}   ✦ Dueño » wa.me/${OWNER_NUMERO}`,
    `✦ Comandos » ${countAllCommands()}   ✦ Categorías » ${menuOrder.length}`,
    `✦ Activo » ${formatearUptime()}   ✦ Usuarios » ${contarUsuariosBot()}`,
    MENU_LINEA
  ].join("\n")
}

// Leyenda corta para la foto del menú (por si falla la tarjeta con la lista).
export function renderMenuHome(nombre = "") {
  const lineas = [renderMenuCabecera(nombre)]
  lineas.push(`🩵「 ${negrita("CATEGORIAS")} 」`)
  menuOrder.forEach((key) => {
    lineas.push(`✧ ${menuCategories[key].emoji} ${negrita(key)} » ${countCategoryCommands(key)}`)
  })
  lineas.push(MENU_LINEA)
  lineas.push(MENU_FIRMA)
  return lineas.join("\n")
}

export function renderMenuCategory(key) {
  if (!menuCategories[key]) return renderMenuHome()
  return renderSeccionPremium(key, { prefijo: PREFIJO, aliasResolver: resolverAliases })
}

// Menú principal completo: cabecera + todas las categorías con sus comandos.
// Va en UN solo mensaje junto a la foto (tarjeta con la imagen grande arriba).
export function renderMenuTodo(nombre = "") {
  const lineas = [renderMenuCabecera(nombre)]
  lineas.push(renderCatalogoPremium({ prefijo: PREFIJO, aliasResolver: resolverAliases, sinCabecera: true }))
  lineas.push(MENU_LINEA)
  lineas.push(MENU_FIRMA)
  lineas.push(".menú ( categorías )")
  return lineas.join("\n")
}

export function renderMenuEverything() {
  return renderMenuTodo()
}

export function renderMenuListRows() {
  const filas = menuOrder.map((key) => {
    const categoria = menuCategories[key]
    return {
      title: `${categoria.emoji} ${categoria.title}`,
      rowId: `${PREFIJO}menu ${key}`,
      description: `${countCategoryCommands(key)} comandos`
    }
  })
  filas.push({
    title: "📖 Todos los comandos",
    rowId: `${PREFIJO}menu todos`,
    description: "catálogo completo"
  })
  return filas
}

async function escribirPresencia(sock, from, estado) {
  try {
    await sock.sendPresenceUpdate(estado, from)
  } catch {}
}

export async function enviarTextoMenu(sock, from, msg, texto, conImagen = false) {
  escribirPresencia(sock, from, "composing").catch(() => {})
  if (conImagen && MENU_IMAGEN2) {
    try {
      await sock.sendMessage(from, { image: { url: MENU_IMAGEN2 } }, { quoted: msg, conCanal: true })
    } catch (error) {
      console.log("imagen del catálogo falló:", error?.message || error)
    }
  }
  await sock.sendMessage(from, { text: texto }, { quoted: msg, conCanal: true })
  escribirPresencia(sock, from, "paused").catch(() => {})
}

async function sendMenuInteractive(sock, from, msg, textoMenu, opciones = {}) {
  const { generateWAMessageFromContent, proto, prepareWAMessageMedia } = await import("@whiskeysockets/baileys")
  const conImagen = opciones.withImage !== false
  let media = null
  if (conImagen && MENU_IMAGEN) {
    media = await prepareWAMessageMedia({ image: { url: MENU_IMAGEN } }, { upload: sock.waUploadToServer })
  }
  const botones = [
    {
      name: "single_select",
      buttonParamsJson: JSON.stringify({
        title: "Ver comandos 📜",
        sections: [
          {
            title: "📂 Categorías",
            rows: renderMenuListRows().map(({ title, rowId, description }) => ({ id: rowId, title, description }))
          }
        ]
      })
    }
  ]
  const message = generateWAMessageFromContent(
    from,
    {
      viewOnceMessage: {
        message: {
          messageContextInfo: { deviceListMetadata: {}, deviceListMetadataVersion: 2 },
          interactiveMessage: proto.Message.InteractiveMessage.create({
            header: proto.Message.InteractiveMessage.Header.create({
              ...(media?.imageMessage ? { imageMessage: media.imageMessage } : {}),
              hasMediaAttachment: Boolean(media?.imageMessage)
            }),
            body: proto.Message.InteractiveMessage.Body.create({ text: textoMenu }),
            footer: proto.Message.InteractiveMessage.Footer.create({ text: `⋆ ✦ ⋆ ᴇʀᴢᴀʙᴏᴛ-ᴍᴅ${SUFIJO_BOT_MENU === "/Subbot" ? "/Subbot" : "/Oficial"} ⋆ ✦ ⋆` }),
            nativeFlowMessage: proto.Message.InteractiveMessage.NativeFlowMessage.create({ buttons: botones })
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

// Imagen que el dueño puso a mano con .setmenu (este bot o, en el principal, el
// oficial). Si no puso ninguna, devuelve "" para usar la tarjeta dinámica con
// la foto de perfil, la fecha y la actividad del bot.
function imagenMenuExplicita(sock) {
  const numero = String(sock?.user?.id || "").split(":")[0].replace(/[^0-9]/g, "")
  const actual = obtenerDB()
  const enDisco = leerDBSinCache()
  const sub = numero && actual.subbots ? (enDisco?.subbots?.[numero] ?? actual.subbots[numero]) : null
  if (sub) {
    return resolverImagenMenu(sub.menuImage) || imagenGuardadaEnDisco(numero, true) || ""
  }
  const valorOficial = enDisco?.settings?.menuImage ?? actual.settings?.menuImage
  return resolverImagenMenu(valorOficial) || imagenGuardadaEnDisco(numero, false) || ""
}

// Pasa la ruta de la foto a algo que Baileys pueda subir (Buffer o URL).
function bufferOUrl(ruta) {
  if (!ruta) return null
  if (/^https?:\/\//i.test(ruta)) return { url: ruta }
  try {
    return fs.readFileSync(ruta)
  } catch {
    return null
  }
}

// .menu manda UN SOLO mensaje: la foto grande con la lista completa de
// categorías y comandos debajo (tarjeta de link con imagen grande, igual que
// el menú de referencia). Si la tarjeta falla, manda la foto con leyenda corta.
export async function enviarMenuPrincipal(sock, from, msg, opciones = {}) {
  const texto = renderMenuTodo()
  const imagenPropia = imagenMenuExplicita(sock)
  const usuario = opciones.usuario || {}
  escribirPresencia(sock, from, "composing").catch(() => {})
  // Por defecto va la tarjeta dinámica (foto de perfil, fecha y actividad del
  // bot). Solo si el dueño guardó una imagen con .setmenu se manda esa.
  let tarjeta = null
  if (!imagenPropia) {
    try {
      const modTarjeta = await import("./menu-bienvenida.js")
      tarjeta = await modTarjeta.generarTarjetaMenu({
        sock,
        jid: usuario.jid || "",
        nombre: usuario.nombre || msg?.pushName || "",
        numero: usuario.numero || ""
      })
    } catch (error) {
      console.log("tarjeta del menú con Canvas falló, uso la imagen fija:", error?.message || error)
    }
  }
  try {
    if (imagenPropia) {
      await sock.sendMessage(from, { image: { url: imagenPropia }, caption: texto }, { quoted: msg, conCanal: true })
    } else if (tarjeta) {
      await sock.sendMessage(from, { image: tarjeta, caption: texto }, { quoted: msg, conCanal: true })
    } else if (MENU_IMAGEN) {
      await sock.sendMessage(from, { image: { url: MENU_IMAGEN }, caption: texto }, { quoted: msg, conCanal: true })
    } else if (MENU_VIDEO) {
      await sock.sendMessage(from, { video: { url: MENU_VIDEO }, caption: texto, mimetype: "video/mp4" }, { quoted: msg, conCanal: true })
    } else {
      await sock.sendMessage(from, { text: texto }, { quoted: msg, conCanal: true })
    }
  } catch (error) {
    console.log("menú con video/imagen falló, mandando solo texto:", error?.message || error)
    await sock.sendMessage(from, { text: texto }, { quoted: msg, conCanal: true })
  }
  escribirPresencia(sock, from, "paused").catch(() => {})
}

function imagenCategoria(clave) {
  const nombre = `${clave}.jpg`
  const candidatos = [
    path.join(process.cwd(), "media", "menus", nombre),
    path.join(RAIZ, "..", "media", "menus", nombre),
    path.join("/home/container", "media", "menus", nombre)
  ]
  return candidatos.find((ruta) => fs.existsSync(ruta)) || ""
}

// Página que abre la vista previa del link de cada categoría.
const URL_WEB = "https://erza.nexurywa.xyz"

// Vista previa nativa del link (igual que un link normal de WhatsApp): texto
// del menú con el link arriba, título, descripción y la foto de la categoría.
// La imagen se sube como "high quality thumbnail" para que WhatsApp la muestre
// en grande (no como miniatura cuadrada); si no se puede subir, queda la
// miniatura cuadrada como antes.
async function enviarTarjetaMenu(sock, from, msg, { clave, texto, imagen, miniatura, cantidad, titulo, descripcion }) {
  const categoria = menuCategories[clave] || {}
  const total = Number(cantidad) || 0
  const nombre = categoria.title || String(clave || "").toUpperCase()
  const descripcionFinal = descripcion || (total ? `${nombre} · ${total} ${total === 1 ? "comando" : "comandos"}` : nombre)
  let highQualityThumbnail = null
  let jpegThumbnail = miniatura || imagen || null
  if (imagen) {
    try {
      const { prepareWAMessageMedia } = await import("@whiskeysockets/baileys")
      const media = await prepareWAMessageMedia({ image: imagen }, {
        upload: sock.waUploadToServer,
        mediaTypeOverride: "thumbnail-link"
      })
      highQualityThumbnail = media?.imageMessage || null
      if (highQualityThumbnail?.jpegThumbnail) jpegThumbnail = Buffer.from(highQualityThumbnail.jpegThumbnail)
    } catch (error) {
      console.log("upload de imagen grande del menú falló, uso miniatura:", error?.message || error)
    }
  }
  const linkPreview = {
    "canonical-url": URL_WEB,
    "matched-text": URL_WEB,
    title: titulo || "JuviaBot-MD",
    description: descripcionFinal,
    ...(jpegThumbnail ? { jpegThumbnail } : {}),
    ...(highQualityThumbnail ? { highQualityThumbnail } : {})
  }
  const mensaje = { text: `${URL_WEB}\n\n${texto}`, linkPreview }
  await sock.sendMessage(from, mensaje, { quoted: msg })
}

export async function enviarMenuVisual(sock, from, msg, categoria = null, usuario = null) {
  const pedido = normalizeMenuKey(String(categoria || "").trim())
  if (!pedido) {
    await enviarMenuPrincipal(sock, from, msg, { usuario })
    return
  }
  if (["todos", "todo", "all", "completo", "catalogo", "full"].includes(pedido)) {
    await enviarMenuPrincipal(sock, from, msg, { usuario })
    return
  }
  const clave = menuAliases[pedido]
  if (clave) {
    const texto = renderMenuCategory(clave)
    let cantidad = countCategoryCommands(clave)
    let imagen = null
    let modImagen = null
    // Imagen dibujada con Canvas a partir de los comandos reales del bot.
    try {
      modImagen = await import("./menu-imagen.js")
      imagen = await modImagen.generarImagenMenu(clave, { prefijo: PREFIJO })
      try {
        const total = modImagen.comandosDeMenu(clave).length
        if (total) cantidad = total
      } catch {}
    } catch (error) {
      console.log("menú de categoría con Canvas falló, uso la imagen fija:", error?.message || error)
    }
    if (!imagen) {
      const ruta = imagenCategoria(clave)
      try {
        if (ruta) imagen = fs.readFileSync(ruta)
      } catch {}
    }
    // Primero la tarjeta de link con la foto de la categoría; si falla, se
    // manda la foto con el texto como antes y, por último, solo el texto.
    if (imagen) {
      let miniatura = imagen
      try {
        if (modImagen?.miniaturaMenu) miniatura = (await modImagen.miniaturaMenu(imagen)) || imagen
      } catch {}
      try {
        await enviarTarjetaMenu(sock, from, msg, { clave, texto, imagen, miniatura, cantidad })
        return
      } catch (error) {
        console.log("tarjeta de link del menú falló, mando imagen con texto:", error?.message || error)
        try {
          await sock.sendMessage(from, { image: imagen, caption: texto }, { quoted: msg })
          return
        } catch (errorImagen) {
          console.log("menú de categoría con imagen falló, mandando solo texto:", errorImagen?.message || errorImagen)
        }
      }
    }
    await enviarTextoMenu(sock, from, msg, texto)
    return
  }
  await enviarMenuPrincipal(sock, from, msg, { usuario })
}
