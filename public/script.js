const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

let config = {};
let chatHistory = [];
let chatOpen = false;

// ---------- Config & dynamic content ----------

async function loadConfig() {
  try {
    config = await (await fetch('/api/config')).json();
  } catch {
    config = {};
  }
  applyConfig();
}

let phoneNumbers = [];

function extractPhones() {
  const nums = [];
  const seen = new Set();
  [config.phone, config.phone_2].forEach(src => {
    const re = /\+?\d[\d\s-]{8,}/g;
    let m;
    while ((m = re.exec(src || '')) !== null) {
      const tel = m[0].replace(/[^\d+]/g, '');
      const key = tel.replace(/\D/g, '');
      if (!key || seen.has(key)) continue;
      seen.add(key);
      nums.push({ tel, label: m[0].trim() });
    }
  });
  return nums;
}

function applyConfig() {
  const phone = config.phone || '';
  const wa = config.whatsapp || '';
  const waLink = wa ? `https://wa.me/${wa}?text=${encodeURIComponent('Hello FS Drilling and Construction Services')}` : '#';
  phoneNumbers = extractPhones();
  const telNum = phoneNumbers.length ? phoneNumbers[0].tel : '';

  $$('.phone-link').forEach(el => { el.href = telNum ? `tel:${telNum}` : '#'; });
  $$('.wa-link').forEach(el => { el.href = waLink; });

  $('#hero-phone').textContent = phone || '';
  $('#hero-hours').textContent = config.hours || '';
  $('#footer-name').textContent = config.business_name || 'FS Drilling and Construction Services';
  document.title = config.business_name || document.title;

  if ($('#contact-phone')) {
    $('#contact-phone').textContent = phone;
    $('#contact-phone').href = telNum ? `tel:${telNum}` : '#';
    $('#contact-whatsapp').textContent = wa ? `+${wa}` : '';
    $('#contact-whatsapp').href = waLink;
    $('#contact-email').textContent = config.email || '';
    $('#contact-email').href = config.email ? `mailto:${config.email}` : '#';
    $('#contact-address').textContent = config.address || '';
    $('#contact-hours').textContent = config.hours || '';
  }

  if (config.chatbot_enabled) {
    $('#chat-fab').classList.remove('hidden');
  }
}

async function loadServices() {
  try {
    const services = await (await fetch('/api/services')).json();
    const grid = $('#services-grid');
    if (!services.length) {
      grid.innerHTML = '<p class="muted">Services coming soon.</p>';
      return;
    }
    const wa = config.whatsapp || '';
    grid.innerHTML = services.map(s => {
      const waText = encodeURIComponent(`Hello! I'm interested in your service: ${s.title}`);
      const waBtn = wa ? `<a href="https://wa.me/${wa}?text=${waText}" target="_blank" rel="noopener" class="btn btn-whatsapp btn-sm svc-wa">💬 WhatsApp</a>` : '';
      return `
      <div class="card">
        <div class="card-icon">${s.icon || '🔧'}</div>
        <h3>${escapeHtml(s.title)}</h3>
        <p>${escapeHtml(s.description)}</p>
        ${waBtn}
      </div>`;
    }).join('');
    observeReveals(grid);
  } catch {
    $('#services-grid').innerHTML = '<p class="muted">Unable to load services.</p>';
  }
}

async function loadTestimonials() {
  try {
    const items = await (await fetch('/api/testimonials')).json();
    const grid = $('#testimonials-grid');
    if (!items.length) { grid.innerHTML = ''; return; }
    grid.innerHTML = items.map(t => `
      <div class="card testimonial">
        <p class="stars">${'★'.repeat(Math.min(Math.max(t.rating || 5, 1), 5))}${'☆'.repeat(5 - Math.min(Math.max(t.rating || 5, 1), 5))}</p>
        <p>"${escapeHtml(t.quote)}"</p>
        <footer>— ${escapeHtml(t.author)}</footer>
      </div>`).join('');
    observeReveals(grid);
  } catch {
    $('#testimonials-grid').innerHTML = '';
  }
}

async function loadFaqs() {
  try {
    const items = await (await fetch('/api/faqs')).json();
    const list = $('#faq-list');
    if (!items.length) { list.innerHTML = ''; return; }
    list.innerHTML = items.map(f => `
      <details class="faq-item">
        <summary>${escapeHtml(f.question)}</summary>
        <p>${escapeHtml(f.answer)}</p>
      </details>`).join('');
    observeReveals(list);
  } catch {
    $('#faq-list').innerHTML = '';
  }
}

// ---------- Contact form ----------

$('#contact-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const status = $('#contact-status');
  const btn = e.target.querySelector('button[type="submit"]');
  btn.disabled = true;
  status.textContent = '';
  status.className = 'form-status';
  try {
    const res = await fetch('/api/contact', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: e.target.name.value,
        contact: e.target.contact.value,
        message: e.target.message.value
      })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to send');
    status.textContent = data.message;
    status.className = 'form-status success';
    e.target.reset();
  } catch (err) {
    status.textContent = err.message;
    status.className = 'form-status error';
  } finally {
    btn.disabled = false;
  }
});

// ---------- Chatbot ----------

const chatWidget = $('#chat-widget');
const chatMessages = $('#chat-messages');
const chatInput = $('#chat-input');
const chatFab = $('#chat-fab');
const openChatBtn = $('#open-chat');

function openChat() {
  chatOpen = true;
  chatWidget.classList.remove('hidden');
  chatFab.classList.add('hidden');
  if (chatMessages.children.length === 0) {
    addBotMessage(config.welcome_message || 'Hello! How can I help you today?');
  }
  chatInput.focus();
}

function closeChat() {
  chatOpen = false;
  chatWidget.classList.add('hidden');
  if (config.chatbot_enabled) chatFab.classList.remove('hidden');
}

chatFab.addEventListener('click', openChat);
openChatBtn.addEventListener('click', openChat);
$('#chat-close').addEventListener('click', closeChat);

function addMessage(text, sender) {
  const div = document.createElement('div');
  div.className = `chat-msg ${sender}`;
  div.textContent = text;
  chatMessages.appendChild(div);
  chatMessages.scrollTop = chatMessages.scrollHeight;
}

const addBotMessage = (t) => addMessage(t, 'bot');
const addUserMessage = (t) => addMessage(t, 'user');

$('#chat-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = chatInput.value.trim();
  if (!text) return;
  addUserMessage(text);
  chatHistory.push({ role: 'user', content: text });
  chatInput.value = '';

  const typing = document.createElement('div');
  typing.className = 'chat-msg bot typing';
  typing.textContent = '…';
  chatMessages.appendChild(typing);
  chatMessages.scrollTop = chatMessages.scrollHeight;

  try {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: text, history: chatHistory.slice(-6) })
    });
    const data = await res.json();
    typing.remove();
    const reply = data.reply || data.error || 'Sorry, something went wrong.';
    addBotMessage(reply);
    chatHistory.push({ role: 'assistant', content: reply });
  } catch {
    typing.remove();
    addBotMessage('Connection error. Please try again or reach us by phone/WhatsApp.');
  }
});

// ---------- Call number chooser ----------

const callModal = $('#call-modal');
const callOptions = $('#call-options');

function openCallModal() {
  callOptions.innerHTML = phoneNumbers.map((p, i) => `
    <a class="call-option" href="tel:${p.tel}">
      📞 ${escapeHtml(p.label)}${i === 0 ? ' <span class="call-tag">Primary</span>' : ''}
    </a>`).join('');
  callModal.classList.remove('hidden');
}

function closeCallModal() { callModal.classList.add('hidden'); }

callModal.querySelectorAll('[data-close]').forEach(el => el.addEventListener('click', closeCallModal));
callOptions.addEventListener('click', (e) => { if (e.target.closest('a')) closeCallModal(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeCallModal(); });

document.addEventListener('click', (e) => {
  const link = e.target.closest('.phone-link');
  if (!link || phoneNumbers.length < 2) return;
  e.preventDefault();
  openCallModal();
});

// ---------- Helpers ----------

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ---------- Mobile nav ----------

const navToggle = $('#nav-toggle');
const mainNav = $('#main-nav');
navToggle.addEventListener('click', () => {
  mainNav.classList.toggle('open');
  navToggle.textContent = mainNav.classList.contains('open') ? '✕' : '☰';
});
mainNav.querySelectorAll('a').forEach(a => {
  a.addEventListener('click', () => {
    mainNav.classList.remove('open');
    navToggle.textContent = '☰';
  });
});

// ---------- Scroll reveal & counters ----------

const revealObserver = new IntersectionObserver((entries) => {
  entries.forEach(entry => {
    if (entry.isIntersecting) {
      entry.target.classList.add('visible');
      revealObserver.unobserve(entry.target);
      // Remove reveal class after transition so hover transforms work again
      setTimeout(() => entry.target.classList.remove('reveal'), 800);
    }
  });
}, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });

function observeReveals(scope = document) {
  scope.querySelectorAll('.card, .reveal').forEach((el, i) => {
    if (el.classList.contains('visible')) return;
    el.classList.add('reveal');
    el.style.setProperty('--reveal-delay', `${Math.min(i * 0.08, 0.5)}s`);
    revealObserver.observe(el);
  });
}

function initReveals() {
  const groups = [
    ['.section-title', '.section-sub'],
    ['.grid .card', '.testimonial'],
    ['.faq-item', '.about-media', '.about-text', '.contact-form', '.contact-info-card', '.stat']
  ];
  groups.forEach(sels => {
    sels.forEach(sel => {
      document.querySelectorAll(sel).forEach((el, i) => {
        if (el.closest('.hero')) return;
        el.classList.add('reveal');
        el.style.setProperty('--reveal-delay', `${Math.min(i * 0.08, 0.5)}s`);
        revealObserver.observe(el);
      });
    });
  });
}

// Count-up animation for stats
const statObserver = new IntersectionObserver((entries) => {
  entries.forEach(entry => {
    if (!entry.isIntersecting) return;
    statObserver.unobserve(entry.target);
    const el = entry.target.querySelector('strong');
    if (!el) return;
    const raw = el.textContent.trim();
    const match = raw.match(/([\d.]+)(.*)/);
    if (!match) return;
    const target = parseFloat(match[1]);
    const suffix = match[2] || '';
    const decimals = match[1].includes('.') ? 1 : 0;
    const duration = 1400;
    const start = performance.now();
    function tick(now) {
      const p = Math.min((now - start) / duration, 1);
      const eased = 1 - Math.pow(1 - p, 3);
      el.textContent = (target * eased).toFixed(decimals) + suffix;
      if (p < 1) requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  });
}, { threshold: 0.4 });

document.querySelectorAll('.stat').forEach(el => statObserver.observe(el));

// ---------- Init ----------

$('#year').textContent = new Date().getFullYear();
initReveals();
loadConfig().then(() => { loadServices(); loadTestimonials(); loadFaqs(); });
