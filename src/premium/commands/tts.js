import fs from 'node:fs';
import { TTS_MAX_CHARS } from '../config.js';
import { generateVoiceOgg } from '../utils/tts.js';
import { tempFile, cleanup } from '../utils/temp.js';
import { logOk } from '../utils/logger.js';

export default async function tts(ctx) {
  const { sock, msg, args, reply, chat, phone } = ctx;

  const text = args.join(' ').trim();
  if (!text) {
    await reply(panel("¿QUÉ TEXTO LEEMOS?", `> Uso de comando: !tts <texto>\nEjemplo: !tts Hola, bienvenidos al grupo`));
    return false;
  }
  if (text.length > TTS_MAX_CHARS) {
    await reply(`❌ El texto es muy largo (${text.length} caracteres). Maximo ${TTS_MAX_CHARS}.`);
    return false;
  }

  await reply('🔊 Generando audio...');

  const out = tempFile('tts', '.ogg');
  try {
    await generateVoiceOgg(text, out);
    await sock.sendMessage(chat, {
      audio: fs.readFileSync(out),
      mimetype: 'audio/ogg; codecs=opus',
      ptt: true,
    }, { quoted: msg });
    logOk(`tts de ${phone} (${text.length} caracteres)`);
    return true;
  } finally {
    cleanup(out);
  }
}
