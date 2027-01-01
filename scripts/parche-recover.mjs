// Aplica el arreglo de recuperacion en web/panel.js (se ejecuta en GitHub Actions).
// 1) El codigo de recuperacion se guarda recien cuando el mensaje salio.
// 2) Si el sub-bot esta desconectado, se responde 409 con un aviso claro.
import fs from "fs"

const RUTA = new URL("../web/panel.js", import.meta.url)
let texto = fs.readFileSync(RUTA, "utf8")

const cambios = [
  {
    viejo: `  try {\n    const codigo = String(crypto.randomInt(0, 1000000)).padStart(6, "0")\n    guardarCodigoRecuperacion(numero, codigo, TTL_RECUPERACION_MS)\n    const texto = [`,
    nuevo: `  try {\n    const codigo = String(crypto.randomInt(0, 1000000)).padStart(6, "0")\n    const texto = [`
  },
  {
    viejo: `    await subbots.enviarTexto(numero, numero + "@s.whatsapp.net", texto)\n    responder(res, 200, { ok: true, enviado: true, vence: Date.now() + TTL_RECUPERACION_MS })\n  } catch (error) {\n    console.error("[PANEL WEB] ruta fallo:", req.method, req.url, "->", String(error?.stack || error?.message || error))\n    responder(res, 500, { ok: false, error: String(error?.message || error) })\n  }\n}`,
    nuevo: `    await subbots.enviarTexto(numero, numero + "@s.whatsapp.net", texto)\n    // El código se guarda recién cuando el mensaje salió de verdad: si el\n    // sub-bot se desconectó a mitad de camino, no queda un código válido que\n    // el usuario nunca recibió.\n    guardarCodigoRecuperacion(numero, codigo, TTL_RECUPERACION_MS)\n    responder(res, 200, { ok: true, enviado: true, vence: Date.now() + TTL_RECUPERACION_MS })\n  } catch (error) {\n    const detalle = String(error?.message || error)\n    // El sub-bot se desconectó justo cuando se pedía el código (por ejemplo,\n    // le cerraron la sesión desde el teléfono). No es un error 500: se avisa\n    // claro para que el usuario vuelva a vincularlo.\n    if (/no está conectado|desconect|bad-request|connection closed|not connected/i.test(detalle)) {\n      console.error("[PANEL WEB] recuperar sin sub-bot conectado:", numero, "->", detalle)\n      responder(res, 409, {\n        ok: false,\n        error: "Tu sub-bot no está conectado ahora mismo: la sesión se cerró. Volvé a vincularlo con .code y pedí un código nuevo."\n      })\n      return\n    }\n    console.error("[PANEL WEB] ruta fallo:", req.method, req.url, "->", String(error?.stack || error?.message || error))\n    responder(res, 500, { ok: false, error: detalle })\n  }\n}`
  }
]

let aplicados = 0
for (const cambio of cambios) {
  if (texto.includes(cambio.nuevo)) continue // ya aplicado
  const partes = texto.split(cambio.viejo)
  if (partes.length !== 2) {
    console.error("No se encontró el bloque a reemplazar (o aparece más de una vez)")
    process.exit(1)
  }
  texto = partes.join(cambio.nuevo)
  aplicados += 1
}

if (aplicados > 0) {
  fs.writeFileSync(RUTA, texto, "utf8")
  console.log(`Parche aplicado (${aplicados} cambios)`)
} else {
  console.log("Ya estaba aplicado")
}
