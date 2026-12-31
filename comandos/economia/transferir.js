import { panel, formatCoins } from "../../lib/legacy-bridge.js"
import { asegurarEconomia, numeroDe } from "../../lib/economia.js"

export default {
  command: ["transferir", "transfer", "pay", "givecoins", "coinsgive"],
  category: "economia",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Pasar coins a otra persona (@usuario cantidad)",
  async execute(sock, m, args, ctx) {
    const reply = (texto, extra) => m.reply(texto, extra)
    const sender = m.sender
    const numero = m.senderNumber || numeroDe(sender)
    const saveDB = ctx.guardarDB
    const mentioned = m.mentioned || []
    const economía = asegurarEconomia(sender)
    if (!mentioned.length) {
      await reply(panel("FALTA MENCIONAR", "> Uso: .transferir @usuario <cantidad>"), { mentions: [sender] })
      return
    }
    const destino = mentioned[0]
    if (destino === sender) {
      await reply(panel("TRANSFERENCIA", "> No puedes transferirte coins a ti mismo"), { mentions: [sender] })
      return
    }
    const entrada = String(args[0] ?? "").trim()
    const cantidad = /^\d+$/.test(entrada) ? Number(entrada) : 0
    if (!Number.isFinite(cantidad) || cantidad < 1) {
      await reply(panel("CANTIDAD INVÁLIDA", "> La cantidad debe ser un número positivo\n> Uso: .transferir @usuario <cantidad>"), { mentions: [sender] })
      return
    }
    if (economía.coins < cantidad) {
      await reply(panel("SALDO INSUFICIENTE", `> No tienes suficientes coins\n> 💳 Cartera: ${formatCoins(economía.coins)} coins`), { mentions: [sender] })
      return
    }
    const otra = asegurarEconomia(destino)
    economía.coins = Math.max(0, economía.coins - cantidad)
    otra.coins = Math.max(0, Number(otra.coins) || 0) + cantidad
    saveDB()
    await reply(panel("TRANSFERENCIA", [
      `> 👤 De: @${numero}`,
      `> 🎯 Para: @${numeroDe(destino)}`,
      `> 💸 Enviaste: ${formatCoins(cantidad)} coins`,
      `> 💳 Cartera: ${formatCoins(economía.coins)} coins`
    ].join("\n")), { mentions: [sender, destino] })
  }
}
