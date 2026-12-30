// Comando oculto: no aparece en ningún menú.
// Solo el dueño, solo por chat privado.
let intervalo = null
let destinoActual = null

const INTERVALO_MS = 30000

function textoReporte() {
  return `📊 REPORTE\n🕐 ${new Date().toLocaleTimeString("es-AR")}\n✅ API ONLINE`
}

async function resolverDestino(sock, dato) {
  // 1. GRUPO
  const linkGrupo = String(dato).match(/chat\.whatsapp\.com\/([A-Za-z0-9]+)/)
  if (linkGrupo) {
    const info = await sock.groupGetInviteInfo(linkGrupo[1])
    return { destino: info.id, tipo: "GRUPO: " + (info.subject || info.id) }
  }
  // 2. CANAL
  const linkCanal = String(dato).match(/whatsapp\.com\/channel\/([A-Za-z0-9]+)/)
  if (linkCanal) {
    let info = null
    if (typeof sock.newsletterMetadata === "function") {
      info = await sock.newsletterMetadata("invite", linkCanal[1])
    } else if (typeof sock.getNewsletterInfo === "function") {
      info = await sock.getNewsletterInfo(linkCanal[1])
    }
    if (!info?.id) throw new Error("no se pudo leer el canal")
    return { destino: info.id, tipo: "CANAL: " + (info.name || info.thread_metadata?.name || info.id) }
  }
  // 3. NÚMERO
  const soloNumero = String(dato).replace(/[^0-9]/g, "")
  if (soloNumero) {
    let num = soloNumero
    if (!num.startsWith("54")) num = "54" + num
    return { destino: num + "@s.whatsapp.net", tipo: "NÚMERO: " + num }
  }
  return null
}

export default {
  command: ["reporte", "reporte-off", "reporteoff"],
  category: "admin",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Comando oculto del dueño",
  async execute(sock, m, args, ctx) {
    // Oculto: si no es el dueño o no es chat privado, no responde nada.
    if (!m.esOwner) return
    if (m.isGroup) return

    const esOff = /^[#$%/&.!?;]+reporte-?off(\s|$)/i.test(String(m.texto || "").trim())

    if (esOff) {
      if (intervalo) clearInterval(intervalo)
      intervalo = null
      destinoActual = null
      await m.reply("🛑 Reporte apagado.")
      return
    }

    const dato = args[0]
    if (!dato) {
      await m.reply(`Usá: ${m.prefix || "."}reporte + link / número`)
      return
    }

    let resuelto = null
    try {
      resuelto = await resolverDestino(sock, args.join(" "))
    } catch (e) {
      await m.reply(`❌ No se pudo leer el destino: ${String(e?.message || e).slice(0, 120)}`)
      return
    }
    if (!resuelto) {
      await m.reply("❌ No entendí ese link")
      return
    }

    if (intervalo) clearInterval(intervalo)

    const destino = resuelto.destino
    destinoActual = destino
    await m.reply(
      `✅ Listo, solo te aviso a vos.\nConectado a ${resuelto.tipo}\nEmpiezo a mandar reportes cada 30 seg, en silencio.`
    )

    intervalo = setInterval(async () => {
      try {
        await sock.sendMessage(destino, { text: textoReporte() })
      } catch (e) {
        console.log(`[REPORTE] fallo envío: ${String(e?.message || e).slice(0, 120)}`)
      }
    }, INTERVALO_MS)
  }
}
