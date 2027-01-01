import fs from 'node:fs';
import path from 'node:path';

const TEMP_DIR = path.resolve(process.env.TEMP_DIR || './temp', 'premium');

export function tempFile(prefix, ext = '.bin') {
  try { fs.mkdirSync(TEMP_DIR, { recursive: true }); } catch {}
  const name = `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}${ext}`;
  return path.join(TEMP_DIR, name);
}

export function cleanup(file) {
  try { if (file && fs.existsSync(file)) fs.unlinkSync(file); } catch {}
}

export function sweepTemp() {
  try {
    const now = Date.now();
    for (const f of fs.readdirSync(TEMP_DIR)) {
      const p = path.join(TEMP_DIR, f);
      try {
        if (now - fs.statSync(p).mtimeMs > 30 * 60 * 1000) fs.unlinkSync(p);
      } catch {}
    }
  } catch {}
}

const timer = setInterval(sweepTemp, 30 * 60 * 1000);
if (timer.unref) timer.unref();
