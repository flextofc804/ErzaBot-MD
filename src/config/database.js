import { Database } from 'bun:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const DB_PATH = process.env.DB_PATH || './data/bot.db';
mkdirSync(path.dirname(DB_PATH), { recursive: true });

export const db = new Database(DB_PATH, { create: true });
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  numero TEXT UNIQUE NOT NULL,
  rango TEXT NOT NULL DEFAULT 'free',
  expiracion INTEGER NOT NULL DEFAULT 0,
  comandos_usados_hoy INTEGER NOT NULL DEFAULT 0,
  ultimo_reset TEXT NOT NULL DEFAULT '',
  banned INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  paquete TEXT NOT NULL,
  monto REAL NOT NULL DEFAULT 0,
  fecha INTEGER NOT NULL DEFAULT 0,
  estado TEXT NOT NULL DEFAULT 'pendiente',
  referencia TEXT NOT NULL DEFAULT '',
  FOREIGN KEY(user_id) REFERENCES users(id)
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL DEFAULT ''
);
`);

export function getUser(numero) {
  let u = db.query('SELECT * FROM users WHERE numero = ?').get(numero);
  if (!u) {
    db.query('INSERT INTO users (numero, created_at) VALUES (?, ?)').run(numero, Date.now());
    u = db.query('SELECT * FROM users WHERE numero = ?').get(numero);
  }
  return u;
}

export function setRango(numero, rango, dias = 0) {
  const u = getUser(numero);
  const exp = dias > 0 ? Date.now() + dias * 86400000 : 0;
  db.query('UPDATE users SET rango = ?, expiracion = ? WHERE id = ?').run(rango, exp, u.id);
  return getUser(numero);
}

export function isBanned(numero) {
  const u = getUser(numero);
  return !!u.banned;
}

export function banUser(numero, banned = 1) {
  const u = getUser(numero);
  db.query('UPDATE users SET banned = ? WHERE id = ?').run(banned ? 1 : 0, u.id);
}

export function resetDailyIfNeeded(u) {
  const today = new Date().toISOString().slice(0, 10);
  if (u.ultimo_reset !== today) {
    db.query('UPDATE users SET comandos_usados_hoy = 0, ultimo_reset = ? WHERE id = ?').run(today, u.id);
    u.comandos_usados_hoy = 0;
    u.ultimo_reset = today;
  }
  return u;
}

export function incUsage(u) {
  db.query('UPDATE users SET comandos_usados_hoy = comandos_usados_hoy + 1 WHERE id = ?').run(u.id);
  u.comandos_usados_hoy += 1;
}

export function checkExpiry(u) {
  if (u.expiracion && u.expiracion > 0 && Date.now() > u.expiracion) {
    db.query("UPDATE users SET rango = 'free', expiracion = 0 WHERE id = ?").run(u.id);
    u.rango = 'free';
    u.expiracion = 0;
  }
  return u;
}

export function getSetting(key, def = '') {
  const r = db.query('SELECT value FROM settings WHERE key = ?').get(key);
  return r ? r.value : def;
}
export function setSetting(key, value) {
  db.query('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, String(value));
}

export function addPayment(userId, paquete, monto, referencia = '') {
  db.query('INSERT INTO payments (user_id, paquete, monto, fecha, estado, referencia) VALUES (?,?,?,?,?,?)')
    .run(userId, paquete, monto, Date.now(), 'pendiente', referencia);
  return db.query('SELECT last_insert_rowid() as id').get().id;
}
export function listPayments(estado = null) {
  if (estado) return db.query('SELECT p.*, u.numero FROM payments p JOIN users u ON u.id=p.user_id WHERE p.estado=? ORDER BY p.fecha DESC').all(estado);
  return db.query('SELECT p.*, u.numero FROM payments p JOIN users u ON u.id=p.user_id ORDER BY p.fecha DESC').all();
}
export function setPaymentEstado(id, estado) {
  db.query('UPDATE payments SET estado = ? WHERE id = ?').run(estado, id);
}
export function getPayment(id) {
  return db.query('SELECT p.*, u.numero FROM payments p JOIN users u ON u.id=p.user_id WHERE p.id=?').get(id);
}

export function allUsers() {
  return db.query('SELECT * FROM users ORDER BY created_at DESC').all();
}
export function stats() {
  const totalUsers = db.query('SELECT COUNT(*) as c FROM users').get().c;
  const today = new Date().toISOString().slice(0, 10);
  const cmdsHoy = db.query("SELECT COALESCE(SUM(comandos_usados_hoy),0) as c FROM users WHERE ultimo_reset=?").get(today).c;
  const ingresosHoy = db.query("SELECT COALESCE(SUM(monto),0) as c FROM payments WHERE estado='confirmado' AND fecha >= ?").get(Date.now() - 86400000).c;
  const pendientes = db.query("SELECT COUNT(*) as c FROM payments WHERE estado='pendiente'").get().c;
  return { totalUsers, cmdsHoy, ingresosHoy, pendientes };
}
