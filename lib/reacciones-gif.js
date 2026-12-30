import fs from "fs"
import { execFile } from "child_process"
import axios from "axios"
import ffmpegPath from "ffmpeg-static"
import { tempFile, removeFile } from "./media-tools.js"

// GIFs de anime (sin personas reales) para cada comando de reacciones.
// Fuentes gratuitas y sin clave: nekos.best y otakugifs.xyz.
// Si una fuente falla, se reintenta con la otra y se rota hasta lograrlo.
const MAPA = {
  "angry": [
    [
      "nekos",
      "angry"
    ],
    [
      "otaku",
      "mad"
    ]
  ],
  "bath": [
    [
      "nekos",
      "happy"
    ],
    [
      "otaku",
      "yay"
    ]
  ],
  "bite": [
    [
      "nekos",
      "bite"
    ],
    [
      "otaku",
      "bite"
    ]
  ],
  "bleh": [
    [
      "nekos",
      "bleh"
    ],
    [
      "otaku",
      "bleh"
    ]
  ],
  "blush": [
    [
      "nekos",
      "blush"
    ],
    [
      "otaku",
      "blush"
    ]
  ],
  "bored": [
    [
      "nekos",
      "bored"
    ],
    [
      "otaku",
      "tired"
    ]
  ],
  "call": [
    [
      "otaku",
      "shout"
    ],
    [
      "nekos",
      "wave"
    ]
  ],
  "clap": [
    [
      "nekos",
      "clap"
    ],
    [
      "otaku",
      "clap"
    ]
  ],
  "coffee": [
    [
      "nekos",
      "sip"
    ],
    [
      "otaku",
      "sip"
    ]
  ],
  "cold": [
    [
      "nekos",
      "shake"
    ],
    [
      "otaku",
      "sweat"
    ]
  ],
  "cook": [
    [
      "nekos",
      "nom"
    ],
    [
      "otaku",
      "nom"
    ]
  ],
  "cry": [
    [
      "nekos",
      "cry"
    ],
    [
      "otaku",
      "cry"
    ]
  ],
  "cuddle": [
    [
      "nekos",
      "cuddle"
    ],
    [
      "otaku",
      "cuddle"
    ]
  ],
  "dance": [
    [
      "nekos",
      "dance"
    ],
    [
      "otaku",
      "dance"
    ]
  ],
  "dramatic": [
    [
      "otaku",
      "shout"
    ],
    [
      "nekos",
      "shocked"
    ]
  ],
  "draw": [
    [
      "nekos",
      "think"
    ],
    [
      "otaku",
      "peek"
    ]
  ],
  "drunk": [
    [
      "nekos",
      "spin"
    ],
    [
      "otaku",
      "dance"
    ]
  ],
  "eat": [
    [
      "nekos",
      "nom"
    ],
    [
      "otaku",
      "nom"
    ]
  ],
  "facepalm": [
    [
      "nekos",
      "facepalm"
    ],
    [
      "otaku",
      "facepalm"
    ]
  ],
  "gaming": [
    [
      "otaku",
      "yay"
    ],
    [
      "nekos",
      "happy"
    ]
  ],
  "greet": [
    [
      "nekos",
      "wave"
    ],
    [
      "otaku",
      "wave"
    ]
  ],
  "hang": [
    [
      "nekos",
      "lurk"
    ],
    [
      "otaku",
      "stare"
    ]
  ],
  "happy": [
    [
      "nekos",
      "happy"
    ],
    [
      "otaku",
      "happy"
    ]
  ],
  "heat": [
    [
      "otaku",
      "sweat"
    ],
    [
      "nekos",
      "shake"
    ]
  ],
  "hug": [
    [
      "nekos",
      "hug"
    ],
    [
      "otaku",
      "hug"
    ]
  ],
  "icecream": [
    [
      "nekos",
      "nom"
    ],
    [
      "otaku",
      "nom"
    ]
  ],
  "impregnate": [
    [
      "nekos",
      "blush"
    ],
    [
      "otaku",
      "nosebleed"
    ]
  ],
  "jump": [
    [
      "nekos",
      "spin"
    ],
    [
      "otaku",
      "roll"
    ]
  ],
  "kicked": [
    [
      "nekos",
      "kick"
    ],
    [
      "otaku",
      "smack"
    ]
  ],
  "kill": [
    [
      "otaku",
      "evillaugh"
    ],
    [
      "nekos",
      "angry"
    ]
  ],
  "kiss": [
    [
      "nekos",
      "kiss"
    ],
    [
      "otaku",
      "kiss"
    ]
  ],
  "kisscheek": [
    [
      "nekos",
      "peck"
    ],
    [
      "otaku",
      "kiss"
    ]
  ],
  "kisshead": [
    [
      "nekos",
      "peck"
    ],
    [
      "otaku",
      "kiss"
    ]
  ],
  "laugh": [
    [
      "nekos",
      "laugh"
    ],
    [
      "otaku",
      "laugh"
    ]
  ],
  "lewd": [
    [
      "nekos",
      "smug"
    ],
    [
      "otaku",
      "nosebleed"
    ]
  ],
  "lick": [
    [
      "otaku",
      "lick"
    ],
    [
      "nekos",
      "nom"
    ]
  ],
  "look": [
    [
      "nekos",
      "stare"
    ],
    [
      "otaku",
      "stare"
    ]
  ],
  "love": [
    [
      "otaku",
      "love"
    ],
    [
      "nekos",
      "blowkiss"
    ]
  ],
  "nope": [
    [
      "nekos",
      "nope"
    ],
    [
      "otaku",
      "no"
    ]
  ],
  "pat": [
    [
      "nekos",
      "pat"
    ],
    [
      "otaku",
      "pat"
    ]
  ],
  "poke": [
    [
      "nekos",
      "poke"
    ],
    [
      "otaku",
      "poke"
    ]
  ],
  "pout": [
    [
      "nekos",
      "pout"
    ],
    [
      "otaku",
      "pout"
    ]
  ],
  "psycho": [
    [
      "otaku",
      "evillaugh"
    ],
    [
      "nekos",
      "angry"
    ]
  ],
  "punch": [
    [
      "nekos",
      "punch"
    ],
    [
      "otaku",
      "punch"
    ]
  ],
  "push": [
    [
      "nekos",
      "bonk"
    ],
    [
      "otaku",
      "smack"
    ]
  ],
  "read": [
    [
      "nekos",
      "think"
    ],
    [
      "otaku",
      "stare"
    ]
  ],
  "run": [
    [
      "nekos",
      "run"
    ],
    [
      "otaku",
      "run"
    ]
  ],
  "sad": [
    [
      "otaku",
      "sad"
    ],
    [
      "nekos",
      "cry"
    ]
  ],
  "scared": [
    [
      "otaku",
      "scared"
    ],
    [
      "nekos",
      "shocked"
    ]
  ],
  "scream": [
    [
      "otaku",
      "shout"
    ],
    [
      "nekos",
      "shocked"
    ]
  ],
  "scrub": [
    [
      "nekos",
      "pat"
    ],
    [
      "otaku",
      "nuzzle"
    ]
  ],
  "seduce": [
    [
      "nekos",
      "blowkiss"
    ],
    [
      "otaku",
      "kiss"
    ]
  ],
  "shy": [
    [
      "otaku",
      "shy"
    ],
    [
      "nekos",
      "blush"
    ]
  ],
  "sick": [
    [
      "otaku",
      "tired"
    ],
    [
      "nekos",
      "bleh"
    ]
  ],
  "sing": [
    [
      "otaku",
      "sing"
    ],
    [
      "nekos",
      "dance"
    ]
  ],
  "slap": [
    [
      "nekos",
      "slap"
    ],
    [
      "otaku",
      "slap"
    ]
  ],
  "sleep": [
    [
      "nekos",
      "sleep"
    ],
    [
      "otaku",
      "sleep"
    ]
  ],
  "smile": [
    [
      "nekos",
      "smile"
    ],
    [
      "otaku",
      "smile"
    ]
  ],
  "smoke": [
    [
      "nekos",
      "smug"
    ],
    [
      "otaku",
      "cool"
    ]
  ],
  "sneeze": [
    [
      "otaku",
      "sneeze"
    ],
    [
      "nekos",
      "shocked"
    ]
  ],
  "spit": [
    [
      "otaku",
      "bleh"
    ],
    [
      "nekos",
      "bleh"
    ]
  ],
  "step": [
    [
      "nekos",
      "kick"
    ],
    [
      "otaku",
      "smack"
    ]
  ],
  "study": [
    [
      "nekos",
      "think"
    ],
    [
      "otaku",
      "sigh"
    ]
  ],
  "talk": [
    [
      "nekos",
      "nod"
    ],
    [
      "otaku",
      "celebrate"
    ]
  ],
  "think": [
    [
      "nekos",
      "think"
    ],
    [
      "otaku",
      "huh"
    ]
  ],
  "tickle": [
    [
      "nekos",
      "tickle"
    ],
    [
      "otaku",
      "tickle"
    ]
  ],
  "walk": [
    [
      "nekos",
      "run"
    ],
    [
      "otaku",
      "roll"
    ]
  ],
  "yawn": [
    [
      "nekos",
      "yawn"
    ],
    [
      "otaku",
      "yawn"
    ]
  ]
}

const CABECERAS = { "User-Agent": "JuviaBot-MD/1.0 (https://github.com/flextofc804/JuviaBot-MD)" }
const MAX_BYTES = 30 * 1024 * 1024

const FUENTES = {
  nekos: async (tag) => {
    const { data } = await axios.get(`https://nekos.best/api/v2/${encodeURIComponent(tag)}?amount=8`, {
      timeout: 9000,
      headers: CABECERAS
    })
    const lista = Array.isArray(data?.results) ? data.results : []
    const urls = lista
      .map((item) => item?.url)
      .filter((url) => typeof url === "string" && url.startsWith("https://nekos.best/"))
    if (!urls.length) throw new Error("nekos.best no devolvió gif")
    return urls[Math.floor(Math.random() * urls.length)]
  },
  otaku: async (tag) => {
    const { data } = await axios.get(
      `https://api.otakugifs.xyz/gif?reaction=${encodeURIComponent(tag)}&format=gif`,
      { timeout: 9000, headers: CABECERAS }
    )
    const url = typeof data?.url === "string" ? data.url : ""
    if (!url.startsWith("https://cdn.otakugifs.xyz/")) throw new Error("otakugifs no devolvió gif")
    return url
  }
}

const cacheMp4 = new Map()
const MAX_CACHE = 60

function guardarEnCache(url, mp4) {
  if (cacheMp4.size >= MAX_CACHE) cacheMp4.delete(cacheMp4.keys().next().value)
  cacheMp4.set(url, mp4)
}

async function bajarGif(url) {
  const { data } = await axios.get(url, {
    responseType: "arraybuffer",
    timeout: 15000,
    maxContentLength: MAX_BYTES,
    maxBodyLength: MAX_BYTES,
    headers: CABECERAS
  })
  const buffer = Buffer.from(data)
  if (buffer.length < 1000) throw new Error("gif vacío")
  if (buffer.subarray(0, 4).toString("ascii") !== "GIF8") throw new Error("el archivo no es un gif")
  return buffer
}

function gifAMp4(gifBuffer) {
  return new Promise((resolver, rechazar) => {
    const entrada = tempFile("gif")
    const salida = tempFile("mp4")
    fs.writeFileSync(entrada, gifBuffer)
    const binario = ffmpegPath && fs.existsSync(ffmpegPath) ? ffmpegPath : "ffmpeg"
    execFile(
      binario,
      [
        "-y",
        "-i",
        entrada,
        "-vf",
        "scale=trunc(iw/2)*2:trunc(ih/2)*2",
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
        "-an",
        "-f",
        "mp4",
        salida
      ],
      { windowsHide: true, timeout: 45000 },
      (error) => {
        try {
          if (error) return rechazar(error)
          const mp4 = fs.readFileSync(salida)
          if (!mp4.length || mp4.indexOf(Buffer.from("ftyp")) < 0) {
            return rechazar(new Error("mp4 inválido"))
          }
          resolver(mp4)
        } catch (err) {
          rechazar(err)
        } finally {
          removeFile(entrada)
          removeFile(salida)
        }
      }
    )
  })
}

export function tieneGifReaccion(nombre) {
  return Array.isArray(MAPA[nombre]) && MAPA[nombre].length > 0
}

export async function obtenerGifReaccion(nombre, intentos = 6) {
  const fuentes = MAPA[nombre]
  if (!fuentes || !fuentes.length) throw new Error(`Sin gif para la reacción ${nombre}`)
  let ultimoError
  for (let intento = 0; intento < intentos; intento++) {
    const [proveedor, tag] = fuentes[intento % fuentes.length]
    try {
      const url = await FUENTES[proveedor](tag)
      if (cacheMp4.has(url)) return { url, mp4: cacheMp4.get(url) }
      const gif = await bajarGif(url)
      const mp4 = await gifAMp4(gif)
      guardarEnCache(url, mp4)
      return { url, mp4 }
    } catch (error) {
      ultimoError = error
      await new Promise((resolver) => setTimeout(resolver, 300 * (intento + 1)))
    }
  }
  throw ultimoError || new Error("No se pudo obtener el gif")
}

// Manda el gif de anime con el texto de la reacción como pie. Devuelve true si
// salió y false si, después de varios intentos, conviene mandar solo el texto.
export async function enviarGifReaccion(sock, m, nombre, texto = "", opciones = {}) {
  const chat = m?.chat || m?.from
  if (!sock || !chat || typeof sock.sendMessage !== "function") return false
  const cita = m?.mensaje || (m?.key ? { key: m.key } : undefined)
  for (let intento = 0; intento < 2; intento++) {
    try {
      const { mp4 } = await obtenerGifReaccion(nombre)
      const contenido = {
        video: mp4,
        mimetype: "video/mp4",
        gifPlayback: true,
        ...(texto ? { caption: texto } : {}),
        ...(opciones?.mentions ? { mentions: opciones.mentions } : {})
      }
      await sock.sendMessage(chat, contenido, cita ? { quoted: cita } : undefined)
      return true
    } catch {
      // Intenta de nuevo con otro gif.
    }
  }
  return false
}
