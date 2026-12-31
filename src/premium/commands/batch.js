import fs from 'node:fs';
import { BATCH_MAX_URLS } from '../config.js';
import { runSequential } from '../utils/queue.js';
import { downloadToFile } from '../utils/download.js';
import { cleanup } from '../utils/temp.js';
import { logOk, logError } from '../utils/logger.js';

export default async function batch(ctx) {
  const { sock, msg, args, reply, chat, phone } = ctx;

  const urls = args.map((a) => String(a).trim()).filter((u) => /^https?:\/\//i.test(u));
  if (!urls.length) {
    await reply(panel("¿QUÉ VIDEOS PROCESAMOS?", `> Uso de comando: !batch <url1> <url2> ...\nAcepta hasta ${BATCH_MAX_URLS} URLs de YouTube, TikTok o Instagram.`));
    return false;
  }
  if (urls.length > BATCH_MAX_URLS) {
    await reply(`❌ Maximo ${BATCH_MAX_URLS} URLs por comando.`);
    return false;
  }

  await reply(`⏳ Procesando ${urls.length} descarga(s) en cola secuencial...`);

  const files = [];
  for (const url of urls) {
    try {
      const info = await runSequential(() => downloadToFile(url));
      files.push(info);
    } catch (e) {
      logError(`batch ${url}: ${e.message}`);
      await reply(`❌ Error con ${url}: ${e.message}`);
    }
  }

  if (!files.length) {
    await reply('No se pudo descargar ningun archivo.');
    return false;
  }

  await reply(`✅ Descargas listas. Enviando ${files.length} archivo(s)...`);
  let sent = 0;
  for (const f of files) {
    try {
      const stream = fs.createReadStream(f.path);
      if (f.kind === 'video') {
        await sock.sendMessage(chat, {
          video: stream,
          mimetype: f.mime || 'video/mp4',
          caption: `📦 ${f.title || 'Video descargado'}`,
        }, { quoted: msg });
      } else {
        await sock.sendMessage(chat, {
          document: stream,
          mimetype: f.mime || 'application/octet-stream',
          fileName: f.fileName || 'archivo.bin',
        }, { quoted: msg });
      }
      sent++;
    } catch (e) {
      logError(`batch envio: ${e.message}`);
    } finally {
      cleanup(f.path);
    }
  }

  if (sent) logOk(`batch de ${phone}: ${sent}/${files.length} archivo(s) enviado(s)`);
  return sent > 0;
}
