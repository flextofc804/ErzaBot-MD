import { panel, formatCoins, getUserProfile } from "../../lib/legacy-bridge.js"
import { asegurarEconomia, enteroEntre, darRecompensa, textoResultado, textoSubidaNivel, numeroDe, APUESTA_MAXIMA } from "../../lib/economia.js"

export default {
  command: ["apostar", "bet"],
  category: "economia",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Apostar coins: 50% gana el doble y 50% pierde lo apostado",
  async execute(sock, m, args, ctx) {
    const reply = (texto, extra) => m.reply(texto, extra)
    const sender = m.sender
    const numero = m.senderNumber || numeroDe(sender)
    const saveDB = ctx.guardarDB
    const econ = asegurarEconomia(sender)
    const entrada = String(args[0] ?? "").toLowerCase()
    const cantidad = /^\d+$/.test(entrada) ? Number(entrada) : 0
    if (!Number.isFinite(cantidad) || cantidad < 1) {
      await reply(panel("¿CUÁNTO APOSTAMOS?", "> Uso: .apostar <cantidad>"), { mentions: [sender] })
      return
    }
    if (cantidad > APUESTA_MAXIMA) {
      await reply(panel("APUESTA DEMASIADO ALTA", `> El máximo por apuesta es ${formatCoins(APUESTA_MAXIMA)} coins`), { mentions: [sender] })
      return
    }
    if (econ.coins < cantidad) {
      await reply(panel("SALDO INSUFICIENTE", `> No tienes suficientes coins\n> 💳 Cartera: ${formatCoins(econ.coins)} coins`), { mentions: [sender] })
      return
    }
    const gana = Math.random() < 0.5
    if (gana) {
      const r = darRecompensa(sender, cantidad, Math.max(5, Math.round(cantidad / 10)))
      saveDB()
      await reply(textoResultado("APUESTA GANADA", numero, [`🎲 Apostaste ${formatCoins(cantidad)} coins`, `🎉 ¡Ganaste el doble!`], r), { mentions: [sender] })
      const subida = textoSubidaNivel(numero, r)
      if (subida) await reply(subida, { mentions: [sender] })
      return
    }
    econ.coins = Math.max(0, econ.coins - cantidad)
    saveDB()
    const perfil = getUserProfile(sender)
    const nivel = Math.max(1, Number(perfil.level) || 1)
    await reply(panel("APUESTA PERDIDA", [
      `> 👤 Usuario: @${numero}`,
      `> 🎲 Apostaste ${formatCoins(cantidad)} coins`,
      `> 💸 Perdiste lo apostado`,
      `> 💳 Cartera: ${formatCoins(econ.coins)} coins`,
      `> 🏦 Banco: ${formatCoins(econ.bank)} coins`,
      `> 🏅 Nivel: ${nivel}`
    ].join("\n")), { mentions: [sender] })
  }
}
