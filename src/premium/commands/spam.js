import { logOk } from '../utils/logger.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export default async function spam(ctx) {
  const { sock, msg, args, reply, chat, phone } = ctx;

  const text = args.join(' ').trim();
  if (!text) {
    await reply(panel("¿QUÉ MENSAJE SPAMMEAMOS?", `> Uso de comando: !spam <mensaje>`));
    return false;
  }

  for (let i = 1; i <= 10; i++) {
    await sock.sendMessage(chat, { text });
    await sleep(300);
  }

  logOk(`spam de owner ${phone} (10 mensajes)`);
  return true;
}
