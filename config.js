// CONFIGURACION PRINCIPAL DEL BOT - edita aca
// Numero del dueño (con codigo de pais, sin +): todos los comandos de owner usan este numero
export const OWNER_NUMERO = "5491127289595"
export const OWNER_NUMEROS = [
  "5491127289595",
  "37455140401" // <-- Pon aquí el segundo número
]

// JID completo de WhatsApp del dueño
export const OWNER_NUMERO_JID = `${String(OWNER_NUMERO).replace(/[^0-9]/g, "")}@s.whatsapp.net`
// Prefijo base del bot (el bot tambien acepta el resto de prefijos # $ % & / . ! ? ;)
export const PREFIJO = "."
// Clave para emparejar el menú secreto .juviabot cuando WhatsApp solo manda @lid sin numero
// (si tu .juviabot dice "menú es privado", mandá .juviabot <clave> una vez y queda guardado)
export const JUVIA_CLAVE_MENU = "juvia-2026"

// Key de la API NEXURY (https://api.nexurywa.xyz) para .play, .play2 y .s2.
// NO se escribe aca: se lee de NEXURY_API_KEY en .env o de nexury.txt en la
// raiz del bot. Los dos archivos quedan fuera de Git.
export const NEXURY_API_KEY = ""
// lib/nexury.js lee la key de la variable de entorno: la copiamos al arrancar.
if (NEXURY_API_KEY) process.env.NEXURY_API_KEY ||= NEXURY_API_KEY

// ============================================================
// ID DEL GRUPO (pegala aca una sola vez)
// Debe ser el remoteJid del grupo terminado en @g.us
// (usa .idgrupo dentro del grupo o .misgrupos para obtenerla).
// Dejalo vacio si aun no la tenes: el bot manda el mensaje normal
// y avisa en el log que falta la ID real.
// ============================================================
export const GRUPO_ID = ""

// Canal oficial de WhatsApp del bot
export const CANAL_JID = "120363433868379666@newsletter"
export const CANAL_NOMBRE = "꒰ᐢ. .ᐢ꒱ ᴇʀᴢᴀʙᴏᴛ-ᴍᴅ/ᴄʜᴀɴᴇᴇʟ/ᴏꜰᴄ"

export default { OWNER_NUMERO, OWNER_NUMEROS, OWNER_NUMERO_JID, PREFIJO, JUVIA_CLAVE_MENU, NEXURY_API_KEY, CANAL_JID, CANAL_NOMBRE, GRUPO_ID }
