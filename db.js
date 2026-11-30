require('dotenv').config();
const { createClient } = require('@libsql/client');
const bcrypt = require('bcryptjs');

// Uses Turso (libsql://) when TURSO_DATABASE_URL is set, otherwise a local SQLite file
const raw = createClient({
  url: process.env.TURSO_DATABASE_URL || 'file:./data.db',
  authToken: process.env.TURSO_AUTH_TOKEN || undefined
});

// Prepare-style shim matching the better-sqlite3 API used across the app
const db = {
  prepare(sql) {
    return {
      get: async (...args) => (await raw.execute(sql, args)).rows[0],
      all: async (...args) => (await raw.execute(sql, args)).rows,
      run: async (...args) => {
        const r = await raw.execute(sql, args);
        return { rowsAffected: r.rowsAffected, lastInsertRowid: r.lastInsertRowid };
      }
    };
  }
};

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'admin',
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS services (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  icon TEXT DEFAULT '🔧',
  featured INTEGER DEFAULT 0,
  sort_order INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT,
  contact TEXT,
  message TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'contact',
  read INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS testimonials (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  quote TEXT NOT NULL,
  author TEXT NOT NULL,
  rating INTEGER DEFAULT 5,
  sort_order INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS faqs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  question TEXT NOT NULL,
  answer TEXT NOT NULL,
  sort_order INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);
`;

async function init() {
  await raw.executeMultiple(SCHEMA);

  // Seed default admin (change password after first login!)
  const adminExists = await db.prepare('SELECT id FROM users WHERE username = ?').get('admin');
  if (!adminExists) {
    const hash = bcrypt.hashSync('admin123', 10);
    await db.prepare('INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)')
      .run('admin', hash, 'admin');
  }

// Seed default settings
const defaults = {
  business_name: 'FS Drilling and Construction Services',
  phone: '+233547498309 / +233560978498',
  phone_2: '+233560978498',
  whatsapp: '233547498309',
  email: 'info@fsdrilling.com',
  address: 'Your Business Address Here',
  hours: 'Mon - Sat: 8:00 AM - 6:00 PM',
  chatbot_enabled: 'true',
  welcome_message: 'Hello! 👋 Welcome to FS Drilling and Construction Services. How can I help you today? You can ask about our services, pricing, or request a callback.',
  fallback_message: 'Thanks for your message! A member of our team will get back to you shortly. For urgent matters, please call or WhatsApp us directly.'
};
for (const [k, v] of Object.entries(defaults)) {
  await db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)').run(k, v);
}

// Seed services
const serviceCount = (await db.prepare('SELECT COUNT(*) AS c FROM services').get()).c;
if (serviceCount === 0) {
  const insert = db.prepare('INSERT INTO services (title, description, icon, featured, sort_order) VALUES (?, ?, ?, ?, ?)');
  const seed = [
    ['Water Well Drilling', 'Professional borehole and water well drilling for homes, farms, and communities. We locate, drill, and develop sustainable water sources.', '💧', 1, 1],
    ['Construction Services', 'Full-cycle construction including foundations, structural works, and finishing — delivered on time and to spec.', '🏗️', 1, 2],
    ['Site Preparation', 'Land clearing, excavation, grading, and site works to prepare your project for construction.', '🚜', 0, 3],
    ['Geological Survey', 'Subsurface investigation and soil testing to inform safe and efficient project planning.', '🧪', 0, 4],
    ['Pump Installation', 'Supply and installation of submersible pumps, tanks, and piping for your water system.', '⚙️', 0, 5],
    ['Project Consultation', 'Expert advice on feasibility, planning, and cost estimation before you commit to a project.', '📋', 0, 6]
  ];
  for (const s of seed) await insert.run(...s);
}

// Seed testimonials
if ((await db.prepare('SELECT COUNT(*) AS c FROM testimonials').get()).c === 0) {
  const ins = db.prepare('INSERT INTO testimonials (quote, author, rating, sort_order) VALUES (?, ?, ?, ?)');
  for (const t of [
    ['FS Drilling did an excellent job on our borehole. Professional, punctual, and the water quality is great. Highly recommended!', 'Kwame A., homeowner', 5, 1],
    ['They handled our entire construction project from foundation to finishing. Communication was excellent throughout.', 'Ama S., business owner', 5, 2],
    ['Quick response on WhatsApp, fair pricing, and the work was completed ahead of schedule. Will definitely use them again.', 'Yaw M., farmer', 5, 3]
  ]) await ins.run(...t);
}

// Seed FAQs
if ((await db.prepare('SELECT COUNT(*) AS c FROM faqs').get()).c === 0) {
  const ins = db.prepare('INSERT INTO faqs (question, answer, sort_order) VALUES (?, ?, ?)');
  for (const f of [
    ['How long does borehole drilling take?', 'Most residential boreholes are completed within 1–3 days depending on depth and geology. We\'ll give you a timeline after a free site assessment.', 1],
    ['Do you provide free quotes?', 'Yes! Call, WhatsApp, or use our contact form and we\'ll arrange a site visit and provide a detailed, no-obligation quote.', 2],
    ['What areas do you serve?', 'We serve the greater region — contact us to confirm coverage for your specific location.', 3],
    ['Do you handle both drilling and construction?', 'Absolutely. We provide end-to-end services from water drilling to full construction projects, so you have a single point of contact.', 4]
  ]) await ins.run(...f);
}
}

module.exports = { db, init };
