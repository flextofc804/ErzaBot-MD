import play from './descargas/play.js';
import video from './descargas/video.js';
import tiktok from './descargas/tiktok.js';
import ig from './descargas/ig.js';
import fb from './descargas/fb.js';
import mega from './descargas/mega.js';
import drive from './descargas/drive.js';

import sticker from './stickers/sticker.js';
import stickersound from './stickers/stickersound.js';
import stickergif from './stickers/stickergif.js';

import batch from './premium/batch.js';
import compress from './premium/compress.js';
import tts from './premium/tts.js';
import ai from './premium/ai.js';

import setrango from './admin/setrango.js';
import comprar from './admin/comprar.js';
import ban from './admin/ban.js';
import unban from './admin/unban.js';
import mantenimiento from './admin/mantenimiento.js';
import stats from './admin/stats.js';
import rangos from './admin/rangos.js';
import menu from './admin/menu.js';

export const commands = [
  play, video, tiktok, ig, fb, mega, drive,
  sticker, stickersound, stickergif,
  batch, compress, tts, ai,
  setrango, comprar, ban, unban, mantenimiento, stats, rangos, menu,
];

export function allCommands() { return commands; }

export function findCommand(name) {
  const n = String(name || '').toLowerCase();
  for (const c of commands) {
    if (c.name === n) return c;
    if (Array.isArray(c.aliases) && c.aliases.includes(n)) return c;
  }
  return null;
}
