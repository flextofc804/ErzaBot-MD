import { gifToSticker } from '../../utils/downloader.js';
import { tempPath } from '../../queues/processor.js';
import { downloadQuotedMedia } from '../../utils/media.js';
import { enqueue } from '../../queues/processor.js';
import fs from 'node:fs';

export default {
  name: 'stickergif',
  aliases: ['sgif'],
  category: 'stickers',
  requiredRank: 'free',
  async execute(sock, msg, args, ctx) {
    const chat = msg.key.remoteJid;
    const quoted = msg.message?.extendedTextMessage?.contextInfo?.quotedMessage;
    if (!quoted?.quotedMessage) return sock.sendMessage(chat, { text: 'Responde a un GIF con !stickergif' }, { quoted: msg });
    await sock.sendMessage(chat, { text: 'Creando sticker GIF...' }, { quoted: msg });
    const inPath = tempPath(`in_${Date.now()}.bin`);
    const outPath = tempPath(`sgif_${Date.now()}.webp`);
    try {
      const buf = await downloadQuotedMedia(sock, msg);
      if (!buf) throw new Error('No se pudo descargar media');
      fs.writeFileSync(inPath, buf);
      await enqueue(async () => gifToSticker(inPath, outPath));
      await sock.sendMessage(chat, { sticker: fs.readFileSync(outPath) }, { quoted: msg });
    } catch (e) {
      await sock.sendMessage(chat, { text: 'Error stickergif: ' + e.message }, { quoted: msg });
    } finally { try { fs.unlinkSync(inPath); } catch {} try { fs.unlinkSync(outPath); } catch {} }
  }
};
