import axios from 'axios';
import play from 'play-dl';
import ffmpeg from 'fluent-ffmpeg';
import ffmpegPath from 'ffmpeg-static';
import fs from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { COBALT_API } from '../config.js';
import { tempFile } from './temp.js';

try { ffmpeg.setFfmpegPath(ffmpegPath); } catch {}

export function detectSource(url) {
  const u = String(url);
  if (/youtube\.com|youtu\.be/i.test(u)) return 'youtube';
  if (/tiktok\.com/i.test(u)) return 'tiktok';
  if (/instagram\.com/i.test(u)) return 'instagram';
  if (/facebook\.com|fb\.watch/i.test(u)) return 'facebook';
  return 'generic';
}

async function cobaltUrl(url) {
  const r = await axios.post(COBALT_API, { url }, {
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    timeout: 30000,
  });
  const d = r.data;
  if (d?.url) return d.url;
  if (d?.picker?.length) return d.picker[0].url;
  throw new Error('El servicio de descarga no devolvio una URL');
}

async function streamUrlToFile(url, outPath, maxMB = 500) {
  const resp = await axios.get(url, { responseType: 'stream', timeout: 180000, maxRedirects: 5 });
  const len = Number(resp.headers['content-length'] || 0);
  if (len && len > maxMB * 1024 * 1024) {
    resp.data.destroy?.();
    throw new Error(`El archivo supera el limite de ${maxMB}MB`);
  }
  await pipeline(resp.data, fs.createWriteStream(outPath));
  return outPath;
}

async function downloadYouTube(url) {
  let title = '';
  try {
    const info = await play.video_info(url);
    title = info?.video_details?.title || '';
  } catch {}

  const outPath = tempFile('yt', '.mp4');
  try {
    const { stream } = await play.stream(url, { quality: 2 });
    await new Promise((resolve, reject) => {
      ffmpeg(stream)
        .videoCodec('libx264')
        .audioCodec('aac')
        .format('mp4')

        .outputOptions(['-vf scale=-2:360', '-preset veryfast', '-movflags +faststart'])
        .on('end', resolve)
        .on('error', reject)
        .pipe(fs.createWriteStream(outPath), { end: true });
    });
    return { path: outPath, title, kind: 'video', mime: 'video/mp4', fileName: 'video.mp4' };
  } catch (e) {

    try {
      const dl = await cobaltUrl(url);
      await streamUrlToFile(dl, outPath);
      return { path: outPath, title, kind: 'video', mime: 'video/mp4', fileName: 'video.mp4' };
    } catch {
      throw e;
    }
  }
}

async function downloadSocial(url, source) {
  const dl = await cobaltUrl(url);
  const outPath = tempFile(source, '.mp4');
  await streamUrlToFile(dl, outPath);
  return { path: outPath, title: '', kind: 'video', mime: 'video/mp4', fileName: `${source}.mp4` };
}

export async function downloadToFile(url, sourceOverride = '') {
  const src = sourceOverride || detectSource(url);
  if (src === 'youtube') return downloadYouTube(url);
  if (src === 'tiktok' || src === 'instagram' || src === 'facebook') return downloadSocial(url, src);

  const outPath = tempFile('file', '.bin');
  await streamUrlToFile(url, outPath);
  return { path: outPath, title: '', kind: 'document', mime: 'application/octet-stream', fileName: 'archivo.bin' };
}
