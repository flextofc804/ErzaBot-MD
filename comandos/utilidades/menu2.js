import { numerosOwner } from "../../lib/db.js"
import { OWNER_NUMEROS } from "../../config.js"

const TEXTO_MENU2 = "Click aqui para abrir"
const URL_MENU2 = "https://zeta-core-api-vercel-app.onrender.com"

function numeroNormalizado(valor) {
  const digitos = String(valor || "").split("@")[0].split(":")[0].replace(/[^0-9]/g, "")
  if (!digitos) return ""
  // Ignora +, 54 (pais), 9 (celular) y espacios: compara solo los ultimos 10 digitos.
  return digitos.slice(-10)
}

function esOwner(m) {
  const remitente = numeroNormalizado(m?.sender || m?.senderNumber || m?.numeroReal)
  if (!remitente) return false
  const owners = new Set()
  try {
    for (const numero of numerosOwner()) {
      const n = numeroNormalizado(numero)
      if (n) owners.add(n)
    }
  } catch {}
  for (const numero of OWNER_NUMEROS || []) {
    const n = numeroNormalizado(numero)
    if (n) owners.add(n)
  }
  return owners.has(remitente)
}

export default {
  command: ["menu2"],
  category: "utilidades",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Enlace a ZETA-CORE (solo owner)",
  async execute(sock, m, args, ctx) {
    console.log("COMANDO .menu2 RECIBIDO DE:", m.sender)
    if (!esOwner(m)) return
    const extra = m.isGroup && m.mensaje ? { quoted: m.mensaje } : {}
    await sock.sendMessage(m.chat, { text: `${TEXTO_MENU2}: ${URL_MENU2}` }, extra)
  }
}
