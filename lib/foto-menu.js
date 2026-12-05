import fs from "fs"
import path from "path"

// La foto navideña del menú viaja partida en trozos de texto en
// assets/menu-navidad/ (así se versiona sin subir un archivo binario). La
// primera vez que se usa se arma el JPG en assets/menus/ y después se reutiliza.
const TROZOS = ["1.b64", "2.b64", "3.b64"]
const DESTINO = path.join(process.cwd(), "assets", "menus", "menu-navidad.jpg")

export function rutaFotoNavidad() {
  try {
    if (fs.existsSync(DESTINO) && fs.statSync(DESTINO).size > 0) return DESTINO
    const partes = TROZOS.map((nombre) => {
      const ruta = path.join(process.cwd(), "assets", "menu-navidad", nombre)
      return fs.existsSync(ruta) ? fs.readFileSync(ruta, "utf8").replace(/\s+/g, "") : ""
    })
    if (partes.some((parte) => !parte)) return ""
    fs.mkdirSync(path.dirname(DESTINO), { recursive: true })
    fs.writeFileSync(DESTINO, Buffer.from(partes.join(""), "base64"))
    return DESTINO
  } catch {
    return ""
  }
}
