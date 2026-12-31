import fs from 'node:fs';
import { STICKERHD_MAX_BYTES, STICKERHD_MAX_MB } from '../config.js';
import { getMediaInfo, downloadMedia } from '../utils/media.js';
import { imageToStickerHD } from '../utils/sticker.js';
import { tempFile, cleanup } from '../utils/temp.js';
import { logOk } from '../utils/logger.js';

export default async function stickerhd(ctx) {
  const { sock, msg, args, reply, chat, phone } = ctx;

  const info = getMediaInfo(msg);
  if (!info || info.type !== 'imageMessage') {
    await reply(panel("¿QUÉ IMAGEN EN STICKER HD?", `> Uso de comando: responde a una imagen con *!stickerhd* (imagenes de hasta 10MB).`));
    return false;
  }

  if (info.fileLength && info.fileLength > STICKERHD_MAX_BYTES) {
    await reply(`❌ La imagen pesa ${(info.fileLength / 1048576).toFixed(1)}MB. El maximo para sticker HD es ${STICKERHD_MAX_MB}MB.`);
    return false;
  }

  await reply('✨ Creando sticker HD...');

  const inPath = tempFile('in', '.img');
  const outPath = tempFile('sticker', '.webp');
  try {
    const media = await downloadMedia(sock, msg);
    if (!media?.buffer) throw new Error('No se pudo descargar la imagen');
    if (media.buffer.length > STICKERHD_MAX_BYTES) {
      await reply(`❌ La imagen supera los ${STICKERHD_MAX_MB}MB permitidos.`);
      return false;
    }

    fs.writeFileSync(inPath, media.buffer);
    await imageToStickerHD(inPath, outPath);

    await sock.sendMessage(chat, { sticker: fs.readFileSync(outPath) }, { quoted: msg });
    logOk(`stickerhd de ${phone} (${(media.buffer.length / 1024).toFixed(0)}KB)`);
    return true;
  } finally {
    cleanup(inPath);
    cleanup(outPath);
  }
}
