// Arreglo de menciones (@) en marry y divorce (se ejecuta en GitHub Actions).
// El texto ponia "@numero" pero no se pasaba la lista de menciones a WhatsApp,
// por eso se veia el numero crudo en lugar del nombre azul clickeable.
// Ahora se responde con replyMencion(texto, [jid...]) usando el mismo JID que
// se muestra en el texto (sirve tanto para @s.whatsapp.net como para @lid).
import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

const cambios = [
  {
    archivo: "comandos/perfil/marry.js",
    viejo: "await reply(`💍 @${marriage.from.split(\"@\")[0]} y @${senderNumber} ahora están casados`)",
    nuevo:
      "await replyMencion(`💍 @${marriage.from.split(\"@\")[0]} y @${sender.split(\"@\")[0]} ahora están casados`, [marriage.from, sender])",
    marca: "ahora están casados`, [marriage.from, sender])"
  },
  {
    archivo: "comandos/perfil/marry.js",
    viejo:
      "await reply(`@${marryTarget.split(\"@\")[0]} escribe #marry accept para aceptar la propuesta de @${senderNumber}`)",
    nuevo:
      "await replyMencion(`@${marryTarget.split(\"@\")[0]} escribe #marry accept para aceptar la propuesta de @${sender.split(\"@\")[0]}`, [marryTarget, sender])",
    marca: "aceptar la propuesta de @${sender.split(\"@\")[0]}`, [marryTarget, sender])"
  },
  {
    archivo: "comandos/perfil/divorce.js",
    viejo: "await reply(`Te divorciaste de @${exPartner.split(\"@\")[0]}`)",
    nuevo: "await replyMencion(`Te divorciaste de @${exPartner.split(\"@\")[0]}`, [exPartner])",
    marca: "Te divorciaste de @${exPartner.split(\"@\")[0]}`, [exPartner])"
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
