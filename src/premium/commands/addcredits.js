import { addCredits, normalizePhone } from '../db.js';
import { logOk } from '../utils/logger.js';

export default async function addcredits(ctx) {
  const { args, reply } = ctx;

  const phone = normalizePhone(args[0] || '');
  const amount = parseInt(args[1], 10);

  if (!phone || !Number.isFinite(amount) || amount === 0) {
    await reply(panel("¿A QUIÉN LE DAMOS CRÉDITOS?", `> Uso de comando: !addcredits <numero> <cantidad>\nEjemplo: !addcredits 5491112345678 20\nUsa cantidad negativa para restar.`));
    return false;
  }

  const balance = addCredits(phone, amount);
  await reply(`💎 Creditos de ${phone} actualizados.\nCambio: ${amount > 0 ? '+' : ''}${amount}\nSaldo actual: ${balance}`);
  logOk(`addcredits owner: ${phone} ${amount > 0 ? '+' : ''}${amount} -> saldo ${balance}`);
  return true;
}
