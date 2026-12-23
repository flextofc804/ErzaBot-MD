import { generateWAMessageFromContent } from "@whiskeysockets/baileys"
import { numerosOwner } from "../../lib/db.js"

const MENU2_TEXTO = "Click aqui para abrir"
const MENU2_URL = "https://zeta-core-api-vercel-app.onrender.com"
const MENU2_NEWSLETTER_JID = "120207000000000000@newsletter"
const MENU2_NEWSLETTER_NOMBRE = "ERZABOT-MD/CHANEEL/OFC"

function soloDigitos(valor) {
  return String(valor || "").split("@")[0].split(":")[0].replace(/[^0-9]/g, "")
}

function esOwner(m) {
  if (m?.esOwner === true) return true
  try {
    const owners = numerosOwner()
    for (const valor of [m?.sender, m?.senderNumber, m?.numeroReal]) {
      const numero = soloDigitos(valor)
      if (numero && owners.has(numero)) return true
    }
  } catch {}
  return false
}

export default {
  command: ["menu2"],
  category: "utilidades",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Mensaje reenviado de canal con link a ZETA-CORE (solo owner)",
  async execute(sock, m) {
    if (!esOwner(m)) return
    const msg = m.mensaje || { key: m.key, message: {} }
    const contextInfo = {
      isForwarded: true,
      forwardingScore: 999,
      forwardedNewsletterMessageInfo: {
        newsletterJid: MENU2_NEWSLETTER_JID,
        newsletterName: MENU2_NEWSLETTER_NOMBRE,
        serverMessageId: 1
      },
      externalAdReply: {
        title: MENU2_TEXTO,
        body: "ZETA-CORE API",
        mediaType: 1,
        thumbnailUrl: MENU2_URL,
        sourceUrl: MENU2_URL,
        mediaUrl: MENU2_URL
      }
    }
    try {
      const wa = generateWAMessageFromContent(
        m.chat,
        { extendedTextMessage: { text: MENU2_TEXTO, contextInfo } },
        { quoted: msg, userJid: sock.user?.id }
      )
      await sock.relayMessage(m.chat, wa.message, { messageId: wa.key.id })
    } catch {
      await sock.sendMessage(m.chat, { text: MENU2_TEXTO, contextInfo }, { quoted: msg })
    }
  }
}
