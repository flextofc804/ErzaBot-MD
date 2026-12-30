import { panel } from "../../lib/handler.js"
import { exec } from "node:child_process"
import { promisify } from "node:util"

const execAsync = promisify(exec)

export default {
  command: ["ytdlp", "yt-dlp", "actualizarytdlp", "updateytdlp"],
  category: "admin",
  group: false,
  admin: false,
  botAdmin: false,
  owner: true,
  description: "Actualiza yt-dlp sin tocar codigo",
  async execute(sock, m, args, ctx) {
    if (!m.esOwner) {
      await m.reply(panel("SOLO EL DUEÑO", "> Este comando es exclusivo del dueño del bot 🔒"))
      return
    }
    // Aviso claro si yt-dlp no esta instalado.
    let version = ""
    try {
      const { stdout } = await execAsync("yt-dlp --version", { timeout: 30000 })
      version = String(stdout || "").trim()
    } catch (e) {
      try {
        const { stdout } = await execAsync("python -m yt_dlp --version", { timeout: 30000 })
        version = String(stdout || "").trim()
      } catch (e2) {
        await m.reply("❌ yt-dlp no esta instalado en este servidor.\n> Ejecuta scripts/install-deps.sh (o pip install -U yt-dlp) y vuelve a intentar")
        return
      }
    }
    await m.reply(`🔄 Actualizando yt-dlp (version actual: ${version || "desconocida"})...`)
    try {
      const { stdout, stderr } = await execAsync("yt-dlp -U", { timeout: 120000 })
      await m.reply(`✅ yt-dlp actualizado.\n${String(stdout || stderr).slice(0, 400)}`)
    } catch (e) {
      try {
        const { stdout, stderr } = await execAsync("pip install -U yt-dlp", { timeout: 300000 })
        await m.reply(`✅ yt-dlp actualizado (pip).\n${String(stdout || stderr).slice(0, 400)}`)
      } catch (e2) {
        await m.reply(`❌ No se pudo actualizar yt-dlp: ${String(e2?.message || e2).slice(0, 200)}`)
      }
    }
  }
}