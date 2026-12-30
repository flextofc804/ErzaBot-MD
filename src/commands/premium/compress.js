import { compressVideo } from '../../utils/downloader.js';
import { tempPath } from '../../queues/processor.js';
import { downloadQuotedMedia } from '../../utils/media.js';
import { enqueue } from '../../queues/processor.js';
import fs from 'node:fs';

export default {
  name: 'compress',
  aliases: [],
  category: 'premium',
  requiredRank: 'premium',
  async execute(sock, msg, args, ctx) {
    const chat = msg.key.remoteJid;
    const quoted = msg.message?.extendedTextMessage?.contextInfo?.quotedMessage;
    if (!quoted?.quotedMessage) return sock.sendMessage(chat, { text: 'Responde a un video con !compress' }, { quoted: msg });
    await sock.sendMessage(chat, { text: 'Comprimiendo...' }, { quoted: msg });
    const inPath = tempPath(`in_${Date.now()}.mp4`);
    const outPath = tempPath(`comp_${Date.now()}.mp4`);
    try {
      const buf = await downloadQuotedMedia(sock, msg);
      if (!buf) throw new Error('No se pudo descargar media');
      fs.writeFileSync(inPath, buf);
      await enqueue(async () => compressVideo(inPath, outPath, 90));
      await sock.sendMessage(chat, { document: fs.readFileSync(outPath), mimetype: 'video/mp4', fileName: 'compressed.mp4' }, { quoted: msg });
    } catch (e) {
      await sock.sendMessage(chat, { text: 'Error compress: ' + e.message }, { quoted: msg });
    } finally { try { fs.unlinkSync(inPath); } catch {} try { fs.unlinkSync(outPath); } catch {} }
  }
};
