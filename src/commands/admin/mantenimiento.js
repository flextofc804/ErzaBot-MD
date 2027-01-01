import { setSetting, getSetting } from '../../config/database.js';

export default {
  name: 'mantenimiento',
  aliases: ['maintenance'],
  category: 'admin',
  requiredRank: 'owner',
  async execute(sock, msg, args, ctx) {
    const chat = msg.key.remoteJid;
    const cur = getSetting('maintenance', 'false');
    const next = cur === 'true' ? 'false' : 'true';
    setSetting('maintenance', next);
    await sock.sendMessage(chat, { text: `Modo mantenimiento: ${next}` }, { quoted: msg });
  }
};
