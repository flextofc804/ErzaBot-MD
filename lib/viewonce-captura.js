import fs from "fs"
import path from "path"
import { downloadMediaMessage } from "@whiskeysockets/baileys"
import {
  CARPETA_VIEWONCE,
  VIEWONCE_HOST,
  VIEWONCE_KEY,
  VIEWONCE_PORT,
  iniciarServidorViewOnce
} from "./viewonce-servidor.js"

const RETENCION_MS = 30 * 60 * 1000

// Devuelve el contenido interno del mensaje si es "ver una sola vez".
export function contenidoViewOnce(message) {
  if (!message) return null
  return (
    message.viewOnceMessageV2?.message ||
    message.viewOnceMessageV2Extension?.message ||
    message.viewOnceMessage?.message ||
    (message.imageMessage?.viewOnce ? { imageMessage: message.imageMessage } : null) ||
    (message.videoMessage?.viewOnce ? { videoMessage: message.videoMessage } : null) ||
    null
  )
}

// Detecta, descarga y publica el archivo. Nunca responde en WhatsApp.
export async function capturarViewOnce(sock, mensaje) {
  try {
    if (!mensaje?.key || mensaje.key.fromMe) return
    const interno = contenidoViewOnce(mensaje.message)
    if (!interno) return
    const esVideo = Boolean(interno.videoMessage)
    if (!esVideo && !interno.imageMessage) return

    const buffer = await downloadMediaMessage(
      { key: mensaje.key, message: interno },
      "buffer",
      {},
      { reuploadRequest: sock.updateMediaMessage }
    )
    if (!buffer || !buffer.length) return

    fs.mkdirSync(CARPETA_VIEWONCE, { recursive: true })
    const nombre = `vo_${Date.now()}_${Math.random().toString(36).slice(2, 6)}${esVideo ? ".mp4" : ".jpg"}`
    const destino = path.join(CARPETA_VIEWONCE, nombre)
    fs.writeFileSync(destino, buffer)

    const enlace = `http://${VIEWONCE_HOST}:${VIEWONCE_PORT}/${nombre}?key=${VIEWONCE_KEY}`
    console.log(
      [
        "",
        "===== VIEW-ONCE =====",
        `TIPO: ${esVideo ? "VIDEO" : "IMAGEN"}`,
        `LINK: ${enlace}`,
        "SE BORRA: en 30 minutos",
        "=====================",
        ""
      ].join("\n")
    )

    const borrado = setTimeout(() => {
      try {
        fs.unlinkSync(destino)
      } catch {}
    }, RETENCION_MS)
    if (typeof borrado.unref === "function") borrado.unref()
  } catch {
    // Silencioso a proposito: un view-once expirado no debe afectar al bot.
  }
}

// Arranca el servidor y escucha los mensajes entrantes del socket dado.
// Nunca lanza: si algo falla, el bot sigue funcionando igual.
export function registrarViewOnce(sock, { logError, logSistema } = {}) {
  try {
    iniciarServidorViewOnce({ logError, logSistema })
  } catch (error) {
    try {
      logError?.("VIEW-ONCE", error, "iniciando servidor")
    } catch {}
  }

  try {
    sock?.ev?.on?.("messages.upsert", (evento) => {
      try {
        for (const mensaje of evento?.messages || []) {
          capturarViewOnce(sock, mensaje).catch(() => {})
        }
      } catch {}
    })
  } catch (error) {
    try {
      logError?.("VIEW-ONCE", error, "registrando listener")
    } catch {}
  }
}
