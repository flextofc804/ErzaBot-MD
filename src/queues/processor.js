import fs from 'node:fs';
import path from 'node:path';

const CONCURRENCY = 2;
let active = 0;
const queue = [];

export function enqueue(fn) {
  return new Promise((resolve, reject) => {
    const run = async () => {
      active++;
      try {
        const r = await fn();
        resolve(r);
      } catch (e) {
        reject(e);
      } finally {
        active--;
        if (queue.length) {
          const next = queue.shift();
          next();
        }
      }
    };
    if (active < CONCURRENCY) run();
    else queue.push(run);
  });
}

const TEMP_DIR = process.env.TEMP_DIR || './temp';
try { fs.mkdirSync(TEMP_DIR, { recursive: true }); } catch {}

export function tempPath(name) {
  return path.join(TEMP_DIR, name);
}

export function cleanTemp() {
  try {
    const files = fs.readdirSync(TEMP_DIR);
    const now = Date.now();
    let removed = 0;
    for (const f of files) {
      const p = path.join(TEMP_DIR, f);
      try {
        const st = fs.statSync(p);

        if (now - st.mtimeMs > 30 * 60 * 1000) {
          if (st.isDirectory()) fs.rmSync(p, { recursive: true, force: true });
          else fs.unlinkSync(p);
          removed++;
        }
      } catch {}
    }
    return removed;
  } catch { return 0; }
}

setInterval(cleanTemp, 30 * 60 * 1000);

setTimeout(cleanTemp, 5000);

export function clearTempFile(p) {
  try { if (p && fs.existsSync(p)) fs.unlinkSync(p); } catch {}
}
