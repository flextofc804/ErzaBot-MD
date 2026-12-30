import fs from "fs"
import path from "path"
import { panel } from "../../lib/handler.js"

export default {
  command: ["spotify", "sp", "sptfy"],
  category: "descargas",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Descarga de Spotify (no disponible sin ZETA-CORE)",
  async execute(sock, m, args, ctx) {
    await m.reply(panel("NO DISPONIBLE", "> Spotify dejó de funcionar porque la API ZETA-CORE fue dada de baja.\\n> Por ahora no hay proveedor de respaldo para Spotify."))
    m.reaccionar(["❌"]).catch(() => {})
  }
}