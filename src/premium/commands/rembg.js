import { getMediaInfo, downloadMedia } from '../utils/media.js';
import { removeBackground } from '../utils/rembg.js';
import { logOk, logError } from '../utils/logger.js';

export default async function rembg(ctx) {
  const { sock, msg, args, reply, chat, phone } = ctx;

  const info = getMediaInfo(msg);
  if (!info || info.type !== 'imageMessage') {
    await reply(panel("¿A QUÉ FOTO LE QUITAMOS FONDO?", `> Uso de comando: responde a una foto con *!rembg* para quitarle el fondo.`));
    return false;
  }

  if (!process.env.REMOVE_BG_API_KEY) {
    await reply('⚠️ El servicio de quitar fondo no esta configurado. El owner debe definir REMOVE_BG_API_KEY en .env');
    return false;
  }

  await reply('🪄 Eliminando fondo...');

  try {
    const media = await downloadMedia(sock, msg);
    if (!media?.buffer) throw new Error('No se pudo descargar la imagen');

    const png = await removeBackground(media.buffer);
    await sock.sendMessage(chat, {
      image: png,
      mimetype: 'image/png',
      fileName: 'sin_fondo.png',
      caption: '✅ Fondo eliminado (PNG transparente)',
    }, { quoted: msg });

    logOk(`rembg de ${phone} (${(png.length / 1024).toFixed(0)}KB)`);
    return true;
  } catch (e) {
    logError(`rembg: ${e.message}`);
    await reply('⚠️ No se pudo eliminar el fondo. Intenta más tarde o con otra imagen.');
    return false;
  }
}
