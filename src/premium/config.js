export const RANKS = { free: 0, vip: 1, premium: 2, owner: 3 };

export const DAILY_LIMITS = {
  free: 0,
  vip: Number(process.env.VIP_DAILY_LIMIT || 50),
  premium: Number(process.env.PREMIUM_DAILY_LIMIT || 20),
  owner: Infinity,
};

export const DEFAULT_CREDITS = {
  free: Number(process.env.FREE_CREDITS ?? 0),
  vip: Number(process.env.VIP_CREDITS ?? 20),
  premium: Number(process.env.PREMIUM_CREDITS ?? 50),
  owner: Infinity,
};

export const COOLDOWN_MS = 5000;
export const BATCH_COOLDOWN_MS = 2 * 60 * 1000;

export const COMMANDS = {
  batch:       { requiredRank: 'premium', cost: 5, cooldownMs: BATCH_COOLDOWN_MS, aliases: ['lote'],        desc: 'Descarga hasta 5 URLs' },
  compress:    { requiredRank: 'premium', cost: 3, cooldownMs: COOLDOWN_MS,      aliases: ['comprimir'],    desc: 'Comprime videos grandes' },
  ai:          { requiredRank: 'premium', cost: 2, cooldownMs: COOLDOWN_MS,      aliases: ['gpt', 'ia'],    desc: 'Pregunta a la IA' },
  rembg:       { requiredRank: 'premium', cost: 2, cooldownMs: COOLDOWN_MS,      aliases: ['quitarfondo'],  desc: 'Elimina el fondo de una foto' },
  tts:         { requiredRank: 'vip',     cost: 1, cooldownMs: COOLDOWN_MS,      aliases: ['voz'],          desc: 'Texto a voz (audio)' },
  stickerhd:   { requiredRank: 'vip',     cost: 1, cooldownMs: COOLDOWN_MS,      aliases: ['shd'],          desc: 'Sticker en alta calidad' },
  translate:   { requiredRank: 'vip',     cost: 1, cooldownMs: COOLDOWN_MS,      aliases: ['traducir', 'tr'], desc: 'Traduce texto' },
  spam:        { requiredRank: 'owner',   cost: 0, cooldownMs: COOLDOWN_MS,      aliases: [],               desc: 'Repite un mensaje 10 veces' },
  broadcast:   { requiredRank: 'owner',   cost: 0, cooldownMs: COOLDOWN_MS,      aliases: ['bc'],           desc: 'Envia mensaje a todos los usuarios' },
  addcredits:  { requiredRank: 'owner',   cost: 0, cooldownMs: COOLDOWN_MS,      aliases: ['addcredito'],   desc: 'Suma creditos a un usuario' },
};

export const BATCH_MAX_URLS = 5;
export const STICKERHD_MAX_MB = 10;
export const STICKERHD_MAX_BYTES = STICKERHD_MAX_MB * 1024 * 1024;
export const COMPRESS_MIN_BYTES = 50 * 1024 * 1024;
export const COMPRESS_480_BYTES = 100 * 1024 * 1024;
export const COMPRESS_360_BYTES = 200 * 1024 * 1024;
export const TTS_MAX_CHARS = 500;

export const AI_MAX_TOKENS = 1000;
export const AI_CONTEXT_PAIRS = 5;

export const PURCHASE_LINK = process.env.PAYMENT_LINK || 'https://example.com/pay';

export const OWNER_NUMBERS = (process.env.OWNER_NUMBERS || '')
  .split(',')
  .map((n) => n.replace(/\D/g, ''))
  .filter(Boolean);

export const COBALT_API = process.env.COBALT_API || 'https://api.cobalt.tools';
export const OPENAI_MODEL = process.env.OPENAI_MODEL || 'gpt-3.5-turbo';
export const ANTHROPIC_MODEL = process.env.ANTHROPIC_MODEL || 'claude-3-5-haiku-latest';
export const TTS_LANG = process.env.TTS_LANG || 'es';
export const REMOVE_BG_API_KEY = process.env.REMOVE_BG_API_KEY || '';
export const LIBRETRANSLATE_URL = process.env.LIBRETRANSLATE_URL || '';
