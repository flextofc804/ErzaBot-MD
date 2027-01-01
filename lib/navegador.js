// Navegador real (Chrome) para los sitios que no se pueden scrapear con
// pedidos HTTP comunes porque exigen resolver un captcha de Cloudflare.
//
// Se usa puppeteer. Si no esta instalado, el bot lo instala solo la primera
// vez (puppeteer baja su propio Chrome). Si el servidor no deja instalar, los
// comandos de descarga siguen con el plan de siempre (yt-dlp).

import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"
import { execFile } from "child_process"

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
let moduloCache = null
let instalando = null

// Busca un Chrome ya instalado en el servidor antes de usar el de puppeteer.
function ejecutableDelSistema() {
  const candidatos = [
    process.env.CHROME_PATH,
    process.env.PUPPETEER_EXECUTABLE_PATH,
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/snap/bin/chromium"
  ].filter(Boolean)
  for (const ruta of candidatos) {
    try {
      if (fs.existsSync(ruta)) return ruta
    } catch {}
  }
  return ""
}

// Instala puppeteer una sola vez, sin que nadie tenga que tocar nada afuera.
function instalarPuppeteer() {
  if (instalando) return instalando
  instalando = new Promise((resolver) => {
    console.log("[FLVTO] falta el navegador: instalando puppeteer (puede tardar unos minutos)...")
    execFile(
      process.platform === "win32" ? "npm.cmd" : "npm",
      ["install", "puppeteer", "--no-save", "--no-audit", "--no-fund", "--loglevel=error"],
      { cwd: root, timeout: 8 * 60 * 1000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
      (error) => {
        if (error) console.log(`[FLVTO] no se pudo instalar puppeteer: ${String(error.message || error).slice(0, 140)}`)
        else console.log("[FLVTO] puppeteer instalado")
        resolver(!error)
      }
    )
  })
  return instalando
}

async function buscarModulo() {
  for (const nombre of ["puppeteer", "puppeteer-core"]) {
    try {
      const mod = await import(nombre)
      return mod.default || mod
    } catch {}
  }
  return false
}

async function cargarPuppeteer() {
  if (moduloCache) return moduloCache
  const encontrado = await buscarModulo()
  if (encontrado) {
    moduloCache = encontrado
    return moduloCache
  }
  if (moduloCache === false) return false
  if (process.env.FLVTO_SIN_INSTALAR === "1") return false
  const instalado = await instalarPuppeteer()
  if (!instalado) {
    moduloCache = false
    return false
  }
  const nuevo = await buscarModulo()
  moduloCache = nuevo || false
  return moduloCache
}

// true si el servidor puede abrir un navegador. No abre nada.
export async function hayNavegador() {
  return Boolean(await cargarPuppeteer())
}

// Abre Chrome en modo headless. Quien la usa tiene que cerrarlo.
export async function abrirNavegador() {
  const puppeteer = await cargarPuppeteer()
  if (!puppeteer) {
    throw new Error("falta el navegador en el servidor y no se pudo instalar solo")
  }
  const opciones = {
    headless: true,
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
      "--disable-gpu",
      "--no-first-run",
      "--no-zygote",
      "--disable-blink-features=AutomationControlled",
      "--disable-background-timer-throttling",
      "--disable-renderer-backgrounding",
      "--lang=es-ES"
    ]
  }
  const exe = ejecutableDelSistema()
  if (exe) opciones.executablePath = exe
  return await puppeteer.launch(opciones)
}
