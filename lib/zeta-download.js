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
        timeout: opciones.timeout === undefined ? 60000 : opciones.timeout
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
    req.on("timeout", () => req.destroy(new Error(opciones.timeoutMessage || "timeout")))
    req.on("error", reject)
    if (typeof opciones.onRequest === "function") { try { opciones.onRequest(req) } catch {} }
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

async function descargarRango(url, headers, inicio, fin, timeout, alDato) {
  const r = await abrirRespuesta(url, {
    method: "GET",
    headers: { ...headers, Range: `bytes=${inicio}-${fin}` },
    timeout
  })
  if (r.status !== 206 && r.status !== 200) {
    r.stream.resume()
    throw new Error(`descarga HTTP ${r.status}`)
  }
  if (typeof alDato === "function") {
    r.stream.on("data", (c) => { try { alDato(c.length) } catch {} })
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

async function descargarSimple(url, destino, headers, timeout, minimo, progreso) {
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
  if (typeof progreso === "function") {
    const total = Number(r.headers["content-length"] || 0) || 0
    let recibido = 0
    r.stream.on("data", (c) => {
      recibido += c.length
      try { progreso(recibido, total) } catch {}
    })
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
  const progreso = typeof opciones.progreso === "function" ? opciones.progreso : null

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
    return descargarSimple(url, destino, headers, timeout, minimo, progreso)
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
  let recibido = 0
  const alDato = progreso
    ? (n) => {
        recibido = Math.min(tamano, recibido + n)
        try { progreso(recibido, tamano) } catch {}
      }
    : null
  const correr = async () => {
    while (cola.length > 0) {
      const { inicio, fin } = cola.shift()
      const buf = await descargarRango(url, headers, inicio, fin, timeout, alDato)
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

// Descarga en UNA sola peticion GET, directo a disco mientras llegan los bytes
// (stream: no espera el archivo completo en memoria ni en el otro servidor).
// Controla tres cosas por separado:
// - primerByteTimeout: cuanto se espera a que empiece a salir el primer byte
//   (Render dormido o preparando el archivo puede tardar minutos).
// - inactividadTimeout: si ya empezo y pasan X ms sin recibir nada, corta.
// - latido cada 15s: loguea que sigue esperando y en que etapa esta.
// opciones: { headers, primerByteTimeout, inactividadTimeout, minimo, progreso,
//             log(texto), etiqueta, nombreError }
export async function descargarStream(url, destino, opciones = {}) {
  const headers = opciones.headers || {}
  const primerByteMs = Number(opciones.primerByteTimeout) > 0 ? Number(opciones.primerByteTimeout) : 300000
  const inactividadMs = Number(opciones.inactividadTimeout) > 0 ? Number(opciones.inactividadTimeout) : 60000
  const minimo = opciones.minimo || 0
  const progreso = typeof opciones.progreso === "function" ? opciones.progreso : null
  const etiqueta = opciones.etiqueta || "la API"
  const log = typeof opciones.log === "function" ? opciones.log : (t) => console.log(`[${etiqueta}] ${t}`)
  const nombreError = opciones.nombreError || etiqueta
  const t0 = Date.now()
  const seg = () => Math.round((Date.now() - t0) / 1000)

  let peticion = null
  let stream = null
  let tipoCorte = ""
  const cortar = (tipo) => {
    if (tipoCorte) return
    tipoCorte = tipo
    try {
      if (stream) stream.destroy(new Error(tipo))
      else if (peticion) peticion.destroy(new Error(tipo))
    } catch {}
  }

  // Latido mientras todavia no llego ningun dato.
  const latido = setInterval(() => {
    log(`esperando a ${etiqueta}... ${seg()}s (todavía sin datos)`)
  }, 15000)
  const cortePrimerByte = setTimeout(() => cortar("primerByte"), primerByteMs)

  let r
  try {
    r = await abrirRespuesta(url, {
      method: "GET",
      headers,
      timeout: 0,
      onRequest: (req) => { peticion = req }
    })
  } catch (e) {
    clearInterval(latido)
    clearTimeout(cortePrimerByte)
    if (tipoCorte === "primerByte") {
      throw new Error(`PRIMER_BYTE_TIMEOUT (${nombreError} no empezó a mandar datos en ${Math.round(primerByteMs / 1000)}s)`)
    }
    throw e
  }
  stream = r.stream
  const status = r.status
  const contentType = String(r.headers["content-type"] || "")
  log(`${etiqueta} respondió: status ${status}, content-type ${contentType || "(sin dato)"}`)

  if (status < 200 || status >= 300) {
    clearInterval(latido)
    clearTimeout(cortePrimerByte)
    const chunks = []
    for await (const c of stream) chunks.push(c)
    const texto = Buffer.concat(chunks).toString("utf8")
    let detalle = `HTTP ${status}`
    try {
      const j = JSON.parse(texto)
      detalle = j?.message || j?.error?.message || (typeof j?.error === "string" ? j.error : "") || detalle
    } catch {
      const limpio = texto.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 140)
      if (limpio && !/^<!doctype|^<html/i.test(limpio)) detalle = `${detalle}: ${limpio}`
    }
    const error = new Error(`${etiqueta} devolvio un error en lugar del archivo: ${detalle}`)
    if (status >= 400 && status < 500) error.noReintentar = true
    throw error
  }

  const total = Number(r.headers["content-length"] || 0) || 0
  let recibido = 0
  let primerDato = false
  let timerInactividad = null
  const reiniciarInactividad = () => {
    if (timerInactividad) clearTimeout(timerInactividad)
    timerInactividad = setTimeout(() => cortar("inactividad"), inactividadMs)
  }

  const ws = fs.createWriteStream(destino)
  try {
    await new Promise((resolve, reject) => {
      let terminado = false
      const limpiar = () => {
        if (timerInactividad) clearTimeout(timerInactividad)
        clearInterval(latido)
        clearTimeout(cortePrimerByte)
      }
      const fallar = (err) => {
        if (terminado) return
        terminado = true
        limpiar()
        try { ws.destroy() } catch {}
        reject(err)
      }
      stream.on("data", (c) => {
        if (!primerDato) {
          primerDato = true
          clearInterval(latido)
          clearTimeout(cortePrimerByte)
          log(`primer byte recibido a los ${seg()}s, empezando descarga`)
        }
        recibido += c.length
        reiniciarInactividad()
        if (progreso) { try { progreso(recibido, total) } catch {} }
      })
      stream.on("error", (e) => fallar(e || new Error("stream error")))
      stream.on("aborted", () => fallar(new Error("conexión cortada antes de terminar")))
      stream.on("close", () => {
        if (!terminado && !ws.writableFinished) fallar(new Error("conexión cortada antes de terminar"))
      })
      ws.on("error", (e) => fallar(e))
      ws.on("finish", () => {
        if (terminado) return
        terminado = true
        limpiar()
        resolve()
      })
      stream.pipe(ws)
    })
  } catch (e) {
    if (timerInactividad) clearTimeout(timerInactividad)
    clearInterval(latido)
    clearTimeout(cortePrimerByte)
    try { ws.destroy() } catch {}
    try { fs.rmSync(destino, { force: true }) } catch {}
    if (tipoCorte === "primerByte") {
      throw new Error(`PRIMER_BYTE_TIMEOUT (${nombreError} no empezó a mandar datos en ${Math.round(primerByteMs / 1000)}s)`)
    }
    if (tipoCorte === "inactividad") {
      throw new Error(`INACTIVIDAD_${Math.round(inactividadMs / 1000)}S (${nombreError} dejó de mandar datos por ${Math.round(inactividadMs / 1000)}s)`)
    }
    throw e
  }

  const tamano = fs.existsSync(destino) ? fs.statSync(destino).size : 0
  if (tamano < (minimo || 1)) {
    try { fs.rmSync(destino, { force: true }) } catch {}
    throw new Error(`${etiqueta} archivo vacio o demasiado chico (${tamano} bytes)`)
  }
  return destino
}
