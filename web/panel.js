import http from "http"
import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"
import { obtenerDB, guardarDB, ajustesGrupo } from "../lib/db.js"
import subbots from "../lib/subbotManager.js"

const __filename = fileURLToPath(import.meta.url)
const RAIZ = path.dirname(path.dirname(__filename))
const WEB_DIR = path.join(RAIZ, "web")
const STATE_FILE = path.join(WEB_DIR, "panel-state.json")
const PANEL_PASS = "erza-2026"
const MAX_SUBBOTS = 30
let getSockFn = () => null
let getComandosFn = () => []
let servidor = null
let inicioMs = Date.now()

function cargarEstado() {
  try {
    if (!fs.existsSync(STATE_FILE)) return { comandosOff: [], gruposOff: {} }
    const raw = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"))
    return {
      comandosOff: Array.isArray(raw?.comandosOff) ? raw.comandosOff.map((c) => String(c).toLowerCase()) : [],
      gruposOff: raw?.gruposOff && typeof raw.gruposOff === "object" ? raw.gruposOff : {}
    }
  } catch {
    return { comandosOff: [], gruposOff: {} }
  }
}

function guardarEstado(estado) {
  try {
    fs.mkdirSync(WEB_DIR, { recursive: true })
    fs.writeFileSync(STATE_FILE, JSON.stringify(estado, null, 2), "utf8")
  } catch {}
}

function sincronizarEstadoADb() {
  const estado = cargarEstado()
  try {
    const db = obtenerDB()
    if (!Array.isArray(db.settings.comandosOff)) db.settings.comandosOff = []
    const set = new Set(db.settings.comandosOff.map((c) => String(c).toLowerCase()))
    for (const c of estado.comandosOff) set.add(c)
    db.settings.comandosOff = [...set]
    for (const [gid, off] of Object.entries(estado.gruposOff)) {
      const g = ajustesGrupo(gid)
      g.botOff = Boolean(off)
    }
    guardarDB()
  } catch {}
}

function mascararNumero(num) {
  const n = String(num || "").replace(/[^0-9]/g, "")
  if (n.length <= 8) return n
  return n.slice(0, 5) + "****" + n.slice(-3)
}

function formatearUptime(seg) {
  if (seg < 60) return seg + "s"
  const h = Math.floor(seg / 3600)
  const m = Math.floor((seg % 3600) / 60)
  if (h > 0) return h + "h " + m + "m"
  return m + "m"
}

function leerBody(req) {
  return new Promise((resolve) => {
    let data = ""
    req.on("data", (c) => { data += c; if (data.length > 1e6) req.destroy() })
    req.on("end", () => {
      try { resolve(JSON.parse(data || "{}")) } catch { resolve({}) }
    })
    req.on("error", () => resolve({}))
  })
}

function responder(res, status, obj, extraHeaders = {}) {
  const body = JSON.stringify(obj)
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type,x-panel-pass",
    ...extraHeaders
  })
  res.end(body)
}

function esAdmin(req, body) {
  const clave = (body && body.pass) || req.headers["x-panel-pass"] || ""
  return String(clave) === PANEL_PASS
}

const rateLimitMap = new Map()
function rateLimitOk(ip) {
  const ahora = Date.now()
  const ventana = 2 * 60 * 1000
  let lista = rateLimitMap.get(ip) || []
  lista = lista.filter((t) => ahora - t < ventana)
  if (lista.length >= 3) {
    rateLimitMap.set(ip, lista)
    return false
  }
  lista.push(ahora)
  rateLimitMap.set(ip, lista)
  return true
}

function getSock() {
  try { return typeof getSockFn === "function" ? getSockFn() : getSockFn } catch { return null }
}

async function apiStatus(req, res) {
  const sock = getSock()
  const botPrincipalOnline = Boolean(sock && sock.user)
  const lista = subbots.listar()
  const conectados = subbots.conectados()
  const ahora = Date.now()
  const subbotsPublicos = lista.map((e, idx) => {
    const desde = e.desde || ahora
    return {
      index: idx,
      numero: mascararNumero(e.numero),
      estado: e.conectado ? "Conectado" : "Reconectando",
      conectado: Boolean(e.conectado),
      conectadoDesde: desde,
      uptimeSeg: Math.floor((ahora - desde) / 1000)
    }
  })
  responder(res, 200, {
    botPrincipal: botPrincipalOnline ? "Online" : "Offline",
    totalSubbots: conectados,
    maxSubbots: MAX_SUBBOTS,
    uptimeSeg: Math.floor((Date.now() - inicioMs) / 1000),
    ramMB: Math.round(process.memoryUsage().rss / 1024 / 1024),
    subbots: subbotsPublicos
  })
}

async function apiPair(req, res) {
  const ip = req.socket?.remoteAddress || "unknown"
  if (!rateLimitOk(ip)) {
    responder(res, 429, { ok: false, error: "Demasiadas solicitudes. Esperá 2 minutos." })
    return
  }
  const body = await leerBody(req)
  const numero = String(body.number || body.numero || "").replace(/[^0-9]/g, "")
  if (!/^\d{10,15}$/.test(numero)) {
    responder(res, 400, { ok: false, error: "Número inválido (usá código de país, sin +)" })
    return
  }
  const sock = getSock()
  if (!sock) {
    responder(res, 503, { ok: false, error: "Bot principal no conectado" })
    return
  }
  try {
    const resultado = await subbots.crear(numero, {
      sock,
      jid: numero + "@s.whatsapp.net",
      modoQr: false,
      dueno: ""
    })
    if (resultado?.codigo) {
      responder(res, 200, { ok: true, code: resultado.codigo, vence: resultado.vence })
    } else if (resultado?.yaVinculado) {
      responder(res, 200, { ok: true, code: null, yaVinculado: true, mensaje: "El sub-bot ya estaba vinculado" })
    } else if (resultado?.qr) {
      responder(res, 200, { ok: true, qr: resultado.qr })
    } else {
      responder(res, 200, { ok: true, resultado })
    }
  } catch (error) {
    responder(res, 400, { ok: false, error: String(error?.message || error) })
  }
}

async function apiSessionAction(req, res) {
  const body = await leerBody(req)
  if (!esAdmin(req, body)) {
    responder(res, 401, { ok: false, error: "Clave de administrador inválida" })
    return
  }
  const action = String(body.action || "").toLowerCase()
  const item = subbots.listar()[Number(body.index)]
  const id = String(item?.numero || body.numero || "").replace(/[^0-9]/g, "")
  if (!/^\d{10,15}$/.test(id)) {
    responder(res, 400, { ok: false, error: "ID/número inválido" })
    return
  }
  const sock = getSock()
  try {
    if (action === "delete" || action === "eliminar") {
      const r = await subbots.eliminar(id)
      responder(res, 200, { ok: true, resultado: r })
    } else if (action === "stop" || action === "pausar" || action === "detener") {
      const r = await subbots.detener(id)
      responder(res, 200, { ok: true, resultado: r })
    } else if (action === "restart" || action === "reconectar") {
      try { await subbots.detener(id) } catch {}
      await new Promise((r) => setTimeout(r, 500))
      const r = await subbots.crear(id, { sock, jid: id + "@s.whatsapp.net", modoQr: false })
      responder(res, 200, { ok: true, resultado: r })
    } else {
      responder(res, 400, { ok: false, error: "Acción desconocida" })
    }
  } catch (error) {
    responder(res, 400, { ok: false, error: String(error?.message || error) })
  }
}

async function apiCommandsGet(req, res) {
  try {
    sincronizarEstadoADb()
    const db = obtenerDB()
    const disabled = Array.isArray(db.settings.comandosOff) ? db.settings.comandosOff : []
    responder(res, 200, { commands: (typeof getComandosFn === "function" ? getComandosFn() : []), disabled })
  } catch (error) {
    responder(res, 500, { ok: false, error: String(error?.message || error) })
  }
}

async function apiCommandsToggle(req, res) {
  const body = await leerBody(req)
  if (!esAdmin(req, body)) {
    responder(res, 401, { ok: false, error: "Clave de administrador inválida" })
    return
  }
  const comando = String(body.command || body.comando || "").toLowerCase().replace(/^[#$%/&.!?;]+/, "").trim()
  const enabled = body.enabled !== undefined ? Boolean(body.enabled) : !Boolean(body.disabled)
  if (!comando) {
    responder(res, 400, { ok: false, error: "Falta el comando" })
    return
  }
  try {
    const db = obtenerDB()
    if (!Array.isArray(db.settings.comandosOff)) db.settings.comandosOff = []
    const set = new Set(db.settings.comandosOff.map((c) => String(c).toLowerCase()))
    if (enabled) set.delete(comando)
    else set.add(comando)
    db.settings.comandosOff = [...set]
    guardarDB()
    const estado = cargarEstado()
    estado.comandosOff = db.settings.comandosOff
    guardarEstado(estado)
    responder(res, 200, { ok: true, command: comando, enabled })
  } catch (error) {
    responder(res, 500, { ok: false, error: String(error?.message || error) })
  }
}

async function apiGroupsGet(req, res) {
  const sock = getSock()
  if (!sock) {
    responder(res, 503, { ok: false, error: "Bot principal no conectado" })
    return
  }
  try {
    sincronizarEstadoADb()
    const participando = await sock.groupFetchAllParticipating()
    const db = obtenerDB()
    const grupos = Object.entries(participando || {}).map(([id, meta]) => {
      const g = (db.groups && db.groups[id]) || {}
      return {
        id,
        subject: meta?.subject || id,
        size: Array.isArray(meta?.participants) ? meta.participants.length : 0,
        botOff: Boolean(g.botOff)
      }
    })
    grupos.sort((a, b) => String(a.subject).localeCompare(String(b.subject)))
    responder(res, 200, { grupos })
  } catch (error) {
    responder(res, 500, { ok: false, error: String(error?.message || error) })
  }
}

async function apiGroupsToggle(req, res) {
  const body = await leerBody(req)
  if (!esAdmin(req, body)) {
    responder(res, 401, { ok: false, error: "Clave de administrador inválida" })
    return
  }
  const groupId = String(body.groupId || body.id || "").trim()
  if (!groupId) {
    responder(res, 400, { ok: false, error: "Falta groupId" })
    return
  }
  const enabled = body.enabled !== undefined ? Boolean(body.enabled) : !Boolean(body.disabled)
  try {
    const g = ajustesGrupo(groupId)
    g.botOff = !enabled
    guardarDB()
    const estado = cargarEstado()
    if (!estado.gruposOff || typeof estado.gruposOff !== "object") estado.gruposOff = {}
    estado.gruposOff[groupId] = g.botOff
    guardarEstado(estado)
    responder(res, 200, { ok: true, groupId, enabled })
  } catch (error) {
    responder(res, 500, { ok: false, error: String(error?.message || error) })
  }
}

async function manejarRequest(req, res) {
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type,x-panel-pass"
    })
    res.end()
    return
  }
  const urlObj = new URL(req.url, "http://" + (req.headers.host || "localhost"))
  const pathname = urlObj.pathname

  if (pathname === "/api/status" && req.method === "GET") return apiStatus(req, res)
  if (pathname === "/api/pair" && req.method === "POST") return apiPair(req, res)
  if (pathname === "/api/session/action" && req.method === "POST") return apiSessionAction(req, res)
  if (pathname === "/api/commands" && req.method === "GET") return apiCommandsGet(req, res)
  if (pathname === "/api/commands/toggle" && req.method === "POST") return apiCommandsToggle(req, res)
  if (pathname === "/api/groups" && req.method === "GET") return apiGroupsGet(req, res)
  if (pathname === "/api/groups/toggle" && req.method === "POST") return apiGroupsToggle(req, res)

  if (req.method === "GET") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" })
    res.end(HTML_PAGINA)
    return
  }
  responder(res, 404, { ok: false, error: "Not found" })
}

const HTML_PAGINA = `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>ErzaBot-MD Control Panel</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;600;700&family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>
:root { --bg:#07080A; --card:rgba(17,20,26,0.8); --border:rgba(255,255,255,0.08); --red:#FF1E42; --violet:#7C3AED; --green:#00FFA3; --text:#E6E8EC; --muted:#8A8F98; }
*{box-sizing:border-box} html,body{margin:0;padding:0;background:var(--bg);color:var(--text);font-family:'Inter',system-ui,sans-serif;min-height:100vh}
body{background-image:linear-gradient(rgba(255,255,255,0.03) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,0.03) 1px,transparent 1px);background-size:40px 40px}
a{color:var(--red);text-decoration:none}
.container{max-width:1180px;margin:0 auto;padding:24px 20px 60px}
.topbar{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:14px 18px;border:1px solid var(--border);border-radius:14px;background:var(--card);backdrop-filter:blur(12px);margin-bottom:22px}
.brand{font-family:'JetBrains Mono',monospace;font-weight:700;font-size:16px;letter-spacing:.5px}
.brand span{color:var(--red)}
.nav{display:flex;gap:6px;flex-wrap:wrap}
.nav a{padding:8px 12px;border-radius:8px;font-size:13px;color:var(--muted);border:1px solid transparent;transition:all .15s}
.nav a:hover{color:var(--text);border-color:var(--border)}
.nav a.active{color:var(--text);background:rgba(255,30,66,0.12);border-color:rgba(255,30,66,0.4)}
.grid{display:grid;gap:16px}
.grid-4{grid-template-columns:repeat(4,1fr)}
.grid-2{grid-template-columns:repeat(2,1fr)}
@media(max-width:860px){.grid-4{grid-template-columns:repeat(2,1fr)}.grid-2{grid-template-columns:1fr}}
.card{background:var(--card);border:1px solid var(--border);border-radius:14px;padding:18px;backdrop-filter:blur(12px)}
.card h3{margin:0 0 10px;font-size:13px;color:var(--muted);text-transform:uppercase;letter-spacing:1px;font-family:'JetBrains Mono',monospace}
.metric{font-size:26px;font-weight:700;font-family:'JetBrains Mono',monospace}
.metric small{font-size:12px;color:var(--muted);font-weight:400}
.badge{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;font-size:12px;font-family:'JetBrains Mono',monospace;border:1px solid var(--border)}
.badge.green{color:var(--green);border-color:rgba(0,255,163,0.4);background:rgba(0,255,163,0.08)}
.badge.yellow{color:#FFD166;border-color:rgba(255,209,102,0.4);background:rgba(255,209,102,0.08)}
.badge.red{color:var(--red);border-color:rgba(255,30,66,0.4);background:rgba(255,30,66,0.08)}
.input{width:100%;padding:12px 14px;border-radius:10px;border:1px solid var(--border);background:rgba(0,0,0,0.3);color:var(--text);font-family:'JetBrains Mono',monospace;font-size:14px}
.btn{padding:10px 16px;border-radius:10px;border:1px solid var(--border);background:rgba(255,255,255,0.04);color:var(--text);cursor:pointer;font-family:'Inter',sans-serif;font-size:14px;transition:all .15s}
.btn:hover{border-color:var(--red)}
.btn.primary{background:var(--red);border-color:var(--red);color:#fff;font-weight:600}
.btn.primary:hover{filter:brightness(1.1)}
.btn.danger{border-color:rgba(255,30,66,0.5);color:var(--red)}
.btn.ghost{background:transparent}
.codebox{font-family:'JetBrains Mono',monospace;font-size:34px;letter-spacing:6px;text-align:center;padding:18px;border-radius:12px;border:1px dashed rgba(255,30,66,0.5);background:rgba(255,30,66,0.05);margin:12px 0;user-select:all}
.table{width:100%;border-collapse:collapse}
.table th,.table td{padding:10px 12px;border-bottom:1px solid var(--border);text-align:left;font-size:13px}
.table th{color:var(--muted);font-family:'JetBrains Mono',monospace;font-size:11px;text-transform:uppercase;letter-spacing:1px}
.switch{position:relative;display:inline-block;width:40px;height:22px}
.switch input{opacity:0;width:0;height:0}
.slider{position:absolute;cursor:pointer;inset:0;background:rgba(255,255,255,0.1);border-radius:22px;transition:.2s;border:1px solid var(--border)}
.slider:before{content:"";position:absolute;height:16px;width:16px;left:2px;top:2px;background:#fff;border-radius:50%;transition:.2s}
.switch input:checked + .slider{background:var(--green);border-color:var(--green)}
.switch input:checked + .slider:before{transform:translateX(18px)}
.divider{color:var(--muted);font-family:'JetBrains Mono',monospace;font-size:12px;margin:18px 0 10px}
.footer-note{color:var(--muted);font-size:12px;margin-top:12px}
.modal-backdrop{position:fixed;inset:0;background:rgba(0,0,0,0.6);display:none;align-items:center;justify-content:center;z-index:50}
.modal{background:var(--card);border:1px solid var(--border);border-radius:14px;padding:22px;width:90%;max-width:420px;backdrop-filter:blur(12px)}
.modal h2{margin:0 0 12px;font-size:16px}
.row{display:flex;gap:10px;flex-wrap:wrap;align-items:center}
.spacer{height:14px}
.hidden{display:none !important}
.admin-only{display:none}
body.admin .admin-only{display:inline-flex}
body.admin .admin-block{display:block}
.admin-block{display:none}
.search{margin-bottom:12px}
</style>
</head>
<body>
<div class="container">
  <div class="topbar">
    <div class="brand">「 ✦ 𝐄𝐫𝐳𝐚𝐁𝐨𝐭-𝐌𝐃 // 𝐂𝐨𝐧𝐭𝐫𝐨𝐥 𝐏𝐚𝐧𝐞𝐥 ✦ 」</div>
    <div class="nav">
      <a href="/" data-route="/">Inicio</a>
      <a href="/comandos" data-route="/comandos">Comandos</a>
      <a href="/grupos" data-route="/grupos">Grupos</a>
      <a href="/soporte" data-route="/soporte">Soporte</a>
    </div>
    <div class="row"><button class="btn ghost" id="adminBtn">Admin ⚡</button></div>
  </div>

  <div id="view-home" class="view">
    <div class="grid grid-4">
      <div class="card"><h3>● 𝐒𝐲𝐬𝐭𝐞𝐦</h3><div class="metric" id="mBot">--</div><div class="footer-note">Bot principal</div></div>
      <div class="card"><h3>Sub-Bots</h3><div class="metric" id="mSubs">-- / 30</div><div class="footer-note">Activos en vivo</div></div>
      <div class="card"><h3>Uptime</h3><div class="metric" id="mUp">--</div><div class="footer-note">Servidor</div></div>
      <div class="card"><h3>RAM</h3><div class="metric" id="mRam">-- MB</div><div class="footer-note">Consumo</div></div>
    </div>
    <div class="spacer"></div>
    <div class="card">
      <h3>▸ Generador de Código de Vinculación</h3>
      <div class="row">
        <input id="pairNumber" class="input" placeholder="54911..." style="flex:1;min-width:200px" />
        <button class="btn primary" id="pairBtn">Generar Código ⚡</button>
      </div>
      <div id="codeBox" class="codebox hidden">--------</div>
      <div class="row" style="margin:8px 0">
        <button class="btn" id="copyCodeBtn">Copiar Código 📋</button>
        <span id="copyStatus" class="footer-note"></span>
      </div>
      <div class="footer-note">Guía rápida: 1) Ingresá el número con código de país. 2) Tocá Generar Código. 3) En WhatsApp: Dispositivos vinculados → Vincular con número de teléfono → pegá el código de 8 dígitos.</div>
    </div>
    <div class="spacer"></div>
    <div class="card">
      <h3>Sub-Bots Activos en Vivo (<span id="subsCount">0</span> / 30)</h3>
      <table class="table" id="subsTable">
        <thead><tr><th>Número</th><th>Estado</th><th>Conexión</th><th>Uptime</th><th class="admin-only">Acciones</th></tr></thead>
        <tbody id="subsBody"><tr><td colspan="5" style="color:var(--muted)">Cargando...</td></tr></tbody>
      </table>
    </div>
  </div>

  <div id="view-comandos" class="view hidden">
    <div class="card">
      <h3>▸ Gestor de Comandos On/Off (Global)</h3>
      <div class="footer-note">Prendé o apagá comandos del bot en tiempo real. Cuando un comando está apagado, si alguien lo usa en WhatsApp, el bot no responde nada (silencio total).</div>
      <div class="spacer"></div>
      <input id="cmdSearch" class="input search" placeholder="Buscar comando..." />
      <div class="spacer"></div>
      <div id="cmdList" class="grid grid-2"></div>
    </div>
  </div>

  <div id="view-grupos" class="view hidden">
    <div class="card">
      <h3>▸ Control por Grupo Específico</h3>
      <input id="groupSearch" class="input search" placeholder="Buscar por nombre o ID..." />
      <table class="table">
        <thead><tr><th>Grupo</th><th>ID</th><th>Miembros</th><th>Bot</th><th class="admin-only">Acción</th></tr></thead>
        <tbody id="groupsBody"><tr><td colspan="5" style="color:var(--muted)">Cargando...</td></tr></tbody>
      </table>
    </div>
  </div>

  <div id="view-soporte" class="view hidden">
    <div class="card">
      <h3>▸ Guía, Explicación y Soporte</h3>
      <p><strong>Vinculación con código de 8 dígitos:</strong> Ingresá tu número con código de país en la vista Inicio y tocá "Generar Código". En tu WhatsApp: Dispositivos vinculados → Vincular con número de teléfono → pegá el código. El código expira a los ~60 segundos; si expira, generá uno nuevo.</p>
      <p><strong>Eliminar / reconectar una sesión:</strong> Si cambiaste de teléfono o la sesión se rompió, usá el botón "Eliminar Sesión" (admin) y volvé a vincular con un código nuevo.</p>
      <p><strong>Silenciar el bot en grupos:</strong> En la vista Grupos podés apagar el bot en un grupo específico. Se guarda en disco y persiste tras reiniciar.</p>
      <p><strong>Errores comunes:</strong> Código expirado (pedí uno nuevo), límite de 4 dispositivos vinculados en WhatsApp (desvinculá uno viejo), conexión inestable (reconectá).</p>
      <p><strong>Enlaces:</strong> <a href="https://chat.whatsapp.com/HurikkSgXWbIdxH1S99MUz" target="_blank">Grupo oficial de soporte</a></p>
    </div>
  </div>
</div>

<div class="modal-backdrop" id="adminModal">
  <div class="modal">
    <h2>Clave de Administrador</h2>
    <input id="adminPass" class="input" type="password" placeholder="erza-2026" />
    <div class="spacer"></div>
    <div class="row">
      <button class="btn primary" id="adminOk">Entrar</button>
      <button class="btn" id="adminCancel">Cancelar</button>
    </div>
    <div class="footer-note">La clave se guarda en localStorage. Solo se requiere para acciones administrativas.</div>
  </div>
</div>

<script>
const $ = (s) => document.querySelector(s);
let isAdmin = localStorage.getItem('panelAdmin') === '1';
if (isAdmin) document.body.classList.add('admin');
function setAdmin(v){ isAdmin=v; if(v){localStorage.setItem('panelAdmin','1');document.body.classList.add('admin');} else {localStorage.removeItem('panelAdmin');document.body.classList.remove('admin');} }
function apiFetch(path, opts={}){ opts.headers=opts.headers||{}; if(isAdmin) opts.headers['x-panel-pass']=localStorage.getItem('panelPass')||''; return fetch(path,opts).then(r=>r.json()); }
function route(){ const p=location.pathname||'/'; document.querySelectorAll('.nav a').forEach(a=>a.classList.toggle('active', a.dataset.route===p)); document.querySelectorAll('.view').forEach(v=>v.classList.add('hidden')); const map={'/':'view-home','/comandos':'view-comandos','/grupos':'view-grupos','/soporte':'view-soporte'}; const id=map[p]||'view-home'; document.getElementById(id).classList.remove('hidden'); if(p==='/comandos') cargarComandos(); if(p==='/grupos') cargarGrupos(); }
document.addEventListener('click', (e)=>{ const a=e.target.closest('a[data-route]'); if(a){ e.preventDefault(); history.pushState({},'',a.getAttribute('href')); route(); } });
window.addEventListener('popstate', route);
document.getElementById('adminBtn').addEventListener('click', ()=>{ if(isAdmin){ if(confirm('Cerrar sesion admin?')) setAdmin(false); return;} document.getElementById('adminModal').style.display='flex'; document.getElementById('adminPass').focus(); });
document.getElementById('adminCancel').addEventListener('click', ()=>{ document.getElementById('adminModal').style.display='none'; });
document.getElementById('adminOk').addEventListener('click', ()=>{ const v=document.getElementById('adminPass').value; localStorage.setItem('panelPass',v); setAdmin(true); document.getElementById('adminModal').style.display='none'; });

function formatearUptimeSeg(s){ if(s<60) return s+'s'; const h=Math.floor(s/3600); const m=Math.floor((s%3600)/60); if(h>0) return h+'h '+m+'m'; return m+'m'; }
async function cargarStatus(){
  try{
    const d = await fetch('/api/status').then(r=>r.json());
    document.getElementById('mBot').textContent = (d.botPrincipal==='Online'?'Online 🟢':'Offline 🔴');
    document.getElementById('mSubs').textContent = d.totalSubbots + ' / ' + d.maxSubbots;
    document.getElementById('mUp').textContent = formatearUptimeSeg(d.uptimeSeg);
    document.getElementById('mRam').textContent = d.ramMB + ' MB';
    document.getElementById('subsCount').textContent = d.totalSubbots;
    const tbody = document.getElementById('subsBody');
    if(!d.subbots || d.subbots.length===0){ tbody.innerHTML='<tr><td colspan="5" style="color:var(--muted)">Sin sub-bots conectados</td></tr>'; return; }
    tbody.innerHTML = d.subbots.map(s => {
      const badge = s.conectado ? '<span class="badge green">● Conectado</span>' : '<span class="badge yellow">◌ Reconectando</span>';
      const connTime = new Date(s.conectadoDesde).toLocaleTimeString('es-AR');
      const acciones = isAdmin ? '<button class="btn" data-action="restart" data-idx="'+s.index+'">Reconectar</button> <button class="btn" data-action="stop" data-idx="'+s.index+'">Pausar</button> <button class="btn danger" data-action="delete" data-idx="'+s.index+'">Eliminar</button>' : '';
      return '<tr><td class="mono">'+s.numero+'</td><td>'+badge+'</td><td>'+connTime+'</td><td class="mono" data-since="'+s.conectadoDesde+'">'+formatearUptimeSeg(s.uptimeSeg)+'</td><td class="admin-only">'+acciones+'</td></tr>';
    }).join('');
    tbody.querySelectorAll('button[data-action]').forEach(btn=>{
      btn.addEventListener('click', async ()=>{
        const action=btn.dataset.action; const idx=btn.dataset.idx; const pass=localStorage.getItem('panelPass')||'';
        await fetch('/api/session/action',{method:'POST',headers:{'Content-Type':'application/json','x-panel-pass':pass},body:JSON.stringify({action,index:idx,pass})});
        cargarStatus();
      });
    });
  }catch(e){console.error(e);}
}
async function copiarCodigo(){
  const box=document.getElementById('codeBox');
  const code=(box.textContent||'').trim();
  if(!code || code==='--------' || code==='YA VINCULADO') return;
  try { await navigator.clipboard.writeText(code); }
  catch(e){ try { const r=document.createRange(); r.selectNode(box); window.getSelection().removeAllRanges(); window.getSelection().addRange(r); document.execCommand('copy'); window.getSelection().removeAllRanges(); } catch {} }
  const st=document.getElementById('copyStatus');
  if(st){ st.textContent='✓ Código copiado'; setTimeout(()=>{ if(st.textContent==='✓ Código copiado') st.textContent=''; },2000); }
}
document.getElementById('codeBox').addEventListener('click', copiarCodigo);
document.getElementById('copyCodeBtn').addEventListener('click', copiarCodigo);
document.getElementById('pairBtn').addEventListener('click', async ()=>{
  const number=document.getElementById('pairNumber').value.trim();
  const pass=localStorage.getItem('panelPass')||'';
  const res=await fetch('/api/pair',{method:'POST',headers:{'Content-Type':'application/json','x-panel-pass':pass},body:JSON.stringify({number,pass})});
  const d=await res.json();
  const box=document.getElementById('codeBox');
  if(d.code){ box.textContent=d.code; box.classList.remove('hidden'); }
  else if(d.yaVinculado){ box.textContent='YA VINCULADO'; box.classList.remove('hidden'); }
  else { box.textContent=d.error||'Sin código'; box.classList.remove('hidden'); }
});
setInterval(()=>{ document.querySelectorAll('td[data-since]').forEach(td=>{ const since=parseInt(td.dataset.since,10); const seg=Math.floor((Date.now()-since)/1000); td.textContent=formatearUptimeSeg(seg); }); },1000);

async function cargarComandos(){
  try{
    const d=await fetch('/api/commands').then(r=>r.json());
    const disabled=new Set((d.disabled||[]).map(x=>String(x).toLowerCase()));
    const cmds=Array.isArray(d.commands)?d.commands.map(x=>String(x)): [];
    const q=(document.getElementById('cmdSearch')?.value||'').toLowerCase();
    const filtrados=cmds.filter(c=>c.toLowerCase().includes(q)).sort();
    const cont=document.getElementById('cmdList');
    cont.innerHTML=filtrados.map(c=>{
      const name=c.replace(/^#/,'');
      const isOn=!disabled.has(name.toLowerCase());
      return '<div class="card"><div class="row" style="justify-content:space-between"><div><strong class="mono">#'+name+'</strong></div><label class="switch"><input type="checkbox" '+(isOn?'checked':'')+' data-cmd="'+name+'" /><span class="slider"></span></label></div></div>';
    }).join('');
    cont.querySelectorAll('input[data-cmd]').forEach(inp=>{
      inp.addEventListener('change', async ()=>{
        const cmd=inp.dataset.cmd; const enabled=inp.checked; const pass=localStorage.getItem('panelPass')||'';
        await fetch('/api/commands/toggle',{method:'POST',headers:{'Content-Type':'application/json','x-panel-pass':pass},body:JSON.stringify({command:cmd,enabled,pass})});
      });
    });
  }catch(e){console.error(e);}
}
async function cargarGrupos(){
  try{
    const d=await fetch('/api/groups').then(r=>r.json());
    const tbody=document.getElementById('groupsBody');
    if(!d.grupos||d.grupos.length===0){ tbody.innerHTML='<tr><td colspan="5" style="color:var(--muted)">Sin grupos o bot no conectado</td></tr>'; return; }
    const q=(document.getElementById('groupSearch').value||'').toLowerCase();
    const filtrados=d.grupos.filter(g=>(g.subject||'').toLowerCase().includes(q)||(g.id||'').toLowerCase().includes(q));
    tbody.innerHTML=filtrados.map(g=>{
      const checked=!g.botOff?'checked':'';
      const toggle=isAdmin?'<label class="switch"><input type="checkbox" '+checked+' data-gid="'+g.id+'" /><span class="slider"></span></label>':'<span style="color:var(--muted)">—</span>';
      return '<tr><td>'+g.subject+'</td><td class="mono" style="font-size:11px">'+g.id+'</td><td>'+g.size+'</td><td>'+(g.botOff?'<span class="badge red">Pausado</span>':'<span class="badge green">Activo</span>')+'</td><td class="admin-only">'+toggle+'</td></tr>';
    }).join('');
    tbody.querySelectorAll('input[data-gid]').forEach(inp=>{
      inp.addEventListener('change', async ()=>{
        const gid=inp.dataset.gid; const enabled=inp.checked; const pass=localStorage.getItem('panelPass')||'';
        await fetch('/api/groups/toggle',{method:'POST',headers:{'Content-Type':'application/json','x-panel-pass':pass},body:JSON.stringify({groupId:gid,enabled,pass})});
        cargarGrupos();
      });
    });
  }catch(e){console.error(e);}
}
document.getElementById('groupSearch').addEventListener('input', cargarGrupos);
const cmdSearchEl=document.getElementById('cmdSearch'); if(cmdSearchEl) cmdSearchEl.addEventListener('input', cargarComandos);
route();
cargarStatus();
setInterval(cargarStatus, 5000);
</script>
</body>
</html>`;

export function iniciarPanelWeb(sockProvider, comandosProvider) {
  getSockFn = sockProvider
  if (typeof comandosProvider === "function") getComandosFn = comandosProvider
  sincronizarEstadoADb()
  if (servidor) return servidor
  const port = Number(process.env.SERVER_PORT || 3019)
  servidor = http.createServer((req, res) => {
    manejarRequest(req, res).catch((error) => {
      try { responder(res, 500, { ok: false, error: String(error?.message || error) }) } catch {}
    })
  })
  servidor.listen(port, "0.0.0.0", () => {
    console.log("[PANEL WEB] escuchando en http://0.0.0.0:" + port)
  })
  return servidor
}

export default { iniciarPanelWeb }
