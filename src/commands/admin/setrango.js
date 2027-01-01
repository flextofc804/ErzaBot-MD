import { setRango } from '../../config/database.js';

export default {
  name: 'setrango',
  aliases: [],
  category: 'admin',
  requiredRank: 'owner',
  async execute(sock, msg, args, ctx) {
    const chat = msg.key.remoteJid;
    const num = (args[0] || '').replace(/\D/g, '');
    const rango = args[1];
    if (!num || !['free', 'vip', 'premium', 'owner'].includes(rango)) {
      return sock.sendMessage(chat, { text: 'Uso: !setrango <numero> <free|vip|premium|owner>' }, { quoted: msg });
    }
    const dias = parseInt(args[2] || '0', 10);
    setRango(num, rango, dias);
    await sock.sendMessage(chat, { text: `Rango de ${num} actualizado a ${rango}${dias ? ` (${dias} dias)` : ''}.` }, { quoted: msg });
  }
};
