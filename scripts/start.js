// Arranque oficial del bot. En Linux desactiva los core dumps (ulimit -c 0)
// antes de iniciar cualquier proceso hijo: Node, sub-bots, sharp, ffmpeg,
// Chrome o yt-dlp heredan el límite y ya no pueden dejar archivos core.*.
import { spawn, spawnSync } from "node:child_process"
import path from "node:path"
import { fileURLToPath } from "node:url"

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const MARCA = "JUVIA_SIN_CORE_OK"

function yaSinCore() {
  if (process.platform === "win32") return true
  if (process.env[MARCA] === "1") return true
  try {
    const resultado = spawnSync("sh", ["-c", "ulimit -c"], { encoding: "utf8", timeout: 3000 })
    if (resultado.error || resultado.status !== 0) return false
    const valor = String(resultado.stdout || "").trim()
    return valor === "0" || valor === "0 blocks" || valor === "0kb"
  } catch {
    return false
  }
}

if (!yaSinCore()) {
  await new Promise((resolver) => {
    const hijo = spawn(
      "/bin/sh",
      [
        "-c",
        'ulimit -c 0 2>/dev/null || true; exec "$0" "$@"',
        process.execPath,
        fileURLToPath(import.meta.url),
        ...process.argv.slice(2)
      ],
      {
        cwd: RAIZ,
        stdio: "inherit",
        env: { ...process.env, [MARCA]: "1" }
      }
    )
    for (const senal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
      process.on(senal, () => {
        try {
          hijo.kill(senal)
        } catch {}
      })
    }
    hijo.on("error", (error) => {
      console.error(`[ARRANQUE] No se pudo aplicar ulimit -c 0: ${error?.message || error}`)
      process.exit(1)
    })
    hijo.on("exit", (codigo, senal) => {
      if (senal) {
        try {
          process.kill(process.pid, senal)
        } catch {
          process.exit(1)
        }
        return
      }
      process.exit(codigo ?? 0)
    })
  })
} else {
  await import("./auto-update.js")
}
