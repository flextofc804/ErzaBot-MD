import "./log-limpio.js"

const menuOrder = ["owner", "economia", "stickers", "gacha", "descargas", "perfil", "subbots", "utilidades", "admin", "reacciones", "uno", "anime"]

const menuAliases = {
  owner: "owner",
  dueno: "owner",
  "dueño": "owner",
  propietario: "owner",
  propietarios: "owner",
  economia: "economia",
  economy: "economia",
  eco: "economia",
  sticker: "stickers",
  stickers: "stickers",
  gacha: "gacha",
  descargas: "descargas",
  descarga: "descargas",
  descargar: "descargas",
  downloads: "descargas",
  perfil: "perfil",
  profile: "perfil",
  subbots: "subbots",
  "sub-bots": "subbots",
  "sub-bot": "subbots",
  "sub bots": "subbots",
  subbot: "subbots",
  utilidades: "utilidades",
  utilidad: "utilidades",
  utils: "utilidades",
  admin: "admin",
  administracion: "admin",
  reacciones: "reacciones",
  reaccion: "reacciones",
  acciones: "reacciones",
  uno: "uno",
  anime: "anime"
}

const menuCategories = {
  owner: {
    emoji: "👑",
    title: "OWNER",
    desc: "dueño y configuración del bot",
    sections: [
      {
        title: "⚙️ SISTEMA · ajustes y respaldo del bot",
        items: [
          { cmd: "update", desc: "actualizar el bot con git pull" },
          { cmd: "reload", desc: "recargar la base de datos" },
          { cmd: "backup", desc: "crear un backup de la db" },
          { cmd: "modo", desc: "privado o público" }
        ]
      },
      {
        title: "👤 IDENTIDAD DEL BOT · nombre, foto y datos del bot",
        items: [
          { cmd: "setname", desc: "nombre del bot" },
          { cmd: "setpfp", desc: "foto de perfil del bot" },
          { cmd: "setstatus", desc: "estado del bot" },
          { cmd: "setusername", desc: "usuario del bot" },
          { cmd: "setbanner", desc: "banner del menú" },
          { cmd: "setbotowner", desc: "dueño del bot" },
          { cmd: "setbotcurrency", desc: "moneda del bot" }
        ]
      },
      {
        title: "🖼️ MENÚ · imagen del menú",
        items: [
          { cmd: "setmenu", desc: "imagen propia del menú (foto o URL)" },
          { cmd: "setmenu off", desc: "volver a la imagen por defecto" }
        ]
      },
      {
        title: "🎴 GACHA · control del gacha",
        items: [
          { cmd: "givechar", desc: "dar un personaje" },
          { cmd: "giveallharem", desc: "dar el harem completo" },
          { cmd: "deletewaifu", desc: "borrar un personaje" },
          { cmd: "setclaimmsg", desc: "mensaje de reclamo" },
          { cmd: "delclaimmsg", desc: "borrar mensaje de reclamo" }
        ]
      },
      {
        title: "📥 SESIÓN Y SUB-BOTS · sesión y grupos del bot",
        items: [
          { cmd: "logout", desc: "cerrar la sesión del bot" },
          { cmd: "join", desc: "unir el bot a un grupo" },
          { cmd: "delbot", desc: "borrar la sesión de un sub-bot" }
        ]
      },
      {
        title: "🛠️ DIAGNÓSTICO · revisar YouTube",
        items: [
          { cmd: "ytdebug", desc: "diagnóstico de YouTube" }
        ]
      }
    ]
  },
  economia: {
    emoji: "💰",
    title: "ECONOMÍA",
    desc: "coins, banco, trabajo y apuestas",
    sections: [
      {
        title: "💵 GANANCIAS · ganar coins cada día",
        items: [
          { cmd: "daily", desc: "recompensa cada 24 h" },
          { cmd: "work", desc: "trabajar cada hora" },
          { cmd: "crime", desc: "cometer un crimen" },
          { cmd: "slut", desc: "trabajo sexual" }
        ]
      },
      {
        title: "🎲 APUESTAS · apostar coins",
        items: [
          { cmd: "coinflip", desc: "apostar cara o cruz" },
          { cmd: "roulette", desc: "ruleta rojo / negro / verde" }
        ]
      },
      {
        title: "🏦 BANCO Y COINS · guardar y mover coins",
        items: [
          { cmd: "balance", desc: "ver tus coins y tu banco" },
          { cmd: "deposit", desc: "guardar coins en el banco" },
          { cmd: "withdraw", desc: "sacar coins del banco" },
          { cmd: "givecoins", desc: "dar coins a alguien" }
        ]
      },
      {
        title: "📊 RANKING E INFO · tablas y guía de economía",
        items: [
          { cmd: "economyboard", desc: "ranking de economía" },
          { cmd: "economyinfo", desc: "cómo funciona la economía" }
        ]
      }
    ]
  },
  stickers: {
    emoji: "🎨",
    title: "STICKERS",
    desc: "crear y administrar stickers y packs",
    sections: [
      {
        title: "🖌️ CREAR · crear y editar stickers",
        items: [
          { cmd: "sticker", desc: "imagen o video a sticker" },
          { cmd: "brat", desc: "sticker de texto estilo brat" },
          { cmd: "newpack", desc: "crear un pack nuevo" },
          { cmd: "stickeradd", desc: "añadir sticker a un pack" },
          { cmd: "stickerdel", desc: "quitar sticker de un pack" }
        ]
      },
      {
        title: "📦 PACKS · ver y borrar tus packs",
        items: [
          { cmd: "stickerpacks", desc: "ver tus packs" },
          { cmd: "getpack", desc: "ver un pack completo" },
          { cmd: "delpack", desc: "borrar un pack" }
        ]
      },
      {
        title: "⚙️ AJUSTES · privacidad y datos del pack",
        items: [
          { cmd: "setstickermeta", desc: "metadata del sticker" },
          { cmd: "delstickermeta", desc: "borrar metadata" },
          { cmd: "setstickerpackdesc", desc: "descripción del pack" },
          { cmd: "setpackprivate", desc: "pack privado" },
          { cmd: "setpackpublic", desc: "pack público" },
          { cmd: "packfavourite", desc: "marcar pack favorito" },
          { cmd: "packunfavourite", desc: "quitar de favoritos" }
        ]
      }
    ]
  },
  gacha: {
    emoji: "🎴",
    title: "GACHA",
    desc: "personajes, tienda y rankings",
    sections: [
      {
        title: "🎰 JUGAR · tirar y reclamar personajes",
        items: [
          { cmd: "rollwaifu", desc: "tirar el gacha (personaje aleatorio)" },
          { cmd: "c", desc: "reclamar el personaje que salio" },
          { cmd: "gacha", desc: "activar/desactivar gacha (admin)" },
          { cmd: "waifus", desc: "ver tu colección" }
        ]
      },
      {
        title: "🛒 TIENDA Y TRUEQUES · comprar, vender e intercambiar",
        items: [
          { cmd: "haremshop", desc: "tienda de personajes" },
          { cmd: "buycharacter", desc: "comprar un personaje" },
          { cmd: "sell", desc: "vender un personaje" },
          { cmd: "trade", desc: "intercambiar personajes" },
          { cmd: "vote", desc: "votar por alguien" }
        ]
      },
      {
        title: "📖 INFORMACIÓN · datos de personajes y series",
        items: [
          { cmd: "charinfo", desc: "info de un personaje" },
          { cmd: "charimage", desc: "imagen del personaje" },
          { cmd: "charvideo", desc: "video del personaje" },
          { cmd: "serieinfo", desc: "info de una serie" },
          { cmd: "serielist", desc: "lista de series" },
          { cmd: "gachainfo", desc: "cómo funciona el gacha" }
        ]
      },
      {
        title: "🏆 RANKINGS · mejores harenes",
        items: [
          { cmd: "waifusboard", desc: "ranking de harenes" },
          { cmd: "favoritetop", desc: "top de favoritos" }
        ]
      }
    ]
  },
  descargas: {
    emoji: "📥",
    title: "DESCARGAS",
    desc: "música y videos de YouTube y redes",
    sections: [
      {
        title: "🎬 YOUTUBE · audio, video y búsqueda",
        items: [
          { cmd: "play", aliases: ["audio", "mp3", "playaudio", "ytaudio", "song", "musica"], desc: "audio de YouTube" },
          { cmd: "play2", aliases: ["playvideo", "video", "mp4", "ytmp4"], desc: "video de YouTube" },
          { cmd: "ytsearch", aliases: ["search"], desc: "buscar en YouTube" }
        ]
      },
      {
        title: "🌐 REDES SOCIALES · TikTok, Facebook, Instagram, X y Pinterest",
        items: [
          { cmd: "tiktok", aliases: ["tt", "ttdl"], desc: "descargar de TikTok" },
          { cmd: "facebook", aliases: ["fb"], desc: "descargar de Facebook" },
          { cmd: "instagram", aliases: ["reel", "ig"], desc: "descargar de Instagram" },
          { cmd: "twitter", aliases: ["x"], desc: "descargar de Twitter / X" },
          { cmd: "pinterest", aliases: ["pin"], desc: "buscar en Pinterest" },
          { cmd: "pinterest2", aliases: ["pins2"], desc: "videos de Pinterest" }
        ]
      },
      {
        title: "📁 ARCHIVOS · MediaFire y Pixiv",
        items: [
          { cmd: "mediafire", aliases: ["mf"], desc: "descargar de MediaFire" },
          { cmd: "pixiv", aliases: ["px", "pixivpdf"], desc: "buscar en Pixiv" }
        ]
      }
    ]
  },
  perfil: {
    emoji: "👤",
    title: "PERFIL",
    desc: "tu perfil, nivel, pareja y datos",
    sections: [
      {
        title: "🪪 TU PERFIL · tu nivel y estadísticas",
        items: [
          { cmd: "profile", desc: "ver tu perfil" },
          { cmd: "level", desc: "ver tu nivel y XP" },
          { cmd: "leaderboard", desc: "ranking de niveles" }
        ]
      },
      {
        title: "💍 MATRIMONIO · parejas e historial",
        items: [
          { cmd: "marry", desc: "casarte con alguien" },
          { cmd: "divorce", desc: "divorciarte" },
          { cmd: "marryhistory", desc: "historial de parejas" }
        ]
      },
      {
        title: "✏️ PERSONALIZAR · descripción, cumpleaños y favoritos",
        items: [
          { cmd: "setdescription", desc: "cambiar tu descripción" },
          { cmd: "setbirth", desc: "tu cumpleaños" },
          { cmd: "setgenre", desc: "tu género" },
          { cmd: "setfavourite", desc: "tu personaje favorito" }
        ]
      },
      {
        title: "🎂 CUMPLEAÑOS Y DATOS · cumpleaños del grupo",
        items: [
          { cmd: "birthdays", desc: "cumpleaños del grupo" },
          { cmd: "allbirthdays", desc: "todos los cumpleaños" },
          { cmd: "delbirth", desc: "borrar tu cumpleaños" },
          { cmd: "delfavourite", desc: "borrar favorito" },
          { cmd: "delgenre", desc: "borrar género" }
        ]
      },
      {
        title: "🏘️ GRUPO · datos del grupo",
        items: [
          { cmd: "group", desc: "info del grupo" }
        ]
      }
    ]
  },
  subbots: {
    emoji: "🤖",
    title: "SUB-BOTS",
    desc: "vincular y controlar sub-bots",
    sections: [
      {
        title: "🔑 ACCESO · vincular tu sub-bot",
        items: [
          { cmd: "qr", desc: "código QR" },
          { cmd: "code", desc: "código de pairing" },
          { cmd: "reenviar", desc: "reenviar tu código de pairing" },
          { cmd: "premium", desc: "info premium" },
          { cmd: "botinfo", desc: "info del bot" }
        ]
      },
      {
        title: "🚪 GRUPOS · grupos y sub-bots",
        items: [
          { cmd: "leave", desc: "salir del grupo" },
          { cmd: "autojoin", desc: "auto unirse" },
          { cmd: "subbots on", desc: "que respondan los sub-bots del grupo" },
          { cmd: "subbots off", desc: "que responda solo el bot oficial" }
        ]
      },
      {
        title: "⚙️ PREFIJOS · prefijos extra del bot",
        items: [
          { cmd: "setprefix add", desc: "agregar un prefijo extra (ej: #setprefix add >)" },
          { cmd: "setprefix del", desc: "quitar un prefijo extra (ej: #setprefix del >)" },
          { cmd: "setprefix off", desc: "volver a los prefijos originales" }
        ]
      }
    ]
  },
  utilidades: {
    emoji: "🧰",
    title: "UTILIDADES",
    desc: "ping, estado y herramientas",
    sections: [
      {
        title: "⚡ SISTEMA · ping y estado",
        items: [
          { cmd: "ping", desc: "velocidad de respuesta" },
          { cmd: "status", desc: "estado y uptime" },
          { cmd: "bots", desc: "bots activos" }
        ]
      },
      {
        title: "🛠️ HERRAMIENTAS · borrar mensajes y perfiles",
        items: [
          { cmd: "del", desc: "borrar un mensaje" },
          { cmd: "getpic", desc: "foto de perfil" },
          { cmd: "toimage", desc: "sticker a imagen" },
          { cmd: "invite", desc: "link de invitación" }
        ]
      },
      {
        title: "📮 OTROS · dueño, idioma y sugerencias",
        items: [
          { cmd: "owner", desc: "contacto del dueño" },
          { cmd: "setlang", desc: "cambiar idioma" },
          { cmd: "suggest", desc: "mandar una sugerencia" }
        ]
      }
    ]
  },
  admin: {
    emoji: "🛡️",
    title: "ADMIN",
    desc: "moderación y ajustes del grupo",
    sections: [
      {
        title: "⚠️ MODERACIÓN · warns y límites",
        items: [
          { cmd: "warn", desc: "advertir a alguien" },
          { cmd: "warns", desc: "ver los warns" },
          { cmd: "delwarn", desc: "quitar warns" },
          { cmd: "setwarnlimit", desc: "límite de warns" }
        ]
      },
      {
        title: "👥 MIEMBROS · expulsar, promover y mencionar",
        items: [
          { cmd: "kick", desc: "expulsar del grupo" },
          { cmd: "promote", desc: "ascender a admin" },
          { cmd: "demote", desc: "quitar admin" },
          { cmd: "tag", desc: "mencionar a todos" }
        ]
      },
      {
        title: "🔓 GRUPO · abrir, cerrar y anti-enlaces",
        items: [
          { cmd: "open", desc: "abrir el grupo" },
          { cmd: "close", desc: "cerrar el grupo" },
          { cmd: "antilink", desc: "anti enlaces" },
          { cmd: "onlyadmin", desc: "solo admins escriben" }
        ]
      },
      {
        title: "👋 BIENVENIDAS · bienvenida y despedida",
        items: [
          { cmd: "welcome", desc: "activar y enviar bienvenida + menú" },
          { cmd: "welcome off", desc: "desactivar la bienvenida" },
          { cmd: "goodbye", desc: "activar despedida" },
          { cmd: "setwelcome", desc: "mensaje de bienvenida" },
          { cmd: "setgoodbye", desc: "mensaje de despedida" },
          { cmd: "groupimage", desc: "foto del grupo" }
        ]
      },
      {
        title: "📊 ESTADÍSTICAS · mensajes del grupo",
        items: [
          { cmd: "msgcount", desc: "contar mensajes" },
          { cmd: "topcount", desc: "top de mensajes" },
          { cmd: "topinactive", desc: "top de inactivos" },
          { cmd: "alerts", desc: "alertas del grupo" }
        ]
      },
      {
        title: "🔧 ACTIVACIÓN · prender o apagar funciones",
        items: [
          { cmd: "bot on/off", desc: "activar o apagar el bot" },
          { cmd: "economy on/off", desc: "activar economía" },
          { cmd: "gacha on/off", desc: "activar gacha" },
          { cmd: "nsfw on/off", desc: "activar NSFW" }
        ]
      }
    ]
  },
  reacciones: {
    emoji: "💞",
    title: "REACCIONES",
    desc: "stickers de reacciones",
    sections: [
      {
        title: "😊 EMOCIONES · stickers de emociones",
        items: [
          { cmd: "angry" }, { cmd: "blush" }, { cmd: "bored" }, { cmd: "cry" },
          { cmd: "dramatic" }, { cmd: "happy" }, { cmd: "sad" }, { cmd: "scared" },
          { cmd: "shy" }, { cmd: "sick" }, { cmd: "think" }, { cmd: "pout" }
        ]
      },
      {
        title: "🤗 AFECTO · caricias y cariño",
        items: [
          { cmd: "hug" }, { cmd: "cuddle" }, { cmd: "kiss" }, { cmd: "kisscheek" },
          { cmd: "kisshead" }, { cmd: "pat" }, { cmd: "poke" }, { cmd: "tickle" },
          { cmd: "love" }, { cmd: "seduce" }, { cmd: "smile" }
        ]
      },
      {
        title: "🎮 ACCIONES · acciones y juegos",
        items: [
          { cmd: "bite" }, { cmd: "call" }, { cmd: "clap" }, { cmd: "dance" },
          { cmd: "draw" }, { cmd: "eat" }, { cmd: "gaming" }, { cmd: "jump" },
          { cmd: "kicked" }, { cmd: "kill" }, { cmd: "laugh" }, { cmd: "lick" },
          { cmd: "look" }, { cmd: "nope" }, { cmd: "punch" }, { cmd: "push" },
          { cmd: "run" }, { cmd: "slap" }, { cmd: "sleep" }, { cmd: "spit" },
          { cmd: "step" }
        ]
      },
      {
        title: "☕ VIDA DIARIA · acciones cotidianas",
        items: [
          { cmd: "bath" }, { cmd: "bleh" }, { cmd: "coffee" }, { cmd: "cold" },
          { cmd: "cook" }, { cmd: "drunk" }, { cmd: "facepalm" }, { cmd: "greet" },
          { cmd: "hang" }, { cmd: "heat" }, { cmd: "icecream" }, { cmd: "impregnate" },
          { cmd: "lewd" }, { cmd: "psycho" }, { cmd: "read" }, { cmd: "scream" },
          { cmd: "scrub" }, { cmd: "sing" }, { cmd: "smoke" }, { cmd: "sneeze" },
          { cmd: "study" }, { cmd: "talk" }, { cmd: "walk" }, { cmd: "yawn" }
        ]
      }
    ]
  },
  uno: {
    emoji: "🃏",
    title: "UNO",
    desc: "jugar UNO con apuestas",
    sections: [
      {
        title: "🎮 PARTIDA · crear o entrar a una partida",
        items: [
          { cmd: "uno create", desc: "crear partida con apuesta" },
          { cmd: "uno join", desc: "unirte a la partida" },
          { cmd: "uno start", desc: "iniciar la partida" },
          { cmd: "uno leave", desc: "salir de la partida" }
        ]
      },
      {
        title: "📊 ESTADÍSTICAS · historial y ranking",
        items: [
          { cmd: "unohistory", desc: "historial de partidas" },
          { cmd: "unostats", desc: "tus estadísticas" },
          { cmd: "unotop", desc: "ranking de UNO" }
        ]
      }
    ]
  },
  anime: {
    emoji: "📺",
    title: "ANIME",
    desc: "buscar y descargar anime",
    sections: [
      {
        title: "🍥 BUSCAR Y DESCARGAR · buscar y bajar anime",
        items: [
          { cmd: "ani", desc: "búsqueda, temporada, calidad e idioma" }
        ]
      }
    ]
  }
}

export { menuOrder, menuAliases, menuCategories }
