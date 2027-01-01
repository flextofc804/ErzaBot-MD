import { panel } from "../../lib/handler.js"
import { exec } from "node:child_process"
import { promisify } from "node:util"
import { ensureYtDlp, checkCookiesSession, diagnosticarCadena } from "../../youtube.js"

const execAsync = promisify(exec)

function urlDeConsulta(q) {
  const t = String(q || "").trim()
  const m = t.match(/(?:v=|youtu\.be\/|shorts\/)([A-Za-z0-9_-]{11})/)
  if (m) return `https://www.youtube.com/watch?v=${m[1]}`
  if (/^[A-Za-z0-9_-]{11}$/.test(t)) return `https://www.youtube.com/watch?v=${t}`
  return ""
}

function corto(texto, max = 200) {
  const t = String(texto || "").replace(/\s+/g, " ").trim()
  if (!t) return "(sin detalle)"
  return t.length > max ? t.slice(0, max) + "…" : t
}

function seg(ms) {
  return `${(Number(ms || 0) / 1000).toFixed(1)}s`
}

function fecha(ms) {
  try { return new Date(Number(ms)).toLocaleString("es-AR") } catch { return String(ms) }
}

export default {
  command: ["ytdebug", "ytdiag", "yt-debug", "debugyt"],
  category: "admin",
  group: false,
  admin: false,
  botAdmin: false,
  owner: true,
  description: "Prueba la cadena completa de descarga de YouTube en el servidor (solo owner)",
  async execute(sock, m, args, ctx) {
    if (!m.esOwner) {
      await m.reply(panel("SOLO EL DUEÑO", "> Este comando es exclusivo del dueño del bot 🔒"))
      return
    }
    const q = String((args || []).join(" ") || "").trim()
    if (!q) {
      await m.reply(panel("YTDEBUG", "> Uso: .ytdebug <id o link de YouTube>\n> Ejemplo: .ytdebug R0d56K_xOLM"))
      return
    }
    const url = urlDeConsulta(q)
    if (!url) {
      await m.reply(panel("YTDEBUG", "> Pasá un ID de 11 caracteres o un link de YouTube."))
      return
    }

    await m.reply(panel("YTDEBUG", `> Probando cadena completa en el servidor: ${url}\n> Capas 1-4 y cada proveedor de la capa 4. Puede tardar varios minutos...`))

    const binary = await ensureYtDlp()
    let version = "no disponible"
    if (binary) {
      try {
        const { stdout } = await execAsync(`"${binary}" --version`, { timeout: 30000 })
        version = String(stdout || "").trim() || "desconocida"
      } catch (e) {
        version = `error: ${corto(e?.message || e, 80)}`
      }
    }

    let cookieState = "desconocido"
    try {
      const c = await checkCookiesSession()
      cookieState = c.count === 0
        ? "NO presente"
        : c.loggedIn === true
          ? `presente (${c.count}, sesión SÍ)`
          : c.loggedIn === false
            ? `presente (${c.count}, sesión NO)`
            : `presente (${c.count}, sesión no verificada)`
    } catch (e) {
      cookieState = `error: ${corto(e?.message || e, 80)}`
    }

    let diag
    try {
      diag = await diagnosticarCadena(url, "video")
    } catch (e) {
      await m.reply(panel("YTDEBUG", `> Falló el diagnóstico: ${corto(e?.message || e, 400)}`))
      return
    }

    const lineas = []
    lineas.push(`video: ${diag.videoId || url} (${diag.tipo})`)
    lineas.push(`yt-dlp: ${version}`)
    lineas.push(`cookies: ${cookieState}`)
    lineas.push(
      diag.bloqueoYtDlpHasta > Date.now()
        ? `estado yt-dlp: BLOQUEADO hasta ${fecha(diag.bloqueoYtDlpHasta)}`
        : "estado yt-dlp: sin bloqueo activo"
    )
    lineas.push(`duración total: ${seg(diag.msTotal)}`)
    lineas.push("")
    lineas.push("CAPAS (cadena real)")
    if (!diag.traza.length) lineas.push("• sin intentos registrados")
    for (const t of diag.traza) {
      const intento = t.intento ? ` ${t.intento}` : ""
      if (t.omitida) {
        lineas.push(`• ${t.capa}${intento}: OMITIDA — ${corto(t.error, 160)}`)
      } else if (t.ok) {
        const st = t.status ? ` HTTP ${t.status}` : ""
        lineas.push(`• ${t.capa}${intento}: OK${st} ${seg(t.ms)}`)
      } else {
        const st = t.status ? ` HTTP ${t.status}` : ""
        lineas.push(`• ${t.capa}${intento}: FAIL${st} ${seg(t.ms)} — ${corto(t.error, 350)}`)
      }
    }
    lineas.push("")
    if (diag.resultado?.ok) {
      lineas.push(`RESULTADO CADENA: OK en ${seg(diag.resultado.ms || 0)} · ${(diag.resultado.bytes / 1024 / 1024).toFixed(1)} MB · via ${diag.resultado.proveedor || "yt-dlp"}${diag.resultado.titulo ? ` · ${corto(diag.resultado.titulo, 60)}` : ""}`)
    } else {
      lineas.push(`RESULTADO CADENA: FALLÓ — ${corto(diag.errorFinal || "sin detalle", 500)}`)
    }
    lineas.push("")
    lineas.push("CAPA 4 POR PROVEEDOR")
    if (!diag.proveedores.length) lineas.push("• sin videoId para probar proveedores")
    for (const p of diag.proveedores) {
      const st = p.status ? `HTTP ${p.status}` : "sin HTTP"
      if (p.ok) {
        lineas.push(`• ${p.proveedor}: OK ${st} ${seg(p.ms)} ${(p.bytes / 1024 / 1024).toFixed(1)} MB`)
      } else {
        lineas.push(`• ${p.proveedor}: FAIL ${st} ${seg(p.ms)} — ${corto(p.error, 350)}`)
      }
    }

    await m.reply(panel("YTDEBUG", lineas.join("\n")))
  }
}
