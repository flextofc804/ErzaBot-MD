import fs from "fs"
import path from "path"
import { pathToFileURL, fileURLToPath } from "url"
import { obtenerDB, guardarDB, ajustesGrupo, estaDesactivado, numerosOwner, reclamarReel, duenoDeSubbot } from "./db.js"
import { logMensaje, logComando, logEvento, logError } from "./logger.js"
import { REACCIONES } from "./reacciones.js"
import { CANAL_JID } from "../config.js"

const PREFIJOS_BASE = ["#", "$", "%", "&", "/", ".", "!", "?", ";"]

// Prefijos efectivos para una instancia: base + extras guardados en db.
// El bot principal lee db.settings.prefijosExtra; cada sub-bot lee
// db.subbots[<numero>].prefijosExtra (para que pueda tener su propio prefijo).
function prefijosPara(instancia, numeroBot) {
  const base = [...PREFIJOS_BASE]
  try {
    const db = obtenerDB()
    const esSub = /^SUB-BOT/i.test(String(instancia || ""))
    let extras = []
    if (esSub && numeroBot) {
      extras = Array.isArray(db?.subbots?.[numeroBot]?.prefijosExtra)
        ? db.subbots[numeroBot].prefijosExtra
        : []
    } else {
      extras = Array.isArray(db?.settings?.prefijosExtra) ? db.settings.prefijosExtra : []
    }
    for (const c of extras) {
      if (typeof c === "string" && c.length === 1 && !base.includes(c)) base.push(c)
    }
  } catch {}
  return base
}
