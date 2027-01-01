import play from 'play-dl';
import ffmpeg from 'fluent-ffmpeg';
import ffmpegPath from 'ffmpeg-static';
import axios from 'axios';
import fs from 'node:fs';
import path from 'node:path';
import { tempPath } from '../queues/processor.js';

ffmpeg.setFfmpegPath(ffmpegPath);

const COBALT = process.env.COBALT_API || 'https://api.cobalt.tools';

const cache = new Map();
export async function ytSearch(query) {
  const key = String(query).toLowerCase();
  const cached = cache.get(key);
  if (cached && Date.now() - cached.t < 10 * 60 * 1000) return cached.v;
  const res = await play.search(query, { limit: 1 });
  if (!res || !res.length) throw new Error('Sin resultados en YouTube');
  cache.set(key, { v: res[0], t: Date.now() });
  return res[0];
}

export async function ytAudio(query, outPath) {
  const info = await ytSearch(query);
  const { stream } = await play.stream(info.url, { quality: 2 });
  return new Promise((resolve, reject) => {
    const cmd = ffmpeg(stream)
      .audioBitrate(128)
      .format('mp3')
      .on('end', () => resolve({ path: outPath, info }))
      .on('error', reject);
    cmd.pipe(fs.createWriteStream(outPath), { end: true });
  });
}

export async function ytVideo(query, outPath, quality = '720') {
  const info = await ytSearch(query);
  const { stream } = await play.stream(info.url, { quality: 2 });
  return new Promise((resolve, reject) => {
    const cmd = ffmpeg(stream)
      .videoCodec('libx264')
      .audioCodec('aac')
      .format('mp4')
      .outputOptions([`-vf scale=-2:${quality === '720' ? 720 : quality === '480' ? 480 : quality === '360' ? 360 : 240}`])
      .on('end', () => resolve({ path: outPath, info }))
      .on('error', reject);
    cmd.pipe(fs.createWriteStream(outPath), { end: true });
  });
}

async function cobaltDownload(url) {
  const r = await axios.post(COBALT, { url }, { headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' }, timeout: 30000 });
  const data = r.data;
  if (data && data.url) return data.url;
  if (data && data.picker) return data.picker[0]?.url;
  throw new Error('Cobalt no devolvio URL');
}

export async function downloadSocial(url, outPath) {
  const dlUrl = await cobaltDownload(url);
  const resp = await axios.get(dlUrl, { responseType: 'stream', timeout: 120000 });
  return new Promise((resolve, reject) => {
    const w = fs.createWriteStream(outPath);
    resp.data.pipe(w);
    w.on('finish', () => resolve(outPath));
    w.on('error', reject);
  });
}

export async function downloadUrl(url, outPath, maxMB = Infinity) {
  const resp = await axios.get(url, { responseType: 'stream', timeout: 120000, maxRedirects: 5 });
  const cl = parseInt(resp.headers['content-length'] || '0', 10);
  if (cl && maxMB !== Infinity && cl > maxMB * 1024 * 1024) {
    throw new Error(`Archivo supera el limite de ${maxMB}MB`);
  }
  return new Promise((resolve, reject) => {
    const w = fs.createWriteStream(outPath);
    resp.data.pipe(w);
    w.on('finish', () => resolve(outPath));
    w.on('error', reject);
  });
}

export function compressVideo(inPath, outPath, targetMB = 90) {
  return new Promise((resolve, reject) => {
    ffmpeg(inPath)
      .videoCodec('libx264')
      .audioCodec('aac')
      .outputOptions(['-crf 28', '-preset fast', '-movflags +faststart'])
      .on('end', () => resolve(outPath))
      .on('error', reject)
      .save(outPath);
  });
}

export async function tts(text, outPath) {
  const url = `https://translate.google.com/translate_tts?ie=UTF-8&q=${encodeURIComponent(text.slice(0, 200))}&tl=es&client=tw-ob`;
  const resp = await axios.get(url, { responseType: 'stream', timeout: 30000, headers: { 'User-Agent': 'Mozilla/5.0' } });
  return new Promise((resolve, reject) => {
    const w = fs.createWriteStream(outPath);
    resp.data.pipe(w);
    w.on('finish', () => resolve(outPath));
    w.on('error', reject);
  });
}

export async function aiAsk(question) {
  const key = process.env.OPENAI_API_KEY;
  if (!key) return 'IA no configurada. Define OPENAI_API_KEY en .env';
  try {
    const r = await axios.post('https://api.openai.com/v1/chat/completions', {
      model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
      messages: [{ role: 'user', content: question }],
    }, { headers: { Authorization: `Bearer ${key}` }, timeout: 60000 });
    return r.data.choices?.[0]?.message?.content || 'Sin respuesta';
  } catch (e) {
    return 'Error IA: ' + (e.response?.data?.error?.message || e.message);
  }
}

export function imageToSticker(inPath, outPath) {
  return new Promise((resolve, reject) => {
    ffmpeg(inPath)
      .outputOptions(['-vcodec libwebp', '-vf scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000', '-loop 0', '-preset default', '-an', '-vsync 0'])
      .format('webp')
      .on('end', () => resolve(outPath))
      .on('error', reject)
      .save(outPath);
  });
}

export function videoToSticker(inPath, outPath) {
  return new Promise((resolve, reject) => {
    ffmpeg(inPath)
      .outputOptions(['-vcodec libwebp', '-vf scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000,fps=15', '-loop 0', '-preset default', '-an', '-vsync 0', '-t 10'])
      .format('webp')
      .on('end', () => resolve(outPath))
      .on('error', reject)
      .save(outPath);
  });
}

export function gifToSticker(inPath, outPath) {
  return videoToSticker(inPath, outPath);
}

export { tempPath };
