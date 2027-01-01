import axios from 'axios';
import ffmpeg from 'fluent-ffmpeg';
import ffmpegPath from 'ffmpeg-static';
import fs from 'node:fs';
import { TTS_LANG } from '../config.js';

try { ffmpeg.setFfmpegPath(ffmpegPath); } catch {}

function splitText(text, maxLen = 180) {
  const sentences = text.replace(/\s+/g, ' ').trim().split(/(?<=[.!?;:])\s+/);
  const chunks = [];
  let cur = '';
  for (const s of sentences) {
    if (!s) continue;
    if ((cur + ' ' + s).trim().length <= maxLen) {
      cur = (cur ? cur + ' ' : '') + s;
      continue;
    }
    if (cur) { chunks.push(cur); cur = ''; }
    if (s.length <= maxLen) {
      cur = s;
    } else {

      let part = '';
      for (const w of s.split(' ')) {
        if ((part + ' ' + w).trim().length > maxLen) {
          if (part) chunks.push(part);
          part = w;
        } else {
          part = (part ? part + ' ' : '') + w;
        }
      }
      if (part) cur = part;
    }
  }
  if (cur) chunks.push(cur);
  return chunks;
}

export async function generateVoiceOgg(text, outPath) {
  const chunks = splitText(text);
  if (!chunks.length) throw new Error('Texto vacio');

  const parts = [];
  for (const chunk of chunks) {
    const url = 'https://translate.google.com/translate_tts';
    const r = await axios.get(url, {
      params: { ie: 'UTF-8', q: chunk, tl: TTS_LANG, client: 'tw-ob' },
      responseType: 'arraybuffer',
      timeout: 30000,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36',
      },
    });
    parts.push(Buffer.from(r.data));
  }
  const mp3Path = outPath.replace(/\.ogg$/i, '.mp3');
  fs.writeFileSync(mp3Path, Buffer.concat(parts));

  try {
    await new Promise((resolve, reject) => {
      ffmpeg(mp3Path)
        .audioCodec('libopus')
        .format('ogg')
        .outputOptions(['-ac 1', '-b:a 48k', '-application voip'])
        .on('end', resolve)
        .on('error', reject)
        .save(outPath);
    });
  } finally {
    try { fs.unlinkSync(mp3Path); } catch {}
  }
  return outPath;
}
