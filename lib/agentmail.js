/**
 * Adaptador de AgentMail para ZENITH.
 *
 * - Import seguro: no crea clientes, no lee claves y no hace red al importarse.
 * - El cliente se inyecta (`crearAdaptadorAgentmail({ client })`) para poder
 *   probar todo sin conexion con un SDK falso.
 * - La fabrica real (`crearAdaptadorAgentmailDesdeEntorno`) exige
 *   AGENTMAIL_API_KEY en el entorno e instancia AgentMailClient de `agentmail`.
 * - Ningun correo sale solo: todo envio o respuesta necesita aprobacion humana
 *   explicita (`{ aprobado: true, aprobadoPor: "..." }`).
 */

const CLIENT_ID_BANDEJA = "zenith-bot-bandeja-v1"
const ESTADO_PENDIENTE = "pendiente_aprobacion"

function textoLimpio(valor) {
  return typeof valor === "string" ? valor.trim() : ""
}

function normalizarDireccion(valor) {
  if (typeof valor === "string") return valor.trim().toLowerCase()
  if (valor && typeof valor === "object") {
    return textoLimpio(valor.email || valor.address || valor.direccion).toLowerCase()
  }
  return ""
}

function esAprobacionValida(aprobacion) {
  if (!aprobacion || typeof aprobacion !== "object") return false
  if (aprobacion.aprobado !== true) return false
  return textoLimpio(aprobacion.aprobadoPor).length > 0
}

export function crearAdaptadorAgentmail({ client, inboxId = null, guardarInboxId = null, alFallar = null } = {}) {
  if (!client || typeof client !== "object") {
    throw new Error("AgentMail: falta el cliente (client)")
  }

  let idBandeja = textoLimpio(inboxId) || null
  let creacionEnCurso = null
  const eventosVistos = new Set()
  const pendientes = new Map()

  function avisarFallo(error) {
    if (typeof alFallar === "function") {
      try { alFallar(error) } catch (_) {}
    }
  }

  async function obtenerBandeja() {
    if (idBandeja) return idBandeja
    if (!creacionEnCurso) {
      creacionEnCurso = (async () => {
        const bandeja = await client.inboxes.create({ clientId: CLIENT_ID_BANDEJA })
        const id = textoLimpio(bandeja?.inboxId || bandeja?.inbox_id || bandeja?.address)
        if (!id) throw new Error("AgentMail: la bandeja creada no trajo inboxId")
        idBandeja = id
        if (typeof guardarInboxId === "function") {
          try { await guardarInboxId(id) } catch (error) { avisarFallo(error) }
        }
        return id
      })().finally(() => { creacionEnCurso = null })
    }
    return creacionEnCurso
  }

  async function enviar({ to, subject, text, html } = {}, aprobacion) {
    if (!esAprobacionValida(aprobacion)) {
      return { enviado: false, motivo: "sin_aprobacion" }
    }
    const destinatarios = Array.isArray(to) ? to.map(textoLimpio).filter(Boolean) : textoLimpio(to)
    const cuerpo = textoLimpio(text)
    if (!destinatarios || (Array.isArray(destinatarios) && destinatarios.length === 0)) {
      return { enviado: false, motivo: "sin_destinatario" }
    }
    if (!cuerpo) return { enviado: false, motivo: "sin_texto" }

    const bandeja = await obtenerBandeja()
    const solicitud = { to: destinatarios, subject: textoLimpio(subject), text: cuerpo }
    if (typeof html === "string" && html.trim()) solicitud.html = html
    const respuesta = await client.inboxes.messages.send(bandeja, solicitud)
    return {
      enviado: true,
      bandeja,
      messageId: respuesta?.messageId ?? respuesta?.message_id ?? null,
      threadId: respuesta?.threadId ?? respuesta?.thread_id ?? null,
      respuesta,
    }
  }

  async function responder(messageId, { text, html } = {}, aprobacion) {
    if (!esAprobacionValida(aprobacion)) {
      return { enviado: false, motivo: "sin_aprobacion" }
    }
    const idMensaje = textoLimpio(messageId)
    if (!idMensaje) return { enviado: false, motivo: "sin_mensaje" }
    const cuerpo = textoLimpio(text)
    if (!cuerpo) return { enviado: false, motivo: "sin_texto" }

    const bandeja = await obtenerBandeja()
    const solicitud = { text: cuerpo }
    if (typeof html === "string" && html.trim()) solicitud.html = html
    const respuesta = await client.inboxes.messages.reply(bandeja, idMensaje, solicitud)
    const borrador = pendientes.get(idMensaje)
    if (borrador) {
      borrador.estado = "respondido"
      borrador.respondidoEn = new Date().toISOString()
      pendientes.delete(idMensaje)
    }
    return {
      enviado: true,
      bandeja,
      messageId: respuesta?.messageId ?? respuesta?.message_id ?? null,
      threadId: respuesta?.threadId ?? respuesta?.thread_id ?? null,
      respuesta,
    }
  }

  /**
   * Procesa un evento entrante ya autenticado (WebSocket del SDK o webhook
   * verificado). Primero valida el sobre sin tocar el contenido; luego mira
   * la bandeja, deduplica por eventId, descarta auto-correo y guarda un
   * borrador pendiente de aprobacion humana. Nunca responde solo.
   */
  async function manejarEvento(entrante) {
    if (!entrante || typeof entrante !== "object") {
      return { atendido: false, motivo: "evento_invalido" }
    }
    if (entrante.type !== "event" || entrante.eventType !== "message.received") {
      return { atendido: false, motivo: "evento_ignorado" }
    }

    const bandeja = await obtenerBandeja()
    const bandejaNormal = normalizarDireccion(bandeja)
    if (normalizarDireccion(entrante.inboxId) !== bandejaNormal) {
      return { atendido: false, motivo: "otra_bandeja" }
    }

    const idEvento = textoLimpio(entrante.eventId ?? entrante.event_id ?? entrante.id)
    if (!idEvento) return { atendido: false, motivo: "sin_id_evento" }
    if (eventosVistos.has(idEvento)) {
      return { atendido: false, motivo: "duplicado" }
    }
    eventosVistos.add(idEvento)

    const mensaje = entrante.message
    if (!mensaje || typeof mensaje !== "object") {
      return { atendido: false, motivo: "sin_mensaje" }
    }
    const idMensaje = textoLimpio(mensaje.messageId ?? mensaje.message_id)
    if (!idMensaje) return { atendido: false, motivo: "sin_id_mensaje" }

    const remitente = normalizarDireccion(mensaje.from)
    const autoCorreo = remitente && (remitente === bandejaNormal || remitente === normalizarDireccion(mensaje.inboxId))
    if (!remitente || autoCorreo) {
      return { atendido: false, motivo: autoCorreo ? "auto_correo" : "sin_remitente" }
    }

    if (pendientes.has(idMensaje)) {
      return { atendido: false, motivo: "duplicado" }
    }

    // El texto del remitente es dato no confiable: se guarda tal cual, sin ejecutar ni interpretar.
    const borrador = {
      eventId: idEvento,
      messageId: idMensaje,
      threadId: mensaje.threadId ?? mensaje.thread_id ?? null,
      inboxId: bandeja,
      de: remitente,
      asunto: textoLimpio(mensaje.subject),
      textoEntrante: typeof mensaje.text === "string" ? mensaje.text : (typeof mensaje.extractedText === "string" ? mensaje.extractedText : ""),
      estado: ESTADO_PENDIENTE,
      confiable: false,
      recibidoEn: new Date().toISOString(),
      borradorRespuesta: "",
    }
    pendientes.set(idMensaje, borrador)
    return { atendido: true, borrador }
  }

  function listarPendientes() {
    return Array.from(pendientes.values()).map((p) => ({ ...p }))
  }

  async function responderPendiente(messageId, texto, aprobacion) {
    const borrador = pendientes.get(textoLimpio(messageId))
    if (!borrador) return { enviado: false, motivo: "no_pendiente" }
    return responder(borrador.messageId, { text: texto }, aprobacion)
  }

  async function conectarSocket() {
    const bandeja = await obtenerBandeja()
    const socket = await client.websockets.connect()
    socket.on("message", (evento) => {
      manejarEvento(evento).catch(avisarFallo)
    })
    if (typeof socket.on === "function") {
      socket.on("error", avisarFallo)
    }
    if (typeof socket.waitForOpen === "function") await socket.waitForOpen()
    if (typeof socket.sendSubscribe === "function") {
      socket.sendSubscribe({ type: "subscribe", inboxIds: [bandeja], eventTypes: ["message.received"] })
    }
    return socket
  }

  return {
    obtenerBandeja,
    enviar,
    responder,
    manejarEvento,
    listarPendientes,
    responderPendiente,
    conectarSocket,
  }
}

export async function crearClienteAgentmailDesdeEntorno(env = process.env) {
  const clave = textoLimpio(env?.AGENTMAIL_API_KEY)
  if (!clave) throw new Error("AgentMail: falta AGENTMAIL_API_KEY en el entorno")
  const modulo = await import("agentmail")
  const AgentMailClient = modulo.AgentMailClient
  if (typeof AgentMailClient !== "function") {
    throw new Error("AgentMail: el SDK no exporta AgentMailClient")
  }
  return new AgentMailClient({ apiKey: clave })
}

export async function crearAdaptadorAgentmailDesdeEntorno(opciones = {}) {
  const client = await crearClienteAgentmailDesdeEntorno(opciones.env)
  return crearAdaptadorAgentmail({ ...opciones, client })
}