// Arreglo de sub-bots: no borrar sesiones solo y soportar 40 (se ejecuta en GitHub Actions).
// 1) lib/subbotManager.js: MAX_SUBBOTS 30 -> 40.
// 2) Cuando WhatsApp rechaza la sesión de un sub-bot (401/403), ya NO se borra
//    la sesión: queda guardada y el sub-bot pasa a "En pausa" en .bots. Para
//    volver a vincularlo se usa .code <num> (que ahora siempre empieza de cero).
// 3) comandos/subbots/code.js: .code deja revincular un sub-bot en pausa o
//    rechazado (antes decía "ya tiene sesión guardada" y no dejaba).
// 4) comandos/subbots/listbots.js: muestra "⏸ En pausa" con la instrucción.
// 5) subbot-worker.js: al rechazo definitivo ya no borra la carpeta de sesión.
import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

const cambios = [
  {
    archivo: "subbot-worker.js",
    viejo: `        try {
          fs.rmSync(CARPETA_SESION, { recursive: true, force: true })
        } catch {}
        salirLimpio({ type: "loggedOut" }, "cerrada")
        return
      }`,
    nuevo: `        // La sesión NO se borra: se cierra el worker y el maestro deja el
        // sub-bot en pausa con su sesión guardada para que no desaparezca de
        // la lista. Se vuelve a vincular con .code <num>.
        salirLimpio({ type: "loggedOut" }, "cerrada")
        return
      }`,
    marca: `La sesión NO se borra: se cierra el worker`
  },
  {
    archivo: "lib/subbotManager.js",
    viejo: `const MAX_SUBBOTS = 30`,
    nuevo: `const MAX_SUBBOTS = 40`,
    marca: `const MAX_SUBBOTS = 40`
  },
  {
    archivo: "lib/subbotManager.js",
    viejo: `    case "loggedOut": {
      entrada.cerrada = true
      SUBBOTS.delete(num)
      borrarSesion(num)
      desmarcarAvisado(num)
      DETENIDOS_MANUALMENTE.add(num)
      resolverCreacion(num, entrada, { numero: num, codigo: null, vence: 0, yaVinculado: false, motivo: "whatsapp_rechazo_la_sesion" })`,
    nuevo: `    case "loggedOut": {
      entrada.cerrada = true
      SUBBOTS.delete(num)
      // La sesión NO se borra sola: se conserva y el sub-bot queda en pausa.
      // Así no desaparece de la lista y el dueño decide cuándo revincularlo
      // con .code <num> o borrarlo con .delbot <num>.
      desmarcarAvisado(num)
      DETENIDOS_MANUALMENTE.add(num)
      try { pausarInstancia(num, true) } catch {}
      resolverCreacion(num, entrada, { numero: num, codigo: null, vence: 0, yaVinculado: false, motivo: "whatsapp_rechazo_la_sesion" })`,
    marca: `La sesión NO se borra sola: se conserva y el sub-bot queda en pausa.`
  },
  {
    archivo: "lib/subbotManager.js",
    viejo: `        \`🚪 +\${num} cerró sesión desde el celular\`,
        "🧹 Su sesión fue eliminada del servidor",
        \`🔗 Para volver a vincularlo: .code \${num}\``,
    nuevo: `        \`🚪 +\${num} cerró sesión desde el celular\`,
        "⏸ La sesión quedó guardada en pausa (no se borró)",
        \`🔗 Para volver a vincularlo: .code \${num}\`,
        \`🧹 Para quitarlo: .delbot \${num}\``,
    marca: `La sesión quedó guardada en pausa (no se borró)`
  },
  {
    archivo: "lib/subbotManager.js",
    viejo: `  // Cierre a propósito: WhatsApp cerró la sesión desde el teléfono o venció el
  // código. NO se revive nunca y se limpia la sesión. Sin esto el sub-bot se
  // relanzaba en bucle y el panel mostraba "reconectando" para siempre.
  const salida = leerSalida(num)
  if (salida || entrada.cerrada) {
    const motivo = String(salida?.motivo || entrada.motivoCierre || "cerrada")
    SUBBOTS.delete(num)
    borrarSesion(num)
    DETENIDOS_MANUALMENTE.add(num)
    try {
      desmarcarAvisado(num)
    } catch {}
    logSubbot(
      \`+\${num}\`,
      motivo === "expirada"
        ? "sesión no vinculada: se cierra sin reconectar"
        : "sesión cerrada desde el teléfono: se cierra sin reconectar"
    )
    enviarSnapshot()
    return
  }`,
    nuevo: `  // Cierre a propósito: WhatsApp rechazó la sesión o venció el código. NO se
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
        pausarInstancia(num, true)
      } catch {}
      logSubbot(\`+\${num}\`, "WhatsApp rechazó la sesión: queda en pausa con la sesión guardada (para revincular: .code <num>)")
    }
    enviarSnapshot()
    return
  }`,
    marca: `WhatsApp rechazó la sesión: queda en pausa con la sesión guardada`
  },
  {
    archivo: "lib/subbotManager.js",
    viejo: `export function obtener(numero) {
  return SUBBOTS.get(soloDigitos(numero)) || null
}`,
    nuevo: `export function obtener(numero) {
  const num = soloDigitos(numero)
  const entrada = SUBBOTS.get(num)
  if (!entrada) return null
  // pausado: el panel o el dueño lo apagaron, o WhatsApp rechazó su sesión.
  entrada.pausado = instanciaPausada(num)
  return entrada
}`,
    marca: `entrada.pausado = instanciaPausada(num)`
  },
  {
    archivo: "lib/subbotManager.js",
    viejo: `  // Limpiar carpeta corrupta (sin creds o unregistered) automáticamente.
  if (!sesionRegistrada(num)) {
    borrarSesion(num)
  }`,
    nuevo: `  // Al vincular de nuevo siempre se empieza de cero: si la sesión vieja
  // estaba rechazada o a medio hacer, estorbaría para pedir el código nuevo.
  borrarSesion(num)`,
    marca: `Al vincular de nuevo siempre se empieza de cero`
  },
  {
    archivo: "comandos/subbots/code.js",
    viejo: `    if (typeof ctx.subbotManager.sesionRegistrada === "function" && ctx.subbotManager.sesionRegistrada(numeroObjetivo)) {`,
    nuevo: `    // Solo se frena si hay un worker vivo reconectándose. Si el sub-bot está
    // en pausa o fue rechazado por WhatsApp, .code lo vuelve a vincular.
    const enMarcha = Boolean(activo?.proceso && activo.proceso.exitCode === null && !activo?.pausado)
    if (enMarcha && typeof ctx.subbotManager.sesionRegistrada === "function" && ctx.subbotManager.sesionRegistrada(numeroObjetivo)) {`,
    marca: `const enMarcha = Boolean(activo?.proceso`
  },
  {
    archivo: "comandos/subbots/listbots.js",
    viejo: `      lista.forEach((sub, indice) => {
        const estado = sub.conectado ? "✅ Conectado" : "⏳ Reconectando"
        lineas.push(\`✦ \${indice + 1}. +\${sub.numero} — \${estado} (\${duracion(sub.segundos)})\`)`,
    nuevo: `      lista.forEach((sub, indice) => {
        if (sub.pausado) {
          lineas.push(\`✦ \${indice + 1}. +\${sub.numero} — ⏸ En pausa (revinculá con \${ctx.prefix}code \${sub.numero} o borrá con \${ctx.prefix}delbot \${sub.numero})\`)
          return
        }
        const estado = sub.conectado ? "✅ Conectado" : "⏳ Reconectando"
        lineas.push(\`✦ \${indice + 1}. +\${sub.numero} — \${estado} (\${duracion(sub.segundos)})\`)`,
    marca: `— ⏸ En pausa (revinculá`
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
