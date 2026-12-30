import { ytAudio, ytSearch } from '../../utils/downloader.js';
import { tempPath } from '../../queues/processor.js';
import { enqueue } from '../../queues/processor.js';
import fs from 'node:fs';

export default {
  name: 'play',
  aliases: ['mp3', 'ytaudio', 'musica', 'cancion', 'audio'],
  category: 'descargas',
  requiredRank: 'free',
  async execute(sock, msg, args, ctx) {
    const chat = msg.key.remoteJid;
    const query = args.join(' ').trim();
    if (!query) return sock.sendMessage(chat, { text: 'Uso: !play <texto o url>' }, { quoted: msg });
    await sock.sendMessage(chat, { text: 'Procesando audio...' }, { quoted: msg });
    const out = tempPath(`audio_${Date.now()}.mp3`);
    try {
      await enqueue(async () => ytAudio(query, out));
      const info = await ytSearch(query).catch(() => null);
      await sock.sendMessage(chat, {
        audio: fs.readFileSync(out),
        mimetype: 'audio/mpeg',
        ptt: false,
        fileName: `${info?.title || 'audio'}.mp3`,
      }, { quoted: msg });
    } catch (e) {
      await sock.sendMessage(chat, { text: 'Error descarga audio: ' + e.message }, { quoted: msg });
    } finally {
      try { fs.unlinkSync(out); } catch {}
    }
  }
};
