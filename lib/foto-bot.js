import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"
import axios from "axios"
import { numeroBotOficial } from "./handler.js"
import { obtenerDB, guardarDB } from "./db.js"

const RAIZ = path.dirname(path.dirname(fileURLToPath(import.meta.url)))

function soloDigitos(valor) {
  return String(valor ?? "").replace(/[^0-9]/g, "")
}

// Imagen que el dueño guardó con .setmenu para el bot principal: sirve de
// respaldo si la foto de perfil del oficial no se puede bajar desde WhatsApp.
function fotoGuardadaDelPrincipal() {
  try {
    const carpeta = path.join(RAIZ, "assets", "menus")
    const archivos = fs
      .readdirSync(carpeta)
      .filter((nombre) => /^principal-.*\.(jpe?g|png|webp)$/i.test(nombre))
      .map((nombre) => {
        const ruta = path.join(carpeta, nombre)
        return { ruta, mtime: fs.statSync(ruta).mtimeMs }
      })
      .sort((a, b) => b.mtime - a.mtime)
    return archivos[0] || null
  } catch {
    return null
  }
}

async function descargar(url) {
  const respuesta = await axios.get(url, { responseType: "arraybuffer", timeout: 20000 })
  return Buffer.from(respuesta.data)
}

// Cada sub-bot usa la MISMA foto de perfil que el bot oficial (la que tiene
// puesta ahora, por ejemplo la de Navidad): se baja de WhatsApp y se aplica en
// su perfil. Si no se puede (privacidad, u oficial desconectado) se usa la
// imagen que el dueño guardó con .setmenu en assets/menus/principal-*.jpg.
// Solo se vuelve a escribir la foto cuando cambia la fuente, para no tocar el
// perfil en cada reconexión.
export async function aplicarFotoDelBot(sock, numero) {
  try {
    const clave = soloDigitos(numero)
    if (!clave || !sock?.user?.id) return false
    const propio = soloDigitos(String(sock.user.id).split(":")[0])
    const oficial = numeroBotOficial()
    let firma = ""
    let buffer = null
    if (oficial && oficial !== propio) {
      try {
        const url = await sock.profilePictureUrl(`${oficial}@s.whatsapp.net`, "image")
        if (url) {
          firma = `url:${url}`
          buffer = await descargar(url)
        }
      } catch {}
    }
    if (!buffer) {
      const guardada = fotoGuardadaDelPrincipal()
      if (!guardada) return false
      firma = `local:${guardada.mtime}`
      buffer = fs.readFileSync(guardada.ruta)
    }
    const actual = obtenerDB()
    if (!actual.subbots || typeof actual.subbots !== "object") actual.subbots = {}
    if (!actual.subbots[clave] || typeof actual.subbots[clave] !== "object") actual.subbots[clave] = {}
    const sub = actual.subbots[clave]
    if (sub.fotoBotFirma === firma) return false
    await sock.updateProfilePicture(sock.user.id, buffer)
    sub.fotoBotFirma = firma
    guardarDB()
    return true
  } catch {
    return false
  }
}
