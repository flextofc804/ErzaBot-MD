import fs from 'node:fs';
import { COMPRESS_MIN_BYTES } from '../config.js';
import { getMediaInfo, downloadMedia } from '../utils/media.js';
import { compressVideo, fileSize } from '../utils/video.js';
import { tempFile, cleanup } from '../utils/temp.js';
import { logOk } from '../utils/logger.js';

export default async function compress(ctx) {
  const { sock, msg, args, reply, chat, phone } = ctx;

  const info = getMediaInfo(msg);
  if (!info || info.type !== 'videoMessage') {
    await reply(panel("¿QUÉ VIDEO COMPRIMIMOS?", `> Uso de comando: responde a un video con *!compress* (o envia el video con el comando en el pie de foto).`));
    return false;
  }

  const estimated = info.fileLength || 0;
  if (estimated && estimated < COMPRESS_MIN_BYTES) {
    await reply(`ℹ️ El video pesa ${(estimated / 1048576).toFixed(1)}MB. Solo comprimo videos mayores a 50MB.`);
    return false;
  }

  await reply('⏳ Comprimiendo video... esto puede tomar unos minutos.');

  const inPath = tempFile('in', '.mp4');
  const outPath = tempFile('out', '.mp4');
  try {
    const media = await downloadMedia(sock, msg);
    if (!media?.buffer) throw new Error('No se pudo descargar el video');

    fs.writeFileSync(inPath, media.buffer);
    const size = fileSize(inPath);
    if (size < COMPRESS_MIN_BYTES) {
      await reply(`ℹ️ El video pesa ${(size / 1048576).toFixed(1)}MB. Solo comprimo videos mayores a 50MB.`);
      return false;
    }

    await compressVideo(inPath, outPath, size);

    const newSize = fileSize(outPath);
    const res = size > 200 * 1024 * 1024 ? '360p' : size > 100 * 1024 * 1024 ? '480p' : 'calidad original';
    await sock.sendMessage(chat, {
      video: fs.createReadStream(outPath),
      mimetype: 'video/mp4',
      caption: `🗜️ Video comprimido (${res})\nAntes: ${(size / 1048576).toFixed(1)}MB → Ahora: ${(newSize / 1048576).toFixed(1)}MB`,
    }, { quoted: msg });

    logOk(`compress de ${phone}: ${(size / 1048576).toFixed(1)}MB -> ${(newSize / 1048576).toFixed(1)}MB`);
    return true;
  } finally {
    cleanup(inPath);
    cleanup(outPath);
  }
}
