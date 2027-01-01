import { downloadMediaMessage } from '@whiskeysockets/baileys';
import pino from 'pino';

const waLogger = pino({ level: 'silent' });

const MEDIA_TYPES = ['imageMessage', 'videoMessage', 'audioMessage', 'documentMessage', 'stickerMessage'];

function findMedia(message) {
  if (!message) return null;
  const inner = message.viewOnceMessageV2?.message
    || message.viewOnceMessage?.message
    || message.viewOnceMessageV2Extension?.message
    || message;
  for (const t of MEDIA_TYPES) {
    if (inner[t]) return { type: t, node: inner[t], message: inner };
  }
  return null;
}

export function getMediaInfo(msg) {
  const ctxInfo = msg.message?.extendedTextMessage?.contextInfo
    || msg.message?.imageMessage?.contextInfo
    || msg.message?.videoMessage?.contextInfo;
  const quoted = ctxInfo?.quotedMessage;

  let found = null;
  let target = null;
  if (quoted) {
    found = findMedia(quoted);
    if (found) {
      target = {
        key: {
          remoteJid: msg.key.remoteJid,
          fromMe: false,
          id: ctxInfo.stanzaId,
          participant: ctxInfo.participant,
        },
        message: found.message,
      };
    }
  }
  if (!found) {
    found = findMedia(msg.message);
    target = msg;
  }
  if (!found) return null;

  const n = found.node;
  return {
    type: found.type,
    mimetype: n.mimetype || '',
    fileLength: Number(n.fileLength || 0),
    fileName: n.fileName || '',
    target,
  };
}

export async function downloadMedia(sock, msg) {
  const info = getMediaInfo(msg);
  if (!info) return null;
  try {
    const buffer = await downloadMediaMessage(
      info.target,
      'buffer',
      {},
      { logger: waLogger, reuploadRequest: sock.updateMediaMessage },
    );
    return { buffer, info };
  } catch {
    return null;
  }
}
