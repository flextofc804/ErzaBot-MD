import makeWASocket, { useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion } from '@whiskeysockets/baileys';
import pino from 'pino';
import chalk from 'chalk';
import fs from 'node:fs';
import path from 'node:path';
import { Boom } from '@hapi/boom';
import { normalizeNumber, checkAccess, consumeUsage, isOwnerNumber } from './middlewares/auth.js';
import { findCommand } from './commands/registry.js';
import { cleanTemp } from './queues/processor.js';
import * as db from './config/database.js';

const PREFIX = process.env.PREFIX || '!';
const logger = pino({ level: 'silent' });

async function start() {
  const { state, saveCreds } = await useMultiFileAuthState('./sessions');
  const { version } = await fetchLatestBaileysVersion();
  const sock = makeWASocket({
    version,
    logger,
    printQRInTerminal: true,
    auth: state,
    browser: ['ZENITH-BOT', 'Chrome', '1.0.0'],
  });

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', (update) => {
    const { connection, lastDisconnect, qr } = update;
    if (connection === 'open') {
      console.log(chalk.green.bold('Bot conectado a WhatsApp'));
    } else if (connection === 'close') {
      const shouldReconnect = (lastDisconnect?.error instanceof Boom)
        ? lastDisconnect.error.output?.statusCode !== DisconnectReason.loggedOut
        : true;
      console.log(chalk.yellow('Conexion cerrada. Reconectando:', shouldReconnect));
      if (shouldReconnect) start();
    }
  });

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;
    for (const msg of messages) {
      try {
        if (!msg.message) continue;
        if (msg.key.fromMe) continue;
        const chat = msg.key.remoteJid;
        if (chat === 'status@broadcast') continue;

        const senderJid = msg.key.participant || msg.key.remoteJid;
        const numero = normalizeNumber(senderJid);

        const text = msg.message.conversation
          || msg.message.extendedTextMessage?.text
          || msg.message.imageMessage?.caption
          || msg.message.videoMessage?.caption
          || '';

        if (!text.startsWith(PREFIX)) continue;

        const parts = text.slice(PREFIX.length).trim().split(/\s+/);
        const cmdName = (parts.shift() || '').toLowerCase();
        const args = parts;
        const cmd = findCommand(cmdName);
        if (!cmd) continue;

        console.log(chalk.cyan(`[${numero}] !${cmdName}`));

        const requiredRank = cmd.requiredRank || 'free';
        const access = await checkAccess({ numero, requiredRank });
        if (!access.ok) {
          await sock.sendMessage(chat, { text: access.reason }, { quoted: msg });
          continue;
        }

        const user = access.user;
        const ctx = { numero, user, limits: access.limits, sock };

        try {
          await cmd.execute(sock, msg, args, ctx);
          consumeUsage(user);
        } catch (e) {
          console.log(chalk.red('Error comando:'), e?.message || e);
          await sock.sendMessage(chat, { text: 'Error: ' + (e?.message || 'desconocido') }, { quoted: msg });
        }
      } catch (e) {
        console.log(chalk.red('Error mensaje:'), e?.message || e);
      }
    }
  });

  setInterval(cleanTemp, 30 * 60 * 1000);

  console.log(chalk.blue('Bot iniciado. Esperando QR...'));
}

start().catch((e) => {
  console.error(chalk.red('Fallo al iniciar:'), e);
  process.exit(1);
});
