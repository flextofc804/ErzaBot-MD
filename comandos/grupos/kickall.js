import { panel } from "../../lib/handler.js"
import { numerosOwner } from "../../lib/db.js"

// Extrae solo el numero del JID, sin el sufijo de dispositivo (:12) ni el
// dominio (@s.whatsapp.net / @lid). sock.user.id trae ":12" y si no se
// quita, nunca coincide con el participante.
function soloDigitos(valor) {
  return String(valor ?? "")
    .split("@")[0]
    .split(":")[0]
    .replace(/[^0-9]/g, "")
}

const activos = new Map()

function idsBot(sock) {
  return [
    sock?.user?.id,
    sock?.user?.lid,
    sock?.user?.phoneNumber,
    sock?.authState?.creds?.me?.id,
    sock?.authState?.creds?.me?.lid
  ].map(soloDigitos).filter(Boolean)
}

function esAdmin(participante) {
  return participante?.admin === "admin" || participante?.admin === "superadmin"
}

// WhatsApp no permite expulsar al creador del grupo: siempre queda como admin
// hasta que salga él mismo. Se detecta por admin === "superadmin" o por el
// owner de los metadatos.
function esCreador(p, idsCreador) {
  if (p?.admin === "superadmin") return true
  return idsParticipante(p).some((d) => idsCreador.has(d))
}

// Baileys expone, por participante: id (JID real, puede ser @lid o teléfono),
// jid (teléfono si el participante usa @lid) y lid. Se juntan todos los
// identificadores para no depender de cuál venga en cada grupo.
function idsParticipante(p) {
  return [p?.id, p?.jid, p?.lid, p?.phoneNumber, p?.userJid].map(soloDigitos).filter(Boolean)
}

function esElBot(p, variantesBot, idsBotSet) {
  const ids = idsParticipante(p)
  if (ids.some((d) => variantesBot.includes(d))) return true
  return ids.some((d) => idsBotSet.has(d))
}

export function detenerKickAll(chat) {
  const activo = activos.get(chat)
  if (!activo) return false
  activo.detener = true
  clearTimeout(activo.timer)
  activos.delete(chat)
  return true
}

export async function iniciarKickAll(sock, m, ctx) {
  if (activos.has(m.chat)) {
    await m.reply(panel("YA ESTÁ EN MARCHA", `> Ya estoy sacando gente en este grupo.\n> Para frenar: *${ctx.prefix}kickall stop*`))
    return
  }

  const protectores = new Set([...numerosOwner(), soloDigitos(m.senderNumber), soloDigitos(m.sender)])
  // Se protege al bot, al owner que ejecuta y a los demás números de
  // OWNER_NUMEROS. Al creador se le intenta sacar una sola vez: si WhatsApp
  // lo rechaza, queda en fallidos y se sigue con los demás.
  const estado = { detener: false, timer: null, sacados: 0 }
  const fallidos = new Set()
  activos.set(m.chat, estado)

  const variantesBot = idsBot(sock)
  const extrasBot = [ctx?.numeroBot, m?.numeroBot]
    .map(soloDigitos)
    .filter(Boolean)
  for (const extra of extrasBot) variantesBot.push(extra)
  const idsBotSet = new Set(variantesBot)

  const paso = async () => {
    if (estado.detener || activos.get(m.chat) !== estado) return
    try {
      // Metadatos frescos: si el bot perdió el admin, hay que parar.
      let meta = await sock.groupMetadata(m.chat)
      let participantes = Array.isArray(meta?.participants) ? meta.participants : []
      let bot = participantes.find((p) => esElBot(p, variantesBot, idsBotSet))
      if (!bot || !esAdmin(bot)) {
        // Reintento: en grupos @lid el participante del bot puede tardar en
        // reflejar admin/jid; se pide la lista de nuevo antes de rendirse.
        await new Promise((r) => setTimeout(r, 1200))
        const meta2 = await sock.groupMetadata(m.chat).catch(() => null)
        const participantes2 = Array.isArray(meta2?.participants) ? meta2.participants : []
        const bot2 = participantes2.find((p) => esElBot(p, variantesBot, idsBotSet))
        if (!bot2 || !esAdmin(bot2)) {
          activos.delete(m.chat)
          await m
            .reply(panel("KICKALL FRENADO", "> Ya no soy admin del grupo, no puedo sacar a nadie más."))
            .catch(() => {})
          return
        }
        // Seguir con la lista fresca que sí trae al bot como admin.
        meta = meta2
        participantes = participantes2
        bot = bot2
      }

      const idsCreador = new Set(
        [meta?.owner, meta?.ownerJid, meta?.ownerPn]
          .map(soloDigitos)
          .filter(Boolean)
      )
      const creador = participantes.find((p) => esCreador(p, idsCreador))

      const candidatos = participantes.filter((p) => {
        if (bot && p.id === bot.id) return false
        const ids = idsParticipante(p)
        if (ids.some((d) => protectores.has(d))) return false
        if (esElBot(p, variantesBot, idsBotSet)) return false
        if (fallidos.has(soloDigitos(p.id))) return false
        return Boolean(p?.id)
      })

      // Orden: primero el creador (un solo intento), después los admins, y al
      // final el resto de los miembros.
      const prioridad = (p) => {
        if (esCreador(p, idsCreador)) return 0
        if (esAdmin(p)) return 1
        return 2
      }
      const objetivo = [...candidatos].sort((a, b) => prioridad(a) - prioridad(b))[0]

      if (!objetivo) {
        activos.delete(m.chat)
        const creadorSigue = creador && !protectores.has(soloDigitos(creador.id)) && !esElBot(creador, variantesBot, idsBotSet)
        const avisos = [
          `> 👢 Expulsados: ${estado.sacados}`,
          creadorSigue ? "> 👑 El creador del grupo no se pudo expulsar: WhatsApp no lo permite." : "> No queda nadie más para sacar."
        ]
        if (fallidos.size) avisos.push(`> ⚠️ No se pudieron sacar ${fallidos.size} (WhatsApp los rechazó).`)
        await m
          .reply(panel("KICKALL TERMINADO", avisos.join("\n")))
          .catch(() => {})
        return
      }

      let sacado = false
      try {
        // En grupos con @lid, WhatsApp espera el JID del participante (id) tal
        // cual; Baileys lo reenvía con sus atributos. Se manda el id y, si
        // existe, el teléfono real como respaldo para miembros @lid.
        const respuesta = await sock.groupParticipantsUpdate(m.chat, [objetivo.id], "remove")
        const estadoRespuesta = String(Array.isArray(respuesta) ? respuesta?.[0]?.status ?? "" : "")
        sacado = estadoRespuesta === "" || estadoRespuesta.includes("200")
      } catch {}
      // Solo cuenta si de verdad salió; si falla (por ejemplo el creador), se
      // saltea para no quedarse trabado con la misma persona toda la noche.
      if (sacado) estado.sacados++
      else fallidos.add(soloDigitos(objetivo.id))

      if (estado.detener || activos.get(m.chat) !== estado) return
      estado.timer = setTimeout(paso, 1000)
    } catch (error) {
      activos.delete(m.chat)
      await m
        .reply(panel("KICKALL FRENADO", `> Error: ${String(error?.message || error).slice(0, 200)}`))
        .catch(() => {})
    }
  }

  await m.reply(
    panel("KICKALL INICIADO", `> 👢 Saco a los miembros de a uno por segundo.\n> 👑 Primero intento sacar al creador; si WhatsApp no deja, sigo con los demás.\n> 🛡️ No saco al dueño del bot ni al bot.\n> Para frenar: *${ctx.prefix}kickall stop*`)
  )
  paso()
}

export default {
  command: ["kickall", "kicktodos", "expulsartodos"],
  category: "grupos",
  group: true,
  admin: false,
  botAdmin: true,
  owner: true,
  description: "Expulsa a todos los miembros del grupo, de a uno por segundo (solo dueño)",
  async execute(sock, m, args, ctx) {
    const accion = String(args?.[0] || "").toLowerCase()
    if (["stop", "parar", "detener", "off"].includes(accion)) {
      const frenado = detenerKickAll(m.chat)
      await m.reply(
        panel(
          frenado ? "KICKALL FRENADO" : "NO ESTABA ACTIVO",
          frenado ? "> Listo, frené la expulsión." : `> No hay ningún kickall en marcha.\n> Para iniciar: *${ctx.prefix}kickall confirmar*`
        )
      )
      return
    }
    if (["confirmar", "confirm", "si", "sí"].includes(accion)) {
      await iniciarKickAll(sock, m, ctx)
      return
    }
    await m.reply(
      panel(
        "USO DEL COMANDO",
        [
          `> *${ctx.prefix}kickall confirmar*`,
          "> Expulsa a todos los miembros, uno por segundo.",
          "> Intenta sacar también al creador del grupo; si WhatsApp no deja, sigue con los demás.",
          "> No saca al dueño del bot ni al bot.",
          `> *${ctx.prefix}kickall stop* para frenar.`
        ].join("\n")
      )
    )
  }
}
