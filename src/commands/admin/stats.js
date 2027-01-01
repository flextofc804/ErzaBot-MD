import { stats } from '../../config/database.js';

export default {
  name: 'stats',
  aliases: [],
  category: 'admin',
  requiredRank: 'owner',
  async execute(sock, msg, args, ctx) {
    const chat = msg.key.remoteJid;
    const s = stats();
    await sock.sendMessage(chat, { text: `Usuarios: ${s.totalUsers}\nComandos hoy: ${s.cmdsHoy}\nIngresos hoy: $${s.ingresosHoy}\nPagos pendientes: ${s.pendientes}` }, { quoted: msg });
  }
};
