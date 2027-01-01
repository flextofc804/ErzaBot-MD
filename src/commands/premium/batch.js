import { downloadSocial, downloadUrl } from '../../utils/downloader.js';
import { tempPath } from '../../queues/processor.js';
import { enqueue } from '../../queues/processor.js';
import fs from 'node:fs';

export default {
  name: 'batch',
  aliases: [],
  category: 'premium',
  requiredRank: 'premium',
  async execute(sock, msg, args, ctx) {
    const chat = msg.key.remoteJid;
    const urls = args;
    if (!urls.length) return sock.sendMessage(chat, { text: 'Uso: !batch <url1> <url2> ...' }, { quoted: msg });
    await sock.sendMessage(chat, { text: `Procesando ${urls.length} descargas...` }, { quoted: msg });
    for (const u of urls) {
      const out = tempPath(`batch_${Date.now()}.bin`);
      try {
        await enqueue(async () => {
          if (/tiktok|instagram|facebook/.test(u)) return downloadSocial(u, out);
          return downloadUrl(u, out, ctx.limits.maxMB);
        });
        await sock.sendMessage(chat, { document: fs.readFileSync(out), mimetype: 'application/octet-stream', fileName: 'batch_file' }, { quoted: msg });
      } catch (e) {
        await sock.sendMessage(chat, { text: `Error ${u}: ${e.message}` }, { quoted: msg });
      } finally { try { fs.unlinkSync(out); } catch {} }
    }
  }
};
