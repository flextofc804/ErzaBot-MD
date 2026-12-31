import { getUser, addPayment } from '../../config/database.js';

const PACKAGES = {
  basico:   { nombre: 'Basico',   monto: 5,  rango: 'vip',     dias: 30, desc: '500MB max, 10 cmds/dia' },
  vip:      { nombre: 'VIP',      monto: 10, rango: 'vip',     dias: 30, desc: '2GB max, 50 cmds/dia, stickers con sonido' },
  premium:  { nombre: 'Premium',  monto: 20, rango: 'premium', dias: 30, desc: 'Sin limite, comandos exclusivos, prioridad' },
};

export default {
  name: 'comprar',
  aliases: ['buy', 'paquetes'],
  category: 'admin',
  requiredRank: 'free',
  async execute(sock, msg, args, ctx) {
    const chat = msg.key.remoteJid;
    const key = (args[0] || '').toLowerCase();
    if (!key || !PACKAGES[key]) {
      let txt = 'Paquetes disponibles:\n';
      for (const [k, p] of Object.entries(PACKAGES)) txt += `• ${k}: ${p.nombre} - $${p.monto} (${p.desc})\n`;
      txt += '
⋆｡°✩ 𝐉𝐮𝐯𝐢𝐚𝐁𝐨𝐭-𝐌𝐃 ✩°｡⋆
ʚ ¿QUÉ COMPRAMOS? ɞ
> Uso de comando: !comprar <basico|vip|premium>'
      return sock.sendMessage(chat, { text: txt }, { quoted: msg });
    }
    const p = PACKAGES[key];
    const u = getUser(ctx.user.numero || ctx.numero);
    const ref = `PKG-${Date.now()}`;
    addPayment(u.id, p.nombre, p.monto, ref);
    const link = process.env.PAYMENT_LINK || 'https://example.com/pay';
    await sock.sendMessage(chat, {
      text: `Paquete: ${p.nombre}\nMonto: $${p.monto}\nReferencia: ${ref}\n\nPaga en: ${link}\nLuego el owner activara tu cuenta.\nEnvia comprobante al owner.`
    }, { quoted: msg });
  }
};
