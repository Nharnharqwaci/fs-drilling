const API = '';
let token = localStorage.getItem('fs_admin_token');

const $ = (sel) => document.querySelector(sel);

function headers(json = false) {
  const h = { Authorization: `Bearer ${token}` };
  if (json) h['Content-Type'] = 'application/json';
  return h;
}

async function api(path, options = {}) {
  const res = await fetch(API + path, {
    ...options,
    headers: { ...headers(options.body !== undefined), ...(options.headers || {}) }
  });
  if (res.status === 401) { logout(); throw new Error('Unauthorized'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

// ---------- Password visibility toggle ----------

const pwInput = $('#login-password');
$('#toggle-password').addEventListener('click', () => {
  const show = pwInput.type === 'password';
  pwInput.type = show ? 'text' : 'password';
  $('#toggle-password').textContent = show ? '🙈' : '👁';
  $('#toggle-password').setAttribute('aria-label', show ? 'Hide password' : 'Show password');
});

// ---------- Auth ----------

$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const username = $('#login-username').value.trim();
  const password = pwInput.value;
  try {
    const res = await fetch(API + '/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Login failed');
    token = data.token;
    currentUsername = data.user.username;
    currentRole = data.user.role;
    localStorage.setItem('fs_admin_token', token);
    // Clear credentials from the form
    $('#login-form').reset();
    pwInput.type = 'password';
    $('#toggle-password').textContent = '👁';
    $('#login-error').textContent = '';
    applyRoleUI();
    showDashboard();
  } catch (err) {
    $('#login-error').textContent = err.message;
  }
});

function logout() {
  if (eventSource) { eventSource.close(); eventSource = null; }
  token = null;
  localStorage.removeItem('fs_admin_token');
  $('#dashboard-view').classList.add('hidden');
  $('#login-view').classList.remove('hidden');
}

$('#logout-btn').addEventListener('click', logout);

// ---------- Tabs ----------

document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.add('hidden'));
    btn.classList.add('active');
    $('#tab-' + btn.dataset.tab).classList.remove('hidden');
    if (btn.dataset.tab === 'messages') loadMessages();
    if (btn.dataset.tab === 'services') loadServices();
    if (btn.dataset.tab === 'testimonials') loadTestimonials();
    if (btn.dataset.tab === 'faqs') loadFaqs();
    if (btn.dataset.tab === 'users') loadUsers();
    if (btn.dataset.tab === 'settings') loadSettings();
    if (btn.dataset.tab === 'overview') loadStats();
  });
});

// ---------- Overview ----------

async function loadStats() {
  try {
    const s = await api('/api/admin/stats');
    $('#stat-messages').textContent = s.messages;
    $('#stat-unread').textContent = s.unread;
    $('#stat-services').textContent = s.services;
    $('#stat-users').textContent = s.users;
    const badge = $('#unread-badge');
    if (s.unread > 0) { badge.textContent = s.unread; badge.classList.remove('hidden'); }
    else badge.classList.add('hidden');

    // 7-day bar chart
    const max = Math.max(...s.days.map(d => d.count), 1);
    $('#messages-chart').innerHTML = s.days.map(d => `
      <div class="bar-col" title="${d.date}: ${d.count} message(s)">
        <span class="bar-value">${d.count || ''}</span>
        <div class="bar" style="height:${Math.max((d.count / max) * 100, d.count ? 8 : 2)}%"></div>
        <span class="bar-label">${d.label}</span>
      </div>`).join('');

    // Recent messages preview
    $('#recent-messages').innerHTML = s.recent.length ? s.recent.map(m => `
      <div class="message-card ${m.read ? '' : 'unread'}">
        <div class="message-head">
          <strong>${escapeHtml(m.name || 'Anonymous')}</strong>
          <span class="muted">${escapeHtml(m.contact || '')} · ${new Date(m.created_at + 'Z').toLocaleString()}</span>
        </div>
        <p>${escapeHtml((m.message || '').slice(0, 120))}${(m.message || '').length > 120 ? '…' : ''}</p>
      </div>`).join('') : '<p class="muted">No messages yet.</p>';

    // Chatbot status
    try {
      const cfg = await api('/api/config');
      const on = cfg.chatbot_enabled;
      $('#status-chatbot').className = 'dot ' + (on ? 'dot-green' : 'dot-red');
      $('#status-chatbot-text').textContent = on ? 'Chatbot enabled' : 'Chatbot disabled';
    } catch {}
  } catch (err) { console.error(err); }
}

// ---------- Messages ----------

async function loadMessages() {
  try {
    const messages = await api('/api/admin/messages');
    const list = $('#messages-list');
    if (messages.length === 0) {
      list.innerHTML = '<p class="muted">No messages yet.</p>';
      return;
    }
    list.innerHTML = messages.map(m => `
      <div class="message-card ${m.read ? '' : 'unread'}">
        <div class="message-head">
          <strong>${escapeHtml(m.name || 'Anonymous')}</strong>
          <span class="muted">${escapeHtml(m.contact || '')} · ${m.source} · ${new Date(m.created_at + 'Z').toLocaleString()}</span>
        </div>
        <p>${escapeHtml(m.message)}</p>
        <div class="message-actions">
          ${m.read ? '' : `<button class="btn btn-sm" onclick="markRead(${m.id})">Mark read</button>`}
          <button class="btn btn-sm btn-danger" onclick="deleteMessage(${m.id})">Delete</button>
        </div>
      </div>`).join('');
  } catch (err) { console.error(err); }
}

async function markRead(id) {
  await api(`/api/admin/messages/${id}/read`, { method: 'PATCH' });
  loadMessages(); loadStats();
}

async function deleteMessage(id) {
  if (!confirm('Delete this message?')) return;
  await api(`/api/admin/messages/${id}`, { method: 'DELETE' });
  loadMessages(); loadStats();
}

// ---------- Services ----------

async function loadServices() {
  try {
    const services = await api('/api/services');
    $('#services-list').innerHTML = services.map(s => `
      <div class="service-admin-card">
        <div>
          <strong>${s.icon} ${escapeHtml(s.title)}</strong>
          ${s.featured ? '<span class="badge">Featured</span>' : ''}
          <p class="muted">${escapeHtml(s.description.slice(0, 100))}${s.description.length > 100 ? '…' : ''}</p>
        </div>
        <div class="message-actions">
          <button class="btn btn-sm" onclick='editService(${JSON.stringify(s).replace(/'/g, "&#39;")})'>Edit</button>
          ${currentRole === 'admin' ? `<button class="btn btn-sm btn-danger" onclick="deleteService(${s.id})">Delete</button>` : ''}
        </div>
      </div>`).join('');
  } catch (err) { console.error(err); }
}

function editService(s) {
  $('#service-form-title').textContent = 'Edit Service';
  $('#svc-id').value = s.id;
  $('#svc-title').value = s.title;
  $('#svc-description').value = s.description;
  $('#svc-icon').value = s.icon || '';
  $('#svc-featured').checked = !!s.featured;
  $('#svc-sort').value = s.sort_order || 0;
  $('#service-form-wrap').classList.remove('hidden');
  $('#service-form-wrap').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

$('#add-service-btn').addEventListener('click', () => {
  $('#service-form-title').textContent = 'Add Service';
  $('#service-form').reset();
  $('#svc-id').value = '';
  $('#service-form-wrap').classList.remove('hidden');
  $('#service-form-wrap').scrollIntoView({ behavior: 'smooth', block: 'start' });
});

// ---------- Icon picker ----------

const ICON_SETS = {
  'Construction': '🏗️ 🏢 🏠 🏭 🛠️ 🔨 ⚒️ 🧱 🪵 🚧 🏗 🔩',
  'Drilling & Water': '💧 🚰 🕳️ ⛏️ 🪨 🏞️ 🌊 🔩',
  'Tools': '🔧 🔨 🪛 🪚 🧰 ⚙️ 🪜 🧲 🪮',
  'Vehicles': '🚛 🚜 🚲 🚗 🏗️',
  'People & Safety': '👷 👨‍🔧 👩‍🔧 🦺 ⛑️ 📋 ✅',
  'Business': '💼 📊 📈 💰 🧾 📞 ✉️ 📍',
  'Nature & Energy': '☀️ 🔋 ⚡ 🌱 ♻️ 🌍',
  'Misc': '⭐ 🔥 💎 🎯 🚀 📐 📏 🗺️'
};

function renderIconPicker() {
  const picker = $('#icon-picker');
  picker.innerHTML = Object.entries(ICON_SETS).map(([cat, emojis]) => `
    <div class="icon-cat">
      <span class="icon-cat-label">${cat}</span>
      <div class="icon-grid">
        ${[...emojis].map(e => `<button type="button" class="icon-opt" data-icon="${e.trim()}">${e.trim()}</button>`).join('')}
      </div>
    </div>`).join('');
  picker.querySelectorAll('.icon-opt').forEach(btn => {
    btn.addEventListener('click', () => {
      $('#svc-icon').value = btn.dataset.icon;
      picker.classList.add('hidden');
    });
  });
}

$('#icon-browse-btn').addEventListener('click', () => {
  const picker = $('#icon-picker');
  if (picker.classList.contains('hidden')) {
    renderIconPicker();
    picker.classList.remove('hidden');
  } else {
    picker.classList.add('hidden');
  }
});

$('#service-cancel').addEventListener('click', () => { $('#service-form-wrap').classList.add('hidden'); $('#icon-picker').classList.add('hidden'); });

$('#service-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = $('#svc-id').value;
  const body = {
    title: $('#svc-title').value.trim(),
    description: $('#svc-description').value.trim(),
    icon: $('#svc-icon').value.trim() || '🔧',
    featured: $('#svc-featured').checked,
    sort_order: parseInt($('#svc-sort').value) || 0
  };
  try {
    if (id) await api(`/api/admin/services/${id}`, { method: 'PUT', body: JSON.stringify(body) });
    else await api('/api/admin/services', { method: 'POST', body: JSON.stringify(body) });
    $('#service-form-wrap').classList.add('hidden');
    loadServices(); loadStats();
  } catch (err) { alert(err.message); }
});

async function deleteService(id) {
  if (!confirm('Delete this service?')) return;
  await api(`/api/admin/services/${id}`, { method: 'DELETE' });
  loadServices(); loadStats();
}

// ---------- Settings ----------

async function loadSettings() {
  try {
    const s = await api('/api/admin/settings');
    $('#set-business_name').value = s.business_name || '';
    $('#set-phone').value = s.phone || '';
    $('#set-phone_2').value = s.phone_2 || '';
    $('#set-whatsapp').value = s.whatsapp || '';
    $('#set-email').value = s.email || '';
    $('#set-address').value = s.address || '';
    $('#set-hours').value = s.hours || '';
    $('#set-chatbot_enabled').checked = s.chatbot_enabled === 'true';
    $('#set-welcome_message').value = s.welcome_message || '';
    $('#set-fallback_message').value = s.fallback_message || '';
  } catch (err) { console.error(err); }
}

$('#settings-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const body = {
    business_name: $('#set-business_name').value,
    phone: $('#set-phone').value,
    phone_2: $('#set-phone_2').value,
    whatsapp: $('#set-whatsapp').value,
    email: $('#set-email').value,
    address: $('#set-address').value,
    hours: $('#set-hours').value,
    chatbot_enabled: $('#set-chatbot_enabled').checked,
    welcome_message: $('#set-welcome_message').value,
    fallback_message: $('#set-fallback_message').value
  };
  try {
    await api('/api/admin/settings', { method: 'PUT', body: JSON.stringify(body) });
    $('#settings-status').textContent = 'Settings saved!';
    $('#settings-status').className = 'form-status success';
  } catch (err) {
    $('#settings-status').textContent = err.message;
    $('#settings-status').className = 'form-status error';
  }
});

// ---------- Testimonials ----------

async function loadTestimonials() {
  try {
    const items = await api('/api/admin/testimonials');
    $('#testimonials-list').innerHTML = items.map(t => `
      <div class="service-admin-card">
        <div>
          <strong>"${escapeHtml((t.quote || '').slice(0, 80))}${(t.quote || '').length > 80 ? '…' : ''}"</strong>
          <p class="muted">— ${escapeHtml(t.author)} · ${'★'.repeat(t.rating || 5)}</p>
        </div>
        <div class="message-actions">
          <button class="btn btn-sm" onclick='editTestimonial(${JSON.stringify(t)})'>Edit</button>
          ${currentRole === 'admin' ? `<button class="btn btn-sm btn-danger" onclick="deleteTestimonial(${t.id})">Delete</button>` : ''}
        </div>
      </div>`).join('') || '<p class="muted">No testimonials yet.</p>';
  } catch (err) { console.error(err); }
}

function editTestimonial(t) {
  $('#testimonial-form-title').textContent = 'Edit Testimonial';
  $('#tm-id').value = t.id;
  $('#tm-quote').value = t.quote;
  $('#tm-author').value = t.author;
  $('#tm-rating').value = t.rating || 5;
  $('#tm-sort').value = t.sort_order || 0;
  $('#testimonial-form-wrap').classList.remove('hidden');
  $('#testimonial-form-wrap').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

$('#add-testimonial-btn').addEventListener('click', () => {
  $('#testimonial-form-title').textContent = 'Add Testimonial';
  $('#testimonial-form').reset();
  $('#tm-id').value = '';
  $('#tm-rating').value = 5;
  $('#testimonial-form-wrap').classList.remove('hidden');
  $('#testimonial-form-wrap').scrollIntoView({ behavior: 'smooth', block: 'start' });
});

$('#testimonial-cancel').addEventListener('click', () => $('#testimonial-form-wrap').classList.add('hidden'));

$('#testimonial-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = $('#tm-id').value;
  const body = {
    quote: $('#tm-quote').value.trim(),
    author: $('#tm-author').value.trim(),
    rating: parseInt($('#tm-rating').value) || 5,
    sort_order: parseInt($('#tm-sort').value) || 0
  };
  try {
    if (id) await api(`/api/admin/testimonials/${id}`, { method: 'PUT', body: JSON.stringify(body) });
    else await api('/api/admin/testimonials', { method: 'POST', body: JSON.stringify(body) });
    $('#testimonial-form-wrap').classList.add('hidden');
    loadTestimonials();
  } catch (err) { alert(err.message); }
});

async function deleteTestimonial(id) {
  if (!confirm('Delete this testimonial?')) return;
  try { await api(`/api/admin/testimonials/${id}`, { method: 'DELETE' }); loadTestimonials(); }
  catch (err) { alert(err.message); }
}

// ---------- FAQs ----------

async function loadFaqs() {
  try {
    const items = await api('/api/admin/faqs');
    $('#faqs-list').innerHTML = items.map(f => `
      <div class="service-admin-card">
        <div>
          <strong>${escapeHtml(f.question)}</strong>
          <p class="muted">${escapeHtml((f.answer || '').slice(0, 100))}${(f.answer || '').length > 100 ? '…' : ''}</p>
        </div>
        <div class="message-actions">
          <button class="btn btn-sm" onclick='editFaq(${JSON.stringify(f)})'>Edit</button>
          ${currentRole === 'admin' ? `<button class="btn btn-sm btn-danger" onclick="deleteFaq(${f.id})">Delete</button>` : ''}
        </div>
      </div>`).join('') || '<p class="muted">No FAQs yet.</p>';
  } catch (err) { console.error(err); }
}

function editFaq(f) {
  $('#faq-form-title').textContent = 'Edit Question';
  $('#faq-id').value = f.id;
  $('#faq-question').value = f.question;
  $('#faq-answer').value = f.answer;
  $('#faq-sort').value = f.sort_order || 0;
  $('#faq-form-wrap').classList.remove('hidden');
  $('#faq-form-wrap').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

$('#add-faq-btn').addEventListener('click', () => {
  $('#faq-form-title').textContent = 'Add Question';
  $('#faq-form').reset();
  $('#faq-id').value = '';
  $('#faq-form-wrap').classList.remove('hidden');
  $('#faq-form-wrap').scrollIntoView({ behavior: 'smooth', block: 'start' });
});

$('#faq-cancel').addEventListener('click', () => $('#faq-form-wrap').classList.add('hidden'));

$('#faq-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = $('#faq-id').value;
  const body = {
    question: $('#faq-question').value.trim(),
    answer: $('#faq-answer').value.trim(),
    sort_order: parseInt($('#faq-sort').value) || 0
  };
  try {
    if (id) await api(`/api/admin/faqs/${id}`, { method: 'PUT', body: JSON.stringify(body) });
    else await api('/api/admin/faqs', { method: 'POST', body: JSON.stringify(body) });
    $('#faq-form-wrap').classList.add('hidden');
    loadFaqs();
  } catch (err) { alert(err.message); }
});

async function deleteFaq(id) {
  if (!confirm('Delete this question?')) return;
  try { await api(`/api/admin/faqs/${id}`, { method: 'DELETE' }); loadFaqs(); }
  catch (err) { alert(err.message); }
}

// ---------- Real-time notifications (SSE) ----------

let eventSource = null;
function connectStream() {
  if (eventSource) eventSource.close();
  eventSource = new EventSource(`${API}/api/admin/stream?token=${encodeURIComponent(token)}`);
  eventSource.addEventListener('new-message', () => {
    // Flash the unread badge and refresh data
    const badge = $('#unread-badge');
    badge.textContent = '•';
    badge.classList.remove('hidden');
    badge.style.animation = 'none';
    void badge.offsetWidth;
    badge.style.animation = 'pulseGlow 1.5s ease-in-out 3';
    loadStats();
    const activeTab = document.querySelector('.tab-btn.active')?.dataset.tab;
    if (activeTab === 'messages') loadMessages();
    if (activeTab === 'overview') {
      // refresh recent messages too
      loadStats();
    }
    // Browser notification if permitted
    if (Notification.permission === 'granted') {
      new Notification('FS Admin', { body: 'New message received!' });
    }
  });
  eventSource.onerror = () => {
    // Auto-reconnect handled by EventSource; close on auth failure
    if (eventSource.readyState === EventSource.CLOSED) eventSource = null;
  };
}

// ---------- Users ----------

async function loadUsers() {
  try {
    const users = await api('/api/admin/users');
    $('#users-list').innerHTML = users.map(u => `
      <div class="service-admin-card">
        <div>
          <strong>👤 ${escapeHtml(u.username)}</strong>
          <span class="badge" style="background:${u.role === 'admin' ? 'var(--primary)' : 'var(--chat)'}">${u.role}</span>
          <p class="muted">Joined ${new Date(u.created_at + 'Z').toLocaleDateString()}</p>
        </div>
        ${u.username === currentUsername ? '<span class="muted" style="font-size:0.85rem">(you)</span>' : `<button class="btn btn-sm btn-danger" onclick="deleteUser(${u.id}, '${escapeHtml(u.username)}')">Delete</button>`}
      </div>`).join('');
  } catch (err) { console.error(err); }
}

let currentUsername = '';
let currentRole = '';

function applyRoleUI() {
  if (currentRole === 'admin') return;
  document.querySelectorAll('[data-tab="users"], [data-tab="settings"]').forEach(btn => btn.remove());
}

$('#user-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const status = $('#user-status');
  status.className = 'form-status';
  try {
    await api('/api/admin/users', {
      method: 'POST',
      body: JSON.stringify({
        username: $('#user-username').value.trim(),
        password: $('#user-password').value,
        role: $('#user-role').value
      })
    });
    status.textContent = 'User created successfully.';
    status.className = 'form-status success';
    e.target.reset();
    loadUsers();
  } catch (err) {
    status.textContent = err.message;
    status.className = 'form-status error';
  }
});

async function deleteUser(id, username) {
  if (!confirm(`Delete user "${username}"?`)) return;
  try {
    await api(`/api/admin/users/${id}`, { method: 'DELETE' });
    loadUsers();
  } catch (err) { alert(err.message); }
}

// ---------- Change password ----------

$('#password-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const status = $('#password-status');
  const current = $('#pw-current').value;
  const next = $('#pw-new').value;
  const confirm = $('#pw-confirm').value;
  status.className = 'form-status';
  if (next !== confirm) {
    status.textContent = 'New passwords do not match.';
    status.className = 'form-status error';
    return;
  }
  try {
    await api('/api/admin/password', {
      method: 'PUT',
      body: JSON.stringify({ current_password: current, new_password: next })
    });
    status.textContent = 'Password updated successfully.';
    status.className = 'form-status success';
    e.target.reset();
  } catch (err) {
    status.textContent = err.message;
    status.className = 'form-status error';
  }
});

// ---------- Helpers ----------

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function updateUserUI() {
  $('#sidebar-username').textContent = currentUsername;
  $('#sidebar-avatar').textContent = (currentUsername || 'A').charAt(0);
  const roleEl = $('#sidebar-role');
  roleEl.textContent = currentRole;
  roleEl.classList.toggle('admin-role', currentRole === 'admin');
  $('#sidebar-brand-title').textContent = currentRole === 'admin' ? 'FS Admin' : 'FS Editor';
  $('#topbar-greeting').textContent = `Welcome back, ${currentUsername}`;
  document.querySelector('.topbar-sub').textContent = currentRole === 'admin'
    ? 'Manage your website content and messages'
    : 'Editor access — add and edit content, view messages';
}

function showDashboard() {
  $('#login-view').classList.add('hidden');
  $('#dashboard-view').classList.remove('hidden');
  updateUserUI();
  loadStats();
  connectStream();
  if ('Notification' in window && Notification.permission === 'default') {
    Notification.requestPermission();
  }
}

// ---------- Init ----------

if (token) {
  // Verify token still valid
  api('/api/auth/me').then((data) => {
    currentUsername = data.user.username;
    currentRole = data.user.role;
    applyRoleUI();
    showDashboard();
  }).catch(() => { token = null; localStorage.removeItem('fs_admin_token'); });
}
