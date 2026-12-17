import { tempFile, removeFile, isNsfwText } from "../../lib/legacy-bridge.js"
import { createHash } from "node:crypto"
import fs from "node:fs"

const UA =
  "Mozilla/5.0 (Linux; Android 10; SM-G975F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36"

// Cada pin existe en varios tamaños; se prueban todos hasta que uno responda.
function variantesPin(url) {
  const base = String(url || "").replace(/\/(?:originals|736x|564x|474x)\//, "/TAMANO/")
  if (!base.includes("/TAMANO/")) return [String(url || "")]
  return ["736x", "564x", "474x", "originals"].map((tamano) => base.replace("/TAMANO/", `/${tamano}/`))
}

function clavePin(url) {
  const m = String(url || "").match(/\/([0-9a-f]+)\.(?:jpg|jpeg|png|webp)(?:\?|$)/i)
  return m ? m[1] : String(url || "").split("/").pop().split("?")[0]
}

function extraerPins(texto) {
  const salida = []
  const regex = /https:\/\/i\.pinimg\.com\/(?:originals|736x|564x|474x)\/[0-9a-f/]+\.(?:jpg|png|jpeg|webp)/g
  for (const url of String(texto || "").match(regex) || []) {
    salida.push({ imagen: url, titulo: "" })
  }
  return salida
}

async function buscarPinterest(query, limite = 30) {
  const encontrados = []
  const vistos = new Set()

  const agregar = (img, titulo) => {
    if (!/^https:\/\/i\.pinimg\.com\//.test(String(img || ""))) return
    if (isNsfwText(String(titulo || ""))) return
    const clave = clavePin(img)
    if (!clave || vistos.has(clave)) return
    vistos.add(clave)
    encontrados.push({ imagen: img, titulo: titulo || "" })
  }

  // 1) Respaldo por zeta-core (si está disponible).
  try {
    const { zetaCorePin } = await import("../../youtube.js")
    if (typeof zetaCorePin === "function") {
      const resultados = await zetaCorePin(query, limite)
      for (const r of resultados || []) agregar(r?.imagen, r?.titulo)
    }
  } catch (e) {
    console.log("zap: zetaCorePin falló →", e?.message || e)
  }

  // 2) Scraping directo de Pinterest.
  try {
    const res = await fetch(`https://www.pinterest.com/search/pins/?q=${encodeURIComponent(query)}`, {
      headers: {
        "User-Agent": UA,
        "Accept-Language": "es-ES,es;q=0.9,en;q=0.8"
      },
      signal: AbortSignal.timeout(20000)
    })
    if (res.ok) {
      const html = await res.text()
      const marker = '<script id="__PWS_INITIAL_PROPS__" type="application/json">'
      const markerIdx = html.indexOf(marker)
      const fuente =
        markerIdx >= 0 ? html.slice(markerIdx + marker.length, html.indexOf("</script>", markerIdx)) : html
      try {
        const pinJson = JSON.parse(fuente)
        const pins = pinJson?.initialReduxState?.pins || {}
        for (const p of Object.values(pins)) {
          const img = String(p?.images?.["736x"]?.url || p?.images?.orig?.url || "")
          agregar(img, p?.description || p?.gridTitle || p?.title || "")
          if (encontrados.length >= limite) break
        }
      } catch (e) {
        console.log("zap: JSON embebido no usable →", e?.message || e)
      }
      if (encontrados.length < limite) {
        for (const r of extraerPins(fuente)) {
          agregar(r.imagen, "")
          if (encontrados.length >= limite) break
        }
      }
    } else {
      console.log(`zap: Pinterest respondió HTTP ${res.status}`)
    }
  } catch (e) {
    console.log("zap: búsqueda Pinterest falló →", e?.message || e)
  }

  return encontrados
}

async function bajarImagen(url) {
  for (const candidata of variantesPin(url)) {
    try {
      const res = await fetch(candidata, {
        headers: { "User-Agent": UA, Referer: "https://www.pinterest.com/" },
        signal: AbortSignal.timeout(20000)
      })
      const tipo = res.headers.get("content-type") || ""
      if (!res.ok || !tipo.startsWith("image/")) throw new Error(`HTTP ${res.status} ${tipo}`)
      const buf = Buffer.from(await res.arrayBuffer())
      if (buf.length < 5120) throw new Error("imagen vacía")
      const ext = tipo.includes("webp") ? "webp" : tipo.includes("png") ? "png" : "jpg"
      return { buf, ext }
    } catch (e) {
      console.log("zap: candidata falló →", e?.message || e)
    }
  }
  return null
}

export default {
  name: "zap",
  command: ["zap", "zaps", "instantanea", "pinterestzap"],
  aliases: ["zap", "zaps", "instantanea", "pinterestzap"],
  category: "descargas",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "5 fotos de Pinterest (.zap <búsqueda>)",
  async execute(sock, m, args, ctx) {
    const msg = m?.mensaje || { key: m?.key, message: {} }
    const from = m?.chat || msg.key?.remoteJid || ctx?.from
    const reply = (texto) => {
      if (typeof m?.reply === "function") return m.reply(texto)
      return sock.sendMessage(from, { text: texto }, { quoted: msg })
    }

    const query = String((args || []).join(" ")).trim().slice(0, 100)
    if (!query) {
      await reply("✦ Escribí .zap + lo que quieras buscar, ej: .zap Naruto")
      return
    }
    if (isNsfwText(query)) {
      await reply("⚠️ No puedo buscar contenido +18, explícito o violento. Probá con otra búsqueda.")
      return
    }

    const texto =
      "🗽⃢⃢🗿 「 ✦ 𝐙𝐀𝐏 ✦ 」 🗽⃢⃢🗿\n" +
      "┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈\n" +
      `✦「 𝐁𝐮𝐬𝐪𝐮𝐞𝐝𝐚 」➜ ${query}\n` +
      "✦「 𝐂𝐚𝐧𝐭𝐢𝐝𝐚𝐝 」➜ 5 Zaps\n" +
      "✦「 𝐓𝐢𝐩𝐨 」➜ Fotos instantáneas\n" +
      "┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈\n" +
      "( :̲̅:̲̅:[̲̅:★:]̲̅:̲̅:̲̅:̲̅ ) 𝐄𝐫𝐳𝐚𝐁𝐨𝐭-𝐌𝐃/𝐎𝐅𝐂"

    const archivos = []
    try {
      const candidatos = await buscarPinterest(query, 30)
      if (!candidatos.length) {
        await reply(`❌ No encontré nada de ${query} en Pinterest, probá con otra búsqueda`)
        return
      }

      await reply(texto)

      const hashes = new Set()
      for (const c of candidatos) {
        if (archivos.length >= 5) break
        const bajada = await bajarImagen(c.imagen)
        if (!bajada) continue
        const hash = createHash("sha1").update(bajada.buf).digest("hex")
        if (hashes.has(hash)) continue
        hashes.add(hash)
        const file = tempFile(bajada.ext)
        try {
          fs.writeFileSync(file, bajada.buf)
        } catch (e) {
          console.log("zap: no se pudo guardar temporal →", e?.message || e)
          continue
        }
        archivos.push(file)
        try {
          await sock.sendMessage(from, { image: fs.readFileSync(file) }, { quoted: archivos.length === 1 ? msg : undefined })
        } catch (e) {
          console.log("zap: error al enviar imagen →", e?.message || e)
        }
      }

      if (!archivos.length) {
        await reply(`❌ No encontré nada de ${query} en Pinterest, probá con otra búsqueda`)
      }
    } catch (e) {
      console.log("zap: error general →", e?.message || e)
      await reply(`❌ No encontré nada de ${query} en Pinterest, probá con otra búsqueda`)
    } finally {
      for (const file of archivos) {
        try {
          removeFile(file)
        } catch {}
      }
    }
  }
}