// Arreglos de descargas de YouTube (se ejecuta en GitHub Actions).
// 1) lib/zeta-core.js: cuando la API /dl responde "Ningun cliente pudo descargar
//    desde este hosting... reintentar suele funcionar", el bot no reintentaba
//    (lo tomaba como error final y el audio 128 solo tenia 1 intento). Ahora
//    reconoce ese error como pasajero, hace 3 intentos y no corta al primero.
// 2) lib/xcasper.js: segundo intento rapido para audio antes de los respaldos.
// 3) lib/samplecut.js: la API ahora pide key; si no hay key se salta al
//    instante (antes gastaba un pedido que siempre fallaba).
// 4) comandos/descargas/play.js: el respaldo zeta-core hace 2 rondas.
import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

const cambios = [
  {
    archivo: "lib/zeta-core.js",
    viejo: `  const maxIntentos = tipo === "audio" ? 1 : 2`,
    nuevo: `  // 3 intentos para audio y video: si la API contesta con un error pasajero
  // (Vercel cambia la IP de salida en cada pedido y pide reintentar), un
  // pedido nuevo suele salir bien.
  const maxIntentos = 3
  const esPasajero = (texto) =>
    /ningun cliente pudo descargar|reintentar|rota la ip|ip de salida|rate.?limit|demasiad|timeout|temporal|ocupad|sin conexion|econn|socket|fetch failed|http 5\\d\\d/i.test(
      String(texto || "")
    )`,
    marca: `const maxIntentos = 3\n  const esPasajero`
  },
  {
    archivo: "lib/zeta-core.js",
    viejo: `        // La API contesto con un error claro: reintentar el mismo link solo
        // suma otra espera larga. Se corta y el comando pasa al respaldo.
        const error = new Error(\`ZETA-CORE devolvio un error en lugar del archivo: \${String(detalle).slice(0, 120)}\`)
        error.noReintentar = true
        throw error`,
    nuevo: `        // Si el error es pasajero (la API pide reintentar), se reintenta:
        // cada intento es un pedido nuevo. Si es definitivo (video no
        // disponible, calidad invalida), se corta y pasa al respaldo.
        const error = new Error(\`ZETA-CORE devolvio un error en lugar del archivo: \${String(detalle).slice(0, 120)}\`)
        error.noReintentar = !esPasajero(detalle) && !esPasajero(error.message)
        throw error`,
    marca: `error.noReintentar = !esPasajero(detalle)`
  },
  {
    archivo: "lib/xcasper.js",
    viejo: `  // Ultimo respaldo, solo para audio: otro servicio gratuito (samplecut)
  // convierte el MP3 y lo entrega desde su propio CDN.
  if (tipo === "audio") {`,
    nuevo: `  // Reintento rapido para audio: la API a veces contesta con un error
  // momentaneo (limite por IP) y un pedido nuevo suele salir bien.
  if (tipo === "audio") {
    await new Promise((r) => setTimeout(r, 2500))
    const archivo = path.join(TMP_DIR, \`erza_xcasper_\${Date.now().toString(36)}_\${calidades[0]}.mp3\`)
    try {
      const bytes = await bajar(id, "audio", calidades[0], archivo)
      return { archivo, tipo, bytes, titulo: datos?.titulo || "" }
    } catch (e) {
      ultimoError = e
      borrar(archivo)
      console.log(\`[XCASPER] audio reintento fallo: \${String(e?.message || e).slice(0, 140)}\`)
    }
  }
  // Ultimo respaldo, solo para audio: otro servicio gratuito (samplecut)
  // convierte el MP3 y lo entrega desde su propio CDN.
  if (tipo === "audio") {`,
    marca: `[XCASPER] audio reintento fallo`
  },
  {
    archivo: "lib/samplecut.js",
    viejo: `async function pedir(link) {
  const respuesta = await fetch(\`\${BASE}/v1/downloads\`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json", "User-Agent": UA },
    body: JSON.stringify({ url: link, format: "mp3" }),
    signal: AbortSignal.timeout(120000)
  })`,
    nuevo: `// Key opcional (variable SAMPLECUT_API_KEY o primera linea de samplecut.txt).
// Si no hay key, se corta al instante: la API pide key y no vale la pena
// gastar un pedido que siempre va a fallar.
function claveSamplecut() {
  const env = String(process.env.SAMPLECUT_API_KEY || "").trim()
  if (env) return env
  try {
    const archivo = path.join(root, "samplecut.txt")
    if (!fs.existsSync(archivo)) return ""
    return (
      fs
        .readFileSync(archivo, "utf8")
        .split(/\\r?\\n/)
        .map((l) => l.trim())
        .find((l) => l && !/^https?:\\/\\//i.test(l)) || ""
    )
  } catch {
    return ""
  }
}

async function pedir(link) {
  const clave = claveSamplecut()
  if (!clave) throw new Error("samplecut no tiene key: se salta")
  const respuesta = await fetch(\`\${BASE}/v1/downloads\`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      "User-Agent": UA,
      Authorization: \`Bearer \${clave}\`
    },
    body: JSON.stringify({ url: link, format: "mp3" }),
    signal: AbortSignal.timeout(120000)
  })`,
    marca: `function claveSamplecut()`
  },
  {
    archivo: "comandos/descargas/play.js",
    viejo: `  // Plan B: zeta-core (respaldo).
  for (let i = 1; i <= 1; i++) {`,
    nuevo: `  // Plan B: zeta-core (respaldo). Dos rondas: si la API falla momentaneo
  // (cambia la IP de salida y pide reintentar), la segunda ronda lo intenta
  // otra vez con todo el flujo nuevo.
  for (let i = 1; i <= 2; i++) {`,
    marca: `for (let i = 1; i <= 2; i++) {\n    try {\n      const data = await zetaCoreInfo`
  },
  {
    archivo: "comandos/descargas/play.js",
    viejo: `    } catch (e) {
      ultimo = e
      console.log(\`[PLAY] zeta-core intento \${i}/1 fallo: \${String(e?.message || e).slice(0, 120)}\`)
    }
  }`,
    nuevo: `    } catch (e) {
      ultimo = e
      console.log(\`[PLAY] zeta-core intento \${i}/2 fallo: \${String(e?.message || e).slice(0, 120)}\`)
      if (i < 2) await new Promise((r) => setTimeout(r, 2500))
    }
  }`,
    marca: `zeta-core intento \${i}/2 fallo`
  }
]

let aplicados = 0
for (const cambio of cambios) {
  const ruta = path.join(RAIZ, cambio.archivo)
  const texto = fs.readFileSync(ruta, "utf8")
  if (texto.includes(cambio.marca)) continue // ya aplicado
  const partes = texto.split(cambio.viejo)
  if (partes.length !== 2) {
    console.error(`No se encontró el bloque en ${cambio.archivo} (o aparece más de una vez)`)
    process.exit(1)
  }
  fs.writeFileSync(ruta, partes.join(cambio.nuevo), "utf8")
  aplicados += 1
}

console.log(aplicados > 0 ? `Arreglos aplicados (${aplicados})` : "Ya estaban aplicados")
