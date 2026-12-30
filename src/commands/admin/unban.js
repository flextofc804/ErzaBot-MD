import { banUser } from '../../config/database.js';

export default {
  name: 'unban',
  aliases: [],
  category: 'admin',
  requiredRank: 'owner',
  async execute(sock, msg, args, ctx) {
    const chat = msg.key.remoteJid;
    const num = (args[0] || '').replace(/\D/g, '');
    if (!num) return sock.sendMessage(chat, { text: 'Uso: !unban <numero>' }, { quoted: msg });
    banUser(num, 0);
    await sock.sendMessage(chat, { text: `Usuario ${num} desbaneado.` }, { quoted: msg });
  }
};
