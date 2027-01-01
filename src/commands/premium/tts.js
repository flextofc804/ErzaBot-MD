import { tts } from '../../utils/downloader.js';
import { tempPath } from '../../queues/processor.js';
import { enqueue } from '../../queues/processor.js';
import fs from 'node:fs';

export default {
  name: 'tts',
  aliases: ['voz'],
  category: 'premium',
  requiredRank: 'premium',
  async execute(sock, msg, args, ctx) {
    const chat = msg.key.remoteJid;
    const text = args.join(' ').trim();
    if (!text) return sock.sendMessage(chat, { text: 'Uso: !tts <texto>' }, { quoted: msg });
    await sock.sendMessage(chat, { text: 'Generando voz...' }, { quoted: msg });
    const out = tempPath(`tts_${Date.now()}.mp3`);
    try {
      await enqueue(async () => tts(text, out));
      await sock.sendMessage(chat, { audio: fs.readFileSync(out), mimetype: 'audio/mpeg', ptt: true }, { quoted: msg });
    } catch (e) {
      await sock.sendMessage(chat, { text: 'Error TTS: ' + e.message }, { quoted: msg });
    } finally { try { fs.unlinkSync(out); } catch {} }
  }
};
