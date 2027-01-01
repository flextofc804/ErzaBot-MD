import { fileURLToPath } from "url"
import { panel, downloadMediaMessage, fs, path, pino, loadSharp } from "../../lib/legacy-bridge.js"

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..")

function esUrl(valor) {
  return /^https?:\/\//i.test(String(valor || ""))
}

function rutaLocal(valor) {
  if (!valor || esUrl(valor)) return ""
  return path.isAbsolute(valor) ? valor : path.join(process.cwd(), valor)
}

function borrarArchivo(valor) {
  const archivo = rutaLocal(valor)
  if (!archivo) return
  try {
    if (fs.existsSync(archivo)) fs.unlinkSync(archivo)
  } catch {}
}

export default {
  command: ["setmenu", "setmenufoto", "menufoto"],
  category: "owner",
  group: false,
  admin: false,
  botAdmin: false,
  owner: true,
  description: "Imagen del menú para este bot (sub-bot o principal)",
  async execute(sock, m, args, ctx) {
    const db = ctx.db
    const prefijo = m.prefix || ctx.prefix
    const esSubBot = /^SUB-BOT/i.test(String(ctx.instancia || ""))
    const numero = String(sock.user?.id || "").split(":")[0].replace(/[^0-9]/g, "")
    const etiqueta = esSubBot ? `sub-bot +${numero}` : "bot principal"

    if (esSubBot && !numero) {
      await m.reply(panel("IMAGEN DEL MENÚ", "> No pude identificar el número de este sub-bot 😕"))
      return
    }

    const valorPrevio = esSubBot ? db.subbots?.[numero]?.menuImage : db.settings?.menuImage
    const opcion = String(args[0] || "").toLowerCase()

    if (["off", "quitar", "borrar", "reset", "delete"].includes(opcion)) {
      if (!valorPrevio) {
        await m.reply(panel("IMAGEN DEL MENÚ", `> ${etiqueta} no tenía una imagen propia\n> Está usando la imagen por defecto`))
        return
      }
      borrarArchivo(valorPrevio)
      if (esSubBot) {
        if (db.subbots?.[numero]) delete db.subbots[numero].menuImage
      } else {
        delete db.settings.menuImage
      }
      ctx.guardarDB()
      await m.reply(panel("IMAGEN DEL MENÚ", `> 🗑️ Imagen propia de ${etiqueta} eliminada\n> Vuelve a la imagen por defecto`))
      return
    }

    const imagenCitada = m.quoted?.imageMessage ? m.quoted : null
    const imagenDirecta = m.mensaje?.message?.imageMessage ? m.mensaje.message : null
    const media = imagenCitada || imagenDirecta

    if (!media && !esUrl(opcion)) {
      await m.reply(
        panel(
          "IMAGEN DEL MENÚ",
          [
            `> Mandá una imagen con el comando en el pie:`,
            `> ${prefijo}setmenu (respondiendo a una foto)`,
            `> o ${prefijo}setmenu https://...`,
            "",
            `> Para volver a la imagen por defecto:`,
            `> ${prefijo}setmenu off`
          ].join("\n")
        )
      )
      return
    }

    let valor = ""
    if (media) {
      try {
        const buffer = await downloadMediaMessage({ message: media }, "buffer", {}, { logger: pino({ level: "silent" }) })
        if (!buffer?.length) throw new Error("la imagen llegó vacía")
        const sharp = await loadSharp()
        if (!sharp) throw new Error("no está disponible el procesador de imágenes")
        const info = await sharp(buffer).metadata()
        if (!info.width || !info.height) throw new Error("el archivo no es una imagen válida")
        const jpeg = await sharp(buffer).jpeg({ quality: 92 }).toBuffer()
        const carpeta = path.join(RAIZ, "assets", "menus")
        fs.mkdirSync(carpeta, { recursive: true })
        const archivo = path.join(carpeta, `${esSubBot ? "sub" : "principal"}-${numero || "bot"}.jpg`)
        fs.writeFileSync(archivo, jpeg)
        valor = archivo
      } catch (error) {
        await m.reply(panel("IMAGEN DEL MENÚ", `> No pude guardar esa imagen 😕\n> ${String(error?.message || error).slice(0, 160)}`))
        return
      }
    } else {
      valor = opcion
    }

    if (valorPrevio && valorPrevio !== valor) borrarArchivo(valorPrevio)
    if (esSubBot) {
      if (!db.subbots[numero]) db.subbots[numero] = {}
      db.subbots[numero].menuImage = valor
    } else {
      db.settings.menuImage = valor
    }
    ctx.guardarDB()

    await m.reply(
      panel(
        "IMAGEN DEL MENÚ",
        [
          `> ✅ Imagen guardada para ${etiqueta}`,
          `> Mandá ${prefijo}menu para verla`,
          `> Para quitarla: ${prefijo}setmenu off`
        ].join("\n")
      )
    )
  }
}
