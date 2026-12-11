// Navegador real (Chrome) para los sitios que no se pueden scrapear con
// pedidos HTTP comunes porque exigen resolver un captcha de Cloudflare.
//
// Se usa puppeteer. Si no esta instalado, el bot sigue funcionando: los
// comandos de descarga muestran un aviso y usan el plan de siempre (yt-dlp).

import fs from "fs"

let moduloCache = null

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

async function cargarPuppeteer() {
  if (moduloCache !== null) return moduloCache
  for (const nombre of ["puppeteer", "puppeteer-core"]) {
    try {
      const mod = await import(nombre)
      moduloCache = mod.default || mod
      return moduloCache
    } catch {}
  }
  moduloCache = false
  return false
}

// true si el servidor puede abrir un navegador. No abre nada.
export async function hayNavegador() {
  return Boolean(await cargarPuppeteer())
}

// Abre Chrome en modo headless. Quien la usa tiene que cerrarlo.
export async function abrirNavegador() {
  const puppeteer = await cargarPuppeteer()
  if (!puppeteer) {
    throw new Error("falta el navegador: corré npm i puppeteer en la carpeta del bot")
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
