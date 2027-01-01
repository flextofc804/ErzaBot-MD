import { ytVideo } from '../../utils/downloader.js';
import { tempPath } from '../../queues/processor.js';
import { enqueue } from '../../queues/processor.js';
import fs from 'node:fs';

export default {
  name: 'video',
  aliases: ['play2', 'mp4', 'ytvideo', 'ytmp4', 'vid'],
  category: 'descargas',
  requiredRank: 'free',
  async execute(sock, msg, args, ctx) {
    const chat = msg.key.remoteJid;
    const query = args.join(' ').trim();
    if (!query) return sock.sendMessage(chat, { text: 'Uso: !video <texto o url>' }, { quoted: msg });
    const maxMB = ctx.limits.maxMB;
    await sock.sendMessage(chat, { text: 'Procesando video...' }, { quoted: msg });
    const out = tempPath(`video_${Date.now()}.mp4`);
    try {
      await enqueue(async () => ytVideo(query, out, '720'));
      const st = fs.statSync(out);
      if (st.size > maxMB * 1024 * 1024) {

        const comp = tempPath(`video_${Date.now()}_c.mp4`);
        await enqueue(async () => (await import('../../utils/downloader.js')).compressVideo(out, comp, 90));
        await sock.sendMessage(chat, { document: fs.readFileSync(comp), mimetype: 'video/mp4', fileName: 'video.mp4' }, { quoted: msg });
        try { fs.unlinkSync(comp); } catch {}
      } else {
        await sock.sendMessage(chat, { video: fs.readFileSync(out), mimetype: 'video/mp4' }, { quoted: msg });
      }
    } catch (e) {
      await sock.sendMessage(chat, { text: 'Error descarga video: ' + e.message }, { quoted: msg });
    } finally {
      try { fs.unlinkSync(out); } catch {}
    }
  }
};
