import { panel, obtenerMetaGrupo, getGroupSettings, getUserEconomy, getUserProfile, getUserGacha, getWarns, addXP, formatCoins, getRarityColor, reaccionar, startTyping, stopTyping, sleep, tempFile, removeFile, searchHistory, ttSearchCooldown, gachaCharacters, config, downloadMediaMessage, getContentType, fs, path, pino, axios, crypto, enviarPortada, decorarPortada, fmtDuracion, fmtVisitas, isNsfwText, normalizeText, menuCategorias, contarUsuariosBot, formatearUptime, fechaHoraArgentina, imageToSticker, videoToSticker, stickerToImage, primerFrameVideo, loadSharp, loadFfmpeg, stickerListo, spackPorNombre, SPACK_PENDIENTES, mandarPackReal, sendAlbumVideos, enviarMenuVisual, elegirSimbolos, estilizarLetra, jidCore, jidVariantSet, jidANumero, numeroLimpioSub, pinSearchCooldown, iniciarSubBot, detenerSubBot, SUBBOTS, PEDIGO_CODIGO, PREFIJOS_BASE } from "../../lib/legacy-bridge.js"

export default {
  command: ["grupos", "groups", "grupooficial", "gruposoficiales"],
  category: "utilidades",
  group: false,
  admin: false,
  botAdmin: false,
  owner: false,
  description: "Grupos oficiales de JuviaBot-MD",
  async execute(sock, m, args, ctx) {
    const msg = m.mensaje || { key: m.key, message: {} }
    const from = m.chat
    const reply = (texto, extra) => m.reply(texto, extra)

    const texto = [
      "⋆｡°✩ 𝐉𝐮𝐯𝐢𝐚𝐁𝐨𝐭-𝐌𝐃 ✩°｡⋆ 💙",
      "╭─「 💙 𝐆𝐑𝐔𝐏𝐎𝐒 𝐎𝐅𝐈𝐂𝐈𝐀𝐋𝐄𝐒 🩵 」",
      "",
      "¡Hola! 👋 ¿Todavía no estás",
      "en nuestros grupos oficiales? 💙",
      "",
      "Unite y sé parte de la 🫧",
      "comunidad de *JuviaBot-MD* 🩵",
      "Ahí vas a poder usar el bot,",
      "pedir ayuda, enterarte de 💎",
      "comandos nuevos, actualizaciones",
      "y todas las novedades antes",
      "que nadie ✨💙",
      "",
      "👥 *Grupo Oficial* 💙",
      "› https://chat.whatsapp.com/HurikkSgXWbIdxH1S99MUz?s=cl&p=a&iam=2",
      "",
      "🌐 *Comunidad* 🩵",
      "› https://chat.whatsapp.com/DaUg6zbfulH8NyCEGN004o",
      "",
      "📢 *Canal Oficial* 💙",
      "› https://whatsapp.com/channel/0029VbERSuIDjiOcCr9HZ71u",
      "",
      "📌 En el canal subimos avisos, 🔵",
      "novedades y cuando el bot",
      "está en mantenimiento. ❄️",
      "",
      "🤝 Invitá a tus amigos y 🦋",
      "compartilo para que más",
      "gente se sume. 🫧",
      "",
      "╰─ ✦ Unite y quedate al tanto 💙",
      "de todas las novedades 🩵",
      "¡Te esperamos adentro! ✨💙"
    ].join("\n")

    const ruta = path.resolve(process.cwd(), "media", "grupos.jpg")
    try {
      if (fs.existsSync(ruta)) {
        await sock.sendMessage(from, { image: fs.readFileSync(ruta), caption: texto }, { quoted: msg })
      } else {
        await sock.sendMessage(from, { image: { url: "https://i.ibb.co/pB2JQYL2/Whats-App-Image-2026-12-29-at-21-44-13.jpg" }, caption: texto }, { quoted: msg })
      }
    } catch (e) {
      console.log("grupos falló:", e?.message || e)
      await reply(texto)
    }
  }
}