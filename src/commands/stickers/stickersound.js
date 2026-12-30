import { videoToSticker } from '../../utils/downloader.js';
import { tempPath } from '../../queues/processor.js';
import { downloadQuotedMedia } from '../../utils/media.js';
import { enqueue } from '../../queues/processor.js';
import fs from 'node:fs';

export default {
  name: 'stickersound',
  aliases: ['ssticker'],
  category: 'stickers',
  requiredRank: 'vip',
  async execute(sock, msg, args, ctx) {
    const chat = msg.key.remoteJid;
    const quoted = msg.message?.extendedTextMessage?.contextInfo?.quotedMessage;
    if (!quoted?.quotedMessage?.videoMessage) return sock.sendMessage(chat, { text: 'Responde a un video con !stickersound' }, { quoted: msg });
    await sock.sendMessage(chat, { text: 'Creando sticker con sonido...' }, { quoted: msg });
    const inPath = tempPath(`in_${Date.now()}.bin`);
    const outPath = tempPath(`ssticker_${Date.now()}.webp`);
    try {
      const buf = await downloadQuotedMedia(sock, msg);
      if (!buf) throw new Error('No se pudo descargar media');
      fs.writeFileSync(inPath, buf);
      await enqueue(async () => videoToSticker(inPath, outPath));
      await sock.sendMessage(chat, { sticker: fs.readFileSync(outPath) }, { quoted: msg });
    } catch (e) {
      await sock.sendMessage(chat, { text: 'Error stickersound: ' + e.message }, { quoted: msg });
    } finally { try { fs.unlinkSync(inPath); } catch {} try { fs.unlinkSync(outPath); } catch {} }
  }
};
