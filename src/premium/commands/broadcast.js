import { listPhones } from '../db.js';
import { logOk, logInfo } from '../utils/logger.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export default async function broadcast(ctx) {
  const { sock, args, reply, phone } = ctx;

  const text = args.join(' ').trim();
  if (!text) {
    await reply(panel("¿QUÉ MENSAJE DIFUNDIMOS?", `> Uso de comando: !broadcast <mensaje>`));
    return false;
  }

  const phones = listPhones();
  if (!phones.length) {
    await reply('No hay usuarios registrados para enviar.');
    return false;
  }

  await reply(`📢 Enviando mensaje a ${phones.length} usuario(s)...`);

  let ok = 0;
  let fail = 0;
  for (const p of phones) {
    try {
      await sock.sendMessage(`${p}@s.whatsapp.net`, { text });
      ok++;
    } catch {
      fail++;
    }

    await sleep(1000);
  }

  logInfo(`broadcast de owner ${phone}: ${ok} enviados, ${fail} fallidos`);
  await reply(`✅ Broadcast terminado.\nEnviados: ${ok}\nFallidos: ${fail}`);
  logOk('broadcast completo');
  return true;
}
