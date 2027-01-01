import { downloadMediaMessage } from '@whiskeysockets/baileys';
import pino from 'pino';

const logger = pino({ level: 'silent' });

export async function downloadQuotedMedia(sock, msg) {
  const chat = msg.key.remoteJid;
  const ctx = msg.message?.extendedTextMessage?.contextInfo;
  if (!ctx?.quotedMessage) return null;
  const quotedMsg = {
    key: {
      remoteJid: chat,
      fromMe: false,
      id: ctx.stanzaId,
      participant: ctx.participant,
    },
    message: ctx.quotedMessage,
  };
  try {
    const buf = await downloadMediaMessage(quotedMsg, 'buffer', {}, { logger, reuploadRequest: sock.updateMediaMessage });
    return buf;
  } catch (e) {
    return null;
  }
}

export async function downloadOwnMedia(msg) {

  try {
    const buf = await downloadMediaMessage(msg, 'buffer', {}, { logger });
    return buf;
  } catch (e) {
    return null;
  }
}
