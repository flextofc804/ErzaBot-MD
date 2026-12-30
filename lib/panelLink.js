// Publica el enlace publico del panel de Juvia en un gist de GitHub.
// La web (erza.nexurywa.xyz) lee ese gist para saber a que servidor conectarse.
import fs from "fs"
import path from "path"

const DESCRIPTION = "juvia-panel-link"
const FILE_NAME = "panel.txt"
import { rutaPanel } from "./rutasPanel.js"

const CACHE_FILE = rutaPanel("juvia-panel-gist.json")
// El repositorio es publico: el token NO puede ir dentro del codigo.
// Se lee de un archivo local que no se sube a GitHub. Es OPCIONAL: solo sirve
// para publicar el enlace público en un gist; el panel funciona igual sin él.
const TOKEN_FILE = rutaPanel("github-token.txt")
const URL_FILE = rutaPanel("panel-url.txt")
let avisoSinTokenDado = false
const API = "https://api.github.com"

function leerArchivo(ruta) {
  try {
    return fs.readFileSync(ruta, "utf8").trim()
  } catch {
    return ""
  }
}

function tokens() {
  return [
    leerArchivo(TOKEN_FILE),
    process.env.GITHUB_TOKEN,
    process.env.GH_TOKEN,
    process.env.PANEL_GITHUB_TOKEN,
    global.githubToken
  ].filter((value) => typeof value === "string" && value.trim().length > 10)
}

function readCache() {
  try {
    return JSON.parse(fs.readFileSync(CACHE_FILE, "utf8")) || {}
  } catch {
    return {}
  }
}

function saveCache(data) {
  try {
    fs.mkdirSync(path.dirname(CACHE_FILE), { recursive: true })
    fs.writeFileSync(CACHE_FILE, JSON.stringify(data, null, 2))
  } catch {}
}

async function call(token, method, route, body) {
  const response = await fetch(API + route, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "JuviaBot-MD"
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20000)
  })
  if (!response.ok) throw new Error(`GitHub respondio ${response.status}`)
  return response.json()
}

async function findGist(token) {
  try {
    const list = await call(token, "GET", "/gists?per_page=100")
    const items = (Array.isArray(list) ? list : []).filter((item) => item && item.description === DESCRIPTION)
    items.sort((a, b) => String(b.updated_at || "").localeCompare(String(a.updated_at || "")))
    return items[0] ? items[0].id : ""
  } catch {
    return ""
  }
}

async function publish(token, id, url) {
  const files = { [FILE_NAME]: { content: url } }
  if (id) {
    try {
      return await call(token, "PATCH", `/gists/${id}`, { files })
    } catch {}
  }
  return call(token, "POST", "/gists", { description: DESCRIPTION, public: true, files })
}

export async function publishPanelLink(link) {
  const url = String(link || leerArchivo(URL_FILE)).trim().replace(/\/+$/, "")
  if (!/^https?:\/\/[^\s]+$/.test(url)) return false
  const cache = readCache()
  if (cache.url === url && cache.id) return true
  const listaTokens = tokens()
  if (!listaTokens.length) {
    if (!avisoSinTokenDado) {
      avisoSinTokenDado = true
      console.log("[ PANEL ] Enlace público no publicado: no hay token de GitHub (es opcional). El panel abre igual; si querés publicar el enlace, creá un token con permiso 'gist' en https://github.com/settings/tokens y guardalo en panel-data/github-token.txt (o en la variable GITHUB_TOKEN).")
    }
    return false
  }
  for (const token of listaTokens) {
    try {
      const id = cache.id || (await findGist(token))
      const data = await publish(token, id, url)
      if (!data || !data.id) continue
      saveCache({ id: data.id, url, at: Date.now() })
      console.log("[ PANEL ] Enlace publicado para la web de Juvia.")
      return true
    } catch (error) {
      console.log("[ PANEL ] El token de GitHub no sirve para publicar el enlace:", String(error?.message || error))
    }
  }
  console.log("[ PANEL ] No se pudo publicar el enlace del panel. Revisá el token de GitHub en panel-data/github-token.txt (o la variable GITHUB_TOKEN).")
  return false
}

export default publishPanelLink
