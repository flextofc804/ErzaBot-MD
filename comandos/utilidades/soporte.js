import { axios } from "../../lib/legacy-bridge.js"

export default {
  command: ["soporte", "checkwa", "chk"],
  category: "utilidades",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Chequea un número de WhatsApp: foto, info y estado",
  async execute(sock, m, args, ctx) {
    const mentioned = m.mentioned || []
    const quoted = m.quoted
    let target = null
    if (mentioned.length > 0) target = mentioned[0]
    else if (quoted?.sender) target = quoted.sender
    else if (args && args.length) {
      const num = String(args.join(" ")).replace(/\D/g, "")
      if (num.length >= 8) target = num + "@s.whatsapp.net"
    }
    if (!target) target = m.sender

    // Resolver @lid al número real
    try {
      if (String(target).endsWith("@lid")) {
        const lid = String(target).split("@")[0].replace(/\D/g, "")
        let tel = ctx?.db?.settings?.mapLid?.[lid]
        if (!tel) {
          try {
            const pn = await sock.signalRepository?.lidMapping?.getPNForLID?.(target)
            if (pn) tel = String(pn).split("@")[0]
          } catch {}
        }
        if (tel) target = String(tel).replace(/\D/g, "") + "@s.whatsapp.net"
      }
    } catch (e) {
      console.log(`[SOPORTE] resolver lid fallo: ${String(e?.message || e).slice(0, 120)}`)
    }

    m.reaccionar(["⏳"]).catch(() => {})

    const numDigits = String(target).split("@")[0].replace(/\D/g, "")
    const numFmt = "+" + numDigits

    // Foto (try/catch aislado)
    let photoBuf = null
    let hasPhoto = false
    try {
      const url = await sock.profilePictureUrl(target, "image")
      if (url) {
        const res = await axios.get(url, { responseType: "arraybuffer", timeout: 30000 })
        if (res?.data) {
          photoBuf = Buffer.from(res.data)
          hasPhoto = photoBuf.length > 1000
        }
      }
    } catch (e) {
      console.log(`[SOPORTE] foto fallo: ${String(e?.message || e).slice(0, 120)}`)
      hasPhoto = false
      photoBuf = null
    }

    // WhatsApp exists + nombre (try/catch aislado)
    let isWa = null
    let name = null
    try {
      const onWa = await sock.onWhatsApp(target)
      const info = Array.isArray(onWa) ? onWa[0] : onWa
      if (info) {
        isWa = !!info.exists
        if (info.name) name = info.name
      }
    } catch (e) {
      console.log(`[SOPORTE] onWhatsApp fallo: ${String(e?.message || e).slice(0, 120)}`)
    }

    // Info / status (try/catch aislado)
    let statusText = null
    try {
      let st = null
      for (const name of ["fetchStatus", "getStatus", "status"]) {
        const fn = sock[name]
        if (typeof fn === "function") { try { st = await fn.call(sock, target); break } catch {} }
      }
      const s = (typeof st === "string") ? st : (st?.status || st?.statusMessage || st?.message)
      if (s) statusText = String(s).trim()
    } catch (e) {
      console.log(`[SOPORTE] fetchStatus fallo: ${String(e?.message || e).slice(0, 120)}`)
    }

    // Business (try/catch aislado)
    let isBusiness = false
    let bizName = null
    try {
      const fn = sock.getBusinessProfile || sock.fetchBusinessProfile
      if (typeof fn === "function") {
        const bp = await fn.call(sock, target)
        if (bp) {
          isBusiness = true
          bizName = bp.name || bp.verifiedName || (bp.description ? String(bp.description).slice(0, 60) : null)
        }
      }
    } catch (e) {
      console.log(`[SOPORTE] business fallo: ${String(e?.message || e).slice(0, 120)}`)
      isBusiness = false
    }

    if (!name && bizName) name = bizName
    if (!name) name = "Sin nombre"

    const infoLine = statusText ? statusText : "Sin info o privada"
    const businessLine = isBusiness ? "Sí" : "No"
    const waLine = isWa === null ? "Sí" : (isWa ? "Sí" : "No")
    const resultado = isWa === false ? "No encontrado en WhatsApp." : "Activo, no parece estar en soporte."

    let caption = "🔍 *Chequeo de número*\n\n"
    caption += `📱 *Número:* ${numFmt}\n`
    caption += `👤 *Nombre:* ${name}\n`
    caption += `✅ *En WhatsApp:* ${waLine}\n`
    caption += `📝 *Info:* ${infoLine}\n`
    caption += `🏢 *Business:* ${businessLine}\n`
    if (!hasPhoto) caption += `🖼️ *Foto:* No tiene o está privada\n`
    caption += `\n*Resultado:* ${resultado}`

    try {
      if (hasPhoto && photoBuf) {
        await sock.sendMessage(m.chat, { image: photoBuf, caption })
      } else {
        await sock.sendMessage(m.chat, { text: caption })
      }
      m.reaccionar(["✅"]).catch(() => {})
    } catch (e) {
      console.log(`[SOPORTE] envio fallo: ${String(e?.message || e).slice(0, 120)}`)
      try { await sock.sendMessage(m.chat, { text: caption }) } catch {}
      m.reaccionar(["❌"]).catch(() => {})
    }
  }
}
