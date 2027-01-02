import { panel } from "../../lib/handler.js"
import { enviarDespedida } from "../../lib/bienvenida.js"
import { ajustesGrupo } from "../../lib/db.js"
import { marcarDespedidaEnviada } from "../../lib/eventos-grupo.js"
import { iniciarKickAll } from "./kickall.js"

function soloDigitos(valor) {
  return String(valor ?? "").replace(/[^0-9]/g, "")
}

// Número escrito a mano: acepta 51925304501, @51925304501, +51 925 304 501...
function pareceNumero(valor) {
  const texto = String(valor ?? "").trim()
  if (!/^[@+]?[\d\s().-]+$/.test(texto)) return ""
  const digitos = soloDigitos(texto)
  return digitos.length >= 8 && digitos.length <= 15 ? digitos : ""
}

export default {
  command: ["kick", "expulsar", "ban"],
  category: "grupos",
  group: true,
  admin: true,
  botAdmin: true,
  owner: false,
  description: "Expulsa a los usuarios mencionados, citados o indicados por número",
  async execute(sock, m, args, ctx) {
    // .kick all: solo el dueño, saca a todos de a uno por segundo.
    if (String(args?.[0] || "").toLowerCase() === "all" || String(args?.[0] || "").toLowerCase() === "todos") {
      if (!m.esOwner) {
        await m.reply(panel("SOLO EL DUEÑO", "> kick all es exclusivo del dueño del bot 🔒"))
        return
      }
      await iniciarKickAll(sock, m, ctx)
      return
    }
    // Las tres formas de elegir a quién sacar: @mención, respondiendo su
    // mensaje o escribiendo el número.
    const crudos = [...(m.mentioned || [])]
    if (m.citado) crudos.push(m.citado)
    // Compatibilidad por si algún plugin viejo entrega el citado dentro de quoted.
    const citadoAntiguo = m.quoted?.contextInfo?.participant || m.quoted?.participant || m.quoted?.key?.participant
    if (citadoAntiguo) crudos.push(citadoAntiguo)
    for (const arg of args || []) {
      const digitos = pareceNumero(arg)
      if (digitos) crudos.push(`${digitos}@s.whatsapp.net`)
    }

    // Se compara por dígitos contra los participantes del grupo: WhatsApp a
    // veces manda el mismo usuario como @lid o como teléfono suelto, y así se
    // usa el JID exacto que espera groupParticipantsUpdate.
    let meta = null
    try {
      meta = await ctx?.obtenerMeta?.(m.chat)
    } catch {}
    const enGrupo = Array.isArray(meta?.participants) ? meta.participants : []

    const objetivo = new Map()
    for (const crudo of crudos) {
      const digitos = soloDigitos(crudo)
      if (!digitos) continue
      const participante = enGrupo.find((p) =>
        [p?.id, p?.lid, p?.phoneNumber, p?.jid, p?.userJid].some((jid) => soloDigitos(jid) === digitos)
      )
      const jid = participante?.id || (digitos.length <= 13 ? `${digitos}@s.whatsapp.net` : crudo)
      if (!objetivo.has(digitos)) objetivo.set(digitos, jid)
    }

    // Nunca a uno mismo.
    for (const propio of [m.senderNumber, m.sender, m.key?.participant]) {
      const digitos = soloDigitos(propio)
      if (digitos) objetivo.delete(digitos)
    }

    const participantes = [...objetivo.values()].filter(Boolean)
    if (!participantes.length) {
      await m.reply(
        panel(
          "¿A QUIÉN EXPULSAMOS?",
          [`> Uso de comando: respondé a un usuario con \`${ctx.prefix}kick\``, `> Ejemplo: *${ctx.prefix}kick* @usuario`].join("\n")
        )
      )
      return
    }

    try {
      const resultado = await sock.groupParticipantsUpdate(m.chat, participantes, "remove")
      const expulsados = (resultado || []).filter((r) => String(r.status).includes("200")).length

      // La despedida no llega por evento cuando el bot mismo expulsa, así que
      // se manda acá. Si el evento también llegara, el dedupe evita duplicado.
      try {
        const goodbyeSettings = ajustesGrupo(m.chat)
        if (goodbyeSettings.goodbye) {
          let metaAfter = null
          try { metaAfter = await ctx?.obtenerMeta?.(m.chat) } catch {}
          for (const jid of participantes) {
            if (!jid) continue
            if (soloDigitos(jid) === soloDigitos(sock.user?.id)) continue
            marcarDespedidaEnviada(m.chat, jid)
            try {
              await enviarDespedida(sock, m.chat, jid, { ...goodbyeSettings, meta: metaAfter, expulsado: true })
            } catch (error) {
              console.error("[kick] despedida:", error)
            }
          }
        }
      } catch (error) {
        console.error("[kick] despedida:", error)
      }

      await m.reply(
        panel(
          "USUARIOS EXPULSADOS",
          [
            `> 👢 Solicitados: ${participantes.length}`,
            `> ✅ Expulsados: ${expulsados || participantes.length}`,
            `> 🛡️ Por: @${m.senderNumber}`
          ].join("\n")
        ),
        { mentions: [m.sender] }
      )
    } catch (error) {
      await m.reply(panel("ERROR AL EXPULSAR", `> No pude expulsar: ${String(error?.message || error).slice(0, 240)}\n> Verificá que yo sea admin y que el usuario siga en el grupo`))
    }
  }
}
