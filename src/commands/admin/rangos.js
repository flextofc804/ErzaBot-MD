export default {
  name: 'rangos',
  aliases: ['myrank', 'mystatus'],
  category: 'admin',
  requiredRank: 'free',
  async execute(sock, msg, args, ctx) {
    const chat = msg.key.remoteJid;
    const u = ctx.user;
    await sock.sendMessage(chat, { text: `Tu numero: ${u.numero}\nRango: ${u.rango}\nComandos hoy: ${u.comandos_usados_hoy}\nExpira: ${u.expiracion ? new Date(u.expiracion).toLocaleString() : 'sin expiracion'}` }, { quoted: msg });
  }
};
