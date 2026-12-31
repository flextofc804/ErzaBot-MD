import { translateText } from '../utils/translate.js';
import { logOk, logError } from '../utils/logger.js';

export default async function translate(ctx) {
  const { args, reply, phone } = ctx;

  const lang = (args[0] || '').toLowerCase();
  const text = args.slice(1).join(' ').trim();

  if (!lang || !text || !/^[a-z-]{2,7}$/.test(lang)) {
    await reply(panel("¿QUÉ TRADUCIMOS?", `> Uso de comando: !translate <idioma> <texto>\nEjemplos:\n!translate en Hola amigo\n!translate pt Bom dia\nIdiomas: es, en, pt, fr, it, de, ru, ja, zh...`));
    return false;
  }

  await reply('🌐 Traduciendo...');

  try {
    const translated = await translateText(text, lang);
    await reply(`🌐 Traduccion (${lang}):\n${translated}`);
    logOk(`translate de ${phone} -> ${lang}`);
    return true;
  } catch (e) {
    logError(`translate: ${e.message}`);
    await reply('⚠️ Servicio de traduccion ocupado, intenta más tarde.');
    return false;
  }
}
