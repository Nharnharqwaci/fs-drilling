require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { db, init: initDb } = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'change-this-secret-in-production';
const JWT_EXPIRES = '8h';

app.use(cors());
app.use(express.json({ limit: '100kb' }));
app.use(express.static(path.join(__dirname, 'public')));

// Security headers
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

// ---------- Rate limiting (in-memory) ----------
const rateBuckets = new Map();
function rateLimit({ windowMs, max, keyPrefix }) {
  return (req, res, next) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${keyPrefix}:${ip}`;
    const now = Date.now();
    let bucket = rateBuckets.get(key);
    if (!bucket || now - bucket.start > windowMs) {
      bucket = { start: now, count: 0 };
      rateBuckets.set(key, bucket);
    }
    bucket.count++;
    if (bucket.count > max) {
      return res.status(429).json({ error: 'Too many requests. Please try again later.' });
    }
    next();
  };
}
// Periodically clean old buckets
setInterval(() => {
  const now = Date.now();
  for (const [k, b] of rateBuckets) if (now - b.start > 3600000) rateBuckets.delete(k);
}, 600000).unref();

// Wrap async route handlers so errors reach Express error middleware
const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// ---------- Helpers ----------
const getSetting = async (key) => {
  const row = await db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : null;
};

const publicConfig = async () => ({
  business_name: await getSetting('business_name'),
  phone: await getSetting('phone'),
  phone_2: await getSetting('phone_2'),
  whatsapp: await getSetting('whatsapp'),
  email: await getSetting('email'),
  address: await getSetting('address'),
  hours: await getSetting('hours'),
  chatbot_enabled: (await getSetting('chatbot_enabled')) === 'true'
});

function auth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Authentication required' });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

// ---------- Public API ----------

app.get('/api/health', (req, res) => res.json({ ok: true }));

app.get('/api/config', ah(async (req, res) => res.json(await publicConfig())));

app.get('/api/services', ah(async (req, res) => {
  const services = await db.prepare('SELECT * FROM services ORDER BY sort_order ASC, id ASC').all();
  res.json(services);
}));

app.get('/api/testimonials', ah(async (req, res) => {
  res.json(await db.prepare('SELECT * FROM testimonials ORDER BY sort_order ASC, id ASC').all());
}));

app.get('/api/faqs', ah(async (req, res) => {
  res.json(await db.prepare('SELECT * FROM faqs ORDER BY sort_order ASC, id ASC').all());
}));

// ---------- Real-time event stream (SSE) ----------
const sseClients = new Set();
function broadcast(event, data) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const client of sseClients) {
    try { client.write(payload); } catch { sseClients.delete(client); }
  }
}

app.get('/api/admin/stream', (req, res) => {
  const token = (req.query.token || '').toString();
  try { jwt.verify(token, JWT_SECRET); } catch { return res.status(401).end(); }
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    'Connection': 'keep-alive',
    'X-Accel-Buffering': 'no'
  });
  res.write('event: connected\ndata: {}\n\n');
  sseClients.add(res);
  const heartbeat = setInterval(() => { try { res.write(': ping\n\n'); } catch {} }, 30000);
  req.on('close', () => { clearInterval(heartbeat); sseClients.delete(res); });
});

app.post('/api/contact', rateLimit({ windowMs: 10 * 60 * 1000, max: 5, keyPrefix: 'contact' }), ah(async (req, res) => {
  const { name, contact, message } = req.body || {};
  if (!message || typeof message !== 'string' || message.trim().length < 5) {
    return res.status(400).json({ error: 'Please provide a valid message.' });
  }
  const info = await db.prepare('INSERT INTO messages (name, contact, message, source) VALUES (?, ?, ?, ?)')
    .run((name || '').slice(0, 120), (contact || '').slice(0, 120), message.trim().slice(0, 2000), 'contact');
  broadcast('new-message', { id: info.lastInsertRowid, source: 'contact' });
  res.json({ ok: true, message: 'Thank you! Your message has been received.' });
}));

// ---------- Chatbot ----------

const CHAT_RULES = [
  { match: /service|what do you do|offer|drill|construct/i, reply: () => serviceSummary() },
  { match: /price|cost|rate|charge|quote|how much|fee/i, reply: async () => 'Pricing depends on the project scope — borehole depth, geology, and construction size all matter. 📞 Call or 💬 WhatsApp us for a free quote, or leave your details in the contact form and we\'ll get back to you.' },
  { match: /contact|call|phone|whatsapp|reach|email/i, reply: async () => `You can reach us by phone at ${await getSetting('phone')} or on WhatsApp at +${await getSetting('whatsapp')}. Our email is ${await getSetting('email')}.` },
  { match: /hour|open|time|when|available/i, reply: async () => `Our working hours are ${await getSetting('hours')}.` },
  { match: /where|location|address|find you|office/i, reply: async () => `We're located at ${await getSetting('address')}.` },
  { match: /borehole|well|water/i, reply: async () => 'We specialize in water well and borehole drilling — locating water, drilling, pump installation, and tank setup. Want a free site assessment? Call or WhatsApp us!' },
  { match: /build|house|construct|renovat|foundation/i, reply: async () => 'We handle construction projects of all sizes — foundations, structural works, and finishing. Share your project details and we\'ll prepare a proposal.' },
  { match: /hi|hello|hey|good morning|good afternoon/i, reply: async () => await getSetting('welcome_message') },
  { match: /thank|thanks/i, reply: async () => 'You\'re welcome! 😊 Is there anything else I can help you with?' },
  { match: /human|agent|person|someone|call me|callback/i, reply: async () => `Of course! Leave your name and phone number in the contact form, or reach us directly at ${await getSetting('phone')} / WhatsApp +${await getSetting('whatsapp')}.` }
];

async function serviceSummary() {
  const services = await db.prepare('SELECT title FROM services ORDER BY sort_order ASC LIMIT 6').all();
  const list = services.map(s => `• ${s.title}`).join('\n');
  return `Here are our main services:\n${list}\n\nWant details on any of these? Or I can connect you with our team — just say "call me" or use the contact form.`;
}

async function openAiReply(message, history) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return null;
  try {
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
        messages: [
          { role: 'system', content: `You are the friendly assistant for ${await getSetting('business_name')}. Services: water well/borehole drilling, construction, site preparation, geological survey, pump installation, consultation. Phone: ${await getSetting('phone')}, WhatsApp: +${await getSetting('whatsapp')}, Hours: ${await getSetting('hours')}. Keep answers short (under 120 words), professional, and always suggest calling or WhatsApp for quotes.` },
          ...history.slice(-6),
          { role: 'user', content: message }
        ],
        max_tokens: 250
      })
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data.choices?.[0]?.message?.content || null;
  } catch {
    return null;
  }
}

app.post('/api/chat', rateLimit({ windowMs: 10 * 60 * 1000, max: 30, keyPrefix: 'chat' }), ah(async (req, res) => {
  if (await getSetting('chatbot_enabled') !== 'true') {
    return res.json({ reply: `Our chatbot is currently offline. Please call ${await getSetting('phone')} or WhatsApp +${await getSetting('whatsapp')}.` });
  }
  const { message, history = [] } = req.body || {};
  if (!message || typeof message !== 'string' || message.trim().length === 0) {
    return res.status(400).json({ error: 'Message is required' });
  }
  const text = message.trim().slice(0, 1000);

  // Try OpenAI first if configured, fall back to rules
  let reply = await openAiReply(text, history);
  if (!reply) {
    const rule = CHAT_RULES.find(r => r.match.test(text));
    reply = rule ? await rule.reply() : await getSetting('fallback_message');
  }
  res.json({ reply });
}));

// ---------- Auth ----------

app.post('/api/auth/login', rateLimit({ windowMs: 15 * 60 * 1000, max: 10, keyPrefix: 'login' }), ah(async (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) return res.status(400).json({ error: 'Username and password required' });
  const user = await db.prepare('SELECT * FROM users WHERE username = ?').get(username);
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    return res.status(401).json({ error: 'Invalid credentials' });
  }
  const token = jwt.sign({ id: user.id, username: user.username, role: user.role }, JWT_SECRET, { expiresIn: JWT_EXPIRES });
  res.json({ token, user: { id: user.id, username: user.username, role: user.role } });
}));

app.get('/api/auth/me', auth, (req, res) => {
  res.json({ user: req.user });
});

function adminOnly(req, res, next) {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin role required' });
  next();
}

// ---------- Admin API ----------

app.get('/api/admin/stats', auth, ah(async (req, res) => {
  const messages = (await db.prepare('SELECT COUNT(*) AS c FROM messages').get()).c;
  const unread = (await db.prepare('SELECT COUNT(*) AS c FROM messages WHERE read = 0').get()).c;
  const services = (await db.prepare('SELECT COUNT(*) AS c FROM services').get()).c;
  const users = (await db.prepare('SELECT COUNT(*) AS c FROM users').get()).c;

  // Messages per day for the last 7 days
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400000);
    const date = d.toISOString().slice(0, 10);
    const c = (await db.prepare("SELECT COUNT(*) AS c FROM messages WHERE date(created_at) = ?").get(date)).c;
    days.push({ date, count: c, label: d.toLocaleDateString(undefined, { weekday: 'short' }) });
  }

  const recent = await db.prepare('SELECT id, name, contact, message, read, created_at FROM messages ORDER BY created_at DESC LIMIT 5').all();
  res.json({ messages, unread, services, users, days, recent });
}));

app.get('/api/admin/messages', auth, ah(async (req, res) => {
  const messages = await db.prepare('SELECT * FROM messages ORDER BY created_at DESC LIMIT 200').all();
  res.json(messages);
}));

app.patch('/api/admin/messages/:id/read', auth, ah(async (req, res) => {
  await db.prepare('UPDATE messages SET read = 1 WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
}));

app.delete('/api/admin/messages/:id', auth, ah(async (req, res) => {
  await db.prepare('DELETE FROM messages WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
}));

app.post('/api/admin/services', auth, ah(async (req, res) => {
  const { title, description, icon, featured, sort_order } = req.body || {};
  if (!title || !description) return res.status(400).json({ error: 'Title and description required' });
  const info = await db.prepare('INSERT INTO services (title, description, icon, featured, sort_order) VALUES (?, ?, ?, ?, ?)')
    .run(title, description, icon || '🔧', featured ? 1 : 0, sort_order || 0);
  res.json({ id: info.lastInsertRowid });
}));

app.put('/api/admin/services/:id', auth, ah(async (req, res) => {
  const { title, description, icon, featured, sort_order } = req.body || {};
  if (!title || !description) return res.status(400).json({ error: 'Title and description required' });
  await db.prepare('UPDATE services SET title=?, description=?, icon=?, featured=?, sort_order=? WHERE id=?')
    .run(title, description, icon || '🔧', featured ? 1 : 0, sort_order || 0, req.params.id);
  res.json({ ok: true });
}));

app.delete('/api/admin/services/:id', auth, adminOnly, ah(async (req, res) => {
  await db.prepare('DELETE FROM services WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
}));

// ---------- Testimonials & FAQs (admin CRUD) ----------

function crudRoutes(table, fields) {
  app.get(`/api/admin/${table}`, auth, ah(async (req, res) => {
    res.json(await db.prepare(`SELECT * FROM ${table} ORDER BY sort_order ASC, id ASC`).all());
  }));
  app.post(`/api/admin/${table}`, auth, ah(async (req, res) => {
    const vals = fields.map(f => req.body[f.key] !== undefined ? req.body[f.key] : f.def);
    const cols = fields.map(f => f.col);
    const info = await db.prepare(`INSERT INTO ${table} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`).run(...vals);
    res.json({ id: info.lastInsertRowid });
  }));
  app.put(`/api/admin/${table}/:id`, auth, ah(async (req, res) => {
    const sets = fields.map(f => `${f.col} = ?`);
    const vals = fields.map(f => req.body[f.key] !== undefined ? req.body[f.key] : f.def);
    await db.prepare(`UPDATE ${table} SET ${sets.join(', ')} WHERE id = ?`).run(...vals, req.params.id);
    res.json({ ok: true });
  }));
  app.delete(`/api/admin/${table}/:id`, auth, adminOnly, ah(async (req, res) => {
    await db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(req.params.id);
    res.json({ ok: true });
  }));
}

crudRoutes('testimonials', [
  { key: 'quote', col: 'quote' },
  { key: 'author', col: 'author' },
  { key: 'rating', col: 'rating', def: 5 },
  { key: 'sort_order', col: 'sort_order', def: 0 }
]);

crudRoutes('faqs', [
  { key: 'question', col: 'question' },
  { key: 'answer', col: 'answer' },
  { key: 'sort_order', col: 'sort_order', def: 0 }
]);

app.get('/api/admin/users', auth, adminOnly, ah(async (req, res) => {
  const users = await db.prepare('SELECT id, username, role, created_at FROM users ORDER BY id ASC').all();
  res.json(users);
}));

app.post('/api/admin/users', auth, adminOnly, ah(async (req, res) => {
  const { username, password, role } = req.body || {};
  if (!username || !password) return res.status(400).json({ error: 'Username and password required' });
  if (String(password).length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' });
  const cleanUser = String(username).trim().toLowerCase();
  if (!/^[a-z0-9_.-]{3,30}$/.test(cleanUser)) {
    return res.status(400).json({ error: 'Username must be 3-30 chars: letters, numbers, _ . -' });
  }
  const userRole = ['admin', 'editor'].includes(role) ? role : 'editor';
  const exists = await db.prepare('SELECT id FROM users WHERE username = ?').get(cleanUser);
  if (exists) return res.status(409).json({ error: 'Username already taken' });
  const hash = bcrypt.hashSync(password, 10);
  const info = await db.prepare('INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)')
    .run(cleanUser, hash, userRole);
  res.json({ id: info.lastInsertRowid, username: cleanUser, role: userRole });
}));

app.delete('/api/admin/users/:id', auth, adminOnly, ah(async (req, res) => {
  const id = parseInt(req.params.id);
  if (id === req.user.id) return res.status(400).json({ error: 'You cannot delete your own account' });
  const target = await db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!target) return res.status(404).json({ error: 'User not found' });
  if (target.role === 'admin') {
    const adminCount = (await db.prepare("SELECT COUNT(*) AS c FROM users WHERE role = 'admin'").get()).c;
    if (adminCount <= 1) return res.status(400).json({ error: 'Cannot delete the last admin account' });
  }
  await db.prepare('DELETE FROM users WHERE id = ?').run(id);
  res.json({ ok: true });
}));

app.put('/api/admin/password', auth, ah(async (req, res) => {
  const { current_password, new_password } = req.body || {};
  if (!current_password || !new_password) {
    return res.status(400).json({ error: 'Current and new password required' });
  }
  if (String(new_password).length < 8) {
    return res.status(400).json({ error: 'New password must be at least 8 characters' });
  }
  const user = await db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!user || !bcrypt.compareSync(current_password, user.password_hash)) {
    return res.status(401).json({ error: 'Current password is incorrect' });
  }
  const hash = bcrypt.hashSync(new_password, 10);
  await db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, user.id);
  res.json({ ok: true });
}));

const EDITABLE_SETTINGS = ['business_name', 'phone', 'phone_2', 'whatsapp', 'email', 'address', 'hours', 'chatbot_enabled', 'welcome_message', 'fallback_message'];

app.get('/api/admin/settings', auth, adminOnly, ah(async (req, res) => {
  const rows = await db.prepare('SELECT key, value FROM settings').all();
  res.json(Object.fromEntries(rows.map(r => [r.key, r.value])));
}));

app.put('/api/admin/settings', auth, adminOnly, ah(async (req, res) => {
  for (const key of EDITABLE_SETTINGS) {
    if (req.body[key] !== undefined) {
      await db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
        .run(key, String(req.body[key]));
    }
  }
  res.json({ ok: true });
}));

// ---------- SPA fallback ----------
app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

// Error middleware (must be last)
app.use((err, req, res, next) => {
  console.error(err);
  if (res.headersSent) return next(err);
  res.status(500).json({ error: 'Server error' });
});

initDb().then(() => {
  app.listen(PORT, () => {
    console.log(`FS Drilling server running at http://localhost:${PORT}`);
  });
}).catch((err) => {
  console.error('Failed to initialize database:', err);
  process.exit(1);
});
