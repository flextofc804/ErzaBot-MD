import { downloadSocial } from '../../utils/downloader.js';
import { tempPath } from '../../queues/processor.js';
import { enqueue } from '../../queues/processor.js';
import fs from 'node:fs';

export default {
  name: 'tiktok',
  aliases: ['tt'],
  category: 'descargas',
  requiredRank: 'free',
  async execute(sock, msg, args, ctx) {
    const chat = msg.key.remoteJid;
    const url = args[0];
    if (!url) return sock.sendMessage(chat, { text: 'Uso: !tiktok <url>' }, { quoted: msg });
    await sock.sendMessage(chat, { text: 'Procesando TikTok...' }, { quoted: msg });
    const out = tempPath(`tt_${Date.now()}.mp4`);
    try {
      await enqueue(async () => downloadSocial(url, out));
      await sock.sendMessage(chat, { video: fs.readFileSync(out), mimetype: 'video/mp4' }, { quoted: msg });
    } catch (e) {
      await sock.sendMessage(chat, { text: 'Error TikTok: ' + e.message }, { quoted: msg });
    } finally { try { fs.unlinkSync(out); } catch {} }
  }
};
