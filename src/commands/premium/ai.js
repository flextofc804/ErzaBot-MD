import { aiAsk } from '../../utils/downloader.js';

export default {
  name: 'ai',
  aliases: ['gpt', 'claude'],
  category: 'premium',
  requiredRank: 'premium',
  async execute(sock, msg, args, ctx) {
    const chat = msg.key.remoteJid;
    const q = args.join(' ').trim();
    if (!q) return sock.sendMessage(chat, { text: 'Uso: !ai <pregunta>' }, { quoted: msg });
    await sock.sendMessage(chat, { text: 'Pensando...' }, { quoted: msg });
    const ans = await aiAsk(q);
    await sock.sendMessage(chat, { text: ans }, { quoted: msg });
  }
};
