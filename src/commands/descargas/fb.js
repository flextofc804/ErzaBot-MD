import { downloadSocial } from '../../utils/downloader.js';
import { tempPath } from '../../queues/processor.js';
import { enqueue } from '../../queues/processor.js';
import fs from 'node:fs';

export default {
  name: 'fb',
  aliases: ['facebook'],
  category: 'descargas',
  requiredRank: 'free',
  async execute(sock, msg, args, ctx) {
    const chat = msg.key.remoteJid;
    const url = args[0];
    if (!url) return sock.sendMessage(chat, { text: 'Uso: !fb <url>' }, { quoted: msg });
    await sock.sendMessage(chat, { text: 'Procesando Facebook...' }, { quoted: msg });
    const out = tempPath(`fb_${Date.now()}.mp4`);
    try {
      await enqueue(async () => downloadSocial(url, out));
      await sock.sendMessage(chat, { video: fs.readFileSync(out), mimetype: 'video/mp4' }, { quoted: msg });
    } catch (e) {
      await sock.sendMessage(chat, { text: 'Error Facebook: ' + e.message }, { quoted: msg });
    } finally { try { fs.unlinkSync(out); } catch {} }
  }
};
