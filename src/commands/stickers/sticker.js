import { imageToSticker, videoToSticker } from '../../utils/downloader.js';
import { tempPath } from '../../queues/processor.js';
import { downloadQuotedMedia, downloadOwnMedia } from '../../utils/media.js';
import { enqueue } from '../../queues/processor.js';
import fs from 'node:fs';

export default {
  name: 'sticker',
  aliases: ['s', 'stiker'],
  category: 'stickers',
  requiredRank: 'free',
  async execute(sock, msg, args, ctx) {
    const chat = msg.key.remoteJid;
    const quoted = msg.message?.extendedTextMessage?.contextInfo?.quotedMessage;
    const hasQuoted = !!quoted;
    const mediaMsg = quoted || msg.message;
    const hasImage = mediaMsg?.imageMessage;
    const hasVideo = mediaMsg?.videoMessage;
    if (!hasImage && !hasVideo) return sock.sendMessage(chat, { text: 'Responde a una imagen o video con !sticker' }, { quoted: msg });
    await sock.sendMessage(chat, { text: 'Creando sticker...' }, { quoted: msg });
    const inPath = tempPath(`in_${Date.now()}.bin`);
    const outPath = tempPath(`sticker_${Date.now()}.webp`);
    try {
      const buf = hasQuoted ? await downloadQuotedMedia(sock, msg) : await downloadOwnMedia(msg);
      if (!buf) throw new Error('No se pudo descargar media');
      fs.writeFileSync(inPath, buf);
      await enqueue(async () => hasVideo ? videoToSticker(inPath, outPath) : imageToSticker(inPath, outPath));
      await sock.sendMessage(chat, { sticker: fs.readFileSync(outPath) }, { quoted: msg });
    } catch (e) {
      await sock.sendMessage(chat, { text: 'Error sticker: ' + e.message }, { quoted: msg });
    } finally { try { fs.unlinkSync(inPath); } catch {} try { fs.unlinkSync(outPath); } catch {} }
  }
};
