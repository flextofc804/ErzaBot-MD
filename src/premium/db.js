import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { RANKS, DAILY_LIMITS, DEFAULT_CREDITS, OWNER_NUMBERS } from './config.js';

const require = createRequire(import.meta.url);

let DatabaseCtor;
let driver = '';
try {
  DatabaseCtor = require('better-sqlite3');
  driver = 'better-sqlite3';
} catch {
  try {
    DatabaseCtor = require('bun:sqlite').Database;
    driver = 'bun:sqlite';
  } catch {
    throw new Error('Instala better-sqlite3 (npm i better-sqlite3) o ejecuta el bot con Bun.');
  }
}

const DB_PATH = process.env.PREMIUM_DB_PATH || process.env.DB_PATH || './data/bot.db';
if (DB_PATH !== ':memory:') mkdirSync(path.dirname(DB_PATH), { recursive: true });

export const db = driver === 'bun:sqlite'
  ? new DatabaseCtor(DB_PATH, { create: true })
  : new DatabaseCtor(DB_PATH);

try { db.exec('PRAGMA journal_mode = WAL;'); } catch {}

try {
  db.exec(`
    CREATE TABLE IF NOT EXISTS premium_users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      phone TEXT UNIQUE NOT NULL,
      rank TEXT NOT NULL DEFAULT 'free',
      credits INTEGER NOT NULL DEFAULT 0,
      daily_limit INTEGER NOT NULL DEFAULT 20,
      expiration_date INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS premium_usage (
      phone TEXT NOT NULL,
      day TEXT NOT NULL,
      used INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (phone, day)
    );
  `);
} catch { /* Las tablas ya existen */ }

const stmts = new Map();
function stmt(sql) {
  let s = stmts.get(sql);
  if (!s) {
    s = driver === 'better-sqlite3' ? db.prepare(sql) : db.query(sql);
    stmts.set(sql, s);
  }
  return s;
}

export function normalizePhone(jid) {
  return String(jid || '').split('@')[0].replace(/\D/g, '');
}

export function getToday() {
  return new Date().toISOString().slice(0, 10);
}

export function rankLevel(rank) {
  return RANKS[rank] ?? 0;
}

export function hasRank(userRank, required) {
  return rankLevel(userRank) >= rankLevel(required);
}

let legacyChecked = false;
let legacyExists = false;
function hasLegacyTable() {
  if (!legacyChecked) {
    try {
      const row = stmt("SELECT name FROM sqlite_master WHERE type='table' AND name='users'").get();
      legacyExists = !!row;
    } catch { legacyExists = false; }
    legacyChecked = true;
  }
  return legacyExists;
}

function legacyRank(phone) {
  if (!hasLegacyTable()) return null;
  try {
    return stmt('SELECT rango, expiracion FROM users WHERE numero = ?').get(phone);
  } catch { return null; }
}

export function getUser(phone) {
  phone = normalizePhone(phone);
  if (!phone) return null;

  let row = stmt('SELECT * FROM premium_users WHERE phone = ?').get(phone);
  const legacy = legacyRank(phone);
  const isOwner = OWNER_NUMBERS.includes(phone);

  if (!row) {

    let rank = 'free';
    if (legacy && rankLevel(legacy.rango) > rankLevel(rank)) rank = legacy.rango;
    if (isOwner) rank = 'owner';
    const credits = DEFAULT_CREDITS[rank] === Infinity ? 0 : DEFAULT_CREDITS[rank];
    const limit = DAILY_LIMITS[rank] === Infinity ? 999999 : DAILY_LIMITS[rank];
    const exp = legacy?.expiracion || 0;
    stmt('INSERT INTO premium_users (phone, rank, credits, daily_limit, expiration_date, created_at) VALUES (?,?,?,?,?,?)')
      .run(phone, rank, credits, limit, exp, Date.now());
    row = stmt('SELECT * FROM premium_users WHERE phone = ?').get(phone);
  } else {

    let rank = row.rank;
    if (legacy && rankLevel(legacy.rango) > rankLevel(rank)) rank = legacy.rango;
    if (isOwner) rank = 'owner';

    if (rank !== 'owner' && row.expiration_date > 0 && Date.now() > row.expiration_date) rank = 'free';
    if (rank !== row.rank) {
      const limit = DAILY_LIMITS[rank] === Infinity ? 999999 : DAILY_LIMITS[rank];
      const exp = rank === 'free' ? 0 : row.expiration_date;
      stmt('UPDATE premium_users SET rank = ?, daily_limit = ?, expiration_date = ? WHERE phone = ?')
        .run(rank, limit, exp, phone);
      row = stmt('SELECT * FROM premium_users WHERE phone = ?').get(phone);
    }
  }
  return row;
}

export function setUserRank(phone, rank, days = 0) {
  phone = normalizePhone(phone);
  getUser(phone);
  const exp = days > 0 ? Date.now() + days * 86400000 : 0;
  const limit = DAILY_LIMITS[rank] === Infinity ? 999999 : (DAILY_LIMITS[rank] ?? 0);
  stmt('UPDATE premium_users SET rank = ?, daily_limit = ?, expiration_date = ? WHERE phone = ?')
    .run(rank, limit, exp, phone);
  return getUser(phone);
}

export function addCredits(phone, amount) {
  phone = normalizePhone(phone);
  getUser(phone);
  stmt('UPDATE premium_users SET credits = MAX(0, credits + ?) WHERE phone = ?').run(amount, phone);
  return getUser(phone).credits;
}

export function spendCredits(phone, amount) {
  phone = normalizePhone(phone);
  if (amount <= 0) return true;
  const row = stmt('SELECT credits FROM premium_users WHERE phone = ?').get(phone);
  if (!row || row.credits < amount) return false;
  stmt('UPDATE premium_users SET credits = credits - ? WHERE phone = ?').run(amount, phone);
  return true;
}

export function getUsage(phone) {
  phone = normalizePhone(phone);
  const r = stmt('SELECT used FROM premium_usage WHERE phone = ? AND day = ?').get(phone, getToday());
  return r ? r.used : 0;
}

export function incUsage(phone) {
  phone = normalizePhone(phone);
  stmt('INSERT INTO premium_usage (phone, day, used) VALUES (?,?,1) ON CONFLICT(phone, day) DO UPDATE SET used = used + 1')
    .run(phone, getToday());
}

export function listPhones() {
  const set = new Set();
  try {
    for (const r of stmt('SELECT phone FROM premium_users').all()) set.add(r.phone);
  } catch {}
  if (hasLegacyTable()) {
    try {
      for (const r of stmt('SELECT numero FROM users').all()) {
        const p = normalizePhone(r.numero);
        if (p) set.add(p);
      }
    } catch {}
  }
  return [...set].filter(Boolean);
}

export { driver as dbDriver };
