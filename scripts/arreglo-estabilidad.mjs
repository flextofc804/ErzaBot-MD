// Arreglo de estabilidad 24/7 (se ejecuta en GitHub Actions).
// 1) index.js (bot principal): un 401/403 suelto (cruce de conexiones por un
//    reinicio) ya no apaga el bot para siempre. Se reintenta con la misma
//    sesión, con espera creciente (hasta 5 min) y sin rendirse. Las caídas
//    normales de red también tienen espera creciente (hasta 30s).
// 2) subbot-worker.js: un 401/403 aislado se reintenta hasta 6 veces con
//    espera creciente (~4 min) sin borrar NUNCA la sesión. Un cierre pasajero
//    durante el emparejamiento (.code) ya no borra la sesión temporal.
//    Las caídas normales de red esperan de 0.5s a 15s.
// 3) lib/subbotManager.js: si WhatsApp rechaza la sesión, la sesión se
//    CONSERVA y el sub-bot se vuelve a conectar solo más tarde, en silencio
//    (20s, 40s, 90s, 3 min, 5 min, 10 min). Ya no se borra la sesión ni se
//    queda "En pausa" para siempre.
// 4) comandos/subbots/listbots.js: un sub-bot conectando dice "⏳ Conectando…"
//    sin tiempo ni la palabra "reconectando".
// 5) scripts/arreglo-sesion.mjs, scripts/arreglo-pausa-subbots.mjs y
//    scripts/arreglo-subbots2.mjs: se actualizan sus marcas para que sigan
//    siendo idempotentes.
import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

const cambios = [
  // ---------- index.js (bot principal) ----------
  {
    archivo: "index.js",
    viejo: `const REINTENTO_MS = 600

function programarReconexion() {
  if (apagando) return
  clearTimeout(temporizadorReconexion)
  temporizadorReconexion = setTimeout(() => {
    if (apagando) return
    iniciarPrincipal().catch((error) => {
      logError("BOT PRINCIPAL", error, "reconexión")
      programarReconexion()
    })
  }, REINTENTO_MS)
}`,
    nuevo: `// Si las caídas se repiten, la espera crece hasta 30s (red).
const ESPERAS_RED_MS = [400, 800, 1500, 3000, 5000, 10000, 20000, 30000]
// Si WhatsApp rechaza la sesión (401/403), casi siempre es un cruce de
// conexiones por un reinicio. Se reintenta con la MISMA sesión guardada:
// espera creciente hasta 5 minutos y nunca se rinde ni borra la sesión.
const ESPERAS_RECHAZO_MS = [3000, 5000, 10000, 20000, 40000, 60000, 300000]
let fallosRedPrincipal = 0
let rechazosSesionPrincipal = 0

function programarReconexion(espera) {
  if (apagando) return
  let retraso = espera
  if (typeof retraso !== "number" || retraso < 0) {
    retraso = ESPERAS_RED_MS[Math.min(fallosRedPrincipal, ESPERAS_RED_MS.length - 1)]
    fallosRedPrincipal += 1
  }
  clearTimeout(temporizadorReconexion)
  temporizadorReconexion = setTimeout(() => {
    if (apagando) return
    iniciarPrincipal().catch((error) => {
      logError("BOT PRINCIPAL", error, "reconexión")
      programarReconexion()
    })
  }, retraso)
}`,
    marca: `const ESPERAS_RECHAZO_MS = [3000, 5000, 10000, 20000, 40000, 60000, 300000]`
  },
  {
    archivo: "index.js",
    viejo: `    if (connection === "open") {
      clearTimeout(temporizadorReconexion)
      const propio = String(sock.user?.id || "").split(":")[0].split("@")[0]`,
    nuevo: `    if (connection === "open") {
      clearTimeout(temporizadorReconexion)
      fallosRedPrincipal = 0
      rechazosSesionPrincipal = 0
      const propio = String(sock.user?.id || "").split(":")[0].split("@")[0]`,
    marca: `rechazosSesionPrincipal = 0
      const propio`
  },
  {
    archivo: "index.js",
    viejo: `    if (registrada && (codigo === DisconnectReason.loggedOut || codigo === 401 || codigo === DisconnectReason.forbidden || codigo === 403)) {
      logEvento("BOT PRINCIPAL", "sesión cerrada desde el teléfono: no se reconecta automáticamente", "error")
      return
    }`,
    nuevo: `    const rechazo =
      codigo === DisconnectReason.loggedOut ||
      codigo === 401 ||
      codigo === DisconnectReason.forbidden ||
      codigo === 403
    if (registrada && rechazo) {
      rechazosSesionPrincipal += 1
      const espera = ESPERAS_RECHAZO_MS[Math.min(rechazosSesionPrincipal - 1, ESPERAS_RECHAZO_MS.length - 1)]
      // Un 401 suelto casi siempre es un cruce de conexiones (reinicio de red
      // o del servidor): se reintenta con la misma sesión. Nunca se rinde.
      if (rechazosSesionPrincipal === 3) {
        logEvento("BOT PRINCIPAL", "WhatsApp rechazó la sesión: se sigue intentando con la sesión guardada", "error")
      }
      programarReconexion(espera)
      return
    }`,
    marca: `if (registrada && rechazo) {`
  },

  // ---------- subbot-worker.js ----------
  {
    archivo: "subbot-worker.js",
    viejo: `let reconectando = false
let fallosSesion = 0
// Rechazos seguidos de WhatsApp (401) desde la última conexión buena.
let rechazosSesion = 0`,
    nuevo: `let reconectando = false
let fallosSesion = 0
// Caídas normales seguidas (red, stream, 500): la espera crece hasta 15s.
let fallosRed = 0
// Rechazos seguidos de WhatsApp (401) desde la última conexión buena.
let rechazosSesion = 0`,
    marca: `let fallosRed = 0`
  },
  {
    archivo: "subbot-worker.js",
    viejo: `        conexionAbierta = true
        intentos = 0
        fallosSesion = 0
        rechazosSesion = 0`,
    nuevo: `        conexionAbierta = true
        intentos = 0
        fallosSesion = 0
        fallosRed = 0
        rechazosSesion = 0`,
    marca: `        fallosRed = 0
        rechazosSesion = 0`
  },
  {
    archivo: "subbot-worker.js",
    viejo: `      if (codigo === DisconnectReason.badSession || codigo === 500) fallosSesion += 1
      else if (codigo) fallosSesion = 0
      // Solo un cierre real (loggedOut/401/403) puede desvincular. badSession/500 se
      // reintenta siempre: un error pasajero no debe borrar una sesión buena.
      if (!sesionRegistrada) {`,
    nuevo: `      if (codigo === DisconnectReason.badSession || codigo === 500) fallosSesion += 1
      else if (codigo) fallosSesion = 0
      // Emparejamiento en curso (.code): un cierre pasajero (red, 515, 428)
      // NO debe borrar la sesión temporal. Se reconecta sin perder el código.
      if (!sesionRegistrada && pairingTimer && !cierreReal) {
        if (reconectando) return
        reconectando = true
        setTimeout(() => {
          reconectando = false
          if (newSock !== sock) return
          conectar(true).catch(() => {})
        }, 1200)
        return
      }
      // Solo un cierre real (loggedOut/401/403) puede desvincular. badSession/500 se
      // reintenta siempre: un error pasajero no debe borrar una sesión buena.
      if (!sesionRegistrada) {`,
    marca: `if (!sesionRegistrada && pairingTimer && !cierreReal) {`
  },
  {
    archivo: "subbot-worker.js",
    viejo: `      // Un 401 aislado no siempre es definitivo: a veces WhatsApp lo manda por
      // un cruce de conexiones (el bot reinició o hay dos conexiones con la
      // misma sesión). Antes se borraba la sesión al primer aviso. Ahora se
      // reintenta conectar 2 veces sin borrar nada; si WhatsApp rechaza también
      // esos intentos, ahí sí se cierra y se desvincula.
      if (cierreReal) {
        const rechazoDefinitivo = codigo === 403 || codigo === DisconnectReason.forbidden
        rechazosSesion += 1
        if (!rechazoDefinitivo && rechazosSesion <= 2) {
          logSubbot(\`+\${NUMERO}\`, \`WhatsApp cerró la sesión (\${codigo}): se reintenta conectar (\${rechazosSesion}/2) sin borrar la sesión\`)
          if (reconectando) return
          reconectando = true
          const espera = 4000 * rechazosSesion
          setTimeout(() => {
            reconectando = false
            if (newSock !== sock) return
            conectar(true).catch(() => {})
          }, espera)
          return
        }
        // La sesión NO se borra: se cierra el worker y el maestro deja el
        // sub-bot en pausa con su sesión guardada para que no desaparezca de
        // la lista. Se vuelve a vincular con .code <num>.
        salirLimpio({ type: "loggedOut" }, "cerrada")
        return
      }

      // Reconexión silenciosa: si WhatsApp corta el stream, se abre un socket
      // nuevo al instante, sin avisos ni intentos visibles.
      if (reconectando) return
      reconectando = true
      // 440 = otra conexión con la misma sesión tomó el lugar (por ejemplo
      // dos instancias del bot). Se espera más antes de reconectar para no
      // quedar en una pelea de conexiones que termina en sesión cerrada.
      const reemplazada = codigo === 440 || codigo === DisconnectReason.connectionReplaced
      if (reemplazada) logSubbot(\`+\${NUMERO}\`, "otra conexión con este número tomó la sesión (440): se espera y se reconecta")
      await esperar(reemplazada ? 7000 : 600)`,
    nuevo: `      // Un 401/403 aislado casi siempre es un cruce de conexiones (reinicio,
      // red caída, dos conexiones con la misma sesión). Se vuelve a intentar
      // con espera creciente y NUNCA se borra la sesión. Solo si WhatsApp
      // sigue rechazando tras varios intentos se avisa al maestro, que
      // conserva la sesión y lo vuelve a intentar más tarde en silencio.
      if (cierreReal) {
        rechazosSesion += 1
        const esperasRechazo = [4000, 8000, 15000, 30000, 60000, 120000]
        if (rechazosSesion <= esperasRechazo.length) {
          const espera = esperasRechazo[rechazosSesion - 1]
          logSubbot(\`+\${NUMERO}\`, \`conexión rechazada (\${codigo}): se vuelve a intentar en \${Math.round(espera / 1000)}s (\${rechazosSesion}/\${esperasRechazo.length})\`)
          if (reconectando) return
          reconectando = true
          setTimeout(() => {
            reconectando = false
            if (newSock !== sock) return
            conectar(true).catch(() => {})
          }, espera)
          return
        }
        // La sesión NO se borra: el maestro la conserva y vuelve a intentar
        // más tarde. Si de verdad la cerraron desde el celular, hay que
        // vincular de nuevo con .code <num>.
        salirLimpio({ type: "loggedOut" }, "cerrada")
        return
      }

      // Reconexión silenciosa: si WhatsApp corta el stream, se abre un socket
      // nuevo al instante, sin avisos ni intentos visibles. La espera crece
      // de 0.5s a 15s si las caídas se repiten.
      if (reconectando) return
      reconectando = true
      // 440 = otra conexión con la misma sesión tomó el lugar (por ejemplo
      // dos instancias del bot). Se espera más antes de reconectar para no
      // quedar en una pelea de conexiones que termina en sesión cerrada.
      const reemplazada = codigo === 440 || codigo === DisconnectReason.connectionReplaced
      const esperaRed = reemplazada ? 7000 : Math.min(15000, 500 * Math.pow(2, Math.min(fallosRed, 5)))
      fallosRed += 1
      if (reemplazada) logSubbot(\`+\${NUMERO}\`, "otra conexión con este número tomó la sesión (440): se espera y se reconecta")
      await esperar(reemplazada ? 7000 : esperaRed)`,
    marca: `const esperasRechazo = [4000, 8000, 15000, 30000, 60000, 120000]`
  },
  {
    archivo: "subbot-worker.js",
    viejo: `          setTimeout(() => {
            if (token === thisToken) reconectar()
          }, 1500)`,
    nuevo: `          setTimeout(() => {
            if (token === thisToken) reconectar()
          }, 2000)`,
    marca: `if (token === thisToken) reconectar()
          }, 2000)`
  },

  // ---------- lib/subbotManager.js ----------
  {
    archivo: "lib/subbotManager.js",
    viejo: `const SUBBOTS = new Map()
const DETENIDOS_MANUALMENTE = new Set()`,
    nuevo: `const SUBBOTS = new Map()
const DETENIDOS_MANUALMENTE = new Set()
// Reintentos automáticos cuando WhatsApp rechaza una sesión: la sesión NO se
// borra y el sub-bot vuelve a intentar solo, cada vez con más espera.
const REINTENTOS_SESION = new Map()
const ESPERAS_REINTENTO_MS = [20000, 40000, 90000, 180000, 300000, 600000]`,
    marca: `const REINTENTOS_SESION = new Map()`
  },
  {
    archivo: "lib/subbotManager.js",
    viejo: `function borrarSesion(numero) {
  try {
    fs.rmSync(path.join(CARPETA_SESIONES, soloDigitos(numero)), { recursive: true, force: true })
    return true
  } catch {
    return false
  }
}`,
    nuevo: `function borrarSesion(numero) {
  try {
    fs.rmSync(path.join(CARPETA_SESIONES, soloDigitos(numero)), { recursive: true, force: true })
    return true
  } catch {
    return false
  }
}

function cancelarReintento(numero) {
  const num = soloDigitos(numero)
  const pendiente = REINTENTOS_SESION.get(num)
  if (pendiente?.timer) clearTimeout(pendiente.timer)
  REINTENTOS_SESION.delete(num)
}

// Relanza el sub-bot más tarde, en silencio y con la MISMA sesión guardada.
// La marca DETENIDOS evita que la vigilancia lance otro worker en paralelo.
function programarReintento(num, entrada) {
  const numero = soloDigitos(num)
  const previo = REINTENTOS_SESION.get(numero)
  const intentos = Math.max(Number(entrada?.reintentosSesion) || 0, previo?.intentos || 0) + 1
  if (previo?.timer) clearTimeout(previo.timer)
  const espera = ESPERAS_REINTENTO_MS[Math.min(intentos - 1, ESPERAS_REINTENTO_MS.length - 1)]
  DETENIDOS_MANUALMENTE.add(numero)
  const timer = setTimeout(() => {
    REINTENTOS_SESION.delete(numero)
    if (apagando) return
    if (instanciaPausada(numero)) return
    const actual = SUBBOTS.get(numero)
    if (actual?.proceso) return
    if (!sesionRegistrada(numero)) return
    lanzarWorker(numero, {
      silencioso: true,
      avisoSock: sockAvisos || entrada?.avisoSock,
      avisoJid: entrada?.avisoJid || \`\${numero}@s.whatsapp.net\`,
      reintentosSesion: intentos
    })
    logSubbot(\`+\${enmascararNumero(numero)}\`, \`se vuelve a conectar con la sesión guardada (intento \${intentos})\`)
  }, espera)
  if (typeof timer.unref === "function") timer.unref()
  REINTENTOS_SESION.set(numero, { timer, intentos })
}`,
    marca: `function programarReintento(num, entrada) {`
  },
  {
    archivo: "lib/subbotManager.js",
    viejo: `    avisoJid: extra?.jid || \`\${soloDigitos(numero)}@s.whatsapp.net\`,
    avisoRechazo: Boolean(extra?.avisoRechazo),
    manual: false,`,
    nuevo: `    avisoJid: extra?.jid || \`\${soloDigitos(numero)}@s.whatsapp.net\`,
    avisoRechazo: Boolean(extra?.avisoRechazo),
    reintentosSesion: Number(extra?.reintentosSesion) || 0,
    manual: false,`,
    marca: `reintentosSesion: Number(extra?.reintentosSesion) || 0,`
  },
  {
    archivo: "lib/subbotManager.js",
    viejo: `        entrada.desconectadoDesde = 0
        entrada.intentos = 0
        entrada.algunaVezConectado = true`,
    nuevo: `        entrada.desconectadoDesde = 0
        entrada.intentos = 0
        entrada.reintentosSesion = 0
        cancelarReintento(num)
        entrada.algunaVezConectado = true`,
    marca: `entrada.reintentosSesion = 0`
  },
  {
    archivo: "lib/subbotManager.js",
    viejo: `    case "loggedOut": {
      entrada.cerrada = true
      SUBBOTS.delete(num)
      // WhatsApp rechazó la sesión (la cerraron desde el celular): esa sesión
      // ya no sirve para reconectar. Se borra la carpeta y el sub-bot sale de
      // .bots para no quedar "En pausa" para siempre. Para volver se usa .code.
      desmarcarAvisado(num)
      DETENIDOS_MANUALMENTE.add(num)
      try { pausarInstancia(num, false) } catch {}
      borrarSesion(num)
      resolverCreacion(num, entrada, { numero: num, codigo: null, vence: 0, yaVinculado: false, motivo: "whatsapp_rechazo_la_sesion" })
      // Aviso SOLO si el sub-bot estuvo EN LÍNEA algún día y WhatsApp le
      // cerró la sesión de verdad. No se usa entrada.conectado porque el
      // worker SIEMPRE manda antes un status conectado:false, que dejaba el
      // guard en false y volvía este panel código muerto (nunca se enviaba).
      // Los rechazos durante el emparejamiento quedan en silencio: el error
      // único lo manda el comando .code si no puede.
      if (!Boolean(entrada.algunaVezConectado) && !entrada.avisoRechazo) break
      avisar(num, [
        "╭" + "─".repeat(26) + "╮",
        "  ⋆ ୲୳ ⋆ SUB-BOT DESVINCULADO ⋆ ୲୳ ⋆",
        "╰" + "─".repeat(26) + "╯",
        "",
        \`🚪 +\${num} cerró sesión desde el celular\`,
        "🧹 Su sesión se quitó de la lista (ya no sirve para reconectar)",
        \`🔗 Para volver a vincularlo: .code \${num}\`
      ].join("\\n"), entrada.avisoJid, entrada.avisoSock).catch(() => {})
      break
    }`,
    nuevo: `    case "loggedOut": {
      // WhatsApp rechazó la sesión tras varios intentos. La sesión se CONSERVA
      // y el sub-bot se vuelve a conectar solo más tarde, en silencio.
      entrada.conectado = false
      entrada.proceso = null
      entrada.manual = true
      entrada.cerrada = false
      // Consumir el salida.json para que handleExit no programe otro reintento.
      try { leerSalida(num) } catch {}
      desmarcarAvisado(num)
      try { pausarInstancia(num, false) } catch {}
      programarReintento(num, entrada)
      resolverCreacion(num, entrada, { numero: num, codigo: null, vence: 0, yaVinculado: false, motivo: "whatsapp_rechazo_la_sesion" })
      // Aviso SOLO si el sub-bot estuvo EN LÍNEA algún día y WhatsApp le
      // cerró la sesión de verdad. Los rechazos durante el emparejamiento
      // quedan en silencio: el error único lo manda el comando .code.
      if (!Boolean(entrada.algunaVezConectado) && !entrada.avisoRechazo) break
      avisar(num, [
        "╭" + "─".repeat(26) + "╮",
        "  ⋆ ୲୳ ⋆ SUB-BOT DESVINCULADO ⋆ ୲୳ ⋆",
        "╰" + "─".repeat(26) + "╯",
        "",
        \`🚪 +\${num} cerró sesión desde el celular\`,
        "🔁 La sesión queda guardada: se vuelve a intentar solo",
        \`🔗 Si no vuelve, vinculalo de nuevo: .code \${num}\`
      ].join("\\n"), entrada.avisoJid, entrada.avisoSock).catch(() => {})
      break
    }`,
    marca: `// WhatsApp rechazó la sesión tras varios intentos. La sesión se CONSERVA`
  },
  {
    archivo: "lib/subbotManager.js",
    viejo: `  // Cierre a propósito: WhatsApp rechazó la sesión o venció el código. NO se
  // revive solo. Si el código venció (nunca se vinculó) se borra la carpeta
  // temporal; si WhatsApp rechazó la sesión, se CONSERVA y queda en pausa
  // para que el sub-bot no desaparezca de la lista.
  const salida = leerSalida(num)
  if (salida || entrada.cerrada) {
    const motivo = String(salida?.motivo || entrada.motivoCierre || "cerrada")
    SUBBOTS.delete(num)
    DETENIDOS_MANUALMENTE.add(num)
    try {
      desmarcarAvisado(num)
    } catch {}
    if (motivo === "expirada") {
      borrarSesion(num)
      logSubbot(\`+\${num}\`, "sesión no vinculada: se cierra sin reconectar")
    } else {
      try {
        pausarInstancia(num, false)
      } catch {}
      borrarSesion(num)
      logSubbot(\`+\${num}\`, "WhatsApp rechazó la sesión: se quitó de la lista (para vincular de nuevo: .code <num>)")
    }
    enviarSnapshot()
    return
  }`,
    nuevo: `  // Cierre a propósito: venció el código (nunca se vinculó) o WhatsApp
  // rechazó la sesión. Si venció el código se borra la carpeta temporal; si
  // WhatsApp rechazó la sesión, se CONSERVA y se vuelve a intentar más tarde
  // en silencio (nunca se pierde la vinculación por un error pasajero).
  const salida = leerSalida(num)
  if (salida || entrada.cerrada) {
    const motivo = String(salida?.motivo || entrada.motivoCierre || "cerrada")
    try {
      desmarcarAvisado(num)
    } catch {}
    if (motivo === "expirada") {
      SUBBOTS.delete(num)
      DETENIDOS_MANUALMENTE.add(num)
      borrarSesion(num)
      logSubbot(\`+\${num}\`, "sesión no vinculada: se cierra sin reconectar")
    } else {
      try {
        pausarInstancia(num, false)
      } catch {}
      entrada.conectado = false
      entrada.proceso = null
      entrada.manual = true
      entrada.cerrada = false
      programarReintento(num, entrada)
      logSubbot(\`+\${num}\`, "WhatsApp rechazó la sesión: se conserva y se vuelve a intentar más tarde (.code <num> para vincular de nuevo)")
    }
    enviarSnapshot()
    return
  }`,
    marca: `// en silencio (nunca se pierde la vinculación por un error pasajero).`
  },
  {
    archivo: "lib/subbotManager.js",
    viejo: `  const entrada = nuevoEstado(numero, { silencioso, sock: avisoSock, jid: avisoJid, avisoRechazo: opciones.avisoRechazo })`,
    nuevo: `  const entrada = nuevoEstado(numero, { silencioso, sock: avisoSock, jid: avisoJid, avisoRechazo: opciones.avisoRechazo, reintentosSesion: opciones.reintentosSesion })`,
    marca: `reintentosSesion: opciones.reintentosSesion })`
  },
  {
    archivo: "lib/subbotManager.js",
    viejo: `  entrada.modoQr = modoQr
  entrada.avisoRechazo = Boolean(opciones.avisoRechazo)
  SUBBOTS.set(numero, entrada)`,
    nuevo: `  entrada.modoQr = modoQr
  entrada.avisoRechazo = Boolean(opciones.avisoRechazo)
  entrada.reintentosSesion = Number(opciones.reintentosSesion) || 0
  SUBBOTS.set(numero, entrada)`,
    marca: `entrada.reintentosSesion = Number(opciones.reintentosSesion) || 0`
  },
  {
    archivo: "lib/subbotManager.js",
    viejo: `  // Vincular de nuevo siempre saca la pausa: la sesión se renueva igual.
  pausarInstancia(num, false)`,
    nuevo: `  // Vincular de nuevo siempre saca la pausa: la sesión se renueva igual.
  pausarInstancia(num, false)
  cancelarReintento(num)`,
    marca: `// Vincular de nuevo siempre saca la pausa: la sesión se renueva igual.
  pausarInstancia(num, false)
  cancelarReintento(num)`
  },
  {
    archivo: "lib/subbotManager.js",
    viejo: `  // Si se borra la sesión no queda nada que pausar: se limpia la marca.
  pausarInstancia(num, false)`,
    nuevo: `  // Si se borra la sesión no queda nada que pausar: se limpia la marca.
  pausarInstancia(num, false)
  cancelarReintento(num)`,
    marca: `// Si se borra la sesión no queda nada que pausar: se limpia la marca.
  pausarInstancia(num, false)
  cancelarReintento(num)`
  },
  {
    archivo: "lib/subbotManager.js",
    viejo: `  // La pausa queda escrita en disco: sobrevive reinicios del host y el
  // watchdog ya no vuelve a levantar el worker. La sesión NO se toca.
  pausarInstancia(num, true)`,
    nuevo: `  // La pausa queda escrita en disco: sobrevive reinicios del host y el
  // watchdog ya no vuelve a levantar el worker. La sesión NO se toca.
  cancelarReintento(num)
  pausarInstancia(num, true)`,
    marca: `// watchdog ya no vuelve a levantar el worker. La sesión NO se toca.
  cancelarReintento(num)`
  },
  {
    archivo: "lib/subbotManager.js",
    viejo: `  if (!/^\\d{10,15}$/.test(num)) throw new Error("Número inválido: usalo con código de país y sin +")
  pausarInstancia(num, true)
  const entrada = SUBBOTS.get(num)`,
    nuevo: `  if (!/^\\d{10,15}$/.test(num)) throw new Error("Número inválido: usalo con código de país y sin +")
  cancelarReintento(num)
  pausarInstancia(num, true)
  const entrada = SUBBOTS.get(num)`,
    marca: `  cancelarReintento(num)
  pausarInstancia(num, true)
  const entrada = SUBBOTS.get(num)`
  },
  {
    archivo: "lib/subbotManager.js",
    viejo: `  // La marca de pausa se quita primero: si la sesión no existe, Encender debe
  // avisar del problema real y no dejar al bot "pausado para siempre".
  pausarInstancia(num, false)`,
    nuevo: `  // La marca de pausa se quita primero: si la sesión no existe, Encender debe
  // avisar del problema real y no dejar al bot "pausado para siempre".
  cancelarReintento(num)
  pausarInstancia(num, false)`,
    marca: `// avisar del problema real y no dejar al bot "pausado para siempre".
  cancelarReintento(num)`
  },
  {
    archivo: "lib/subbotManager.js",
    viejo: `  for (const entrada of SUBBOTS.values()) {
    entrada.manual = true
    try {
      entrada.proceso?.kill("SIGTERM")
    } catch {}
  }
  SUBBOTS.clear()`,
    nuevo: `  for (const entrada of SUBBOTS.values()) {
    entrada.manual = true
    try {
      entrada.proceso?.kill("SIGTERM")
    } catch {}
  }
  for (const numero of [...REINTENTOS_SESION.keys()]) cancelarReintento(numero)
  SUBBOTS.clear()`,
    marca: `for (const numero of [...REINTENTOS_SESION.keys()]) cancelarReintento(numero)`
  },

  // ---------- comandos/subbots/listbots.js ----------
  {
    archivo: "comandos/subbots/listbots.js",
    viejo: `        const estado = sub.conectado ? "✅ Conectado" : "⏳ Reconectando"
        lineas.push(\`✦ \${indice + 1}. +\${sub.numero} — \${estado} (\${duracion(sub.segundos)})\`)`,
    nuevo: `        lineas.push(sub.conectado ? \`✦ \${indice + 1}. +\${sub.numero} — ✅ Conectado (\${duracion(sub.segundos)})\` : \`✦ \${indice + 1}. +\${sub.numero} — ⏳ Conectando…\`)`,
    marca: `sub.conectado ? \`✦ \${indice + 1}. +\${sub.numero} — ✅ Conectado`
  },

  // ---------- marcas de scripts anteriores (idempotencia) ----------
  {
    archivo: "scripts/arreglo-sesion.mjs",
    viejo: "    marca: `        fallosSesion = 0\\n        rechazosSesion = 0`",
    nuevo: "    marca: `        fallosRed = 0\\n        rechazosSesion = 0`",
    marca: "    marca: `        fallosRed = 0\\n        rechazosSesion = 0`"
  },
  {
    archivo: "scripts/arreglo-sesion.mjs",
    viejo: "    marca: `se reintenta conectar (\\${rechazosSesion}/2) sin borrar la sesión`",
    nuevo: "    marca: `const esperasRechazo = [4000, 8000, 15000, 30000, 60000, 120000]`",
    marca: "    marca: `const esperasRechazo = [4000, 8000, 15000, 30000, 60000, 120000]`"
  },
  {
    archivo: "scripts/arreglo-subbots2.mjs",
    viejo: "    marca: `La sesión NO se borra: se cierra el worker`",
    nuevo: "    marca: `// La sesión NO se borra: el maestro la conserva y vuelve a intentar`",
    marca: "    marca: `// La sesión NO se borra: el maestro la conserva y vuelve a intentar`"
  },
  {
    archivo: "scripts/arreglo-pausa-subbots.mjs",
    viejo: "    marca: `// WhatsApp rechazó la sesión (la cerraron desde el celular)`",
    nuevo: "    marca: `// WhatsApp rechazó la sesión tras varios intentos. La sesión se CONSERVA`",
    marca: "    marca: `// WhatsApp rechazó la sesión tras varios intentos. La sesión se CONSERVA`"
  },
  {
    archivo: "scripts/arreglo-pausa-subbots.mjs",
    viejo: "    marca: `🧹 Su sesión se quitó de la lista`",
    nuevo: "    marca: `🔁 La sesión queda guardada: se vuelve a intentar solo`",
    marca: "    marca: `🔁 La sesión queda guardada: se vuelve a intentar solo`"
  },
  {
    archivo: "scripts/arreglo-pausa-subbots.mjs",
    viejo: "    marca: `se quitó de la lista (para vincular de nuevo`",
    nuevo: "    marca: `se conserva y se vuelve a intentar más tarde (.code <num> para vincular de nuevo)`",
    marca: "    marca: `se conserva y se vuelve a intentar más tarde (.code <num> para vincular de nuevo)`"
  },
  {
    archivo: "scripts/arreglo-pausa-subbots.mjs",
    viejo: "    marca: `avisoRechazo: opciones.avisoRechazo })`",
    nuevo: "    marca: `reintentosSesion: opciones.reintentosSesion })`",
    marca: "    marca: `reintentosSesion: opciones.reintentosSesion })`"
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
