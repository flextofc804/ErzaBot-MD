import fs from "fs"
import path from "path"

const RAIZ = process.cwd()
const LEGADO = path.join(RAIZ, "index-legacy.js")
const DESTINO = path.join(RAIZ, "comandos")
const MARCA = "Migrado de index-legacy.js"

const POR_CATEGORIA = {
  economia: [
    "balance", "bal", "coins", "daily", "work", "w", "crime", "slut", "steal", "robar", "rob",
    "coinflip", "flip", "cf", "roulette", "rt", "deposit", "dep", "depositar", "d",
    "withdraw", "with", "retirar", "givecoins", "pay", "coinsgive",
    "economyboard", "eboard", "baltop", "economyinfo", "einfo"
  ],
  stickers: [
    "sticker", "s", "stickers", "newpack", "newstickerpack", "stickeradd", "addsticker",
    "stickerdel", "delsticker", "stickerpacks", "packlist", "getpack", "stickerpack", "pack",
    "delpack", "setstickermeta", "setmeta", "delstickermeta", "delmeta", "packfavourite",
    "setpackfav", "packfav", "packunfavourite", "unsetpackfav", "packunfav", "setpackprivate",
    "setpackpriv", "setpackpublic", "setpackpub", "setstickerpackdesc", "setpackdesc", "packdesc"
  ],
  gacha: [
    "rollwaifu", "rw", "wr", "roll", "claim", "c", "reclamar", "waifus", "claims",
    "buycharacter", "buychar", "buyc", "sell", "vender", "removesale", "removerventa",
    "trade", "intercambiar", "vote", "votar", "charinfo", "winfo", "waifuinfo",
    "charimage", "waifuimage", "cimage", "wimage", "charvideo", "waifuvideo", "cvideo", "wvideo",
    "serieinfo", "ainfo", "animeinfo", "serielist", "slist", "animelist", "haremshop",
    "tiendawaifus", "wshop", "waifusboard", "waifustop", "topwaifus", "wtop", "favoritetop",
    "favtop", "gachainfo", "ginfo", "infogacha", "givechar", "givewaifu", "regalar",
    "giveallharem", "deletewaifu", "delwaifu", "delchar", "setclaimmsg", "setclaim", "delclaimmsg"
  ],
  descargas: [
    "mp3", "ytmp3", "play", "yt", "ytaudio", "playaudio", "audio", "song", "mp4", "ytmp4",
    "playvideo", "play2", "video", "ytsearch", "search", "tiktok", "tt", "facebook", "fb",
    "instagram", "reel", "ig", "twitter", "x", "pinterest", "pin", "mediafire", "mf",
    "pixiv", "px", "pixivpdf"
  ],
  perfil: [
    "profile", "level", "lvl", "leaderboard", "lboard", "top", "marry", "casarse", "divorce",
    "marryhistory", "marriagehistory", "historialmatrimonio", "setdescription", "setdesc",
    "setbirth", "setgenre", "setfavourite", "setfav", "birthdays", "cumpleaños", "births",
    "allbirthdays", "allbirths", "delbirth", "delfavourite", "delfav", "delgenre"
  ],
  subbots: ["qr", "code", "jadibot", "serbot", "subbot", "reenviar", "recode", "qrpremium", "codepremium", "bots", "sockets", "stop", "delsub"],
  admin: [
    "join", "leave", "salir", "autojoin", "botinfo", "infobot", "premium", "infopremium",
    "premiuminfo", "reload", "setname", "setbotname", "setpfp", "setimage", "setstatus",
    "setusername", "setbanner", "setmenubanner", "setbotcurrency", "setbotowner",
    "update", "pull", "git", "logout", "status", "backup", "modo"
  ],
  grupos: [
    "setprefix", "group", "gp", "groupinfo", "kick", "promote", "demote", "open", "close",
    "welcome", "bienvenida", "goodbye", "despedida", "setwelcome", "setgoodbye", "groupimage",
    "groupimg", "gpimg", "setgroupimage", "tag", "hidetag", "tagsay", "tagall", "onlyadmin",
    "onlyadmins", "msgcount", "count", "messages", "mensajes", "topcount", "topmessages",
    "topmsgcount", "topmensajes", "topinactive", "topinactivos", "topinactiveusers",
    "alerts", "alertas", "bot", "antilink", "antienlace"
  ],
  utilidades: ["menu", "help", "commands", "comandos", "ttsearch", "tiktoksearch", "myid", "miid", "ytdebug", "ytdiag", "ping", "p"]
}

const mapaCategoria = new Map()
for (const [categoria, nombres] of Object.entries(POR_CATEGORIA)) {
  for (const nombre of nombres) mapaCategoria.set(nombre, categoria)
}

const BRIDGE = [
  "panel", "obtenerMetaGrupo", "getGroupSettings", "getUserEconomy", "getUserProfile",
  "getUserGacha", "getWarns", "addXP", "formatCoins", "getRarityColor", "reaccionar",
  "startTyping", "stopTyping", "sleep", "tempFile", "removeFile", "searchHistory",
  "ttSearchCooldown", "gachaCharacters", "config", "downloadMediaMessage", "getContentType",
  "fs", "path", "pino", "axios", "crypto", "enviarPortada", "decorarPortada", "fmtDuracion",
  "fmtVisitas", "isNsfwText", "normalizeText", "menuCategorias", "contarUsuariosBot",
  "formatearUptime", "fechaHoraArgentina", "imageToSticker", "videoToSticker", "stickerToImage",
  "primerFrameVideo", "loadSharp", "loadFfmpeg", "stickerListo", "spackPorNombre", "SPACK_PENDIENTES",
  "mandarPackReal", "sendAlbumVideos", "enviarMenuVisual", "elegirSimbolos", "estilizarLetra", "jidCore",
  "jidVariantSet", "jidANumero", "numeroLimpioSub", "pinSearchCooldown", "iniciarSubBot", "detenerSubBot",
  "SUBBOTS", "PEDIGO_CODIGO", "PREFIJOS_BASE"
]

function nombreArchivo(nombres) {
  const preferido = nombres.find((n) => /^[a-z0-9_-]+$/.test(n))
  return (preferido || nombres[0].replace(/[^a-z0-9_-]/gi, "_")).toLowerCase()
}

function limpiarGenerados(dir) {
  if (!fs.existsSync(dir)) return 0
  let borrados = 0
  for (const entrada of fs.readdirSync(dir, { withFileTypes: true })) {
    const completo = path.join(dir, entrada.name)
    if (entrada.isDirectory()) {
      borrados += limpiarGenerados(completo)
      continue
    }
    if (!entrada.name.endsWith(".js")) continue
    const texto = fs.readFileSync(completo, "utf8")
    if (texto.includes(MARCA)) {
      fs.unlinkSync(completo)
      borrados += 1
    }
  }
  return borrados
}

function comandosArtesanales() {
  const set = new Set()
  const recorrer = (dir) => {
    for (const entrada of fs.readdirSync(dir, { withFileTypes: true })) {
      const completo = path.join(dir, entrada.name)
      if (entrada.isDirectory()) {
        recorrer(completo)
        continue
      }
      if (!entrada.name.endsWith(".js")) continue
      const texto = fs.readFileSync(completo, "utf8")
      if (texto.includes(MARCA)) continue
      const match = texto.match(/command:\s*\[([^\]]*)\]/)
      if (!match) continue
      for (const bruto of match[1].split(",")) {
        const limpio = bruto.trim().replace(/^["']|["']$/g, "").toLowerCase()
        if (limpio) set.add(limpio)
      }
    }
  }
  recorrer(DESTINO)
  return set
}

function declaradas(cuerpo) {
  const nombres = new Set()
  const regex = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)/g
  let match
  while ((match = regex.exec(cuerpo))) nombres.add(match[1])
  return nombres
}

function arreglarRutas(cuerpo) {
  return cuerpo
    .replace(/from "\.\//g, 'from "../../')
    .replace(/import\("\.\//g, 'import("../../')
    .replace(/from '\.\//g, "from '../../")
    .replace(/import\('\.\//g, "import('../../")
}

function normalizarCuerpo(cuerpo) {
  const lineas = cuerpo.split("\n")
  const corte = lineas.findIndex((l) => /^\s*case\s+"/.test(l) || /^\s*default\s*:/.test(l))
  const utiles = corte === -1 ? lineas : lineas.slice(0, corte)
  while (utiles.length && !utiles[utiles.length - 1].trim()) utiles.pop()
  while (utiles.length && /^\s*break\s*;?\s*$/.test(utiles[utiles.length - 1])) {
    utiles.pop()
    while (utiles.length && !utiles[utiles.length - 1].trim()) utiles.pop()
  }
  const tieneSwitch = utiles.some((l) => /\bswitch\s*\(/.test(l))
  const finales = tieneSwitch ? utiles : utiles.map((l) => (/^\s*break\s*;?\s*$/.test(l) ? l.replace(/break/, "return") : l))
  return finales.join("\n")
}

const texto = fs.readFileSync(LEGADO, "utf8").replace(/\r\n/g, "\n")
const lineas = texto.split("\n")

let inicioSwitch = -1
for (let i = 0; i < lineas.length; i += 1) {
  if (/switch\s*\(\s*command\s*\)\s*\{/.test(lineas[i])) inicioSwitch = i
}
if (inicioSwitch === -1) {
  console.error("No encontré el switch de comandos")
  process.exit(1)
}

let nivelSwitch = 0
let finSwitch = -1
for (let i = inicioSwitch; i < lineas.length; i += 1) {
  for (const caracter of lineas[i]) {
    if (caracter === "{") nivelSwitch += 1
    else if (caracter === "}") {
      nivelSwitch -= 1
      if (nivelSwitch === 0) {
        finSwitch = i
        break
      }
    }
  }
  if (finSwitch !== -1) break
}

const INDENT_CASE = 8
const etiquetaRe = new RegExp(`^\\s{${INDENT_CASE}}case\\s+"([^"]+)"\\s*:?\\s*(\\{?)\\s*$`)
const breakRe = new RegExp(`^\\s{${INDENT_CASE + 2}}break\\s*;?\\s*$`)
const defaultRe = new RegExp(`^\\s{${INDENT_CASE}}default\\s*:`)

const bloques = []
let i = inicioSwitch + 1
while (i < finSwitch) {
  const match = lineas[i].match(etiquetaRe)
  if (!match) {
    i += 1
    continue
  }
  const nombres = []
  let braced = false
  let lineaLlave = -1
  let cursor = i
  while (cursor < finSwitch) {
    const etiqueta = lineas[cursor].match(etiquetaRe)
    if (!etiqueta) break
    nombres.push(etiqueta[1])
    if (etiqueta[2] === "{") {
      braced = true
      lineaLlave = cursor
    }
    cursor += 1
  }
  const cuerpo = []
  if (braced) {
    let nivel = 0
    let j = lineaLlave
    for (; j < finSwitch; j += 1) {
      for (const caracter of lineas[j]) {
        if (caracter === "{") nivel += 1
        else if (caracter === "}") nivel -= 1
      }
      if (nivel <= 0) break
    }
    for (let k = lineaLlave + 1; k < j; k += 1) cuerpo.push(lineas[k])
    i = j + 1
  } else {
    let j = cursor
    for (; j < finSwitch; j += 1) {
      const linea = lineas[j]
      if (breakRe.test(linea)) break
      if (etiquetaRe.test(linea) || defaultRe.test(linea)) break
      cuerpo.push(linea)
    }
    i = j + 1
  }
  if (cuerpo.length) bloques.push({ nombres, cuerpo })
}

function dedent(cuerpo) {
  const noVacias = cuerpo.filter((l) => l.trim())
  const minimo = noVacias.length ? Math.min(...noVacias.map((l) => l.match(/^\s*/)[0].length)) : 0
  return cuerpo.map((l) => l.slice(minimo)).join("\n")
}

const borrados = limpiarGenerados(DESTINO)
if (!fs.existsSync(DESTINO)) fs.mkdirSync(DESTINO, { recursive: true })
const yaExiste = comandosArtesanales()
const creados = []
const omitidos = []

for (const bloque of bloques) {
  const nuevos = bloque.nombres.map((n) => n.toLowerCase()).filter((n) => !yaExiste.has(n))
  if (!nuevos.length) {
    omitidos.push(bloque.nombres.join("/"))
    continue
  }
  const principal = nuevos[0]
  const categoria = mapaCategoria.get(principal) || "utilidades"
  const carpeta = path.join(DESTINO, categoria)
  fs.mkdirSync(carpeta, { recursive: true })

  const cuerpoCrudo = normalizarCuerpo(arreglarRutas(dedent(bloque.cuerpo)))
  const nombresDeclarados = declaradas(cuerpoCrudo)
  const prelude = []
  const agregar = (nombre, valor) => {
    if (!nombresDeclarados.has(nombre)) prelude.push(`    const ${nombre} = ${valor}`)
  }
  agregar("msg", "m.mensaje || { key: m.key, message: {} }")
  agregar("from", "m.chat")
  agregar("sender", "m.sender")
  agregar("senderNumber", "m.senderNumber")
  agregar("isGroup", "m.isGroup")
  agregar("isOwner", "m.esOwner")
  agregar("isAdmin", "async () => m.esAdmin")
  agregar("isBotAdmin", "async () => m.botEsAdmin")
  agregar("reply", "(texto, extra) => m.reply(texto, extra)")
  agregar("replyWithMention", "(texto, menciones) => m.replyMencion(texto, menciones)")
  agregar("text", 'args.join(" ")')
  agregar("command", JSON.stringify(principal))
  agregar("quoted", "m.quoted")
  agregar("mentioned", "m.mentioned")
  agregar("prefix", "m.prefix || ctx.prefix")
  agregar("db", "ctx.db")
  agregar("saveDB", "ctx.guardarDB")
  agregar("getGroupMeta", "(s, j) => obtenerMetaGrupo(s, j || from)")

  const contenido = [
    `import { ${BRIDGE.join(", ")} } from "../../lib/legacy-bridge.js"`,
    "",
    "export default {",
    `  command: ${JSON.stringify(nuevos)},`,
    `  category: ${JSON.stringify(categoria)},`,
    "  group: false,",
    "  admin: false,",
    "  botAdmin: false,",
    "  owner: false,",
    `  description: ${JSON.stringify(`${MARCA} (${bloque.nombres.join(", ")})`)},`,
    "  async execute(sock, m, args, ctx) {",
    prelude.join("\n"),
    "",
    cuerpoCrudo,
    "  }",
    "}",
    ""
  ].join("\n")

  const destino = path.join(carpeta, `${nombreArchivo(nuevos)}.js`)
  fs.writeFileSync(destino, contenido, "utf8")
  creados.push(path.relative(RAIZ, destino))
  for (const nombre of nuevos) yaExiste.add(nombre)
}

console.log(JSON.stringify({ borrados, bloques: bloques.length, creados: creados.length, omitidos: omitidos.length, nombresOmitidos: omitidos }, null, 2))
