// Utilidades compartidas de economía y XP.
// Usa la MISMA base que .profile: db.economy[usuario] y db.profiles[usuario].
// El nivel N pide N*100 XP (la fórmula de addXP y de .profile).

import { panel, getUserEconomy, getUserProfile, addXP, formatCoins } from "../lib/legacy-bridge.js"

export { formatCoins }

export const COOLDOWNS = {
  minar: 10 * 60 * 1000,
  trabajar: 30 * 60 * 1000,
  pescar: 15 * 60 * 1000,
  cazar: 15 * 60 * 1000,
  daily: 24 * 60 * 60 * 1000,
  semanal: 7 * 24 * 60 * 60 * 1000,
  robar: 60 * 60 * 1000
}

export const APUESTA_MAXIMA = 5000

export const TIENDA = {
  pico: { nombre: "Pico de minero", precio: 1500, desc: "Herramienta para minar" },
  cana: { nombre: "Caña de pescar", precio: 1200, desc: "Para pescar en el agua" },
  rifle: { nombre: "Rifle de caza", precio: 2500, desc: "Para cazar presas del bosque" },
  linterna: { nombre: "Linterna", precio: 800, desc: "Ilumina la cueva" },
  amuleto: { nombre: "Amuleto de Juvia", precio: 3000, desc: "Amuleto de agua coleccionable" },
  mascota: { nombre: "Mascota acuática", precio: 4000, desc: "Compañera de aventuras" }
}

export function enteroEntre(min, max) {
  const a = Math.ceil(Number(min) || 0)
  const b = Math.floor(Number(max) || 0)
  if (b <= a) return Math.max(0, a)
  return Math.floor(Math.random() * (b - a + 1)) + a
}

export function xpDeRecompensa(coins) {
  return Math.max(5, Math.round((Number(coins) || 0) / 10))
}

export function asegurarEconomia(userId) {
  const econ = getUserEconomy(userId)
  if (!econ.cooldowns || typeof econ.cooldowns !== "object" || Array.isArray(econ.cooldowns)) econ.cooldowns = {}
  if (!econ.inventory || typeof econ.inventory !== "object" || Array.isArray(econ.inventory)) econ.inventory = {}
  return econ
}

export function numeroDe(jid) {
  return String(jid || "").split("@")[0].split(":")[0].replace(/[^0-9]/g, "")
}

export function formatoEspera(ms) {
  const total = Math.max(0, Math.ceil((Number(ms) || 0) / 1000))
  const minutos = Math.floor(total / 60)
  const segundos = total % 60
  return `${minutos} min ${segundos} s`
}

// true si sigue en cooldown. No modifica nada.
export function enCooldown(econ, clave, ahora = Date.now()) {
  const ultimo = Number(econ.cooldowns?.[clave] || 0)
  const total = COOLDOWNS[clave] || 0
  if (!ultimo || !total) return { bloqueado: false, restante: 0 }
  const restante = total - (ahora - ultimo)
  if (restante <= 0) return { bloqueado: false, restante: 0 }
  return { bloqueado: true, restante }
}

export function marcarCooldown(econ, clave, ahora = Date.now()) {
  if (!econ.cooldowns || typeof econ.cooldowns !== "object") econ.cooldowns = {}
  econ.cooldowns[clave] = ahora
  if (clave === "daily") econ.lastDaily = ahora
  if (clave === "trabajar") econ.lastWork = ahora
  if (clave === "robar") econ.lastSteal = ahora
}

export function panelCooldown(titulo, numero, restante) {
  return panel(
    titulo,
    [
      `> 👤 Usuario: @${numero}`,
      "> ⏳ Estás en cooldown",
      `> ⏱️ Vuelve en: ${formatoEspera(restante)}`
    ].join("\n")
  )
}

// Suma coins y XP de forma segura (nunca deja saldo negativo).
// Si sube de nivel, agrega una recompensa en coins y avisa en el resultado.
export function darRecompensa(sender, coins, xp, opciones = {}) {
  const econ = asegurarEconomia(sender)
  const antes = getUserProfile(sender)
  const nivelAntes = Math.max(1, Number(antes.level) || 1)
  const ganancia = Math.max(0, Math.floor(Number(coins) || 0))
  const xpGanada = Math.max(0, Math.floor(Number(xp) || 0))
  econ.coins = Math.max(0, Number(econ.coins) || 0) + ganancia
  if (xpGanada > 0) addXP(sender, xpGanada)
  const perfil = getUserProfile(sender)
  const nivel = Math.max(1, Number(perfil.level) || 1)
  const subio = nivel > nivelAntes
  let recompensa = 0
  if (subio) {
    const nivelesGanados = nivel - nivelAntes
    recompensa = 500 * nivel * nivelesGanados
    econ.coins += recompensa
  }
  return {
    econ,
    coins: ganancia,
    xp: xpGanada,
    nivelAntes,
    nivel,
    subio,
    recompensa,
    perfil,
    xpActual: Math.max(0, Number(perfil.xp) || 0),
    xpNecesario: nivel * 100,
    cartera: econ.coins,
    banco: Math.max(0, Number(econ.bank) || 0)
  }
}


export function textoResultado(titulo, numero, lineas, r) {
  const cuerpo = [
    `> 👤 Usuario: @${numero}`,
    ...(Array.isArray(lineas) ? lineas : [lineas]).filter(Boolean).map((l) => `> ${l}`),
    `> 💰 Ganaste: +${formatCoins(r.coins)} coins`,
    ...(r.recompensa > 0 ? [`> 🎁 Recompensa por subir de nivel: +${formatCoins(r.recompensa)} coins`] : []),
    `> 💳 Cartera: ${formatCoins(r.cartera)} coins`,
    `> 🏦 Banco: ${formatCoins(r.banco)} coins`,
    `> ✨ XP ganada: +${formatCoins(r.xp)}`,
    `> 🏅 Nivel: ${r.nivel} (${formatCoins(r.xpActual)}/${formatCoins(r.xpNecesario)} XP)`
  ].join("\n")
  return panel(titulo, cuerpo)
}

export function textoSubidaNivel(numero, r) {
  if (!r.subio) return ""
  return panel(
    "¡FELICIDADES!",
    [
      `> 🎉 @${numero} subió de nivel`,
      `> 🏅 Nivel nuevo: ${r.nivel}`,
      `> 🎁 Recompensa: +${formatCoins(r.recompensa)} coins`,
      `> 💳 Cartera: ${formatCoins(r.cartera)} coins`
    ].join("\n")
  )
}

// Envía el resultado y, si subió de nivel, el mensaje de felicitaciones.
export async function responderGanancia(reply, sender, numero, titulo, lineas, r) {
  await reply(textoResultado(titulo, numero, lineas, r), { mentions: [sender] })
  const subida = textoSubidaNivel(numero, r)
  if (subida) await reply(subida, { mentions: [sender] })
}

export function normalizarItem(valor) {
  return String(valor || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
}

export function buscarItem(valor) {
  const clave = normalizarItem(valor)
  if (!clave) return null
  if (TIENDA[clave]) return { id: clave, ...TIENDA[clave] }
  for (const [id, item] of Object.entries(TIENDA)) {
    if (normalizarItem(item.nombre) === clave) return { id, ...item }
  }
  for (const [id, item] of Object.entries(TIENDA)) {
    if (normalizarItem(item.nombre).includes(clave)) return { id, ...item }
  }
  return null
}

export function precioVenta(item) {
  return Math.max(1, Math.floor((Number(item?.precio) || 0) * 0.6))
}

export function diaArgentina(ahora = Date.now()) {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Argentina/Buenos_Aires",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).format(new Date(ahora))
  } catch {
    return new Date(ahora).toISOString().slice(0, 10)
  }
}
