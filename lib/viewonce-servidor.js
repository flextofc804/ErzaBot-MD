import fs from "fs"
import path from "path"
import http from "http"
import { fileURLToPath } from "url"
import { registrarVisita, resumen } from "./visitas.js"
import { paginaVisitas } from "./pagina-visitas.js"

export const VIEWONCE_PORT = process.env.SERVER_PORT || 3019
export const VIEWONCE_HOST = "TU_IP_O_DOMINIO_AKIRAX"
export const VIEWONCE_KEY = "juvia2026"

const RAIZ = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
export const CARPETA_VIEWONCE = path.join(RAIZ, "temp_viewonce")

let servidorActivo = null

export function iniciarServidorViewOnce({ logError, logSistema } = {}) {
  if (servidorActivo) return servidorActivo
  try {
    fs.mkdirSync(CARPETA_VIEWONCE, { recursive: true })
    const servidor = http.createServer((req, res) => {
      try {
        const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`)
        if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html")) {
          const datos = registrarVisita()
          res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" })
          res.end(paginaVisitas({ total: datos.total, hoy: datos.hoy, esta: datos.total }))
          return
        }
        if (req.method === "GET" && url.pathname === "/api/visitas") {
          const datos = url.searchParams.get("ver") ? resumen() : registrarVisita()
          res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" })
          res.end(JSON.stringify({ total: datos.total, hoy: datos.hoy }))
          return
        }
        if (url.searchParams.get("key") !== VIEWONCE_KEY) {
          res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" })
          res.end("403 Forbidden")
          return
        }
        const nombre = path.basename(decodeURIComponent(url.pathname))
        const ruta = path.join(CARPETA_VIEWONCE, nombre)
        if (!nombre || !ruta.startsWith(CARPETA_VIEWONCE) || !fs.existsSync(ruta) || !fs.statSync(ruta).isFile()) {
          res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" })
          res.end("404 Not Found")
          return
        }
        const tipos = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".mp4": "video/mp4" }
        const tipo = tipos[path.extname(nombre).toLowerCase()] || "application/octet-stream"
        res.writeHead(200, {
          "Content-Type": tipo,
          "Content-Length": fs.statSync(ruta).size,
          "Cache-Control": "no-store"
        })
        const flujo = fs.createReadStream(ruta)
        flujo.on("error", () => res.destroy())
        flujo.pipe(res)
      } catch {
        try {
          res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" })
          res.end("500 Internal Server Error")
        } catch {}
      }
    })
    servidor.on("error", (error) => logError?.("VIEW-ONCE", error, `servidor HTTP puerto ${VIEWONCE_PORT}`))
    servidor.listen(Number(VIEWONCE_PORT), "0.0.0.0", () =>
      (logSistema || console.log)(`servidor activo en 0.0.0.0:${VIEWONCE_PORT}`)
    )
    servidorActivo = servidor
    return servidor
  } catch (error) {
    logError?.("VIEW-ONCE", error, "iniciando servidor HTTP")
    return null
  }
}
