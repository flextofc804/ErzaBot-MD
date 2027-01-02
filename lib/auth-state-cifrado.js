import crypto from "crypto"
import fsSync from "fs"
import fs from "fs/promises"
import path from "path"
import { BufferJSON, initAuthCreds, proto } from "@whiskeysockets/baileys"
import { Mutex } from "async-mutex"

const CLAVE = String(process.env.SESSIONS_ENCRYPTION_KEY || process.env.SESSION_ENCRYPTION_KEY || "").trim()

const derivarKey = () => (CLAVE ? crypto.createHash("sha256").update(CLAVE).digest() : null)

function cifrar(texto) {
  const key = derivarKey()
  if (!key) return texto
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv)
  const enc = Buffer.concat([cipher.update(String(texto), "utf8"), cipher.final()])
  const tag = cipher.getAuthTag()
  return "ENC:" + JSON.stringify({ v: 1, iv: iv.toString("base64"), tag: tag.toString("base64"), data: enc.toString("base64") })
}

function descifrar(texto) {
  if (typeof texto !== "string" || !texto.startsWith("ENC:")) return texto
  const key = derivarKey()
  if (!key) return null
  try {
    const p = JSON.parse(texto.slice(4))
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(p.iv, "base64"))
    decipher.setAuthTag(Buffer.from(p.tag, "base64"))
    const dec = Buffer.concat([decipher.update(Buffer.from(p.data, "base64")), decipher.final()])
    return dec.toString("utf8")
  } catch {
    return null
  }
}

const fileLocks = new Map()
const getFileLock = (p) => {
  let m = fileLocks.get(p)
  if (!m) { m = new Mutex(); fileLocks.set(p, m) }
  return m
}

const fixFileName = (file) => file?.replace(/\//g, "__")?.replace(/:/g, "-")

// Escritura atómica: se escribe todo en un archivo temporal en la misma carpeta,
// se fuerza al disco y recién ahí se reemplaza el archivo real con rename.
// Si el proceso se corta a mitad de escritura, el archivo viejo queda intacto.
async function escribirAtomico(filePath, contenido) {
  const carpeta = path.dirname(filePath)
  const temporal = path.join(
    carpeta,
    `.${path.basename(filePath)}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`
  )
  let handle = null
  try {
    handle = await fs.open(temporal, "w", 0o600)
    await handle.writeFile(contenido, "utf8")
    try { await handle.sync() } catch {}
    await handle.close()
    handle = null
    await fs.rename(temporal, filePath)
    try { await fs.chmod(filePath, 0o600) } catch {}
  } catch (error) {
    if (handle) { try { await handle.close() } catch {} }
    try { await fs.unlink(temporal) } catch {}
    throw error
  }
}

export async function useMultiFileAuthStateEncrypted(folder) {
  const writeData = async (data, file) => {
    const filePath = path.join(folder, fixFileName(file))
    const mutex = getFileLock(filePath)
    const release = await mutex.acquire()
    try {
      const json = JSON.stringify(data, BufferJSON.replacer)
      await escribirAtomico(filePath, cifrar(json))
    } finally {
      release()
    }
  }
  const readData = async (file) => {
    try {
      const filePath = path.join(folder, fixFileName(file))
      const mutex = getFileLock(filePath)
      const release = await mutex.acquire()
      try {
        const raw = await fs.readFile(filePath, { encoding: "utf8" })
        const dec = descifrar(raw)
        if (dec === null) return null
        return JSON.parse(dec, BufferJSON.reviver)
      } finally {
        release()
      }
    } catch {
      return null
    }
  }
  const removeData = async (file) => {
    try {
      const filePath = path.join(folder, fixFileName(file))
      const mutex = getFileLock(filePath)
      const release = await mutex.acquire()
      try { await fs.unlink(filePath) } catch {} finally { release() }
    } catch {}
  }

  const folderInfo = await fs.stat(folder).catch(() => null)
  if (folderInfo) {
    if (!folderInfo.isDirectory()) throw new Error(`found something that is not a directory at ${folder}`)
  } else {
    await fs.mkdir(folder, { recursive: true })
  }

  const creds = (await readData("creds.json")) || initAuthCreds()
  return {
    state: {
      creds,
      keys: {
        get: async (type, ids) => {
          const data = {}
          await Promise.all(ids.map(async (id) => {
            let value = await readData(`${type}-${id}.json`)
            if (type === "app-state-sync-key" && value) {
              value = proto.Message.AppStateSyncKeyData.fromObject(value)
            }
            data[id] = value
          }))
          return data
        },
        set: async (data) => {
          const tasks = []
          for (const category in data) {
            for (const id in data[category]) {
              const value = data[category][id]
              const file = `${category}-${id}.json`
              tasks.push(value ? writeData(value, file) : removeData(file))
            }
          }
          await Promise.all(tasks)
        }
      }
    },
    saveCreds: async () => writeData(creds, "creds.json")
  }
}

// Lee creds.json de una carpeta de sesión respetando el cifrado
// (SESSIONS_ENCRYPTION_KEY). Devuelve:
//   existe:   el archivo está en disco
//   legible:  se pudo descifrar y parsear
//   vinculada: la sesión está vinculada (registered o me.id/me.lid)
//   creds:    el objeto leído (o null)
export function leerCredsEnDisco(carpeta) {
  const archivo = path.join(String(carpeta || ""), "creds.json")
  try {
    const raw = fsSync.readFileSync(archivo, "utf8").trim()
    let limpio = raw
    if (raw.startsWith("ENC:")) {
      limpio = descifrar(raw)
      if (limpio === null) return { existe: true, legible: false, vinculada: false, creds: null }
    }
    const datos = JSON.parse(limpio, BufferJSON.reviver)
    const vinculada = Boolean(datos?.registered === true || datos?.me?.id || datos?.me?.lid)
    return { existe: true, legible: true, vinculada, creds: datos }
  } catch (error) {
    if (error?.code === "ENOENT") return { existe: false, legible: false, vinculada: false, creds: null }
    return { existe: true, legible: false, vinculada: false, creds: null }
  }
}
