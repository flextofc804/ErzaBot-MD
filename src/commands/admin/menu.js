import { allCommands } from '../registry.js';

export default {
  name: 'menu',
  aliases: ['help', 'ayuda'],
  category: 'admin',
  requiredRank: 'free',
  async execute(sock, msg, args, ctx) {
    const chat = msg.key.remoteJid;
    const cmds = allCommands().map(c => `!${c.name}`).join(', ');
    await sock.sendMessage(chat, { text: `Comandos disponibles:\n${cmds}` }, { quoted: msg });
  }
};
