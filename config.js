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
export const PREFIJO = "#"
// Clave para emparejar el menú secreto .erzabot cuando WhatsApp solo manda @lid sin numero
// (si tu .erzabot dice "menú es privado", mandá .erzabot <clave> una vez y queda guardado)
export const ERZA_CLAVE_MENU = "erza-2026"

// Key de la API NEXURY (https://api.nexurywa.xyz) para .play, .play2 y .s2.
// Si te dan otra key, cambiala aca. Tambien sirven la variable de entorno
// NEXURY_API_KEY o el archivo nexury.txt en la raiz del bot.
export const NEXURY_API_KEY = "nx-CveTg"
// lib/nexury.js lee la key de la variable de entorno: la copiamos al arrancar.
if (NEXURY_API_KEY) process.env.NEXURY_API_KEY ||= NEXURY_API_KEY

// Canal oficial de WhatsApp del bot
export const CANAL_JID = "120363433868379666@newsletter"
export const CANAL_NOMBRE = "꒰ᐢ. .ᐢ꒱ ᴇʀᴢᴀʙᴏᴛ-ᴍᴅ/ᴄʜᴀɴᴇᴇʟ/ᴏꜰᴄ 💖"

export default { OWNER_NUMERO, OWNER_NUMEROS, OWNER_NUMERO_JID, PREFIJO, ERZA_CLAVE_MENU, NEXURY_API_KEY, CANAL_JID, CANAL_NOMBRE }
