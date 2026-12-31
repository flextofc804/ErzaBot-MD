import { askAI } from '../utils/ai.js';
import { logOk, logError } from '../utils/logger.js';

export default async function ai(ctx) {
  const { args, reply, phone } = ctx;

  const question = args.join(' ').trim();
  if (!question) {
    await reply(panel("¿QUÉ LE PREGUNTAMOS A LA IA?", `> Uso de comando: !ai <pregunta>\nEjemplo: !ai explicame la teoria de la relatividad`));
    return false;
  }

  await reply('🤖 Pensando...');

  try {
    const answer = await askAI(phone, question);
    await reply(answer);
    logOk(`ai de ${phone}`);
    return true;
  } catch (e) {
    logError(`ai: ${e?.response?.data?.error?.message || e.message}`);

    await reply('⚠️ Servicio ocupado, intenta más tarde.');
    return false;
  }
}
