import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const QUEUE_DIR = path.join(ROOT, "yt-queue")
const MAX_CONCURRENT = 3
const STALE_MS = 10 * 60 * 1000

function ensureDir() { try { fs.mkdirSync(QUEUE_DIR, { recursive: true }) } catch {} }

function limpiarViejos() {
  ensureDir()
  try {
    const corte = Date.now() - STALE_MS
    for (const n of fs.readdirSync(QUEUE_DIR)) {
      if (!n.endsWith(".lock")) continue
      const full = path.join(QUEUE_DIR, n)
      try { if (fs.statSync(full).mtimeMs < corte) fs.unlinkSync(full) } catch {}
    }
  } catch {}
}

function contarSlots() {
  ensureDir()
  try { return fs.readdirSync(QUEUE_DIR).filter((n) => n.endsWith(".lock")).length } catch { return 0 }
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)) }

export async function adquirirSlot(botId) {
  ensureDir()
  limpiarViejos()
  const myFile = path.join(QUEUE_DIR, `${process.pid}_${Date.now()}_${Math.random().toString(36).slice(2)}.lock`)
  const tope = Date.now() + 5 * 60 * 1000
  while (Date.now() < tope) {
    limpiarViejos()
    if (contarSlots() < MAX_CONCURRENT) {
      try { fs.writeFileSync(myFile, String(botId || process.pid)) } catch {}
      // verify slot
      if (contarSlots() <= MAX_CONCURRENT) {
        return () => { try { fs.unlinkSync(myFile) } catch {} }
      }
      try { fs.unlinkSync(myFile) } catch {}
    }
    await sleep(500)
  }
  // timeout: give slot anyway to avoid deadlock
  try { fs.writeFileSync(myFile, String(botId || process.pid)) } catch {}
  return () => { try { fs.unlinkSync(myFile) } catch {} }
}

export const LIMITE_COLA = MAX_CONCURRENT
export default { adquirirSlot, LIMITE_COLA }
