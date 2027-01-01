import { getUser, resetDailyIfNeeded, checkExpiry, incUsage, isBanned } from '../config/database.js';

const RANK_ORDER = { free: 0, vip: 1, premium: 2, owner: 3 };

const LIMITS = {
  free:    { maxMB: 50,  cmdsDia: 10,  stickerSound: false, exclusivos: false },
  vip:     { maxMB: 2048, cmdsDia: 50, stickerSound: true,  exclusivos: false },
  premium: { maxMB: Infinity, cmdsDia: Infinity, stickerSound: true, exclusivos: true },
  owner:   { maxMB: Infinity, cmdsDia: Infinity, stickerSound: true, exclusivos: true },
};

export function rankLevel(r) { return RANK_ORDER[r] ?? 0; }
export function hasRank(userRank, required) {
  return rankLevel(userRank) >= rankLevel(required);
}
export function limitsFor(rank) { return LIMITS[rank] || LIMITS.free; }

const OWNER_NUMBERS = (process.env.OWNER_NUMBERS || '').split(',').map(s => s.trim()).filter(Boolean);

export function isOwnerNumber(numero) {
  return OWNER_NUMBERS.includes(numero);
}

export function normalizeNumber(jid) {
  return String(jid || '').split('@')[0].replace(/\D/g, '');
}

export async function checkAccess(ctx) {

  const { numero } = ctx;
  if (isBanned(numero)) {
    return { ok: false, reason: 'Estas baneado del bot.' };
  }
  let u = getUser(numero);
  u = checkExpiry(u);
  u = resetDailyIfNeeded(u);

  const maintenance = (process.env.MAINTENANCE === 'true') || false;

  const dbMaint = await import('../config/database.js').then(m => m.getSetting('maintenance', 'false'));
  const maint = maintenance || dbMaint === 'true';
  if (maint && !hasRank(u.rango, 'owner') && !isOwnerNumber(numero)) {

    if (!isOwnerNumber(numero)) {
      return { ok: false, reason: 'Bot en mantenimiento. Solo el owner puede usar comandos.' };
    }
  }

  if (isOwnerNumber(numero) && u.rango !== 'owner') {
    const db = await import('../config/database.js');
    db.setRango(numero, 'owner', 0);
    u.rango = 'owner';
  }

  const required = ctx.requiredRank || 'free';
  if (!hasRank(u.rango, required)) {
    return { ok: false, reason: `Necesitas rango ${required} o superior. Tu rango: ${u.rango}.` };
  }

  const lim = limitsFor(u.rango);
  if (lim.cmdsDia !== Infinity && u.comandos_usados_hoy >= lim.cmdsDia) {
    return { ok: false, reason: `Limite diario alcanzado (${lim.cmdsDia} cmds/dia). Compra un paquete mayor.` };
  }

  return { ok: true, user: u, limits: lim };
}

export function consumeUsage(u) {
  incUsage(u);
}

export { LIMITS, RANK_ORDER };
