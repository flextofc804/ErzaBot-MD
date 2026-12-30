import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

import { rutaPanel } from '../lib/rutasPanel.js'

const BIN_DIR = rutaPanel('bin')
const BIN_FILE = path.join(BIN_DIR, 'cloudflared')
const CONFIG_FILE = rutaPanel('tunel.txt')
const ARCHES = { x64: 'amd64', arm64: 'arm64', arm: 'arm' }
const DELAYS = [6000, 12000, 25000, 45000]
const MAX_TRIES = 6
const TAIL_MAX = 6000
const URL_RE = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/

const state = { url: '', running: false, error: '', tries: 0, at: 0, reported: false }
let fixed = false
let child = null
let timer = null
let tail = ''
let port = 3030
let stopping = false

function log(text) {
  console.log(`[ TUNEL ] ${text}`)
}

function archName() {
  return ARCHES[process.arch] || 'amd64'
}

function binaryReady() {
  try {
    return fs.existsSync(BIN_FILE) && fs.statSync(BIN_FILE).size > 1000000
  } catch {
    return false
  }
}

async function download() {
  const url = `https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-${archName()}`
  const res = await fetch(url, { redirect: 'follow' })
  if (!res.ok || !res.body) throw new Error(`descarga ${res.status}`)
  fs.mkdirSync(BIN_DIR, { recursive: true })
  const temp = `${BIN_FILE}.tmp`
  await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(temp))
  fs.renameSync(temp, BIN_FILE)
  fs.chmodSync(BIN_FILE, 0o755)
}

async function ensureBinary() {
  if (binaryReady()) {
    try { fs.chmodSync(BIN_FILE, 0o755) } catch {}
    return true
  }
  log('Descargando el programa del túnel (una sola vez, unos 40 MB)...')
  await download()
  log('Programa del túnel listo.')
  return true
}

export function tunnelStatus() {
  return { url: state.url, running: state.running, error: state.error, tries: state.tries, at: state.at }
}

function cleanValue(raw) {
  return String(raw || '').trim().replace(/^["']+|["']+$/g, '')
}

function readToken() {
  let token = ''
  let url = ''
  let raw = ''
  try {
    if (fs.existsSync(CONFIG_FILE)) raw = fs.readFileSync(CONFIG_FILE, 'utf8')
  } catch {}
  if (raw) {
    for (const line of raw.split(/\r?\n/)) {
      const text = line.trim()
      if (!text || text.startsWith('#')) continue
      const cut = text.indexOf('=')
      if (cut === -1) continue
      const key = text.slice(0, cut).trim().toLowerCase()
      const value = cleanValue(text.slice(cut + 1))
      if (key === 'token' || key === 'eyj') token = value
      else if (key === 'url' || key === 'enlace' || key === 'dominio') url = value
    }
    if (token && token.length < 40) token = ''
    if (!token) {
      const flat = raw.replace(/\s+/g, '')
      const found = flat.match(/eyJ[A-Za-z0-9_\-.]{20,}=*/)
      if (found) token = found[0]
    }
  }
  if (!token) token = cleanValue(process.env.PANEL_TUNNEL_TOKEN)
  if (!url) url = cleanValue(process.env.PANEL_PUBLIC_URL)
  token = String(token || '').replace(/\s+/g, '')
  if (!token) return null
  return { token, url: url.replace(/\/+$/, '') }
}

function schedule() {
  if (stopping) return
  if (state.tries >= MAX_TRIES) {
    if (!state.reported) {
      const detail = state.error && !state.error.startsWith('No se pudo abrir') ? ` ${state.error}` : ''
      state.error = `No se pudo abrir el túnel después de varios intentos.${detail}`
      log(state.error)
      state.reported = true
    }
    state.tries = MAX_TRIES - 1
  }
  const wait = DELAYS[Math.min(state.tries, DELAYS.length - 1)]
  state.tries++
  timer = setTimeout(() => { timer = null; run() }, wait)
  if (timer.unref) timer.unref()
}

function readOut(chunk) {
  tail = (tail + String(chunk)).slice(-TAIL_MAX)
  if (fixed) {
    const bad = tail.match(/(^|\n)[^\n]*(failed|error|invalid|refused|cannot|denied|not valid)[^\n]*/i)
    if (bad) {
      const line = bad[0].trim().replace(/^(?:\d{4}-\d{2}-\d{2}T\S+\s+)?(?:ERR|WRN|INF)\s+/i, '').slice(0, 200)
      state.error = /not valid|invalid|unauthor/i.test(line) ? 'El token del túnel no es válido. Cópialo otra vez desde Cloudflare.' : line
    }
    return
  }
  if (state.url) return
  const match = tail.match(URL_RE)
  if (!match) return
  state.url = match[0]
  state.error = ''
  state.at = Date.now()
  state.tries = 0
  state.reported = false
  if (typeof onUrl === 'function') {
    try { onUrl(state.url) } catch {}
  }
}

let onUrl = null

function failed(message) {
  state.running = false
  state.error = message
  log(message)
}

async function run() {
  if (stopping || child) return
  state.running = true
  tail = ''
  try {
    await ensureBinary()
  } catch (error) {
    failed(`No se pudo descargar el programa del túnel (${error?.message || error}).`)
    schedule()
    return
  }
  if (stopping) {
    state.running = false
    return
  }
  const conf = readToken()
  fixed = Boolean(conf)
  const args = conf
    ? ['tunnel', '--no-autoupdate', 'run', '--token', conf.token]
    : ['tunnel', '--url', `http://127.0.0.1:${port}`, '--no-autoupdate']
  let proc = null
  try {
    proc = spawn(BIN_FILE, args, { stdio: ['ignore', 'pipe', 'pipe'] })
  } catch (error) {
    failed(`No se pudo iniciar el túnel (${error?.code || 'error'}).`)
    schedule()
    return
  }
  child = proc
  if (conf) {
    state.url = conf.url
    if (!conf.url) state.error = 'Falta la línea url= en panel-data/tunel.txt con tu dominio.'
    if (conf.url && typeof onUrl === 'function') {
      try { onUrl(conf.url) } catch {}
    }
  }
  proc.stdout?.on('data', readOut)
  proc.stderr?.on('data', readOut)
  proc.on('error', error => {
    const code = error?.code || ''
    child = null
    if (code === 'EACCES' || code === 'EPERM') {
      failed('El servidor no deja ejecutar el programa del túnel. Revisa los permisos de la carpeta panel-data/bin.')
      state.tries = MAX_TRIES
      return
    }
    failed(`No se pudo iniciar el túnel (${code || 'error'}).`)
    schedule()
  })
  proc.on('exit', () => {
    child = null
    state.running = false
    const had = Boolean(state.url)
    if (fixed) {
      if (stopping) return
      schedule()
      return
    }
    state.url = ''
    if (stopping) return
    if (had) state.tries = 0
    schedule()
  })
}

export function startTunnel(options = {}) {
  port = Number(options.port) || port
  onUrl = typeof options.onUrl === 'function' ? options.onUrl : null
  if (process.env.PANEL_TUNNEL === '0') return tunnelStatus()
  run()
  return tunnelStatus()
}

export function stopTunnel() {
  stopping = true
  if (timer) clearTimeout(timer)
  timer = null
  if (child) {
    try { child.kill('SIGTERM') } catch {}
    child = null
  }
  state.running = false
  return true
}

export default startTunnel
