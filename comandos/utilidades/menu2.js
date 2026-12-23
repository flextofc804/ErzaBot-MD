import { generateWAMessageFromContent, proto } from "@whiskeysockets/baileys"

const MENU2_TEXTO = "Click aqui para abrir"
const MENU2_BOTON = "Click aqui para abrir"
const MENU2_URL = "https://zeta-core-api-vercel-app.onrender.com"

export default {
  command: ["menu2"],
  category: "utilidades",
  group: false,
  admin: false,
  botAdmin: false,
  owner: true,
  description: "Mensaje con botón de enlace (solo owner)",
  async execute(sock, m) {
    if (!m.esOwner) return
    const msg = m.mensaje || { key: m.key, message: {} }
    const botones = [
      {
        name: "cta_url",
        buttonParamsJson: JSON.stringify({
          display_text: MENU2_BOTON,
          url: MENU2_URL,
          merchant_url: MENU2_URL
        })
      }
    ]
    const message = generateWAMessageFromContent(
      m.chat,
      {
        viewOnceMessage: {
          message: {
            messageContextInfo: { deviceListMetadata: {}, deviceListMetadataVersion: 2 },
            interactiveMessage: proto.Message.InteractiveMessage.create({
              body: proto.Message.InteractiveMessage.Body.create({ text: MENU2_TEXTO }),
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
    if (!m.chat.endsWith("@g.us")) nodes.push({ tag: "bot", attrs: { biz_bot: "1" } })
    await sock.relayMessage(m.chat, message.message, { messageId: message.key.id, additionalNodes: nodes })
  }
}
