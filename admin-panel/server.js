import express from 'express';
import cors from 'cors';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { rateLimit } from 'express-rate-limit';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as db from '../src/config/database.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = process.env.ADMIN_PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'change-me-secret';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin123';

const passwordHash = bcrypt.hashSync(ADMIN_PASSWORD, 10);

app.use(cors());
app.use(express.json());
app.use(rateLimit({ windowMs: 60 * 1000, max: 200 }));

function auth(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'No token' });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: 'Token invalido' });
  }
}

app.post('/api/login', async (req, res) => {
  const { password } = req.body || {};
  if (!password) return res.status(400).json({ error: 'password requerido' });
  const ok = await bcrypt.compare(password, passwordHash);
  if (!ok) return res.status(401).json({ error: 'Credenciales invalidas' });
  const token = jwt.sign({ role: 'admin' }, JWT_SECRET, { expiresIn: '12h' });
  res.json({ token });
});

app.get('/api/users', auth, (req, res) => {
  res.json(db.allUsers());
});

app.post('/api/users/:id/rank', auth, (req, res) => {
  const { rango, dias } = req.body || {};
  if (!['free', 'vip', 'premium', 'owner'].includes(rango)) return res.status(400).json({ error: 'rango invalido' });

  const u = db.allUsers().find(x => x.id === parseInt(req.params.id, 10));
  if (!u) return res.status(404).json({ error: 'no existe' });
  db.setRango(u.numero, rango, dias || 0);
  res.json({ ok: true });
});

app.post('/api/users/:id/ban', auth, (req, res) => {
  const { banned } = req.body || {};
  const u = db.allUsers().find(x => x.id === parseInt(req.params.id, 10));
  if (!u) return res.status(404).json({ error: 'no existe' });
  db.banUser(u.numero, banned ? 1 : 0);
  res.json({ ok: true });
});

app.get('/api/payments', auth, (req, res) => {
  const estado = req.query.estado || null;
  res.json(db.listPayments(estado));
});

const PACKAGE_RANK = { Basico: { rango: 'vip', dias: 30 }, VIP: { rango: 'vip', dias: 30 }, Premium: { rango: 'premium', dias: 30 } };

app.post('/api/payments/:id/activate', auth, (req, res) => {
  const p = db.getPayment(parseInt(req.params.id, 10));
  if (!p) return res.status(404).json({ error: 'no existe' });
  db.setPaymentEstado(p.id, 'confirmado');
  const info = PACKAGE_RANK[p.paquete] || { rango: 'vip', dias: 30 };
  db.setRango(p.numero, info.rango, info.dias);
  res.json({ ok: true });
});

app.get('/api/stats', auth, (req, res) => {
  res.json(db.stats());
});

app.get('/api/settings', auth, (req, res) => {
  res.json({ maintenance: db.getSetting('maintenance', 'false') });
});

app.post('/api/settings/maintenance', auth, (req, res) => {
  const { value } = req.body || {};
  db.setSetting('maintenance', value ? 'true' : 'false');
  res.json({ ok: true, maintenance: db.getSetting('maintenance', 'false') });
});

app.post('/api/webhook/payment', (req, res) => {

  const { referencia, estado } = req.body || {};

  const all = db.listPayments();
  const p = all.find(x => x.referencia === referencia);
  if (p && estado === 'approved') {
    db.setPaymentEstado(p.id, 'confirmado');
    const info = PACKAGE_RANK[p.paquete] || { rango: 'vip', dias: 30 };
    db.setRango(p.numero, info.rango, info.dias);
  }
  res.json({ ok: true });
});

app.use(express.static(path.join(__dirname, 'public')));
app.use((req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`Admin panel en http://localhost:${PORT}`);
});
