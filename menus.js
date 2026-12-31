import "./log-limpio.js"

const menuOrder = ["owner","economia","stickers","gacha","descargas","perfil","subbots","utilidades","admin","reacciones","uno","anime"]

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
    sections: [
      {
        title: "💠 SISTEMA",
        items: [
          { cmd: "update", desc: "actualizar el bot con git pull (owner)" },
          { cmd: "reload", desc: "recargar la base de datos" },
          { cmd: "backup", desc: "crear un backup de la db" },
          { cmd: "modo", desc: "privado o público" },
          { cmd: "status", desc: "estado y uptime" },
          { cmd: "botinfo", desc: "info del bot" }
        ]
      },
      {
        title: "👤 IDENTIDAD DEL BOT",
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
        title: "🖼️ MENÚ Y PREFIJOS",
        items: [
          { cmd: "setmenu", desc: "imagen propia del menú (foto o URL) (owner)" },
          { cmd: "setprefix", desc: "prefijos extra del bot (solo owner)" }
        ]
      },
      {
        title: "🔑 SESIÓN, GRUPOS Y SUB-BOTS",
        items: [
          { cmd: "logout", desc: "cerrar la sesión del bot" },
          { cmd: "join", desc: "unir el bot a un grupo" },
          { cmd: "leave", desc: "salir del grupo" },
          { cmd: "autojoin", desc: "auto unirse" },
          { cmd: "grupo", desc: "unir el bot a un grupo (solo owner)" },
          { cmd: "idgrupo", desc: "ID del grupo (solo owner)" },
          { cmd: "misgrupos", desc: "grupos del bot (solo owner)" },
          { cmd: "subbots", desc: "sub-bots del grupo (solo owner)" },
          { cmd: "kickall", desc: "expulsar a todos (solo owner) (solo grupos)" },
          { cmd: "estadobots", desc: "estado de los sub-bots (solo owner)" },
          { cmd: "pausarbot", desc: "pausar un sub-bot (solo owner)" },
          { cmd: "prenderbot", desc: "prender un sub-bot (solo owner)" },
          { cmd: "reiniciarbot", desc: "reiniciar un sub-bot (solo owner)" }
        ]
      },
      {
        title: "🔍 DIAGNÓSTICO Y PRUEBAS",
        items: [
          { cmd: "juviabot", desc: "menú secreto de pruebas (solo owner)" },
          { cmd: "ytdebug", desc: "diagnóstico de YouTube" },
          { cmd: "ytdlp", desc: "actualizar yt-dlp (solo owner)" },
          { cmd: "reporte", desc: "Comando oculto del dueño" },
          { cmd: "premium", desc: "info premium" }
        ]
      }
    ]
  },
  economia: {
    emoji: "💰",
    title: "ECONOMÍA",
    sections: [
      {
        title: "⛏️ GANANCIAS",
        items: [
          { cmd: "minar", desc: "minar minerales (cooldown 10 min)" },
          { cmd: "trabajar", desc: "trabajar por más coins (cooldown 30 min)" },
          { cmd: "pescar", desc: "pescar coins; a veces pez raro (15 min)" },
          { cmd: "cazar", desc: "cazar coins; a veces presa rara (15 min)" },
          { cmd: "daily", desc: "recompensa diaria con racha y bonus (24 h)" },
          { cmd: "semanal", desc: "recompensa grande cada 7 días" },
          { cmd: "crime", desc: "cometer un crimen" },
          { cmd: "slut", desc: "trabajo sexual" }
        ]
      },
      {
        title: "🎲 APUESTAS Y ROBOS",
        items: [
          { cmd: "apostar", desc: "apostar coins: 50% gana el doble, 50% pierde" },
          { cmd: "robar", desc: "intentar robar coins (@usuario, cooldown 1 h)" },
          { cmd: "coinflip", desc: "apostar cara o cruz" },
          { cmd: "roulette", desc: "ruleta rojo / negro / verde" }
        ]
      },
      {
        title: "🏦 BANCO Y COINS",
        items: [
          { cmd: "balance", desc: "ver coins en mano y en banco" },
          { cmd: "depositar", desc: "pasar coins al banco (<cantidad|all>)" },
          { cmd: "retirar", desc: "sacar coins del banco (<cantidad|all>)" },
          { cmd: "transferir", desc: "pasar coins a otra persona (@usuario cantidad)" }
        ]
      },
      {
        title: "🛒 TIENDA E INVENTARIO",
        items: [
          { cmd: "tienda", desc: "lista de ítems comprables con precio" },
          { cmd: "comprar", desc: "comprar un ítem de la tienda" },
          { cmd: "vender", desc: "vender un ítem por menos de lo que costó" },
          { cmd: "inventario", desc: "ver tus ítems" }
        ]
      },
      {
        title: "📊 RANKING E INFO",
        items: [
          { cmd: "baltop", desc: "Top de coins del grupo" },
          { cmd: "balglobal", desc: "Top global de coins con paginas" },
          { cmd: "economyboard", desc: "ranking de economía" },
          { cmd: "economyinfo", desc: "cómo funciona la economía" }
        ]
      }
    ]
  },
  stickers: {
    emoji: "🎨",
    title: "STICKERS",
    sections: [
      {
        title: "🖌️ CREAR",
        items: [
          { cmd: "sticker", desc: "imagen o video a sticker" },
          { cmd: "s2", desc: "sticker con sonido (responde a un video)" },
          { cmd: "brat", desc: "sticker de texto estilo brat" },
          { cmd: "newpack", desc: "crear un pack nuevo" },
          { cmd: "stickeradd", desc: "añadir sticker a un pack" },
          { cmd: "stickerdel", desc: "quitar sticker de un pack" }
        ]
      },
      {
        title: "📦 PACKS",
        items: [
          { cmd: "stickerpacks", desc: "ver tus packs" },
          { cmd: "getpack", desc: "ver un pack completo" },
          { cmd: "delpack", desc: "borrar un pack" }
        ]
      },
      {
        title: "💠 AJUSTES",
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
    title: "GACHA / WAIFU",
    sections: [
      {
        title: "🎰 JUGAR",
        items: [
          { cmd: "gacha", desc: "activar/desactivar gacha (admin)" },
          { cmd: "rollwaifu", desc: "tirar el gacha (personaje aleatorio)" },
          { cmd: "claim", desc: "comando claim" },
          { cmd: "waifus", desc: "ver tu colección" },
          { cmd: "haremshop", desc: "tienda de personajes" },
          { cmd: "buycharacter", desc: "comprar un personaje" },
          { cmd: "sell", desc: "vender un personaje" },
          { cmd: "trade", desc: "intercambiar personajes" },
          { cmd: "vote", desc: "votar por alguien" }
        ]
      },
      {
        title: "📖 INFORMACIÓN",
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
        title: "🏆 RANKINGS",
        items: [
          { cmd: "waifusboard", desc: "ranking de harenes" },
          { cmd: "favoritetop", desc: "top de favoritos" }
        ]
      },
      {
        title: "📌 OTROS",
        items: [
          { cmd: "delclaimmsg", desc: "borrar mensaje de reclamo" },
          { cmd: "deletewaifu", desc: "borrar un personaje" },
          { cmd: "giveallharem", desc: "dar el harem completo" },
          { cmd: "givechar", desc: "dar un personaje" },
          { cmd: "removesale", desc: "sacar personaje de venta" },
          { cmd: "setclaimmsg", desc: "mensaje de reclamo" }
        ]
      }
    ]
  },
  descargas: {
    emoji: "📥",
    title: "DESCARGAS",
    sections: [
      {
        title: "🎬 YOUTUBE",
        items: [
          { cmd: "play", desc: "audio de YouTube" },
          { cmd: "play2", desc: "video de YouTube" },
          { cmd: "youtube", desc: "descargar audio/video de YouTube" },
          { cmd: "ytsearch", desc: "buscar en YouTube" },
          { cmd: "whatmusic", desc: "identificar música de audio o video" }
        ]
      },
      {
        title: "🌐 REDES SOCIALES",
        items: [
          { cmd: "tiktok", desc: "descargar de TikTok" },
          { cmd: "facebook", desc: "descargar de Facebook" },
          { cmd: "instagram", desc: "descargar de Instagram" },
          { cmd: "twitter", desc: "descargar de Twitter / X" },
          { cmd: "pinterest", desc: "buscar en Pinterest" },
          { cmd: "pinterest2", desc: "videos de Pinterest" },
          { cmd: "spotify", desc: "descargar de Spotify" }
        ]
      },
      {
        title: "📁 ARCHIVOS Y WEB",
        items: [
          { cmd: "mediafire", desc: "descargar de MediaFire" },
          { cmd: "apk", desc: "descargar APK de Android" },
          { cmd: "pixiv", desc: "buscar en Pixiv" },
          { cmd: "zap", desc: "captura de pantalla de una web" }
        ]
      }
    ]
  },
  perfil: {
    emoji: "👤",
    title: "PERFIL",
    sections: [
      {
        title: "🪪 TU PERFIL",
        items: [
          { cmd: "profile", desc: "ver tu perfil" },
          { cmd: "level", desc: "ver tu nivel y XP" },
          { cmd: "leaderboard", desc: "ranking de niveles" }
        ]
      },
      {
        title: "💍 MATRIMONIO",
        items: [
          { cmd: "marry", desc: "casarte con alguien" },
          { cmd: "divorce", desc: "divorciarte" },
          { cmd: "marryhistory", desc: "historial de parejas" }
        ]
      },
      {
        title: "✏️ PERSONALIZAR",
        items: [
          { cmd: "setdescription", desc: "cambiar tu descripción" },
          { cmd: "setbirth", desc: "tu cumpleaños" },
          { cmd: "setgenre", desc: "tu género" },
          { cmd: "setfavourite", desc: "tu personaje favorito" },
          { cmd: "delbirth", desc: "borrar tu cumpleaños" },
          { cmd: "delfavourite", desc: "borrar favorito" },
          { cmd: "delgenre", desc: "borrar género" }
        ]
      },
      {
        title: "🎂 CUMPLEAÑOS",
        items: [
          { cmd: "birthdays", desc: "cumpleaños del grupo" },
          { cmd: "allbirthdays", desc: "todos los cumpleaños" }
        ]
      }
    ]
  },
  subbots: {
    emoji: "🤖",
    title: "SUB-BOTS",
    sections: [
      {
        title: "🔑 ACCESO",
        items: [
          { cmd: "qr", desc: "código QR" },
          { cmd: "code", desc: "código de pairing" },
          { cmd: "reenviar", desc: "reenviar tu código de pairing" },
          { cmd: "qrpremium", desc: "comando qrpremium" },
          { cmd: "listbots", desc: "Muestra el estado real de los sub-bots y del bot principal" }
        ]
      },
      {
        title: "🚪 CONTROL",
        items: [
          { cmd: "stop", desc: "comando stop" },
          { cmd: "delbot", desc: "borrar la sesión de un sub-bot" },
          { cmd: "subon", desc: "Prende un sub-bot solo en este grupo (.subon <numero>)" },
          { cmd: "suboff", desc: "Apaga un sub-bot solo en este grupo (.suboff <numero>)" }
        ]
      }
    ]
  },
  utilidades: {
    emoji: "🧰",
    title: "UTILIDADES",
    sections: [
      {
        title: "💠 SISTEMA",
        items: [
          { cmd: "ping", desc: "velocidad de respuesta" },
          { cmd: "menu", desc: "Muestra el menú con video, imagen y botón de categorías" },
          { cmd: "menu2", desc: "enlace de ZETA-CORE (solo owner)" },
          { cmd: "comando", desc: "Activa o desactiva comandos de forma global o por grupo" },
          { cmd: "commands", desc: "comando commands" },
          { cmd: "setlang", desc: "cambiar idioma" }
        ]
      },
      {
        title: "🛠️ HERRAMIENTAS",
        items: [
          { cmd: "del", desc: "borrar un mensaje" },
          { cmd: "getpic", desc: "foto de perfil" },
          { cmd: "toimage", desc: "sticker a imagen" },
          { cmd: "invite", desc: "link de invitación" },
          { cmd: "spack", desc: "comando spack" },
          { cmd: "hd", desc: "mejorar calidad de imagen" },
          { cmd: "ttsearch", desc: "buscar en TikTok" },
          { cmd: "soporte", desc: "soporte y verificación de WhatsApp" }
        ]
      },
      {
        title: "📮 OTROS",
        items: [
          { cmd: "owner", desc: "contacto del dueño" },
          { cmd: "grupos", desc: "grupos oficiales del bot" },
          { cmd: "suggest", desc: "mandar una sugerencia" },
          { cmd: "myid", desc: "comando myid" },
          { cmd: "ventas", desc: "planes y formas de pago" }
        ]
      },
      {
        title: "📌 OTROS",
        items: [
          { cmd: "setprimary", desc: "elegir el bot principal" }
        ]
      }
    ]
  },
  admin: {
    emoji: "🛡️",
    title: "ADMIN / GRUPO",
    sections: [
      {
        title: "⚠️ MODERACIÓN",
        items: [
          { cmd: "warn", desc: "advertir a alguien" },
          { cmd: "warns", desc: "ver los warns" },
          { cmd: "delwarn", desc: "quitar warns" },
          { cmd: "setwarnlimit", desc: "límite de warns" }
        ]
      },
      {
        title: "👥 MIEMBROS",
        items: [
          { cmd: "kick", desc: "expulsar del grupo (admin)" },
          { cmd: "promote", desc: "ascender a admin" },
          { cmd: "demote", desc: "quitar admin" },
          { cmd: "hidetag", desc: "Menciona a todo el grupo sin mostrar las etiquetas (tambien responde a audio, sticker, texto, foto o video) (admin)" }
        ]
      },
      {
        title: "🔓 GRUPO",
        items: [
          { cmd: "open", desc: "abrir el grupo" },
          { cmd: "close", desc: "cerrar el grupo" },
          { cmd: "antilink", desc: "anti enlaces (admin) (solo grupos)" },
          { cmd: "onlyadmin", desc: "solo admins escriben (solo grupos)" },
          { cmd: "group", desc: "info del grupo" },
          { cmd: "alerts", desc: "alertas del grupo" }
        ]
      },
      {
        title: "👋 BIENVENIDAS",
        items: [
          { cmd: "welcome", desc: "activar y enviar bienvenida + menú" },
          { cmd: "goodbye", desc: "activar despedida" },
          { cmd: "setwelcome", desc: "mensaje de bienvenida" },
          { cmd: "setgoodbye", desc: "mensaje de despedida" },
          { cmd: "groupimage", desc: "foto del grupo" }
        ]
      },
      {
        title: "📊 ESTADÍSTICAS",
        items: [
          { cmd: "msgcount", desc: "contar mensajes (solo grupos)" },
          { cmd: "topcount", desc: "top de mensajes (solo grupos)" },
          { cmd: "topinactive", desc: "top de inactivos (solo grupos)" }
        ]
      },
      {
        title: "💠 ACTIVACIÓN",
        items: [
          { cmd: "bot", desc: "Prende o apaga el bot dentro del grupo (admin)" },
          { cmd: "economy", desc: "comando economy" },
          { cmd: "nsfw", desc: "comando nsfw" },
          { cmd: "testwelcome", desc: "Probar la bienvenida con foto y menú" }
        ]
      }
    ]
  },
  reacciones: {
    emoji: "💙",
    title: "REACCIONES",
    sections: [
      {
        title: "😊 REACCIONES",
        items: [
          { cmd: "angry", desc: "Reacción: se enoja" },
          { cmd: "bath", desc: "Reacción: se baña" },
          { cmd: "bite", desc: "Reacción: muerde a" },
          { cmd: "bleh", desc: "Reacción: saca la lengua" },
          { cmd: "blush", desc: "Reacción: se sonroja" },
          { cmd: "bored", desc: "Reacción: se aburre" },
          { cmd: "call", desc: "Reacción: llama a" },
          { cmd: "clap", desc: "Reacción: aplaude" },
          { cmd: "coffee", desc: "Reacción: toma café" },
          { cmd: "cold", desc: "Reacción: tiene frío" },
          { cmd: "cook", desc: "Reacción: cocina" },
          { cmd: "cry", desc: "Reacción: llora" },
          { cmd: "cuddle", desc: "Reacción: se acurruca con" },
          { cmd: "dance", desc: "Reacción: baila" },
          { cmd: "dramatic", desc: "Reacción: hace un drama" },
          { cmd: "draw", desc: "Reacción: dibuja" },
          { cmd: "drunk", desc: "Reacción: está borrach@" },
          { cmd: "eat", desc: "Reacción: come" },
          { cmd: "facepalm", desc: "Reacción: se tapa la cara" },
          { cmd: "gaming", desc: "Reacción: juega" },
          { cmd: "greet", desc: "Reacción: saluda" },
          { cmd: "hang", desc: "Reacción: se cuelga" },
          { cmd: "happy", desc: "Reacción: está feliz" },
          { cmd: "heat", desc: "Reacción: tiene calor" },
          { cmd: "hug", desc: "Reacción: abraza" },
          { cmd: "icecream", desc: "Reacción: come helado" },
          { cmd: "impregnate", desc: "Reacción: deja embarazada a" },
          { cmd: "jump", desc: "Reacción: salta" },
          { cmd: "kicked", desc: "Reacción: patea a" },
          { cmd: "kill", desc: "Reacción: elimina a" },
          { cmd: "kiss", desc: "Reacción: besa" },
          { cmd: "kisscheek", desc: "Reacción: besa la mejilla de" },
          { cmd: "kisshead", desc: "Reacción: besa la cabeza de" },
          { cmd: "laugh", desc: "Reacción: se ríe" },
          { cmd: "lewd", desc: "Reacción: piensa mal" },
          { cmd: "lick", desc: "Reacción: lame a" },
          { cmd: "look", desc: "Reacción: mira a" },
          { cmd: "love", desc: "Reacción: ama" },
          { cmd: "nope", desc: "Reacción: dice que no" },
          { cmd: "pat", desc: "Reacción: acaricia" },
          { cmd: "poke", desc: "Reacción: molesta a" },
          { cmd: "pout", desc: "Reacción: hace pucheros" },
          { cmd: "psycho", desc: "Reacción: se pone psicópata con" },
          { cmd: "punch", desc: "Reacción: golpea a" },
          { cmd: "push", desc: "Reacción: empuja a" },
          { cmd: "read", desc: "Reacción: lee" },
          { cmd: "run", desc: "Reacción: corre" },
          { cmd: "sad", desc: "Reacción: está triste" },
          { cmd: "scared", desc: "Reacción: se asusta" },
          { cmd: "scream", desc: "Reacción: grita" },
          { cmd: "scrub", desc: "Reacción: frota a" },
          { cmd: "seduce", desc: "Reacción: seduce" },
          { cmd: "shy", desc: "Reacción: se pone tímid@" },
          { cmd: "sick", desc: "Reacción: se siente mal" },
          { cmd: "sing", desc: "Reacción: canta" },
          { cmd: "slap", desc: "Reacción: cachetea a" },
          { cmd: "sleep", desc: "Reacción: se duerme" },
          { cmd: "smile", desc: "Reacción: sonríe" },
          { cmd: "smoke", desc: "Reacción: fuma" },
          { cmd: "sneeze", desc: "Reacción: estornuda" },
          { cmd: "spit", desc: "Reacción: escupe a" },
          { cmd: "step", desc: "Reacción: pisa a" },
          { cmd: "study", desc: "Reacción: estudia" },
          { cmd: "talk", desc: "Reacción: habla con" },
          { cmd: "think", desc: "Reacción: piensa" },
          { cmd: "tickle", desc: "Reacción: hace cosquillas a" },
          { cmd: "walk", desc: "Reacción: camina" },
          { cmd: "yawn", desc: "Reacción: bosteza" }
        ]
      }
    ]
  },
  uno: {
    emoji: "🃏",
    title: "JUEGOS / UNO",
    sections: [
      {
        title: "🎮 JUEGOS",
        items: [
          { cmd: "uno", desc: "comando uno" },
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
    sections: [
      {
        title: "🍥 ANIME",
        items: [
          { cmd: "ani", desc: "búsqueda, temporada, calidad e idioma" }
        ]
      }
    ]
  }
}

export { menuOrder, menuAliases, menuCategories }
