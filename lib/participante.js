// Resuelve los datos reales de un participante de grupo (teléfono, nombre y
// JID para menciones). Un LID (@lid) es un identificador interno de WhatsApp
// de 14-15 dígitos: NUNCA se muestra como si fuera un teléfono.
import { obtenerDB, registrarMapaLid } from "./db.js"

const RE_TELEFONO = /^\d{8,13}$/
const RE_LID = /^\d{6,20}$/
const CAMPOS_ID = [
  "id",
  "jid",
  "lid",
  "phoneNumber",
  "phone_number",
  "jidAlt",
  "participantAlt",
  "participantPn",
  "senderPn",
  "pn",
  "userJid",
  "participant",
  "remoteJidAlt",
  "remoteJid"
]
const CAMPOS_NOMBRE = ["name", "notify", "verifiedName", "pushName", "username"]
const CAMPOS_PN = ["phoneNumber", "phone_number", "jidAlt", "participantAlt", "participantPn", "senderPn", "pn"]

// Códigos de país más usados (se prueban del más largo al más corto).
const CODIGOS_PAIS = [
  "598", "595", "593", "591", "506", "502", "504", "503", "505", "507", "509",
  "234", "254", "233", "212", "213", "216", "221", "225", "228", "237", "241",
  "242", "243", "244", "256", "257", "258", "260", "261", "263", "264", "265",
  "267", "268", "269",
  "54", "52", "55", "56", "57", "58", "51", "53", "34", "44", "33", "49", "39",
  "31", "32", "41", "43", "48", "90", "91", "92", "93", "94", "95", "98", "62",
  "60", "63", "66", "65", "84", "81", "82", "86", "61", "64", "27", "20", "7", "1"
]

export function soloDigitos(valor) {
  return String(valor ?? "").replace(/[^0-9]/g, "")
}

export function baseJid(valor) {
  const texto = String(valor ?? "").trim()
  if (!texto) return ""
  const arroba = texto.lastIndexOf("@")
  if (arroba === -1) return texto.split(":")[0].toLowerCase()
  const usuario = texto.slice(0, arroba).split(":")[0]
  return `${usuario}@${texto.slice(arroba + 1).toLowerCase()}`
}

function esJidLid(jid) {
  return baseJid(jid).endsWith("@lid")
}

function esJidPn(jid) {
  return baseJid(jid).endsWith("@s.whatsapp.net")
}

function digitosJid(jid) {
  const base = baseJid(jid)
  if (!base) return ""
  return soloDigitos(base.split("@")[0])
}

function pnDeValor(valor) {
  if (valor === null || valor === undefined) return ""
  if (typeof valor === "object") {
    for (const campo of ["jid", "phoneNumber", "phone_number", "pn", "id", "lid"]) {
      const hallado = pnDeValor(valor[campo])
      if (hallado) return hallado
    }
    return ""
  }
  const base = baseJid(valor)
  if (!base) return ""
  if (base.endsWith("@lid")) return ""
  if (base.endsWith("@s.whatsapp.net")) {
    const digitos = digitosJid(base)
    return RE_TELEFONO.test(digitos) ? digitos : ""
  }
  if (base.includes("@")) return ""
  const digitos = soloDigitos(base)
  return RE_TELEFONO.test(digitos) ? digitos : ""
}

function lidDeValor(valor) {
  if (valor === null || valor === undefined) return ""
  const base = baseJid(valor)
  if (!base.endsWith("@lid")) return ""
  const digitos = digitosJid(base)
  return RE_LID.test(digitos) ? digitos : ""
}

export function formatearNumeroTelefono(valor) {
  const digitos = soloDigitos(String(valor ?? "").split("@")[0].split(":")[0])
  if (!RE_TELEFONO.test(digitos)) return ""

  // Argentina: +54 9 <área> <número> o +54 <área> <número>.
  if (digitos.startsWith("54")) {
    let resto = digitos.slice(2)
    const movil = resto.startsWith("9")
    if (movil) resto = resto.slice(1)
    if (resto.length >= 10) {
      const area = resto.slice(0, resto.length - 8)
      const numero = resto.slice(resto.length - 8)
      const bonito = area && numero ? `${area} ${numero.slice(0, 4)}-${numero.slice(4)}` : resto
      return `+54 ${movil ? "9 " : ""}${bonito}`.trim()
    }
    return `+54 ${resto}`.trim()
  }

  // Estados Unidos / Canadá: +1 (XXX) XXX-XXXX.
  if (digitos.startsWith("1") && (digitos.length === 11 || digitos.length === 10)) {
    const resto = digitos.length === 11 ? digitos.slice(1) : digitos
    return `+1 (${resto.slice(0, 3)}) ${resto.slice(3, 6)}-${resto.slice(6)}`
  }

  const codigo = CODIGOS_PAIS.find((c) => digitos.startsWith(c) && digitos.length - c.length >= 6)
  if (!codigo) return `+${digitos}`
  const resto = digitos.slice(codigo.length)
  const grupos = resto.match(/\d{1,3}/g) || [resto]
  return `+${codigo} ${grupos.join(" ")}`.trim()
}

export function identificadoresDe(participanteRaw) {
  const ids = []
  const agregar = (valor) => {
    if (typeof valor !== "string") return
    const limpio = valor.trim()
    if (!limpio) return
    if (!ids.includes(limpio)) ids.push(limpio)
  }
  if (typeof participanteRaw === "string") {
    agregar(participanteRaw)
  } else if (participanteRaw && typeof participanteRaw === "object") {
    for (const campo of CAMPOS_ID) agregar(participanteRaw[campo])
  }
  return ids
}

function nombreValido(valor, idsProhibidos = new Set()) {
  if (typeof valor !== "string") return ""
  const limpio = valor.replace(/\s+/g, " ").trim()
  if (!limpio) return ""
  if (limpio.includes("@")) return ""
  if (/^\+?[0-9\s().-]+$/.test(limpio)) return ""
  const digitos = soloDigitos(limpio)
  if (digitos && idsProhibidos.has(digitos)) return ""
  return limpio
}

function nombreDeFuente(fuente, idsProhibidos) {
  if (!fuente || typeof fuente !== "object") return ""
  for (const campo of CAMPOS_NOMBRE) {
    const nombre = nombreValido(fuente[campo], idsProhibidos)
    if (nombre) return nombre
  }
  return ""
}

async function conLimite(promesa, ms = 3000) {
  let temporizador = null
  const limite = new Promise((resolve) => {
    temporizador = setTimeout(() => resolve(null), ms)
  })
  try {
    return await Promise.race([Promise.resolve(promesa).catch(() => null), limite])
  } finally {
    if (temporizador) clearTimeout(temporizador)
  }
}

async function nombreDesdeWhatsApp(sock, jid) {
  if (!sock || !jid) return ""
  try {
    const estado = await conLimite(
      Promise.resolve(
        typeof sock.onWhatsApp === "function" ? sock.onWhatsApp(jid) : null
      ),
      2000
    )
    if (Array.isArray(estado)) {
      const hallado = estado.find((r) => r?.exists)
      return nombreValido(hallado?.name || hallado?.notify || hallado?.verifiedName, new Set())
    }
  } catch {}
  return ""
}

// Extrae el número real de un participante. Devuelve datos listos para usar en
// la imagen, el texto y las menciones.
export async function resolverParticipante(sock, grupoJid, participanteRaw, meta = null, opciones = {}) {
  const ids = identificadoresDe(participanteRaw)
  const lids = new Set()
  const pns = new Set()

  const sumarLid = (valor) => {
    const lid = lidDeValor(valor)
    if (lid) lids.add(lid)
    else if (typeof valor === "string" && !valor.includes("@")) {
      const digitos = soloDigitos(valor)
      if (RE_LID.test(digitos) && !RE_TELEFONO.test(digitos)) lids.add(digitos)
    }
  }
  const sumarPn = (valor) => {
    const pn = pnDeValor(valor)
    if (pn) pns.add(pn)
  }

  for (const id of ids) {
    if (esJidLid(id)) sumarLid(id)
    else if (esJidPn(id)) sumarPn(id)
    else if (!id.includes("@")) {
      const digitos = soloDigitos(id)
      if (RE_TELEFONO.test(digitos)) pns.add(digitos)
      else if (RE_LID.test(digitos)) lids.add(digitos)
    }
  }
  if (participanteRaw && typeof participanteRaw === "object") {
    if (typeof participanteRaw.lid === "string") {
      const lid = lidDeValor(participanteRaw.lid) || (RE_LID.test(soloDigitos(participanteRaw.lid)) ? soloDigitos(participanteRaw.lid) : "")
      if (lid) lids.add(lid)
    }
    for (const campo of CAMPOS_PN) sumarPn(participanteRaw[campo])
  }

  const idsBusqueda = [...ids]
  const jidOriginal = (() => {
    const primero = ids.find((id) => id.includes("@"))
    if (primero) return baseJid(primero)
    if (ids[0]) {
      const digitos = soloDigitos(ids[0])
      if (pns.has(digitos)) return `${digitos}@s.whatsapp.net`
      if (lids.has(digitos)) return `${digitos}@lid`
    }
    return ""
  })()

  let numeroReal = pns.size ? [...pns][0] : ""

  // 1. Tabla LID -> teléfono guardada por el bot (database.json).
  if (!numeroReal && lids.size) {
    try {
      const mapa = obtenerDB()?.settings?.mapLid || {}
      for (const lid of lids) {
        const guardado = soloDigitos(mapa?.[lid] || "")
        if (RE_TELEFONO.test(guardado) && !lids.has(guardado)) {
          numeroReal = guardado
          break
        }
      }
    } catch {}
  }

  // 2. Metadatos del grupo: cada participante trae id, jid (teléfono) y lid.
  let participanteMeta = null
  const idsSet = new Set(idsBusqueda.map(baseJid).filter(Boolean))
  let datosGrupo = meta
  if (!datosGrupo && sock && grupoJid && typeof sock.groupMetadata === "function") {
    try {
      datosGrupo = await conLimite(sock.groupMetadata(grupoJid), 3500)
    } catch {}
  }
  const listaMeta = Array.isArray(datosGrupo?.participants) ? datosGrupo.participants : []
  for (const p of listaMeta) {
    const pIds = identificadoresDe(p)
    const pLid = new Set()
    const pPn = new Set()
    for (const id of pIds) {
      if (esJidLid(id)) pLid.add(digitosJid(id))
      else if (esJidPn(id)) pPn.add(digitosJid(id))
      if (idsSet.has(baseJid(id))) participanteMeta = p
    }
    if (typeof p?.lid === "string") {
      const lid = lidDeValor(p.lid) || soloDigitos(p.lid)
      if (RE_LID.test(lid)) pLid.add(lid)
    }
    for (const campo of CAMPOS_PN) {
      const pn = pnDeValor(p?.[campo])
      if (pn) pPn.add(pn)
    }
    let coincide = false
    for (const lid of lids) if (pLid.has(lid)) coincide = true
    for (const pn of pns) if (pPn.has(pn)) coincide = true
    if (coincide) {
      participanteMeta = participanteMeta || p
      idsBusqueda.push(...pIds)
      if (!numeroReal) {
        const pn = [...pPn][0]
        if (pn && !lids.has(pn)) numeroReal = pn
      }
      for (const lid of pLid) lids.add(lid)
    }
  }

  // 3. API de emparejamiento LID -> PN de Baileys, si esta versión la expone.
  if (!numeroReal && lids.size) {
    const fuentes = [
      sock?.signalRepository?.lidMapping,
      sock?.lidMapping,
      sock?.signalRepository,
      sock
    ].filter(Boolean)
    const metodos = ["getPNForLID", "getPNForLid", "getPNFromLID", "getPNFromLid", "getPnForLid"]
    for (const lid of lids) {
      for (const fuente of fuentes) {
        for (const metodo of metodos) {
          if (typeof fuente?.[metodo] !== "function") continue
          for (const argumento of [`${lid}@lid`, lid]) {
            try {
              const respuesta = await conLimite(fuente[metodo](argumento), 1500)
              const pn = pnDeValor(respuesta)
              if (pn && !lids.has(pn)) {
                numeroReal = pn
                break
              }
            } catch {}
          }
          if (numeroReal) break
        }
        if (numeroReal) break
      }
      if (numeroReal) break
    }
  }

  if (numeroReal && lids.size) {
    for (const lid of lids) {
      try {
        registrarMapaLid(lid, numeroReal)
      } catch {}
    }
  }

  const idsProhibidos = new Set([...lids, ...pns, ...ids.map(soloDigitos)].filter(Boolean))
  let nombre =
    nombreDeFuente(participanteRaw, idsProhibidos) ||
    nombreDeFuente(participanteMeta, idsProhibidos) ||
    nombreValido(opciones?.nombre, idsProhibidos)
  if (!nombre && !numeroReal) {
    nombre = nombreValido(await nombreDesdeWhatsApp(sock, jidOriginal), idsProhibidos)
  }

  const jidMencion = numeroReal
    ? `${numeroReal}@s.whatsapp.net`
    : jidOriginal || (lids.size ? `${[...lids][0]}@lid` : "")
  const etiquetaMencion = numeroReal || digitosJid(jidMencion)
  const numeroTexto = numeroReal ? formatearNumeroTelefono(numeroReal) : ""
  const menciones = []
  for (const jid of [jidMencion, jidOriginal]) {
    const base = baseJid(jid)
    if (base && base.includes("@") && !menciones.includes(base)) menciones.push(base)
  }

  return {
    jidOriginal,
    jidMencion,
    etiquetaMencion,
    menciones,
    numeroReal,
    numeroTexto,
    nombre: nombre || "",
    // Texto para la imagen: teléfono real si existe; si no, nombre del
    // contacto o usuario; nunca el LID como teléfono.
    textoImagen: numeroTexto || nombre || "Nuevo miembro",
    lids: [...lids],
    pns: [...pns],
    idsBusqueda
  }
}

export function coincideParticipante(perfil, participante) {
  if (!perfil || !participante) return false
  const buscados = new Set((perfil.idsBusqueda || []).map(baseJid).filter(Boolean))
  for (const id of identificadoresDe(participante)) {
    const base = baseJid(id)
    if (base && buscados.has(base)) return true
  }
  const buscadosDigitos = new Set((perfil.idsBusqueda || []).map(soloDigitos).filter(Boolean))
  for (const id of identificadoresDe(participante)) {
    const digitos = soloDigitos(id.split("@")[0].split(":")[0])
    if (digitos && buscadosDigitos.has(digitos)) return true
  }
  return false
}
