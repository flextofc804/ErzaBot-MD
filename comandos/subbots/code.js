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
    await m.reply(
      panel(
        "CONECTANDO SUB-BOT",
        [
          `> 🔗 Número: +${numeroObjetivo}`,
          "> ⚙️ Creando sesión aislada...",
          "> 🔢 Generando tu código de vinculación..."
        ].join("\n")
      ),
      { mentions: [jidObjetivo] }
    )

    try {
      let resultado = await ctx.subbotManager.crear(numeroObjetivo, {
        sock,
        jid: m.chat,
        pushName: m.pushName
      })
      if (!resultado.codigo) {
        // Ya hay sesion guardada: si el sub-bot NO esta en linea, esa sesion
        // esta rota o su codigo vencio (WhatsApp responde "codigo incorrecto").
        // Se borra y se genera un codigo FRESCO en el momento.
        const entrada = ctx.subbotManager.obtener ? ctx.subbotManager.obtener(resultado.numero) : null
        if (entrada?.conectado) {
          await m.reply(
            panel(
              "SUB-BOT YA VINCULADO",
              [
                `> ✅ +${resultado.numero} ya está conectado y funcionando`,
                "> Mirá la lista con *" + ctx.prefix + "listbots*",
                "> Si querés re-vincularlo igual: *" + ctx.prefix + "delbot " + resultado.numero + "* y después *" + ctx.prefix + "code " + resultado.numero + "*"
              ].join("\n")
            )
          )
          return
        }
        await m.reply(
          panel(
            "RE-VINCULANDO SUB-BOT",
            [
              `> +${resultado.numero} tenía una sesión guardada pero NO está en línea`,
              "> 🧹 Borro la sesión vieja y genero un código fresco..."
            ].join("\n")
          )
        )
        try {
          await ctx.subbotManager.eliminar(resultado.numero)
        } catch {}
        resultado = await ctx.subbotManager.crear(numeroObjetivo, {
          sock,
          jid: m.chat,
          pushName: m.pushName
        })
        if (!resultado?.codigo) {
          await m.reply(
            panel(
              "NO SE PUDO GENERAR EL CÓDIGO",
              [
                `> +${numeroObjetivo} sigue sin generar código`,
                "> Probá de nuevo en un minuto: *" + ctx.prefix + "code " + numeroObjetivo + "*"
              ].join("\n")
            )
          )
          return
        }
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
