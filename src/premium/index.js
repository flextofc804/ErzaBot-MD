import { COMMANDS } from './config.js';
import { checkRank, executeCommand } from './middleware.js';
import * as db from './db.js';

import batchImpl from './commands/batch.js';
import compressImpl from './commands/compress.js';
import ttsImpl from './commands/tts.js';
import aiImpl from './commands/ai.js';
import stickerhdImpl from './commands/stickerhd.js';
import rembgImpl from './commands/rembg.js';
import translateImpl from './commands/translate.js';
import spamImpl from './commands/spam.js';
import broadcastImpl from './commands/broadcast.js';
import addcreditsImpl from './commands/addcredits.js';

const IMPLS = {
  batch: batchImpl,
  compress: compressImpl,
  tts: ttsImpl,
  ai: aiImpl,
  stickerhd: stickerhdImpl,
  rembg: rembgImpl,
  translate: translateImpl,
  spam: spamImpl,
  broadcast: broadcastImpl,
  addcredits: addcreditsImpl,
};

function wrap(name) {
  return (sock, msg, args = []) => executeCommand(name, sock, msg, args, IMPLS[name]);
}

const premiumCommands = {
  batch: wrap('batch'),
  compress: wrap('compress'),
  tts: wrap('tts'),
  ai: wrap('ai'),
  stickerhd: wrap('stickerhd'),
  rembg: wrap('rembg'),
  translate: wrap('translate'),
  spam: wrap('spam'),
  broadcast: wrap('broadcast'),
  addcredits: wrap('addcredits'),

  handle(name, sock, msg, args = []) {
    const n = String(name || '').toLowerCase();
    const alias = Object.keys(COMMANDS).find(
      (k) => k === n || (COMMANDS[k].aliases || []).includes(n),
    );
    if (!alias) return;
    return executeCommand(alias, sock, msg, args, IMPLS[alias]);
  },

  checkRank,

  commands: Object.keys(COMMANDS).map((name) => ({
    name,
    aliases: COMMANDS[name].aliases || [],
    category: 'premium',
    requiredRank: COMMANDS[name].requiredRank,
    execute: (sock, msg, args) => executeCommand(name, sock, msg, args, IMPLS[name]),
  })),

  db,
};

export { premiumCommands, checkRank, executeCommand, db, COMMANDS };
export default premiumCommands;
