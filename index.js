import makeWASocket, {
  fetchLatestBaileysVersion,
  fetchLatestWaWebVersion,
  DisconnectReason,
  makeCacheableSignalKeyStore
} from "@whiskeysockets/baileys"
import { useMultiFileAuthStateEncrypted as useMultiFileAuthState } from "./lib/auth-state-cifrado.js"
import pino from "pino"
import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"
import QRCode from "qrcode"
import { obtenerDB, guardarDB } from "./lib/db.js"
export import { envolverEnvioCanal } from "./lib/config.js"
