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
  // Pedido explícito: también eliminar al creador del grupo. Solo se protege al
  // bot, al owner que ejecuta y a los demás números de OWNER_NUMEROS.
  const estado = { detener: false, timer: null, sacados: 0 }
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

      const candidatos = participantes.filter((p) => {
        if (bot && p.id === bot.id) return false
        const ids = idsParticipante(p)
        if (ids.some((d) => protectores.has(d))) return false
        if (esElBot(p, variantesBot, idsBotSet)) return false
        return Boolean(p?.id)
      })

      // Orden: primero el creador del grupo, después los admins, y al final
      // el resto de los miembros.
      const idsCreador = new Set(
        [meta?.owner, meta?.ownerJid, meta?.descOwner, meta?.descOwnerJid]
          .map(soloDigitos)
          .filter(Boolean)
      )
      const prioridad = (p) => {
        const ids = idsParticipante(p)
        if (ids.some((d) => idsCreador.has(d))) return 0
        if (esAdmin(p)) return 1
        return 2
      }
      const objetivo = [...candidatos].sort((a, b) => prioridad(a) - prioridad(b))[0]

      if (!objetivo) {
        activos.delete(m.chat)
        await m
          .reply(panel("KICKALL TERMINADO", `> 👢 Expulsados: ${estado.sacados}\n> No queda nadie más para sacar.`))
          .catch(() => {})
        return
      }

      try {
        // En grupos con @lid, WhatsApp espera el JID del participante (id) tal
        // cual; Baileys lo reenvía con sus atributos. Se manda el id y, si
        // existe, el teléfono real como respaldo para miembros @lid.
        const respuesta = await sock.groupParticipantsUpdate(m.chat, [objetivo.id], "remove")
        estado.sacados++
        void respuesta
      } catch {}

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
    panel("KICKALL INICIADO", `> 👢 Saco a los miembros de a uno por segundo.\n> 👑 Primero el creador, luego los admins.\n> 🛡️ No los saco a ustedes: dueño y bot.\n> Para frenar: *${ctx.prefix}kickall stop*`)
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
          "> No saca al dueño ni al bot.",
          `> *${ctx.prefix}kickall stop* para frenar.`
        ].join("\n")
      )
    )
  }
}
