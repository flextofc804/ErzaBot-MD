import { downloadSocial } from '../../utils/downloader.js';
import { tempPath } from '../../queues/processor.js';
import { enqueue } from '../../queues/processor.js';
import fs from 'node:fs';

export default {
  name: 'ig',
  aliases: ['instagram'],
  category: 'descargas',
  requiredRank: 'free',
  async execute(sock, msg, args, ctx) {
    const chat = msg.key.remoteJid;
    const url = args[0];
    if (!url) return sock.sendMessage(chat, { text: 'Uso: !ig <url>' }, { quoted: msg });
    await sock.sendMessage(chat, { text: 'Procesando Instagram...' }, { quoted: msg });
    const out = tempPath(`ig_${Date.now()}.mp4`);
    try {
      await enqueue(async () => downloadSocial(url, out));
      const buf = fs.readFileSync(out);

      await sock.sendMessage(chat, { document: buf, mimetype: 'application/octet-stream', fileName: 'instagram_media' }, { quoted: msg });
    } catch (e) {
      await sock.sendMessage(chat, { text: 'Error Instagram: ' + e.message }, { quoted: msg });
    } finally { try { fs.unlinkSync(out); } catch {} }
  }
};
