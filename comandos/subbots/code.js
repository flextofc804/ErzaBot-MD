import { panel } from "../../lib/handler.js"
import { soloDigitos } from "../../lib/subbotManager.js"

function esNumeroValido(numero) {
  return /^\d{10,15}$/.test(numero)
}

function mensajeConCodigo(numero, codigo) {
  return [
    "> 🔗 Sub-bot: +" + numero,
    "> ⏳ El código vence en 2 minutos (120 segundos)",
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
            "> *" + ctx.prefix + "code 5491127289595*",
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

    const jidObjetivo = `${numeroObjetivo}@s.whatsapp.net`
    // Sin mensajes intermedios: cuando el código esté listo se manda el texto
    // con el método explicado y ABAJO el código solo. El aviso de "SUB-BOT
    // CONECTADO" llega recién cuando el sub-bot conecta de verdad.

    // Si ya está realmente conectado ahora, avisar y no reconectar.
    const activo = ctx.subbotManager.obtener(numeroObjetivo)
    if (activo?.conectado && activo?.proceso && activo.proceso.exitCode === null) {
      await m.reply(
        panel(
          "SUB-BOT ACTIVO",
          [
            `> ✅ +${numeroObjetivo} ya está en línea`,
            "> No hace falta vincularlo de nuevo",
            `> Mirá el estado con *${ctx.prefix}bots*`
          ].join("\n")
        )
      )
      return
    }
    // Solo se frena si hay un worker vivo reconectándose. Si el sub-bot está
    // en pausa o fue rechazado por WhatsApp, .code lo vuelve a vincular.
    const enMarcha = Boolean(activo?.proceso && activo.proceso.exitCode === null && !activo?.pausado)
    if (enMarcha && typeof ctx.subbotManager.sesionRegistrada === "function" && ctx.subbotManager.sesionRegistrada(numeroObjetivo)) {
      await m.reply(
        panel(
          "SUB-BOT VINCULADO",
          [
            `> +${numeroObjetivo} ya tiene una sesión guardada`,
            "> 🔄 Se está reconectando automáticamente",
            `> Mirá el estado con *${ctx.prefix}bots*`
          ].join("\n")
        )
      )
      return
    }

    const duenoSolicitante =
      soloDigitos(m.numeroReal || "") ||
      (m.senderEsLid ? "" : soloDigitos(m.senderNumber || "")) ||
      numeroObjetivo

    try {
      const resultado = await ctx.subbotManager.crear(numeroObjetivo, {
        sock,
        jid: m.chat,
        pushName: m.pushName,
        dueno: duenoSolicitante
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
        // Sin código no hay vinculación: se limpia la sesión a medio hacer
        // y se pide al usuario que escriba .code de nuevo. Sin reintentos.
        try {
          await ctx.subbotManager.eliminar(resultado.numero)
        } catch {}
        await m.reply(
          panel(
            "NO SE PUDO CONECTAR EL SUB-BOT",
            [
              `> ❌ No se pudo conectar el sub-bot +${resultado.numero}`,
              "> 🔁 Poné .code de nuevo"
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
              `> *${ctx.prefix}code ${numeroObjetivo}*`
            ].join("\n")
          )
        )
        return
      }
      if (resultado?.qr) {
        // No debería pasar en modo código, pero si pasa no se miente al usuario.
        await m.reply(
          panel(
            "NO SE PUDO GENERAR EL CÓDIGO",
            [
              "> El sub-bot respondió con un QR en vez de un código 🤕",
              "> 🔁 Probá de nuevo:",
              "> *" + ctx.prefix + "code " + numeroObjetivo + "*"
            ].join("\n")
          )
        )
        return
      }
      if (!resultado?.codigo) {
        // Sin código no hay vinculación: se apaga el worker para no dejar un
        // proceso colgado y se avisa del fallo real (nunca "ya vinculado").
        try {
          await ctx.subbotManager.detener(numeroObjetivo)
        } catch {}
        await m.reply(
          panel(
            "NO SE PUDO GENERAR EL CÓDIGO",
            [
              `> ❌ +${numeroObjetivo} no devolvió un código de vinculación`,
              "> 🧹 La sesión temporal fue descartada",
              "> 🔁 Probá de nuevo:",
              "> *" + ctx.prefix + "code " + numeroObjetivo + "*"
            ].join("\n")
          )
        )
        return
      }
      const texto = panel("CÓDIGO DE VINCULACIÓN", mensajeConCodigo(resultado.numero, resultado.codigo))
      if (m.isGroup) {
        await m.replyMencion(texto, [m.sender, jidObjetivo])
      } else {
        await m.reply(texto)
      }
      // Enviar el código en un mensaje aparte, solo, para copiar/pegar rápido
      await new Promise((r) => setTimeout(r, 300))
      // El código va solo, sin panel ni "USO DEL COMANDO" ni ">".
      await new Promise((r) => setTimeout(r, 250))
      await sock.sendMessage(
        m.chat,
        { text: resultado.codigo, ...(m.isGroup ? { mentions: [m.sender, jidObjetivo] } : {}) },
        { quoted: m.mensaje }
      )
    } catch {
      // Limpiar cualquier sesión a medio hacer para que el próximo .code
      // arranque con claves nuevas. Sin reintentos automáticos.
      try { await ctx.subbotManager.eliminar(numeroObjetivo) } catch {}
      try {
        await m.reply(
          panel(
            "NO SE PUDO CONECTAR EL SUB-BOT",
            [
              `> ❌ No se pudo conectar el sub-bot +${numeroObjetivo}`,
              "> 🔁 Poné .code de nuevo"
            ].join("\n")
          )
        )
      } catch {}
    }
  }
}
