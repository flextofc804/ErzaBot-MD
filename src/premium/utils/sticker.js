import ffmpeg from 'fluent-ffmpeg';
import ffmpegPath from 'ffmpeg-static';

try { ffmpeg.setFfmpegPath(ffmpegPath); } catch {}

export function imageToStickerHD(inPath, outPath) {
  return new Promise((resolve, reject) => {
    ffmpeg(inPath)
      .outputOptions([
        '-vcodec libwebp',
        '-vf scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000',
        '-quality 100',
        '-compression_level 0',
        '-preset default',
        '-loop 0',
        '-an',
        '-vsync 0',
      ])
      .format('webp')
      .on('end', () => resolve(outPath))
      .on('error', reject)
      .save(outPath);
  });
}
