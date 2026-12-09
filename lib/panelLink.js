// Publica el enlace publico del panel de Erza en un gist de GitHub.
// La web (erza.nexurywa.xyz) lee ese gist para saber a que servidor conectarse.
import fs from "fs"
import path from "path"

const DESCRIPTION = "erza-panel-link"
const FILE_NAME = "panel.txt"
const CACHE_FILE = path.resolve("./Sessions/erza-panel-gist.json")
// El repositorio es publico: el token NO puede ir dentro del codigo.
// Se lee de un archivo local que no se sube a GitHub.
const TOKEN_FILE = path.resolve("./Sessions/github-token.txt")
const URL_FILE = path.resolve("./Sessions/panel-url.txt")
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
      "User-Agent": "ErzaBot-MD"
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
  for (const token of tokens()) {
    try {
      const id = cache.id || (await findGist(token))
      const data = await publish(token, id, url)
      if (!data || !data.id) continue
      saveCache({ id: data.id, url, at: Date.now() })
      console.log("[ PANEL ] Enlace publicado para la web de Erza.")
      return true
    } catch {}
  }
  console.log("[ PANEL ] No se pudo publicar el enlace del panel. Revisa Sessions/github-token.txt")
  return false
}

export default publishPanelLink
