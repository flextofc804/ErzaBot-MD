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
  const absoluta = path.isAbsolute(valor) ? valor : path.join(process.cwd(), valor)
  return fs.existsSync(absoluta) ? absoluta : ""
}

// La imagen que cada bot guardó con setmenu queda en assets/menus/ (carpeta que
// no va al repo), así que el archivo sobrevive a las actualizaciones aunque el
// puntero de database.json se pierda. Esto recupera esa imagen sin que haya que
// volver a configurarla.
function imagenGuardadaEnDisco(numero, esSubBot) {
  if (!numero) return ""
  const archivo = path.join(process.cwd(), "assets", "menus", `${esSubBot ? "sub" : "principal"}-${numero}.jpg`)
  return fs.existsSync(archivo) ? archivo : ""
}

// Imagen de menú del bot oficial (la que el dueño guardó con .setmenu). Se lee
// del archivo porque el oficial y cada sub-bot cachean su propia copia de
// database.json: si la cambiaste después de que el sub-bot arrancó, igual la ve.
function imagenMenuDelOficial() {
  let valor = ""
  try {
    const crudo = JSON.parse(fs.readFileSync(path.join(RAIZ, "..", "database.json"), "utf8"))
    valor = crudo?.settings?.menuImage || ""
  } catch {}
  if (!valor) valor = obtenerDB().settings?.menuImage || ""
  return resolverImagenMenu(valor) || MENU_NAVIDAD || imagenGuardadaEnDisco(numeroBotOficial(), false)
}

// Imagen propia del bot que está enviando el menú: el principal usa la del dueño
// (db.settings.menuImage) y los sub-bots usan la MISMA del oficial (si no hay,
// la suya). Sin ninguna se mantiene el comportamiento anterior (menu.jpg/menu.mp4).
export function imagenMenuPropia(sock) {
  const numero = String(sock?.user?.id || "").split(":")[0].replace(/[^0-9]/g, "")
  const actual = obtenerDB()
  const sub = numero && actual.subbots ? actual.subbots[numero] : null
  if (sub) {
    // El sub-bot que configuró su propia imagen con .setmenu tiene prioridad;
    // si no tiene, cae a la del oficial y, por último, a la guardada en disco.
    return (
      resolverImagenMenu(sub.menuImage) ||
      imagenGuardadaEnDisco(numero, true) ||
      imagenMenuDelOficial()
    )
  }
  return resolverImagenMenu(actual.settings?.menuImage) || MENU_NAVIDAD || imagenGuardadaEnDisco(numero, false)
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

// Emojis navideños que se van rotando al lado de cada categoría.
const EMOJIS_TEMA = ["🎁", "🎄", "❄️", "🎅", "⛄"]
const MENU_LINEA = "┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈"
const MENU_CABECERA = "🗽⃢⃢🗿 「 ✦ 𝐄𝐫𝐳𝐚𝐁𝐨𝐭-𝐌𝐃/𝐎𝐅𝐂 ✦ 」 🗽⃢⃢🗿"
const MENU_SELLO = "( :̲̅:̲̅:[̲̅:★:]̲̅:̲̅:̲̅:̲̅ )"
const MENU_FIRMA = "( :̲̅:̲̅:[̲̅:★:]̲̅:̲̅:̲̅:̲̅ ) ✦ 𝐄𝐫𝐳𝐚𝐁𝐨𝐭-𝐌𝐃/𝐎𝐅𝐂 ✦"
const MENU_CIERRE = "╰───────────────────"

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
  return [MENU_CABECERA, MENU_SELLO, MENU_LINEA].join("\n")
}

function pieSocialMenu() {
  return [
    MENU_LINEA,
    "╭─⟮ 🎄 𝐅𝐄𝐋𝐈𝐙 𝐍𝐀𝐕𝐈𝐃𝐀𝐃 🎄 ⟕",
    "│ 🎅 ¡Felices Fiestas! 🎅",
    "│ 🎁 Que esta Navidad te traiga muchos regalos",
    "│",
    "│ 📸 𝐈𝐧𝐬𝐭𝐚𝐠𝐫𝐚𝐦 » https://www.instagram.com/en_zowx._vase",
    "│ 💬 𝐆𝐫𝐮𝐩𝐨 𝐨𝐟𝐢𝐜𝐢𝐚𝐥 » https://chat.whatsapp.com/HurikkSgXWbIdxH1S99MUz?s=cl&p=a&iam=2",
    "╰─────────⟮ 🎄 ⟕",
    MENU_FIRMA
  ].join("\n")
}

function filaMenu(etiqueta, valor) {
  return `✦「 ${negrita(etiqueta)} 」➜ ${valor}`
}

export function renderMenuHome() {
  const lineas = [cabeceraMenu()]
  lineas.push(filaMenu("Prefijos", `${PREFIJO} 🎄`))
  lineas.push(filaMenu("Owner", `wa.me/${OWNER_NUMERO} 🎅`))
  lineas.push(filaMenu("Comandos", `${countAllCommands()} 🎁`))
  lineas.push(filaMenu("Categorias", `${menuOrder.length} ❄️`))
  lineas.push(filaMenu("Activo", `${formatearUptime()} ⛄`))
  lineas.push(filaMenu("Usuarios", `${contarUsuariosBot()} 🎅`))
  lineas.push(filaMenu("Hora", `${fechaHoraArgentina()} (Argentina) 🕒`))
  lineas.push(MENU_LINEA)
  lineas.push("╭─〔 🎄 𝐂𝐀𝐓𝐄𝐆𝐎𝐑𝐈𝐀𝐒 〕")
  menuOrder.forEach((key, indice) => {
    const emoji = EMOJIS_TEMA[indice % EMOJIS_TEMA.length]
    lineas.push(`⊹ ${menuCategories[key].emoji} ${negrita(key)} » ${countCategoryCommands(key)} ${emoji}`)
  })
  lineas.push(MENU_CIERRE)
  lineas.push(`✦ ➜ ${PREFIJO}menu <categoría>  ▸  ${negrita("ver comandos")}`)
  lineas.push(`✦ ➜ ${PREFIJO}menu todos  ▸  ${negrita("catalogo completo")}`)
  return lineas.join("\n") + "\n" + pieSocialMenu()
}

export function renderMenuCategory(key) {
  if (!menuCategories[key]) return renderMenuHome()
  return renderSeccionPremium(key, { prefijo: PREFIJO, aliasResolver: resolverAliases })
}

export function renderMenuEverything() {
  const lineas = [renderCatalogoPremium({ prefijo: PREFIJO, aliasResolver: resolverAliases })]
  lineas.push(`✦ ➜ ${PREFIJO}menu <categoría>  ▸  ${negrita("una sola categoria")}`)
  return lineas.join("\n") + "\n" + pieSocialMenu()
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
            footer: proto.Message.InteractiveMessage.Footer.create({ text: "⋆ ୲୳ ⋆ EʀᴢᴀBᴏᴛ-MD/OFC ⋆ ୲୳ ⋆" }),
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

export async function enviarMenuPrincipal(sock, from, msg) {
  const texto = renderMenuHome()
  const imagenPropia = imagenMenuPropia(sock)
  escribirPresencia(sock, from, "composing").catch(() => {})
  try {
    if (imagenPropia) {
      await sock.sendMessage(from, { image: { url: imagenPropia }, caption: texto }, { quoted: msg, conCanal: true })
    } else if (MENU_VIDEO) {
      await sock.sendMessage(from, { video: { url: MENU_VIDEO }, caption: texto, mimetype: "video/mp4" }, { quoted: msg, conCanal: true })
    } else if (MENU_IMAGEN) {
      await sock.sendMessage(from, { image: { url: MENU_IMAGEN } }, { quoted: msg, conCanal: true })
    } else {
      await sock.sendMessage(from, { text: texto }, { quoted: msg, conCanal: true })
    }
  } catch (error) {
    console.log("menú con video/imagen falló, mandando solo texto:", error?.message || error)
    await sock.sendMessage(from, { text: texto }, { quoted: msg, conCanal: true })
  }
  try {
    await sendMenuInteractive(sock, from, msg, "Tocá el botón para ver todos los comandos 👇", { withImage: false })
  } catch (error) {
    console.log("botón de menú interactivo falló:", error?.message || error)
    try {
      const filas = renderMenuListRows()
        .map((fila) => `> ${fila.title} › ${PREFIJO}${fila.rowId.slice(PREFIJO.length)}`)
        .join("\n")
      await sock.sendMessage(from, { text: `Tocá el botón para ver todos los comandos 👇\n\n${filas}` }, { quoted: msg, conCanal: true })
    } catch (errorTexto) {
      console.log("botón de menú no soportado por este WhatsApp:", errorTexto?.message || errorTexto)
    }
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

export async function enviarMenuVisual(sock, from, msg, categoria = null) {
  const pedido = normalizeMenuKey(String(categoria || "").trim())
  if (!pedido) {
    await enviarMenuPrincipal(sock, from, msg)
    return
  }
  if (["todos", "todo", "all", "completo", "catalogo", "full"].includes(pedido)) {
    await enviarTextoMenu(sock, from, msg, renderMenuEverything(), true)
    return
  }
  const clave = menuAliases[pedido]
  if (clave) {
    const texto = renderMenuCategory(clave)
    const imagen = imagenCategoria(clave)
    if (imagen) {
      try {
        await sock.sendMessage(from, { image: { url: imagen }, caption: texto }, { quoted: msg })
        return
      } catch (error) {
        console.log("menú de categoría con imagen falló, mandando solo texto:", error?.message || error)
      }
    }
    await enviarTextoMenu(sock, from, msg, texto)
    return
  }
  await enviarMenuPrincipal(sock, from, msg)
}
