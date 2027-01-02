import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ETIQUETA = "[AUTO-ACTUALIZACIÓN]";

function log(mensaje) {
  console.log(`${ETIQUETA} ${mensaje}`);
}

function correr(comando, args, opciones = {}) {
  const resultado = spawnSync(comando, args, {
    cwd: RAIZ,
    encoding: "utf8",
    timeout: 120000,
    ...opciones
  });
  const salida = `${resultado.stdout || ""}${resultado.stderr || ""}`.trim();
  return { ok: !resultado.error && resultado.status === 0, salida, error: resultado.error };
}

function git(args, timeout = 120000) {
  return correr("git", args, { timeout });
}

function instalarDependencias() {
  const comando = process.platform === "win32" ? "npm.cmd" : "npm";
  const usarCi = fs.existsSync(path.join(RAIZ, "package-lock.json"));
  const opciones = { stdio: "inherit", timeout: 600000, shell: process.platform === "win32" };
  if (usarCi) {
    log("Instalando dependencias (npm ci)...");
    const r = correr(comando, ["ci", "--no-audit", "--no-fund"], opciones);
    if (r.ok) return true;
    log("npm ci falló; probando con npm install...");
  }
  log("Instalando dependencias (npm install)...");
  const r = correr(comando, ["install", "--no-audit", "--no-fund"], opciones);
  if (!r.ok) {
    log(`No se pudieron instalar las dependencias: ${r.salida || r.error?.message || "error desconocido"}`);
    return false;
  }
  return true;
}

function actualizar() {
  if (process.env.AUTO_UPDATE === "0" || process.env.AUTO_UPDATE === "false") {
    log("Actualización automática desactivada (AUTO_UPDATE=0).");
    return true;
  }
  if (!fs.existsSync(path.join(RAIZ, ".git"))) {
    log("No hay repositorio git en esta carpeta: se inicia sin actualizar.");
    return true;
  }
  const rama = git(["rev-parse", "--abbrev-ref", "HEAD"], 15000);
  let nombreRama = rama.ok ? rama.salida : "";
  if (!nombreRama) {
    log("No se pudo detectar la rama actual: se inicia sin actualizar.");
    return true;
  }
  if (nombreRama === "HEAD") {
    // Detached HEAD: se usa la rama principal configurada en origin.
    const defecto = git(["symbolic-ref", "--short", "refs/remotes/origin/HEAD"], 15000);
    nombreRama = defecto.ok && defecto.salida.startsWith("origin/") ? defecto.salida.slice(7) : "";
    if (!nombreRama) {
      log("No se pudo detectar la rama actual: se inicia sin actualizar.");
      return true;
    }
  }

  log("Buscando cambios en el repositorio...");
  const fetch = git(["fetch", "--quiet", "origin"], 60000);
  if (!fetch.ok) {
    log(`No se pudo consultar el repositorio (${fetch.error?.message || "sin conexión"}); se inicia con la versión actual.`);
    return true;
  }

  const remoto = git(["rev-parse", "--verify", `origin/${nombreRama}`], 15000);
  const local = git(["rev-parse", "HEAD"], 15000);
  if (!remoto.ok || !local.ok) {
    log(`La rama ${nombreRama} no existe en origin: se inicia sin actualizar.`);
    return true;
  }
  if (remoto.salida === local.salida) {
    log(`Sin cambios nuevos en ${nombreRama}.`);
    if (!fs.existsSync(path.join(RAIZ, "node_modules"))) {
      if (!instalarDependencias()) return false;
    }
    return true;
  }

  log(`Hay cambios nuevos en ${nombreRama}: actualizando...`);
  const pull = git(["pull", "--ff-only", "origin", nombreRama], 90000);
  if (!pull.ok) {
    log(`No se pudo actualizar automáticamente (${pull.salida || pull.error?.message || "error"}). Se inicia con la versión actual.`);
    return true;
  }

  const nuevo = git(["rev-parse", "HEAD"], 15000);
  const cambios = git(["diff", "--name-only", local.salida, nuevo.salida || "HEAD"], 30000);
  const archivos = cambios.ok ? cambios.salida.split(/\r?\n/).filter(Boolean) : [];
  const tocaDependencias = archivos.some((a) => a === "package.json" || a === "package-lock.json" || a === "bun.lock");
  if (tocaDependencias) {
    log("Cambiaron las dependencias: reinstalando...");
    if (!instalarDependencias()) return false;
  }
  log(`Actualizado a ${(nuevo.salida || "").slice(0, 7)}${archivos.length ? ` (${archivos.length} archivo(s))` : ""}.`);
  return true;
}

const listo = actualizar();
if (!listo) {
  process.exit(1);
}

const entrada = path.join(RAIZ, "index.js");
if (!fs.existsSync(entrada)) {
  console.error(`${ETIQUETA} No se encontró index.js en esta rama.`);
  process.exit(1);
}

// En Linux se arranca con ulimit -c 0: el bot y todos sus hijos (sub-bots,
// ffmpeg, sharp, Chrome, yt-dlp) heredan el límite y no dejan core dumps.
const hijo =
  process.platform === "win32"
    ? spawn(process.execPath, [entrada], { cwd: RAIZ, stdio: "inherit", env: process.env })
    : spawn("/bin/sh", ["-c", 'ulimit -c 0 2>/dev/null || true; exec "$0" "$@"', process.execPath, entrada], {
        cwd: RAIZ,
        stdio: "inherit",
        env: process.env
      });

for (const senal of ["SIGINT", "SIGTERM"]) {
  process.on(senal, () => {
    try {
      hijo.kill(senal);
    } catch {}
  });
}

hijo.on("error", (error) => {
  console.error(`${ETIQUETA} No se pudo iniciar el bot: ${error?.message || error}`);
  process.exit(1);
});

hijo.on("exit", (codigo, senal) => {
  if (senal) {
    process.kill(process.pid, senal);
    return;
  }
  process.exit(codigo ?? 0);
});
