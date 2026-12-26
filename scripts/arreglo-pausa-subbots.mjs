// Arreglo: los sub-bots "En pausa" ya no quedan muertos para siempre.
// 1) lib/subbotManager.js: si WhatsApp rechaza la sesión (la cierran desde el
//    celular), la carpeta se borra, la pausa se quita y el sub-bot sale de
//    .bots. Queda un aviso que dice cómo volver a vincularlo (.code <num>).
// 2) lib/subbotManager.js: prender(numero, opciones) acepta sock/jid para
//    avisar en el chat correcto si la sesión guardada ya no sirve.
// 3) comandos/subbots/listbots.js: un sub-bot en pausa (apagado a mano) se
//    enciende con .prenderbot <num> (sin vincular de nuevo) o se borra con
//    .delbot <num>.
// 4) comandos/subbots/prenderbot.js: pasa el chat del comando para recibir el
//    aviso si la sesión ya estaba rechazada.
// 5) scripts/arreglo-subbots2.mjs: se actualizan sus marcas para que siga
//    saltando los cambios ya aplicados (idempotente).
import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

const cambios = [
  {
    archivo: "lib/subbotManager.js",
    viejo: `    avisoJid: extra?.jid || \`\${soloDigitos(numero)}@s.whatsapp.net\`,
    manual: false,`,
    nuevo: `    avisoJid: extra?.jid || \`\${soloDigitos(numero)}@s.whatsapp.net\`,
    avisoRechazo: Boolean(extra?.avisoRechazo),
    manual: false,`,
    marca: `avisoRechazo: Boolean(extra?.avisoRechazo),`
  },
  {
    archivo: "lib/subbotManager.js",
    viejo: `      // La sesión NO se borra sola: se conserva y el sub-bot queda en pausa.
      // Así no desaparece de la lista y el dueño decide cuándo revincularlo
      // con .code <num> o borrarlo con .delbot <num>.
      desmarcarAvisado(num)
      DETENIDOS_MANUALMENTE.add(num)
      try { pausarInstancia(num, true) } catch {}
      resolverCreacion(num, entrada, { numero: num, codigo: null, vence: 0, yaVinculado: false, motivo: "whatsapp_rechazo_la_sesion" })`,
    nuevo: `      // WhatsApp rechazó la sesión (la cerraron desde el celular): esa sesión
      // ya no sirve para reconectar. Se borra la carpeta y el sub-bot sale de
      // .bots para no quedar "En pausa" para siempre. Para volver se usa .code.
      desmarcarAvisado(num)
      DETENIDOS_MANUALMENTE.add(num)
      try { pausarInstancia(num, false) } catch {}
      borrarSesion(num)
      resolverCreacion(num, entrada, { numero: num, codigo: null, vence: 0, yaVinculado: false, motivo: "whatsapp_rechazo_la_sesion" })`,
    marca: `// WhatsApp rechazó la sesión tras varios intentos. La sesión se CONSERVA`
  },
  {
    archivo: "lib/subbotManager.js",
    viejo: `      if (!Boolean(entrada.algunaVezConectado)) break
      avisar(num, [
        "╭" + "─".repeat(26) + "╮",
        "  ⋆ ୲୳ ⋆ SUB-BOT DESVINCULADO ⋆ ୲୳ ⋆",
        "╰" + "─".repeat(26) + "╯",
        "",
        \`🚪 +\${num} cerró sesión desde el celular\`,
        "⏸ La sesión quedó guardada en pausa (no se borró)",
        \`🔗 Para volver a vincularlo: .code \${num}\`,
        \`🧹 Para quitarlo: .delbot \${num}\`
      ].join("\\n"), entrada.avisoJid, entrada.avisoSock).catch(() => {})`,
    nuevo: `      if (!Boolean(entrada.algunaVezConectado) && !entrada.avisoRechazo) break
      avisar(num, [
        "╭" + "─".repeat(26) + "╮",
        "  ⋆ ୲୳ ⋆ SUB-BOT DESVINCULADO ⋆ ୲୳ ⋆",
        "╰" + "─".repeat(26) + "╯",
        "",
        \`🚪 +\${num} cerró sesión desde el celular\`,
        "🧹 Su sesión se quitó de la lista (ya no sirve para reconectar)",
        \`🔗 Para volver a vincularlo: .code \${num}\`
      ].join("\\n"), entrada.avisoJid, entrada.avisoSock).catch(() => {})`,
    marca: `🔁 La sesión queda guardada: se vuelve a intentar solo`
  },
  {
    archivo: "lib/subbotManager.js",
    viejo: `      try {
        pausarInstancia(num, true)
      } catch {}
      logSubbot(\`+\${num}\`, "WhatsApp rechazó la sesión: queda en pausa con la sesión guardada (para revincular: .code <num>)")`,
    nuevo: `      try {
        pausarInstancia(num, false)
      } catch {}
      borrarSesion(num)
      logSubbot(\`+\${num}\`, "WhatsApp rechazó la sesión: se quitó de la lista (para vincular de nuevo: .code <num>)")`,
    marca: `se conserva y se vuelve a intentar más tarde (.code <num> para vincular de nuevo)`
  },
  {
    archivo: "lib/subbotManager.js",
    viejo: `  const entrada = nuevoEstado(numero, { silencioso, sock: avisoSock, jid: avisoJid })`,
    nuevo: `  const entrada = nuevoEstado(numero, { silencioso, sock: avisoSock, jid: avisoJid, avisoRechazo: opciones.avisoRechazo })`,
    marca: `reintentosSesion: opciones.reintentosSesion })`
  },
  {
    archivo: "lib/subbotManager.js",
    viejo: `  entrada.modoQr = modoQr
  SUBBOTS.set(numero, entrada)`,
    nuevo: `  entrada.modoQr = modoQr
  entrada.avisoRechazo = Boolean(opciones.avisoRechazo)
  SUBBOTS.set(numero, entrada)`,
    marca: `entrada.avisoRechazo = Boolean(opciones.avisoRechazo)`
  },
  {
    archivo: "lib/subbotManager.js",
    viejo: `// Encender reactiva la MISMA sesión guardada (nada de volver a vincular).
export async function prender(numero) {`,
    nuevo: `// Encender reactiva la MISMA sesión guardada (nada de volver a vincular).
// Si WhatsApp ya había rechazado esa sesión, el worker lo detecta, la quita de
// la lista y avisa por WhatsApp que hay que vincular de nuevo con .code.
export async function prender(numero, opciones = {}) {`,
    marca: `export async function prender(numero, opciones = {}) {`
  },
  {
    archivo: "lib/subbotManager.js",
    viejo: `  const entrada = lanzarWorker(num, { silencioso: true, avisoSock: sockAvisos, avisoJid: \`\${num}@s.whatsapp.net\` })
  logSubbot(\`+\${enmascararNumero(num)}\`, "encendido: se reutiliza la sesión guardada")`,
    nuevo: `  const entrada = lanzarWorker(num, {
    silencioso: true,
    avisoSock: opciones.sock || sockAvisos,
    avisoJid: opciones.jid || \`\${num}@s.whatsapp.net\`,
    avisoRechazo: true
  })
  logSubbot(\`+\${enmascararNumero(num)}\`, "encendido: se reutiliza la sesión guardada")`,
    marca: `avisoJid: opciones.jid || \`\${num}@s.whatsapp.net\``
  },
  {
    archivo: "comandos/subbots/listbots.js",
    viejo: `          lineas.push(\`✦ \${indice + 1}. +\${sub.numero} — ⏸ En pausa (revinculá con \${ctx.prefix}code \${sub.numero} o borrá con \${ctx.prefix}delbot \${sub.numero})\`)`,
    nuevo: `          lineas.push(\`✦ \${indice + 1}. +\${sub.numero} — ⏸ En pausa (encendé con \${ctx.prefix}prenderbot \${sub.numero} o borrá con \${ctx.prefix}delbot \${sub.numero})\`)`,
    marca: `⏸ En pausa (encendé con`
  },
  {
    archivo: "comandos/subbots/prenderbot.js",
    viejo: `      const resultado = await ctx.subbotManager.prender(objetivo)`,
    nuevo: `      const resultado = await ctx.subbotManager.prender(objetivo, { sock, jid: m.chat })`,
    marca: `prender(objetivo, { sock, jid: m.chat })`
  },
  {
    archivo: "comandos/subbots/prenderbot.js",
    viejo: `            resultado?.conectado ? "> Estado: *CONECTADO* 🟢" : "> Estado: conectando... 🟡",
            \`> Pausarlo otra vez: *\${prefix}pausarbot*\``,
    nuevo: `            resultado?.conectado ? "> Estado: *CONECTADO* 🟢" : "> Estado: conectando... 🟡",
            "> Si la sesión ya no sirve, te aviso por aquí y lo vinculás con *" + prefix + "code " + objetivo + "*",
            \`> Pausarlo otra vez: *\${prefix}pausarbot*\``,
    marca: `Si la sesión ya no sirve, te aviso por aquí`
  },
  // scripts/arreglo-subbots2.mjs se ejecuta después: sus marcas viejas ya no
  // coinciden con el texto nuevo. Se actualizan para que siga siendo idempotente.
  {
    archivo: "scripts/arreglo-subbots2.mjs",
    viejo: "    marca: `La sesión NO se borra sola: se conserva y el sub-bot queda en pausa.`",
    nuevo: "    marca: `motivo: \"whatsapp_rechazo_la_sesion\" })`",
    marca: "    marca: `motivo: \"whatsapp_rechazo_la_sesion\" })`"
  },
  {
    archivo: "scripts/arreglo-subbots2.mjs",
    viejo: "    marca: `La sesión quedó guardada en pausa (no se borró)`",
    nuevo: "    marca: `SUB-BOT DESVINCULADO ⋆ ୲୳`",
    marca: "    marca: `SUB-BOT DESVINCULADO ⋆ ୲୳`"
  },
  {
    archivo: "scripts/arreglo-subbots2.mjs",
    viejo: "    marca: `WhatsApp rechazó la sesión: queda en pausa con la sesión guardada`",
    nuevo: "    marca: `sesión no vinculada: se cierra sin reconectar`",
    marca: "    marca: `sesión no vinculada: se cierra sin reconectar`"
  },
  {
    archivo: "scripts/arreglo-subbots2.mjs",
    viejo: "    marca: `— ⏸ En pausa (revinculá`",
    nuevo: "    marca: `— ⏸ En pausa (`",
    marca: "    marca: `— ⏸ En pausa (`"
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
