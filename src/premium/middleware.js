import chalk from 'chalk';
import {
  COMMANDS, RANKS, DAILY_LIMITS, PURCHASE_LINK, DEFAULT_CREDITS,
} from './config.js';
import {
  getUser, hasRank, rankLevel, getUsage, incUsage, spendCredits, normalizePhone,
} from './db.js';

const cooldowns = new Map();

export function getMsgContext(msg) {
  const chat = msg.key.remoteJid;
  const senderJid = msg.key.participant || msg.key.remoteJid;
  const phone = normalizePhone(senderJid);
  return { chat, phone };
}

export async function checkRank(sock, msg, requiredRank = 'free') {
  const { chat, phone } = getMsgContext(msg);
  const user = getUser(phone);
  if (!user) return { ok: false, reason: 'No se pudo identificar el usuario.' };

  if (hasRank(user.rank, requiredRank)) {
    return { ok: true, user, phone, chat, rank: user.rank, isOwner: user.rank === 'owner' };
  }

  const upgrade = [
    `🔒 Este comando es exclusivo para rango *${requiredRank.toUpperCase()}* o superior.`,
    `Tu rango actual: *${user.rank.toUpperCase()}*.`,
    '',
    `💳 Mejora tu plan aquí: ${PURCHASE_LINK}`,
    'Tambien puedes usar *!comprar* para ver los paquetes.',
  ].join('\n');

  try {
    await sock.sendMessage(chat, { text: upgrade }, { quoted: msg });
  } catch {}
  return { ok: false, reason: `Requiere rango ${requiredRank}` };
}

function cooldownLeft(phone, cmdName) {
  const key = `${phone}:${cmdName}`;
  const until = cooldowns.get(key) || 0;
  const left = until - Date.now();
  if (left > 0) return Math.ceil(left / 1000);
  return 0;
}

function setCooldown(phone, cmdName, ms) {
  cooldowns.set(`${phone}:${cmdName}`, Date.now() + ms);
}

function clearCooldown(phone, cmdName) {
  cooldowns.delete(`${phone}:${cmdName}`);
}

export async function executeCommand(name, sock, msg, args = [], impl) {
  const meta = COMMANDS[name];
  if (!meta || typeof impl !== 'function') return;

  const access = await checkRank(sock, msg, meta.requiredRank);
  if (!access.ok) return;

  const { phone, chat, user, isOwner } = access;
  const reply = (text) => sock.sendMessage(chat, { text }, { quoted: msg });

  const left = cooldownLeft(phone, name);
  if (left > 0) {
    await reply(`⏳ Espera ${left} segundo(s) antes de usar *${name}* otra vez.`);
    return;
  }

  const limit = DAILY_LIMITS[user.rank] ?? 0;
  if (!isOwner) {
    const used = getUsage(phone);
    if (used >= limit) {
      await reply(`📊 Alcanzaste tu limite diario de ${limit} usos (rango ${user.rank.toUpperCase()}).\nMejora tu plan: ${PURCHASE_LINK}`);
      return;
    }

    if (meta.cost > 0 && user.credits < meta.cost) {
      await reply(`💎 Te faltan creditos para *${name}*.\nSaldo actual: *${user.credits}* | Costo: *${meta.cost}*.\nRecarga o mejora tu plan: ${PURCHASE_LINK}`);
      return;
    }
  }

  setCooldown(phone, name, meta.cooldownMs || 5000);

  const ctx = {
    sock, msg, args: args || [], phone, chat, user, isOwner,
    rank: user.rank, meta, reply,
  };

  try {
    const result = await impl(ctx);

    if (result !== false) {
      if (!isOwner) {
        if (meta.cost > 0) spendCredits(phone, meta.cost);
        incUsage(phone);
      }
    }
  } catch (e) {

    clearCooldown(phone, name);
    console.log(chalk.red(`[premium] Error en !${name} (${phone}):`), e?.message || e);
    try {
      await reply('❌ Ocurrio un error al procesar el comando. Intenta de nuevo.');
    } catch {}
  }
}

export { RANKS, DEFAULT_CREDITS, rankLevel };
