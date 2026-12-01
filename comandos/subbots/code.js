import { panel } from "../../lib/handler.js"
import { soloDigitos } from "../../lib/subbotManager.js"

function esNumeroValido(numero) {
  return /^\d{8,13}$/.test(numero)
}

function mensajeConCodigo(numero, codigo) {
  return [
    "> 🔗 Sub-bot: +" + numero,
    "> ⏳ El código vence en 10 minutos",
    "",
    "> 📲 Cómo vincularlo paso a paso:",
    "> 1. Abrí WhatsApp en el teléfono del sub-bot",
    "> 2. Tocá los tres puntos (⋮) o Configuración ⚙️",
    "> 3. Entrá en Dispositivos vinculados",
    "> 4. Tocá Vincular un dispositivo",
    "> 5. Tocá Vincular con el número de teléfono",
    "> 6. Escribí el código de 8 dígitos del mensaje de abajo",
    "",
    "> ✅ Cuando lo ingreses, el sub-bot se conecta solo y usa todos los comandos"
  ].join("\n")
}

export default {
  command: ["code", "jadibot", "serbot", "subbot"],
  category: "subbots",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Vincula un sub-bot con un solo comando",
  async execute(sock, m, args, ctx) {
    if (!ctx.subbotManager) {
      await m.reply(panel("SUB-BOT", "> El gestor de sub-bots no está disponible en esta instancia"))
      return
    }

    const numeroBot = soloDigitos((sock.user?.id || "").split(":")[0])
    let numeroObjetivo = soloDigitos(args[0] || "")

    if (!numeroObjetivo) {
      const propio = soloDigitos(m.senderNumber || "")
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
            "> Escribilo con código de país y sin +:",
            "> *" + ctx.prefix + "code 5491127289595*"
          ].join("\n")
        )
      )
      return
    }

    if (numeroObjetivo === numeroBot) {
      await m.reply(panel("SUB-BOT", "> Ese número es el bot principal ✅\n> Usá otro número para crear un sub-bot"))
      return
    }

    const jidObjetivo = `${numeroObjetivo}@s.whatsapp.net`
    // Sin mensajes intermedios: cuando el código esté listo se manda el texto
    // con el método explicado y ABAJO el código solo. El aviso de "SUB-BOT
    // CONECTADO" llega recién cuando el sub-bot conecta de verdad.

    try {
      const resultado = await ctx.subbotManager.crear(numeroObjetivo, {
        sock,
        jid: m.chat,
        pushName: m.pushName
      })
      if (!resultado.codigo) {
        const entrada = ctx.subbotManager.obtener?.(resultado.numero)
        if (entrada?.conectado) {
          await m.reply(
            panel(
              "SUB-BOT YA VINCULADO",
              [
                `> +${resultado.numero} ya está conectado como sub-bot ✅`,
                "> Mirá la lista con:",
                `> *${ctx.prefix}listbots*`,
                "> Si querés desvincularlo:",
                `> *${ctx.prefix}delbot ${resultado.numero}*`
              ].join("\n")
            )
          )
          return
        }
        // Sesión guardada pero NO conectada: se borra la sesión rota y se
        // genera un código fresco. SIEMPRE termina mandando el método
        // explicado + el código solo en mensaje aparte.
        await m.reply(
          panel(
            "RE-VINCULANDO SUB-BOT",
            [
              `> +${resultado.numero} tiene una sesión guardada que no conecta`,
              "> 🔄 La borro y te genero un código fresco en un momento..."
            ].join("\n")
          )
        )
        try {
          await ctx.subbotManager.eliminar(resultado.numero)
        } catch {}
        // Margen extra: que el worker viejo termine su flush final de Baileys
        // antes de que el worker nuevo lea creds.json
        await new Promise((r) => setTimeout(r, 500))
        const reintentado = await ctx.subbotManager.crear(numeroObjetivo, {
          sock,
          jid: m.chat,
          pushName: m.pushName
        })
        if (!reintentado?.codigo) {
          const rechazado = reintentado?.motivo === "whatsapp_rechazo_la_sesion"
          await m.reply(
            panel(
              rechazado ? "WHATSAPP RECHAZÓ LA CONEXIÓN" : "NO SE PUDO GENERAR EL CÓDIGO",
              rechazado
                ? [
                    `> ⚠️ WhatsApp no deja conectar +${resultado.numero}`,
                    "> Posibles causas:",
                    "> • El teléfono del sub-bot está sin internet 📵",
                    "> • El número quedó marcado/bloqueado por WhatsApp 🚫",
                    "",
                    "> Qué hacer:",
                    "> 1. Fijate que ese celular tenga internet",
                    "> 2. Esperá 10 minutos y probá de nuevo:",
                    `> *${ctx.prefix}code ${resultado.numero}*`,
                    "> 3. Si sigue rechazando, es el número 🚫"
                  ].join("\n")
                : [
                    "> ❌ El sub-bot no terminó de generar el código",
                    "> 🧹 Borrá la sesión y probá de nuevo:",
                    `> *${ctx.prefix}delbot ${resultado.numero}*`,
                    `> Después: *${ctx.prefix}code ${resultado.numero}*`
                  ].join("\n")
            )
          )
          return
        }
        resultado.numero = reintentado.numero
        resultado.codigo = reintentado.codigo
      }
      const texto = panel("CÓDIGO DE VINCULACIÓN", mensajeConCodigo(resultado.numero, resultado.codigo))
      if (m.isGroup) {
        await m.replyMencion(texto, [m.sender, jidObjetivo])
      } else {
        await m.reply(texto)
      }
      // Enviar el código en un mensaje aparte, solo, para copiar/pegar rápido
      await new Promise((r) => setTimeout(r, 300))
      if (m.isGroup) {
        await m.replyMencion(resultado.codigo, [m.sender, jidObjetivo])
      } else {
        await m.reply(resultado.codigo)
      }
    } catch (error) {
      await m.reply(
        panel(
          "NO SE PUDO CONECTAR",
          [
            `> ❌ ${String(error?.message || error).slice(0, 300)}`,
            "> 🔁 Probá de nuevo con:",
            "> *" + ctx.prefix + "code " + numeroObjetivo + "*"
          ].join("\n")
        )
      )
    }
  }
}
