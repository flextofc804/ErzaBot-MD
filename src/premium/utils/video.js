import ffmpeg from 'fluent-ffmpeg';
import ffmpegPath from 'ffmpeg-static';
import fs from 'node:fs';
import {
  COMPRESS_480_BYTES, COMPRESS_360_BYTES,
} from '../config.js';

try { ffmpeg.setFfmpegPath(ffmpegPath); } catch {}

export function targetResolution(sizeBytes) {
  if (sizeBytes > COMPRESS_360_BYTES) return 360;
  if (sizeBytes > COMPRESS_480_BYTES) return 480;
  return 0;
}

export function compressVideo(inPath, outPath, sizeBytes) {
  const height = targetResolution(sizeBytes);
  return new Promise((resolve, reject) => {
    const opts = [
      '-crf 28',
      '-preset fast',
      '-map_metadata -1',
      '-movflags +faststart',
    ];
    if (height) opts.unshift(`-vf scale=-2:${height}`);
    ffmpeg(inPath)
      .videoCodec('libx264')
      .audioCodec('aac')
      .audioBitrate('128k')
      .outputOptions(opts)
      .on('end', () => resolve(outPath))
      .on('error', reject)
      .save(outPath);
  });
}

export function fileSize(p) {
  try { return fs.statSync(p).size; } catch { return 0; }
}
