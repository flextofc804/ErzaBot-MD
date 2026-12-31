import { panel, formatCoins, getUserProfile } from "../../lib/legacy-bridge.js"
import { asegurarEconomia, enCooldown, marcarCooldown, enteroEntre, darRecompensa, textoResultado, textoSubidaNivel, panelCooldown, numeroDe } from "../../lib/economia.js"

export default {
  command: ["robar", "steal", "rob"],
  category: "economia",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Intentar robar coins a alguien con mención (cooldown 1 h)",
  async execute(sock, m, args, ctx) {
    const reply = (texto, extra) => m.reply(texto, extra)
    const sender = m.sender
    const numero = m.senderNumber || numeroDe(sender)
    const saveDB = ctx.guardarDB
    const mentioned = m.mentioned || []
    const econ = asegurarEconomia(sender)
    const ahora = Date.now()
    const cd = enCooldown(econ, "robar", ahora)
    if (cd.bloqueado) {
      await reply(panelCooldown("ROBAR", numero, cd.restante), { mentions: [sender] })
      return
    }
    if (!mentioned.length) {
      await reply(panel("FALTA MENCIONAR", "> Uso: .robar @usuario"), { mentions: [sender] })
      return
    }
    const objetivo = mentioned[0]
    if (objetivo === sender) {
      await reply(panel("ROBAR", "> No puedes robarte a ti mismo"), { mentions: [sender] })
      return
    }
    const otra = asegurarEconomia(objetivo)
    const objetivoNumero = numeroDe(objetivo)
    if ((Number(otra.coins) || 0) <= 0) {
      await reply(panel("NADA QUE ROBAR", `> @${objetivoNumero} no tiene coins en mano (todo está en el banco)`), { mentions: [sender, objetivo] })
      return
    }
    marcarCooldown(econ, "robar", ahora)
    const exito = Math.random() < 0.55
    if (exito) {
      const maximo = Math.min(Math.max(1, Math.floor(otra.coins)), 2000)
      const minimo = Math.max(1, Math.floor(maximo * 0.1))
      const botin = enteroEntre(minimo, maximo)
      otra.coins = Math.max(0, otra.coins - botin)
      const r = darRecompensa(sender, botin, enteroEntre(10, 40))
      saveDB()
      await reply(textoResultado("ROBO EXITOSO", numero, [`🕵️ Le robaste coins a @${objetivoNumero}`, `💰 Botín: ${formatCoins(botin)} coins`], r), { mentions: [sender, objetivo] })
      const subida = textoSubidaNivel(numero, r)
      if (subida) await reply(subida, { mentions: [sender] })
      return
    }
    const multa = Math.min(Math.max(0, Number(econ.coins) || 0), enteroEntre(100, 350))
    econ.coins = Math.max(0, (Number(econ.coins) || 0) - multa)
    saveDB()
    const perfil = getUserProfile(sender)
    const nivel = Math.max(1, Number(perfil.level) || 1)
    await reply(panel("ROBO FALLIDO", [
      `> 👤 Usuario: @${numero}`,
      `> 🚨 Te atraparon intentando robar a @${objetivoNumero}`,
      `> 💸 Multa: ${formatCoins(multa)} coins`,
      `> 💳 Cartera: ${formatCoins(econ.coins)} coins`,
      `> 🏦 Banco: ${formatCoins(econ.bank)} coins`,
      `> 🏅 Nivel: ${nivel}`
    ].join("\n")), { mentions: [sender, objetivo] })
  }
}
