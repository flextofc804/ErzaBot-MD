// Arreglo de sesión de los sub-bots (se ejecuta en GitHub Actions).
// 1) subbot-worker.js: WhatsApp manda 401/403 ("sesión cerrada"). Antes, al
//    primer 401 se borraba la sesión y el sub-bot quedaba apagado. A veces ese
//    401 es un cruce de conexiones (reinicio del bot, dos conexiones con la
//    misma sesión). Ahora se reintenta conectar 2 veces SIN borrar la sesión;
//    solo si WhatsApp rechaza también esos intentos se cierra y se desvincula.
//    403 (cuenta bloqueada) sigue siendo definitivo.
// 2) El aviso "sesión cerrada desde el teléfono" salía dos veces (worker y
//    maestro): ahora lo muestra solo el maestro.
// 3) 440 (otra conexión con la misma sesión tomó el lugar): se espera 7 s
//    antes de reconectar para no pelear conexiones.
import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

const cambios = [
  {
    archivo: "subbot-worker.js",
    viejo: `let reconectando = false\nlet fallosSesion = 0`,
    nuevo: `let reconectando = false\nlet fallosSesion = 0\n// Rechazos seguidos de WhatsApp (401) desde la última conexión buena.\nlet rechazosSesion = 0`,
    marca: `let rechazosSesion = 0`
  },
  {
    archivo: "subbot-worker.js",
    viejo: `      if (connection === "open") {\n        conexionAbierta = true\n        intentos = 0\n        fallosSesion = 0`,
    nuevo: `      if (connection === "open") {\n        conexionAbierta = true\n        intentos = 0\n        fallosSesion = 0\n        rechazosSesion = 0`,
    marca: `        fallosSesion = 0\n        rechazosSesion = 0`
  },
  {
    archivo: "subbot-worker.js",
    viejo: `      // Solo un cierre real (loggedOut/401/403) desvincula. badSession/500 se\n      // reintenta siempre: un error pasajero no debe borrar una sesión buena.\n      const desvinculacion = cierreReal\n`,
    nuevo: `      // Solo un cierre real (loggedOut/401/403) puede desvincular. badSession/500 se\n      // reintenta siempre: un error pasajero no debe borrar una sesión buena.\n`,
    marca: `Solo un cierre real (loggedOut/401/403) puede desvincular`
  },
  {
    archivo: "subbot-worker.js",
    viejo: `      if (desvinculacion) {\n        logSubbot(\`+\${NUMERO}\`, "sesión cerrada desde el teléfono: se cierra sin reconectar")\n        try {\n          fs.rmSync(CARPETA_SESION, { recursive: true, force: true })\n        } catch {}\n        salirLimpio({ type: "loggedOut" }, "cerrada")\n        return\n      }`,
    nuevo: `      // Un 401 aislado no siempre es definitivo: a veces WhatsApp lo manda por\n      // un cruce de conexiones (el bot reinició o hay dos conexiones con la\n      // misma sesión). Antes se borraba la sesión al primer aviso. Ahora se\n      // reintenta conectar 2 veces sin borrar nada; si WhatsApp rechaza también\n      // esos intentos, ahí sí se cierra y se desvincula.\n      if (cierreReal) {\n        const rechazoDefinitivo = codigo === 403 || codigo === DisconnectReason.forbidden\n        rechazosSesion += 1\n        if (!rechazoDefinitivo && rechazosSesion <= 2) {\n          logSubbot(\`+\${NUMERO}\`, \`WhatsApp cerró la sesión (\${codigo}): se reintenta conectar (\${rechazosSesion}/2) sin borrar la sesión\`)\n          if (reconectando) return\n          reconectando = true\n          const espera = 4000 * rechazosSesion\n          setTimeout(() => {\n            reconectando = false\n            if (newSock !== sock) return\n            conectar(true).catch(() => {})\n          }, espera)\n          return\n        }\n        try {\n          fs.rmSync(CARPETA_SESION, { recursive: true, force: true })\n        } catch {}\n        salirLimpio({ type: "loggedOut" }, "cerrada")\n        return\n      }`,
    marca: `se reintenta conectar (\${rechazosSesion}/2) sin borrar la sesión`
  },
  {
    archivo: "subbot-worker.js",
    viejo: `      if (reconectando) return\n      reconectando = true\n      await esperar(600)\n      if (token !== thisToken) return`,
    nuevo: `      if (reconectando) return\n      reconectando = true\n      // 440 = otra conexión con la misma sesión tomó el lugar (por ejemplo\n      // dos instancias del bot). Se espera más antes de reconectar para no\n      // quedar en una pelea de conexiones que termina en sesión cerrada.\n      const reemplazada = codigo === 440 || codigo === DisconnectReason.connectionReplaced\n      if (reemplazada) logSubbot(\`+\${NUMERO}\`, "otra conexión con este número tomó la sesión (440): se espera y se reconecta")\n      await esperar(reemplazada ? 7000 : 600)\n      if (token !== thisToken) return`,
    marca: `otra conexión con este número tomó la sesión (440)`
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
