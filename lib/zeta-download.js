import fs from "fs"
import http from "http"
import https from "https"
import { pipeline } from "stream/promises"
import { URL } from "url"

// Agentes con keep-alive: reutilizan la conexión TCP/TLS entre pedidos a la
// misma API y evitan el costo de abrir una conexión nueva en cada descarga.
const httpAgent = new http.Agent({ keepAlive: true, maxSockets: 32, maxFreeSockets: 8, timeout: 60000 })
const httpsAgent = new https.Agent({ keepAlive: true, maxSockets: 32, maxFreeSockets: 8, timeout: 60000 })

function agentFor(url) {
  return new URL(url).protocol === "https:" ? httpsAgent : httpAgent
}

// Abre una URL siguiendo redirecciones. Devuelve { status, headers, stream }
// o { redirect } si el llamador debe seguir (ya resuelto acá).
export async function abrirRespuesta(url, opciones = {}, redirecciones = 0) {
  if (redirecciones > 8) throw new Error("demasiadas redirecciones")
  const u = new URL(url)
  const mod = u.protocol === "https:" ? https : http
  return new Promise((resolve, reject) => {
    const req = mod.request(
      u,
      {
        method: opciones.method || "GET",
        headers: opciones.headers || {},
        agent: agentFor(url),
        timeout: opciones.timeout || 60000
      },
      (res) => {
        const status = res.statusCode || 0
        if (status >= 300 && status < 400 && res.headers.location) {
          res.resume()
          const siguiente = new URL(res.headers.location, url).toString()
          resolve({ redirect: siguiente })
          return
        }
        resolve({ status, headers: res.headers, stream: res })
      }
    )
    req.on("timeout", () => req.destroy(new Error("timeout")))
    req.on("error", reject)
    if (opciones.body) req.write(opciones.body)
    req.end()
  }).then(async (r) => {
    if (r.redirect) {
      if (redirecciones >= 8) throw new Error("demasiadas redirecciones")
      return abrirRespuesta(r.redirect, opciones, redirecciones + 1)
    }
    return r
  })
}

// Pide un JSON por HTTP reutilizando la conexión.
export async function pedirJson(url, opciones = {}) {
  const r = await abrirRespuesta(url, opciones)
  const chunks = []
  for await (const c of r.stream) chunks.push(c)
  const body = Buffer.concat(chunks)
  let data = null
  try {
    data = JSON.parse(body.toString("utf8"))
  } catch {}
  return { status: r.status, headers: r.headers, data, body }
}

async function descargarRango(url, headers, inicio, fin, timeout) {
  const r = await abrirRespuesta(url, {
    method: "GET",
    headers: { ...headers, Range: `bytes=${inicio}-${fin}` },
    timeout
  })
  if (r.status !== 206 && r.status !== 200) {
    r.stream.resume()
    throw new Error(`descarga HTTP ${r.status}`)
  }
  const chunks = []
  for await (const c of r.stream) chunks.push(c)
  const buf = Buffer.concat(chunks)
  // Si el servidor ignoro el Range y devolvio todo, cortamos el tramo pedido.
  if (r.status === 200 && buf.length > fin - inicio + 1) {
    return buf.subarray(inicio, fin + 1)
  }
  return buf
}

async function descargarSimple(url, destino, headers, timeout, minimo) {
  const r = await abrirRespuesta(url, { method: "GET", headers, timeout })
  if (r.status < 200 || r.status >= 300) {
    const chunks = []
    for await (const c of r.stream) chunks.push(c)
    let msg = `HTTP ${r.status}`
    try {
      const j = JSON.parse(Buffer.concat(chunks).toString("utf8"))
      msg = j?.message || j?.error?.message || msg
    } catch {}
    throw new Error(msg)
  }
  await pipeline(r.stream, fs.createWriteStream(destino))
  const tamano = fs.existsSync(destino) ? fs.statSync(destino).size : 0
  if (tamano < (minimo || 0)) throw new Error("archivo vacio o demasiado chico")
  return destino
}

// Descarga una URL a disco. Si el servidor soporta Range, baja en varios
// bloques en paralelo (mas rapido para archivos pesados). Si no, hace un
// GET simple con stream. Devuelve la ruta del archivo.
export async function descargarArchivo(url, destino, opciones = {}) {
  const headers = opciones.headers || {}
  const timeout = opciones.timeout || 180000
  const minimo = opciones.minimo || 0

  // Intentar conocer el tamaño y si hay soporte de rangos.
  let tamano = null
  let rangos = false
  try {
    const head = await abrirRespuesta(url, { method: "HEAD", headers, timeout: 30000 })
    if (head.status >= 200 && head.status < 300) {
      const cl = head.headers["content-length"]
      if (cl) tamano = Number(cl)
      rangos = /bytes/i.test(String(head.headers["accept-ranges"] || ""))
    }
    head.stream.resume()
  } catch {}

  if (!tamano || !rangos || tamano < 1024 * 1024) {
    return descargarSimple(url, destino, headers, timeout, minimo)
  }

  const cantidadBloques = Math.min(8, Math.max(2, Math.ceil(tamano / (2 * 1024 * 1024))))
  const tamanoBloque = Math.ceil(tamano / cantidadBloques)
  const bloques = []
  for (let i = 0; i < cantidadBloques; i++) {
    const inicio = i * tamanoBloque
    const fin = Math.min(tamano - 1, (i + 1) * tamanoBloque - 1)
    if (inicio < tamano) bloques.push({ inicio, fin })
  }

  const fd = fs.openSync(destino, "w")
  try {
    fs.ftruncateSync(fd, tamano)
  } catch {}
  const cola = [...bloques]
  const trabajadores = Math.min(4, cola.length)
  const correr = async () => {
    while (cola.length > 0) {
      const { inicio, fin } = cola.shift()
      const buf = await descargarRango(url, headers, inicio, fin, timeout)
      fs.writeSync(fd, buf, 0, buf.length, inicio)
    }
  }
  try {
    await Promise.all(Array.from({ length: trabajadores }, () => correr()))
  } finally {
    try { fs.closeSync(fd) } catch {}
  }

  const real = fs.existsSync(destino) ? fs.statSync(destino).size : 0
  if (real !== tamano) {
    try { fs.rmSync(destino, { force: true }) } catch {}
    throw new Error("descarga incompleta")
  }
  if (real < (minimo || 0)) {
    try { fs.rmSync(destino, { force: true }) } catch {}
    throw new Error("archivo vacio o demasiado chico")
  }
  return destino
}
