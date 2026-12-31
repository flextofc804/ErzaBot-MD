<p align="center">
  <img src="./plugins/secreto/juvia-banner.jpg" alt="JuviaBot-MD" width="100%" />
</p>

<h1 align="center">👩 JuviaBot-MD 👩</h1>

<p align="center">
  <b>Bot de WhatsApp con sub-bots 24/7 y más de 430 comandos</b><br/>
  <sub>Descargas · Stickers · Gacha anime · Economía · Administración de grupos · UNO · Panel web</sub>
</p>

<p align="center">
  <a href="https://chat.whatsapp.com/HurikkSgXWbIdxH1S99MUz">
    <img src="https://img.shields.io/badge/GRUPO_OFICIAL-UNIRME-25D366?style=for-the-badge&logo=whatsapp&logoColor=white" alt="Grupo oficial" />
  </a>
  <a href="https://wa.me/5491127289595">
    <img src="https://img.shields.io/badge/DUEÑO-CONTACTAR-9B2235?style=for-the-badge&logo=whatsapp&logoColor=white" alt="Contactar al dueño" />
  </a>
  <a href="https://github.com/flextofc804/JuviaBot-MD">
    <img src="https://img.shields.io/badge/GITHUB-JUVIABOT--MD-181717?style=for-the-badge&logo=github&logoColor=white" alt="GitHub" />
  </a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Node.js-%E2%89%A518-339933?style=for-the-badge&logo=node.js&logoColor=white" alt="Node.js" />
  <img src="https://img.shields.io/badge/Baileys-6.7-25D366?style=for-the-badge&logo=whatsapp&logoColor=white" alt="Baileys" />
  <img src="https://img.shields.io/badge/Versión-2.1.0-9B2235?style=for-the-badge" alt="Versión" />
  <img src="https://img.shields.io/badge/Comandos-430%2B-ff69b4?style=for-the-badge" alt="Comandos" />
</p>

---

## ✨ ¿Qué es JuviaBot-MD?

<img align="right" width="190" src="./web/avatar.jpg" alt="Juvia" />

**JuviaBot-MD** es un bot de WhatsApp hecho con **Node.js** y **Baileys**.  
Incluye un bot principal que funciona todo el día y **sub-bots** que cada persona puede vincular con su propio número.

- 🤖 **Sub-bots 24/7**: sesiones aisladas, reconexión automática y pausa sin perder la sesión.
- 🧩 **Comandos modulares**: 230 plugins con más de 430 comandos y alias.
- 👥 **Control por grupo**: modo automático, solo oficial o sub-bots + oficial.
- 🖥️ **Panel web** integrado para administrar bots, comandos y grupos.
- 🔐 **Sesiones cifradas** con `SESSIONS_ENCRYPTION_KEY` (opcional).
- 🌐 **Descargas propias**: YouTube, TikTok, Instagram, Facebook, X, Pinterest, MediaFire y Pixiv.

<br clear="right"/>

---

## ⚡ Lo que puede hacer

| | Función | Detalle |
| :-: | :--- | :--- |
| 📥 | **Descargas** | Música y video de YouTube (`.play`, `.play2`, `.ytsearch`), TikTok, Instagram, Facebook, X, Pinterest, MediaFire y Pixiv. |
| 🎨 | **Stickers** | Imagen o video a sticker, `.brat`, packs propios con `.newpack`, `.stickeradd`, `.getpack` y metadata. |
| 🎴 | **Gacha anime** | `.rollwaifu`, reclamo con `.c`, colección `.waifus`, tienda `.haremshop`, intercambios `.trade` y rankings. |
| 💰 | **Economía** | `.daily`, `.work`, `.crime`, apuestas `.coinflip` / `.roulette`, banco `.deposit` / `.withdraw` y `.economyboard`. |
| 👤 | **Perfil** | Niveles y XP, `.profile`, `.leaderboard`, matrimonio `.marry`, cumpleaños y descripción personal. |
| 🛡️ | **Grupos** | `.warn`, `.kick`, `.promote`, `.open` / `.close`, `.antilink`, `.onlyadmin`, bienvenida, despedida y contador de mensajes. |
| 🃏 | **UNO** | Partidas con apuesta: `.uno create`, `.uno join`, `.uno start`, historial y ranking. |
| 📺 | **Anime** | Buscar y descargar con `.ani` (temporada, calidad e idioma). |
| 💞 | **Reacciones** | Más de 60 reacciones animadas: `.hug`, `.kiss`, `.pat`, `.slap`, `.dance` y más. |
| 🧰 | **Utilidades** | `.ping`, `.status`, `.bots`, `.menu`, `.getpic`, `.toimage`, `.suggest` y más. |
| 🤖 | **Sub-bots** | Vinculación con código o QR, pausa, borrado y control por grupo. |
| 🖥️ | **Panel web** | Gestiona sub-bots, grupos y comandos desde el navegador. |

---

## 🤖 Sub-bots 24/7

<p align="center">
  <img src="./media/menus/subbots.jpg" alt="Sub-bots JuviaBot-MD" width="88%" />
</p>

Un sub-bot es **otra cuenta de WhatsApp** conectada al mismo bot. Tiene su propia sesión, sus propios grupos y responde con **todos los comandos**.

### 🔗 Vincular un sub-bot

| Comando | Qué hace |
| :--- | :--- |
| `.code` / `.code <número>` | Genera un **código de 8 dígitos** (vence en 2 minutos). |
| `.qr <número>` | Genera un **código QR** para escanear. |
| `.reenviar` / `.recode` | Reenvía tu código de vinculación. |
| `.bots` / `.listbots` | Lista los bots activos y su estado en tiempo real. |
| `.delbot <número>` | Cierra la sesión y borra los datos del sub-bot. |
| `.pausarbot` / `.dormirbot` | Pausa el bot **sin borrar su sesión**. |
| `.prenderbot` / `.despertarbot` / `.encenderbot` | Vuelve a encender un bot pausado. |

### 👥 Control en grupos

| Comando | Qué hace |
| :--- | :--- |
| `.subbots on` | Responden los sub-bots **y** el bot oficial. |
| `.subbots off` | Responde **solo** el bot oficial. |
| `.subbots auto` | Si está el oficial, los sub-bots callan; si no está, responden. |
| `.suboff <número>` | Apaga **un sub-bot** solo en ese grupo. |
| `.subon <número>` | Vuelve a prender ese sub-bot en el grupo. |
| `JuviaBot.off` | Apaga el bot en ese chat (texto exacto, sin prefijo, solo dueño). |

> 💡 **Consejo:** si un sub-bot se apaga en un grupo, su sesión sigue guardada. Se prende de nuevo con `.subon` o desde el bot oficial, sin escanear nada.

---

## 📚 Comandos

El prefijo por defecto es `#`, pero el bot acepta: `#  $  %  &  /  .  !  ?  ;`  
Escribí **`.menu`** (o `.menu2`) para ver el menú completo con imagen. Los ejemplos usan `.`.

| Categoría | Comandos destacados |
| :--- | :--- |
| 👑 **Owner** | `.update`, `.reload`, `.backup`, `.modo`, `.setname`, `.setpfp`, `.setmenu`, `.setbanner`, `.givechar`, `.logout`, `.join` |
| 💰 **Economía** | `.daily`, `.work`, `.crime`, `.coinflip`, `.roulette`, `.balance`, `.deposit`, `.withdraw`, `.givecoins`, `.economyboard` |
| 🎨 **Stickers** | `.sticker`, `.brat`, `.newpack`, `.stickeradd`, `.stickerpacks`, `.getpack`, `.delpack`, `.setstickermeta` |
| 🎴 **Gacha** | `.rollwaifu`, `.c`, `.waifus`, `.haremshop`, `.buycharacter`, `.sell`, `.trade`, `.charinfo`, `.waifusboard` |
| 📥 **Descargas** | `.play`, `.play2`, `.ytsearch`, `.tiktok`, `.instagram`, `.facebook`, `.twitter`, `.pinterest`, `.mediafire`, `.pixiv` |
| 👤 **Perfil** | `.profile`, `.level`, `.leaderboard`, `.marry`, `.divorce`, `.setdescription`, `.birthdays`, `.group` |
| 🤖 **Sub-bots** | `.code`, `.qr`, `.bots`, `.delbot`, `.pausarbot`, `.prenderbot`, `.subon`, `.suboff`, `.subbots` |
| 🛡️ **Admin / Grupos** | `.warn`, `.kick`, `.promote`, `.demote`, `.open`, `.close`, `.antilink`, `.onlyadmin`, `.welcome`, `.goodbye`, `.msgcount`, `.topcount`, `.topinactive`, `.kick all` |
| 🃏 **UNO** | `.uno create`, `.uno join`, `.uno start`, `.unohistory`, `.unostats`, `.unotop` |
| 📺 **Anime** | `.ani` |
| 💞 **Reacciones** | `.hug`, `.kiss`, `.pat`, `.slap`, `.dance`, `.cry`, `.coffee` y más de 60 |
| 🧰 **Utilidades** | `.ping`, `.status`, `.menu`, `.del`, `.getpic`, `.toimage`, `.invite`, `.owner`, `.setlang`, `.suggest` |

<details>
<summary>📂 <b>Ver todas las categorías del menú</b></summary>

<br/>

| Categoría | Vista previa |
| :--- | :--- |
| 🎨 Stickers | <img src="./media/menus/stickers.jpg" width="260" /> |
| 🎴 Gacha | <img src="./media/menus/gacha.jpg" width="260" /> |
| 📥 Descargas | <img src="./media/menus/descargas.jpg" width="260" /> |
| 👤 Perfil | <img src="./media/menus/perfil.jpg" width="260" /> |
| 🛡️ Admin | <img src="./media/menus/admin.jpg" width="260" /> |

</details>

---

## 🚀 Instalación rápida

**Requisitos:** Node.js 18 o superior, Git y WhatsApp en el teléfono.

```bash
# 1. Clonar el repositorio
git clone https://github.com/flextofc804/JuviaBot-MD.git
cd JuviaBot-MD

# 2. Instalar dependencias
npm install

# 3. Configurar dueño y prefijo en config.js (opcional: copiar .env.example a .env)

# 4. Arrancar el bot
npm start
```

1. 📱 Al arrancar, el bot muestra un **QR en la terminal**. Escanealo desde WhatsApp → **Dispositivos vinculados**.
2. ✅ Cuando conecta, escribí **`.menu`** en tu chat para ver los comandos.
3. 🤖 Para crear un sub-bot, escribí **`.code <número>`** y seguí los pasos del mensaje.
4. 🖥️ El **panel web** se inicia junto con el bot para administrar sub-bots, grupos y comandos.

> ⚠️ Nunca subas `sessions/`, `.env` ni `database.json` con datos privados a GitHub. El archivo `.gitignore` ya los excluye.

---

## ⚙️ Configuración

### `config.js`

| Variable | Descripción |
| :--- | :--- |
| `OWNER_NUMERO` / `OWNER_NUMEROS` | Número(s) del dueño con código de país, sin `+`. |
| `PREFIJO` | Prefijo principal del bot (por defecto `#`). |
| `JUVIA_CLAVE_MENU` | Clave para el menú secreto `.juviabot`. |
| `NEXURY_API_KEY` | Key de la API para `.play`, `.play2` y `.s2`. Se lee de `.env` o de `nexury.txt` (no se sube al repo). |
| `CANAL_CODIGO` / `CANAL_LINK` | Canal oficial de WhatsApp. La ID `@newsletter` y el nombre se resuelven al arrancar con `newsletterMetadata("invite", CANAL_CODIGO)` y quedan en memoria. |
| `GRUPO_ID` / `GRUPO_CODIGO` | Grupo oficial para el comando manual `.grupo` (solo dueño). |

### `.env` (opcional)

| Variable | Uso |
| :--- | :--- |
| `SESSIONS_ENCRYPTION_KEY` | Cifra las sesiones guardadas en disco. |
| `ACCESS_TOKEN` | Token de GitHub para `.update`. |
| `NEXURY_API_KEY` | Key de la API de música y video. |
| `PANEL_PASS` / `PANEL_KEY` | Acceso y clave del panel web. |
| `PANEL_PUBLIC_URL` | URL pública del panel (si usás túnel). |

---

## 🗂️ Estructura del proyecto

```text
JuviaBot-MD/
├── 📄 index.js              # Arranque del bot principal y reconexión
├── 📄 subbot-worker.js      # Worker de cada sub-bot
├── 📄 config.js             # Dueño, prefijo, canal y API
├── 📄 menus.js              # Categorías y comandos del menú
├── 📁 comandos/             # 230 plugins por categoría
│   ├── admin/  descargas/  economia/  gacha/
│   ├── grupos/  perfil/  reacciones/  stickers/
│   ├── subbots/  utilidades/
├── 📁 lib/                  # Handler, base de datos, sub-bots, utils
├── 📁 web/                  # Panel web y túnel
├── 📁 media/                # Imágenes del menú y stickers
├── 📁 plugins/              # Recursos y menú secreto
└── 📁 sessions/             # Sesiones (se genera en el host)
```

---

## 🔗 Enlaces y comunidad

<p align="center">
  <a href="https://chat.whatsapp.com/HurikkSgXWbIdxH1S99MUz">
    <img src="https://img.shields.io/badge/💬_GRUPO_OFICIAL-ÚNETE-25D366?style=for-the-badge&logo=whatsapp&logoColor=white" alt="Grupo oficial" />
  </a>
  <a href="https://wa.me/5491127289595">
    <img src="https://img.shields.io/badge/👑_DUEÑO-ESCRIBIR-9B2235?style=for-the-badge&logo=whatsapp&logoColor=white" alt="Dueño" />
  </a>
  <a href="https://github.com/flextofc804/JuviaBot-MD">
    <img src="https://img.shields.io/badge/⭐_GITHUB-JUVIABOT--MD-181717?style=for-the-badge&logo=github&logoColor=white" alt="GitHub" />
  </a>
</p>

- 💬 **Grupo oficial:** [chat.whatsapp.com/HurikkSgXWbIdxH1S99MUz](https://chat.whatsapp.com/HurikkSgXWbIdxH1S99MUz)
- 👑 **Dueño:** [+54 9 11 2728-9595](https://wa.me/5491127289595)
- 📡 **Canal oficial:** ꒰ᐢ. .ᐢ꒱ ᴊᴜᴠɪᴀʙᴏᴛ-ᴍᴅ/ᴄʜᴀɴᴇᴇʟ/ᴏꜰᴄ 👩
- 📦 **Repositorio:** [github.com/flextofc804/JuviaBot-MD](https://github.com/flextofc804/JuviaBot-MD)

---

<p align="center">
  <img src="./media/stickers-anime/juvia.webp" width="90" alt="Juvia sticker" />
</p>

<p align="center">
  <b>JuviaBot-MD</b> · Hecho con 💖 para la comunidad<br/>
  <sub>Basado en <a href="https://github.com/WhiskeySockets/Baileys">Baileys</a> · Temática de Juvia Lockser (Fairy Tail)</sub>
</p>
