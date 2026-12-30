import { banUser } from '../../config/database.js';

export default {
  name: 'ban',
  aliases: [],
  category: 'admin',
  requiredRank: 'owner',
  async execute(sock, msg, args, ctx) {
    const chat = msg.key.remoteJid;
    const num = (args[0] || '').replace(/\D/g, '');
    if (!num) return sock.sendMessage(chat, { text: 'Uso: !ban <numero>' }, { quoted: msg });
    banUser(num, 1);
    await sock.sendMessage(chat, { text: `Usuario ${num} baneado.` }, { quoted: msg });
  }
};
