import fs from "fs"
import path from "path"
import crypto from "crypto"
import { fileURLToPath } from "url"
import { prepareWAMessageMedia } from "@whiskeysockets/baileys"

// ============================================================================
// REACCIÓN AUTOMÁTICA CON STICKER
// Edita solo esta lista para cambiar qué sticker reacciona a cada comando.
// Los nombres son archivos de media/stickers-anime/ (sin .webp).
// ============================================================================
export const STICKER_POR_COMANDO = {
  // .play
  play: ["juvia", "juvia2"],
  audio: ["juvia", "juvia2"],
  mp3: ["juvia", "juvia2"],
  playaudio: ["juvia", "juvia2"],
  ytaudio: ["juvia", "juvia2"],
  song: ["juvia", "juvia2"],
  musica: ["juvia", "juvia2"],
  yt: ["juvia", "juvia2"],
  // .play2
  play2: ["juvia3", "juvia4"],
  playvideo: ["juvia3", "juvia4"],
  video: ["juvia3", "juvia4"],
  mp4: ["juvia3", "juvia4"],
  ytmp4: ["juvia3", "juvia4"],
  // .menu
  menu: ["juvia", "juvia3"],
  help: ["juvia", "juvia3"],
  ayuda: ["juvia", "juvia3"],
  comandos: ["juvia", "juvia3"],
  // .tiktok
  tiktok: ["juvia2", "juvia4"],
  tt: ["juvia2", "juvia4"],
  ttdl: ["juvia2", "juvia4"],
  ttsearch: ["juvia2", "juvia4"],
  tiktoksearch: ["juvia2", "juvia4"]
  // Cualquier otro comando usa un sticker de anime al azar de la lista de abajo.
}

// Stickers que se usan al azar para los demás comandos.
export const STICKERS_ALEATORIOS = ["juvia", "juvia2", "juvia3", "juvia4"]

// ============================================================================
// A partir de acá no hace falta tocar nada.
// ============================================================================
const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const CARPETA = path.join(RAIZ, "media", "stickers-anime")
const TTL_CACHE = 6 * 60 * 60 * 1000
const ESPERA_MAX_MS = 10000
import { MapAcotado } from "./map-acotado.js"
const cacheSubidos = new MapAcotado(500)
const ultimoElegido = new MapAcotado(500)

// Se puede apagar sin tocar código: REACCION_STICKER=off en el .env
function reaccionActiva() {
  return String(process.env.REACCION_STICKER || "").toLowerCase() !== "off"
}

function conLimite(promesa, ms) {
  let temporizador = null
  const limite = new Promise((_, rechazar) => {
    temporizador = setTimeout(() => rechazar(new Error("reaccion sticker: tiempo agotado")), ms)
  })
  // La promesa subyacente puede terminar (y rechazar) después del límite:
  // se le adjunta un catch para que ese rechazo no quede sin manejar.
  if (typeof promesa?.catch === "function") promesa.catch(() => {})
  return Promise.race([promesa, limite]).finally(() => clearTimeout(temporizador))
}

function existeSticker(nombre) {
  try {
    return fs.existsSync(path.join(CARPETA, `${nombre}.webp`))
  } catch {
    return false
  }
}

export function elegirSticker(comando) {
  const clave = String(comando || "").toLowerCase()
  const fijos = Array.isArray(STICKER_POR_COMANDO[clave]) ? STICKER_POR_COMANDO[clave].filter(existeSticker) : []
  const lista = (fijos.length ? fijos : STICKERS_ALEATORIOS).filter(existeSticker)
  if (!lista.length) return null
  if (lista.length === 1) return lista[0]
  const anterior = ultimoElegido.get(clave)
  const opciones = lista.filter((nombre) => nombre !== anterior)
  const elegido = opciones[Math.floor(Math.random() * opciones.length)]
  ultimoElegido.set(clave, elegido)
  return elegido
}

async function stickerSubido(sock, nombre) {
  const guardado = cacheSubidos.get(nombre)
  if (guardado && Date.now() - guardado.t < TTL_CACHE && guardado.sha === sock.user?.id) return guardado.msg
  const buffer = fs.readFileSync(path.join(CARPETA, `${nombre}.webp`))
  const media = await prepareWAMessageMedia(
    { sticker: buffer, mimetype: "image/webp" },
    { upload: sock.waUploadToServer }
  )
  if (!media?.stickerMessage) throw new Error("sticker no preparado")
  cacheSubidos.set(nombre, { msg: media.stickerMessage, t: Date.now(), sha: sock.user?.id })
  return media.stickerMessage
}

function nuevoId() {
  return "3EB0" + crypto.randomBytes(8).toString("hex").toUpperCase()
}

// Manda el sticker como REACCIÓN pegada al mensaje del comando (no como
// mensaje aparte). associationType 11 = STICKER_ANNOTATION.
export async function reaccionarConSticker(sock, jid, mensaje, comando) {
  try {
    if (!reaccionActiva()) return false
    if (!sock?.relayMessage || !sock?.waUploadToServer) return false
    const key = mensaje?.key
    if (!key?.id) return false
    const nombre = elegirSticker(comando)
    if (!nombre) return false
    const stickerMessage = await conLimite(stickerSubido(sock, nombre), ESPERA_MAX_MS)
    const parentMessageKey = {
      remoteJid: key.remoteJid || jid,
      fromMe: Boolean(key.fromMe),
      id: key.id
    }
    if (key.participant) parentMessageKey.participant = key.participant
    if (key.participantPn) parentMessageKey.participantPn = key.participantPn
    if (key.participantAlt) parentMessageKey.participantAlt = key.participantAlt
    const payload = {
      messageContextInfo: {
        messageAssociation: {
          associationType: 11,
          parentMessageKey
        }
      },
      stickerMessage
    }
    await conLimite(sock.relayMessage(jid || key.remoteJid, payload, { messageId: nuevoId() }), ESPERA_MAX_MS)
    return true
  } catch {
    // Si el sticker falla, el comando sigue funcionando normal.
    return false
  }
}
