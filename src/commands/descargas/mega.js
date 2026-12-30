import { downloadUrl } from '../../utils/downloader.js';
import { tempPath } from '../../queues/processor.js';
import { enqueue } from '../../queues/processor.js';
import fs from 'node:fs';

export default {
  name: 'mega',
  aliases: [],
  category: 'descargas',
  requiredRank: 'vip',
  async execute(sock, msg, args, ctx) {
    const chat = msg.key.remoteJid;
    const url = args[0];
    if (!url) return sock.sendMessage(chat, { text: 'Uso: !mega <url>' }, { quoted: msg });
    const maxMB = ctx.limits.maxMB;
    await sock.sendMessage(chat, { text: 'Procesando MEGA...' }, { quoted: msg });
    const out = tempPath(`mega_${Date.now()}.bin`);
    try {
      await enqueue(async () => downloadUrl(url, out, maxMB));
      await sock.sendMessage(chat, { document: fs.readFileSync(out), mimetype: 'application/octet-stream', fileName: 'mega_file' }, { quoted: msg });
    } catch (e) {
      await sock.sendMessage(chat, { text: 'Error MEGA: ' + e.message }, { quoted: msg });
    } finally { try { fs.unlinkSync(out); } catch {} }
  }
};
