import { panel } from "../../lib/handler.js"
import { soloDigitos } from "../../lib/subbotManager.js"
import QRCode from "qrcode"

function esNumeroValido(numero) {
  return /^\d{10,15}$/.test(numero)
}

export default {
  command: ["qr", "codeqr"],
  category: "subbots",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  soloPrincipal: true,
  description: "Vincula un sub-bot escaneando un código QR",
  async execute(sock, m, args, ctx) {
    if (!ctx.subbotManager) {
      await m.reply(panel("SUB-BOT", "> El gestor de sub-bots no está disponible en esta instancia"))
      return
    }

    const numeroBot = soloDigitos((sock.user?.id || "").split(":")[0])
    let numeroObjetivo = soloDigitos(args[0] || "")

    if (!numeroObjetivo) {
      // Si la cuenta es @lid (nombre de usuario), solo se usa un teléfono real resuelto.
      const propio = m.senderEsLid ? soloDigitos(m.numeroReal || "") : soloDigitos(m.senderNumber || "")
      numeroObjetivo = esNumeroValido(propio) && propio !== numeroBot ? propio : ""
    }

    if (!numeroObjetivo) {
      numeroObjetivo = soloDigitos(await ctx.numeroReal(m.chat))
    }

    if (!esNumeroValido(numeroObjetivo)) {
      await m.reply(
        panel(
          "NECESITO TU NÚMERO",
          [
            "> No pude detectar tu número automáticamente 😕",
            "> Si tu cuenta usa nombre de usuario, escribí igual tu número real:",
            "> *" + ctx.prefix + "qr 5491127289595*",
            "> Con código de país y sin +"
          ].join("\n")
        )
      )
      return
    }

    if (numeroObjetivo === numeroBot) {
      await m.reply(panel("SUB-BOT", "> Ese número es el bot principal ✅\n> Usá otro número para crear un sub-bot"))
      return
    }

    const activo = ctx.subbotManager.obtener(numeroObjetivo)
    if (activo?.conectado && activo?.proceso && activo.proceso.exitCode === null) {
      await m.reply(
        panel(
          "SUB-BOT ACTIVO",
          [
            `> ✅ +${numeroObjetivo} ya está en línea`,
            "> No hace falta vincularlo de nuevo",
            `> Mirá el estado con ${ctx.prefix}bots`
          ].join("\n")
        )
      )
      return
    }
    if (typeof ctx.subbotManager.sesionRegistrada === "function" && ctx.subbotManager.sesionRegistrada(numeroObjetivo)) {
      await m.reply(
        panel(
          "SUB-BOT VINCULADO",
          [
            `> +${numeroObjetivo} ya tiene una sesión guardada`,
            "> 🔄 Se está reconectando automáticamente",
            `> Mirá el estado con ${ctx.prefix}bots`
          ].join("\n")
        )
      )
      return
    }

    await m.reply(
      panel(
        "CONECTANDO SUB-BOT",
        [
          `> 🔗 Número: +${numeroObjetivo}`,
          "> ⚙️ Creando sesión aislada...",
          "> 📲 Generando tu código QR..."
        ].join("\n")
      )
    )

    const duenoSolicitante =
      soloDigitos(m.numeroReal || "") ||
      (m.senderEsLid ? "" : soloDigitos(m.senderNumber || "")) ||
      numeroObjetivo

    try {
      const resultado = await ctx.subbotManager.crear(numeroObjetivo, {
        sock,
        jid: m.chat,
        modoQr: true,
        dueno: duenoSolicitante
      })
      if (resultado?.yaVinculado) {
        await m.reply(
          panel(
            "SUB-BOT YA VINCULADO",
            [
              `> +${resultado.numero} ya tiene una sesión guardada en el servidor`,
              "> 🔄 La estoy reconectando automáticamente"
            ].join("\n")
          )
        )
        return
      }
      if (resultado?.expirado) {
        await m.reply(
          panel(
            "SUB-BOT NO VINCULADO",
            [
              `> ⏳ +${numeroObjetivo} no completó la vinculación a tiempo`,
              "> 🧹 La sesión temporal fue eliminada",
              "> 🔁 Probá de nuevo:",
              `> ${ctx.prefix}qr ${numeroObjetivo}`
            ].join("\n")
          )
        )
        return
      }
      if (resultado?.qr) {
        const imagen = await QRCode.toBuffer(resultado.qr, { width: 512, margin: 2 })
        await sock.sendMessage(m.chat, {
          image: imagen,
          caption: "📲 Escaneá este QR desde WhatsApp > Dispositivos vinculados > Vincular un dispositivo"
        }, { sinGrupo: true })
        return
      }
      await m.reply(panel("SUB-BOT", "> No se pudo generar el QR. Probá de nuevo."))
    } catch (error) {
      const msgErr = String(error?.message || error)
      if (msgErr === "YA_CONECTADO") {
        await m.reply(
          panel(
            "SUB-BOT ACTIVO",
            [
              `> ✅ +${numeroObjetivo} ya está en línea`,
              `> Mirá el estado con ${ctx.prefix}bots`
            ].join("\n")
          )
        )
        return
      }
      await m.reply(
        panel(
          "NO SE PUDO CONECTAR",
          [
            `> ❌ ${msgErr.slice(0, 300)}`,
            "> 🔁 Probá de nuevo con:",
            "> *" + ctx.prefix + "qr " + numeroObjetivo + "*"
          ].join("\n")
        )
      )
    }
  }
}
