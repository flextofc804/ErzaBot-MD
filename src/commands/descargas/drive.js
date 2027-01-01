import { downloadUrl } from '../../utils/downloader.js';
import { tempPath } from '../../queues/processor.js';
import { enqueue } from '../../queues/processor.js';
import fs from 'node:fs';

export default {
  name: 'drive',
  aliases: ['gdrive'],
  category: 'descargas',
  requiredRank: 'free',
  async execute(sock, msg, args, ctx) {
    const chat = msg.key.remoteJid;
    const url = args[0];
    if (!url) return sock.sendMessage(chat, { text: 'Uso: !drive <url>' }, { quoted: msg });
    const maxMB = ctx.limits.maxMB;

    let direct = url;
    const m = url.match(/\/d\/([^/]+)/);
    if (m) direct = `https://drive.google.com/uc?export=download&id=${m[1]}`;
    await sock.sendMessage(chat, { text: 'Procesando Drive...' }, { quoted: msg });
    const out = tempPath(`drive_${Date.now()}.bin`);
    try {
      await enqueue(async () => downloadUrl(direct, out, maxMB));
      await sock.sendMessage(chat, { document: fs.readFileSync(out), mimetype: 'application/octet-stream', fileName: 'drive_file' }, { quoted: msg });
    } catch (e) {
      await sock.sendMessage(chat, { text: 'Error Drive: ' + e.message }, { quoted: msg });
    } finally { try { fs.unlinkSync(out); } catch {} }
  }
};
