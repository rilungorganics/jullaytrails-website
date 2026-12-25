// Jullay Trails Studio — private admin for jullaytrails.com.
// No secrets live here. Every protected action is checked by the API (session cookie + CSRF token).
// Untrusted text is only ever inserted with textContent (never innerHTML).
// Passwords never leave this page: they are stretched here (PBKDF2-SHA256, 600,000 rounds) and only
// the resulting key is sent. The authenticator QR code is also drawn here.
import { qrSvg } from './qr.js';

const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
const API = LOCAL ? 'http://localhost:8787' : 'https://api.jullaytrails.com';
const SITE = LOCAL ? `${location.protocol}//${location.host}/` : 'https://jullaytrails.com/';
const THEME_KEY = 'jt-studio-theme';

// Stop the studio from being framed by another site (GitHub Pages cannot send X-Frame-Options).
if (window.top !== window.self) {
  document.documentElement.textContent = '';
  throw new Error('framed');
}

// ---------------------------------------------------------------- tiny DOM helpers
const NS = 'http://www.w3.org/2000/svg';
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  setAttrs(el, attrs);
  append(el, kids);
  return el;
}
function s(tag, attrs, ...kids) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) if (v !== null && v !== undefined) el.setAttribute(k, String(v));
  append(el, kids);
  return el;
}
function setAttrs(el, attrs) {
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked') el.checked = !!v;
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
}
function append(el, kids) {
  for (const k of kids.flat(Infinity)) {
    if (k === null || k === undefined || k === false) continue;
    el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
}
const clear = (el) => { while (el.firstChild) el.removeChild(el.firstChild); return el; };
// Null-safe append (DOM append() would print "null" for empty optional parts).
const put = (el, ...kids) => { append(el, kids); return el; };

const LOGO = () => s('svg', { viewBox: '0 0 40 24', 'aria-hidden': 'true' }, s('path', { d: 'M2 22 L14 6 L21 14 L27 7 L38 22 Z', fill: 'var(--accent)' }));

// Thin line icons (one style everywhere).
const ICON_PATHS = {
  home: ['M3.5 10.5 12 4l8.5 6.5', 'M5.5 9v11h13V9', 'M10 20v-5h4v5'],
  trips: ['M2.5 19.5 9 8.5l3.6 6 2.4-3.5 6.5 8.5z'],
  pages: ['M6 3.5h8l4 4v13H6z', 'M14 3.5v4h4', 'M9 12h6M9 16h4'],
  photos: ['M3.5 6.5h17v13h-17z', 'm3.5 16 5-5 4 4 3-3 5 5', 'M15.5 9.5h.01'],
  prices: ['M3.5 12.6 11.9 4.2h7.9v7.9l-8.4 8.4z', 'M15.8 8.2h.01'],
  calendar: ['M4 6h16v14H4z', 'M4 10.5h16M8.5 3.5V8M15.5 3.5V8'],
  inbox: ['M4 13.5 6.5 5h11l2.5 8.5V19H4z', 'M4 13.5h4.5l1.2 2.5h4.6l1.2-2.5H20'],
  settings: ['M4 7h10M18 7h2M4 17h4M12 17h8', 'M14 5v4h4V5zM8 15v4h4v-4z'],
  more: ['M5.5 12h.01M12 12h.01M18.5 12h.01'],
  arrow: ['M7 17 17 7M9 7h8v8'],
  chevron: ['m9 6 6 6-6 6'],
  plus: ['M12 5v14M5 12h14'],
  upload: ['M12 16V5M7.5 9.5 12 5l4.5 4.5', 'M4.5 15v4.5h15V15'],
  pen: ['M4 20h4L19.5 8.5l-4-4L4 16z', 'M13.5 6.5l4 4'],
  globe: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', 'M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z'],
  shield: ['M12 3.5 19 6v5.5c0 4.3-2.9 7.7-7 9-4.1-1.3-7-4.7-7-9V6z', 'm9 12 2 2 4-4'],
  phone: ['M5.5 3.5h3l1.5 4-2 1.5a11 11 0 0 0 7 7l1.5-2 4 1.5v3a2 2 0 0 1-2 2A16 16 0 0 1 3.5 5.5a2 2 0 0 1 2-2z'],
  logout: ['M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3', 'M10 17l5-5-5-5M15 12H3'],
  eye: ['M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z', 'M12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z'],
};
function icon(name, size = 22) {
  return s('svg', { class: 'tp-ico', width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' },
    (ICON_PATHS[name] || []).map((d) => s('path', { d })));
}

// ---------------------------------------------------------------- formatting
const money = (n, cur = 'INR') => new Intl.NumberFormat(cur === 'INR' ? 'en-IN' : 'en-US', { style: 'currency', currency: cur, maximumFractionDigits: 0 }).format(n || 0);
const when = (ms) => new Date(ms).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const dayLabel = (iso) => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'short' });
const niceDate = (iso) => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' });
const flag = (cc) => (/^[A-Z]{2}$/.test(cc || '') ? String.fromCodePoint(...[...cc].map((c) => 127397 + c.charCodeAt(0))) : '');
const slug = (t) => String(t).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80).replace(/-+$/, '');
const clone = (o) => JSON.parse(JSON.stringify(o));
const stable = (o) => JSON.stringify(o, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v));

// ---------------------------------------------------------------- state
const state = {
  phase: 'boot', // boot | auth | app   (never flips back on focus/visibility changes)
  csrf: null,
  me: null,
  tab: 'overview',
  catalog: null,
  server: null, // last /api/admin/content response
  draft: null, // { content, collections } being edited
  base: { content: 0, collections: 0 },
  dirty: false,
  overview: null,
  enq: { status: 'new', q: '', from: '', to: '', page: 1, data: null },
  security: null,
  reauthOpen: false,
};

class ApiError extends Error {
  constructor(status, data) {
    super((data && (data.message || data.error)) || `HTTP ${status}`);
    this.status = status;
    this.data = data || {};
  }
}

async function api(method, path, body, { auth = true } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (!['GET', 'HEAD'].includes(method) && state.csrf) headers['X-CSRF-Token'] = state.csrf;
  let res;
  try {
    res = await fetch(API + path, { method, credentials: 'include', headers, body: body === undefined ? undefined : JSON.stringify(body), cache: 'no-store' });
  } catch {
    throw new ApiError(0, { message: 'Cannot reach the server. Check your connection.' });
  }
  let data = null;
  try { data = await res.json(); } catch { /* empty */ }
  if (!res.ok) {
    const err = new ApiError(res.status, data);
    // Only a missing/expired session opens the sign-in overlay (not a wrong password or code in Settings).
    if (res.status === 401 && auth && state.phase === 'app' && err.data.error === 'unauthenticated') sessionLost();
    throw err;
  }
  return data;
}

// ---------------------------------------------------------------- password keys
const KDF_ROUNDS = 600000; // for new passwords; must match the API
const b64u = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (str) => {
  const t = String(str).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(t + '='.repeat((4 - (t.length % 4)) % 4)), (c) => c.charCodeAt(0));
};
async function stretch(password, saltB64u, iterations) {
  if (!window.crypto || !crypto.subtle) throw new ApiError(0, { message: 'This browser cannot sign in securely. Use an up-to-date Chrome, Safari, Edge or Firefox.' });
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unb64u(saltB64u), iterations }, base, 256);
  return b64u(new Uint8Array(bits));
}
// Asks the API for this account's salt and rounds, then turns the password into the key it checks.
async function passwordKey(email, password) {
  const p = await api('POST', '/api/admin/login/params', { email }, { auth: false });
  if (p.kdf !== 'PBKDF2-SHA256' || !Number.isInteger(p.iterations) || p.iterations < 1000 || p.iterations > 10000000 || typeof p.salt !== 'string') {
    throw new ApiError(0, { message: 'Unexpected answer from the server. Reload the page and try again.' });
  }
  return stretch(password, p.salt, p.iterations);
}
const qrSrc = (otpauth) => 'data:image/svg+xml;base64,' + btoa(qrSvg(otpauth));

// ---------------------------------------------------------------- theme
function currentTheme() {
  try { return localStorage.getItem(THEME_KEY) || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'); } catch { return 'light'; }
}
function applyTheme(t) {
  const root = document.getElementById('studio');
  root.dataset.studioTheme = t;
  document.documentElement.dataset.studioTheme = t;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', t === 'dark' ? '#000000' : '#ececea');
}
function toggleTheme() {
  const next = currentTheme() === 'dark' ? 'light' : 'dark';
  try { localStorage.setItem(THEME_KEY, next); } catch { /* private mode */ }
  applyTheme(next);
  document.querySelectorAll('[data-theme-btn]').forEach((b) => b.replaceChildren(themeIcon()));
}
function themeIcon() {
  return currentTheme() === 'dark'
    ? s('svg', { class: 'tp-ico', width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6, 'stroke-linecap': 'round', 'aria-hidden': 'true' }, s('circle', { cx: 12, cy: 12, r: 4 }), s('path', { d: 'M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4' }))
    : s('svg', { class: 'tp-ico', width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' }, s('path', { d: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z' }));
}
const themeButton = () => h('button', { class: 'tp-btn tp-icon-btn ghost', type: 'button', 'aria-label': 'Switch light or dark mode', 'data-theme-btn': '', onclick: toggleTheme }, themeIcon());

// ---------------------------------------------------------------- toasts + modal
function toast(msg, kind = '') {
  let box = document.querySelector('.tp-toasts');
  if (!box) { box = h('div', { class: 'tp-toasts', role: 'status' }); put(document.getElementById('studio'), box); }
  const t = h('div', { class: `tp-toast ${kind}`, text: msg });
  put(box, t);
  setTimeout(() => t.remove(), kind === 'bad' ? 6000 : 3200);
}
function errorText(e) {
  if (e && e.status === 429 && e.data && e.data.retry_after) return `${e.message} (about ${Math.ceil(e.data.retry_after / 60)} min)`;
  return (e && e.message) || 'Something went wrong.';
}

function modal({ title, body, foot, wide = false, onClose }) {
  const close = () => { wrap.remove(); document.removeEventListener('keydown', onKey); onClose && onClose(); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  const sheet = h('div', { class: `tp-sheet ${wide ? 'wide' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    h('div', {}, h('div', { class: 'tp-grabber' }),
      h('div', { class: 'tp-sheet-head' }, h('h2', { text: title }), h('button', { class: 'tp-btn tp-icon-btn ghost', type: 'button', 'aria-label': 'Close', onclick: close, text: '✕' }))),
    h('div', { class: 'tp-sheet-body' }, body),
    foot ? h('div', { class: 'tp-sheet-foot' }, foot) : null);
  const wrap = h('div', { class: 'tp-modal', onclick: (e) => { if (e.target === wrap) close(); } }, sheet);
  put(document.getElementById('studio'), wrap);
  document.addEventListener('keydown', onKey);
  setTimeout(() => { const f = sheet.querySelector('input,select,textarea'); if (f && matchMedia('(min-width: 641px)').matches) f.focus(); }, 30);
  return { close, sheet };
}
function confirmBox(title, text, okLabel = 'Confirm', danger = false) {
  return new Promise((resolve) => {
    let done = false;
    const m = modal({
      title,
      body: h('p', { text }),
      foot: [
        h('button', { class: 'tp-btn', type: 'button', text: 'Cancel', onclick: () => { done = true; m.close(); resolve(false); } }),
        h('button', { class: `tp-btn ${danger ? 'danger' : 'primary'}`, type: 'button', text: okLabel, onclick: () => { done = true; m.close(); resolve(true); } }),
      ],
      onClose: () => { if (!done) resolve(false); },
    });
  });
}

// ---------------------------------------------------------------- form bits
function field(label, input, hint) {
  return h('label', { class: 'tp-field' }, h('span', { text: label }), input, hint ? h('small', { class: 'tp-muted tp-small', text: hint }) : null);
}
const input = (attrs) => h('input', { class: 'tp-input', ...attrs });
function toggle(label, checked, onchange) {
  const cb = h('input', { type: 'checkbox', checked, onchange: (e) => onchange(e.target.checked) });
  return h('label', { class: 'tp-switch' }, cb, h('i'), h('span', { text: label }));
}
function seg(options, value, onpick) {
  const wrap = h('div', { class: 'tp-seg', role: 'group' });
  for (const [v, label] of options) {
    put(wrap, h('button', { type: 'button', class: v === value ? 'on' : '', 'aria-pressed': v === value ? 'true' : 'false', text: label, onclick: () => { wrap.querySelectorAll('button').forEach((b) => { b.classList.remove('on'); b.setAttribute('aria-pressed', 'false'); }); const b = [...wrap.children].find((x) => x.textContent === label); b.classList.add('on'); b.setAttribute('aria-pressed', 'true'); onpick(v); } }));
  }
  return wrap;
}

// ================================================================= AUTH
function authCard({ overlay = false } = {}) {
  const host = h('div', { class: overlay ? 'tp-auth tp-auth-overlay' : 'tp-auth' });
  const card = h('div', { class: 'tp-auth-card' });
  put(host, card);
  const head = (sub) => h('div', { class: 'tp-auth-head' },
    h('div', { class: 'tp-brand' }, LOGO(), h('div', {}, 'Jullay Trails Studio', h('small', { text: sub }))), themeButton());

  const finish = (resp) => {
    state.csrf = resp.csrf;
    if (resp.recovery_codes) return showCodes(resp.recovery_codes, true);
    done();
  };
  const done = () => {
    if (overlay) { host.remove(); state.reauthOpen = false; toast('Signed in again. Your unsaved work is still here.', 'ok'); refreshAfterReauth(); }
    else enterApp();
  };

  function stepLogin(msg) {
    const err = h('p', { class: 'tp-error', role: 'alert', text: msg || '' });
    const email = input({ type: 'email', autocomplete: 'username', required: true, inputmode: 'email', placeholder: 'you@example.com' });
    const pw = input({ type: 'password', autocomplete: 'current-password', required: true });
    const btn = h('button', { class: 'tp-btn primary block', type: 'submit', text: 'Continue' });
    const form = h('form', { class: 'tp-field', novalidate: true, onsubmit: async (e) => {
      e.preventDefault();
      err.textContent = '';
      if (!email.value || !pw.value) { err.textContent = 'Enter your email and password.'; return; }
      btn.disabled = true;
      btn.textContent = 'Checking…';
      try {
        const em = email.value.trim().toLowerCase();
        const key = await passwordKey(em, pw.value);
        const r = await api('POST', '/api/admin/login', { email: em, key }, { auth: false });
        pw.value = '';
        r.next === 'enroll' ? stepBootstrap() : stepMfa();
      } catch (ex) { err.textContent = errorText(ex); btn.disabled = false; btn.textContent = 'Continue'; }
    } }, field('Email', email), field('Password', pw), err, btn);
    put(clear(card), head(overlay ? 'Your session ended — sign in to continue' : 'Private admin'), form);
    setTimeout(() => email.focus(), 30);
  }

  function stepBootstrap() {
    const err = h('p', { class: 'tp-error', role: 'alert' });
    const code = input({ autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', placeholder: 'XXXX-XXXX-XXXX-XXXX' });
    const btn = h('button', { class: 'tp-btn primary block', type: 'submit', text: 'Next' });
    const form = h('form', { class: 'tp-field', onsubmit: async (e) => {
      e.preventDefault(); err.textContent = ''; btn.disabled = true;
      try { stepScan(await api('POST', '/api/admin/mfa/enroll/start', { bootstrap_code: code.value }, { auth: false })); }
      catch (ex) { err.textContent = errorText(ex); btn.disabled = false; if (ex.status === 401 && ex.data.error === 'challenge_missing') stepLogin(ex.message); }
    } },
    h('p', { text: 'First time here: turn on two-step login. Enter the one-time setup code you saved when the server was set up (MFA_BOOTSTRAP_CODE).' }),
    field('Setup code', code), err, btn);
    put(clear(card), head('Set up two-step login · 1 of 3'), steps(1), form);
    setTimeout(() => code.focus(), 30);
  }

  function stepScan(data) {
    const err = h('p', { class: 'tp-error', role: 'alert' });
    const code = codeInput();
    const btn = h('button', { class: 'tp-btn primary block', type: 'submit', text: 'Turn on two-step login' });
    const img = h('img', { class: 'tp-qr', alt: 'QR code for your authenticator app', src: qrSrc(data.otpauth) });
    const form = h('form', { class: 'tp-field', onsubmit: async (e) => {
      e.preventDefault(); err.textContent = ''; btn.disabled = true;
      try { finish(await api('POST', '/api/admin/mfa/enroll/verify', { code: code.value }, { auth: false })); }
      catch (ex) { err.textContent = errorText(ex); btn.disabled = false; code.select(); }
    } },
    h('p', { text: 'Open Google Authenticator or Microsoft Authenticator, tap +, and scan this code.' }),
    img,
    h('details', { class: 'tp-collapse' }, h('summary', { text: "Can't scan? Enter this key instead" }), h('p', { class: 'tp-secret', text: data.secret })),
    field('Then type the 6-digit code it shows', code), err, btn);
    put(clear(card), head('Set up two-step login · 2 of 3'), steps(2), form);
  }

  function stepMfa(msg) {
    let mode = 'code';
    const err = h('p', { class: 'tp-error', role: 'alert', text: msg || '' });
    const code = codeInput();
    const rec = input({ autocomplete: 'off', spellcheck: 'false', placeholder: 'xxxxx-xxxxx' });
    const codeField = field('6-digit code from your authenticator app', code);
    const recField = field('Recovery code', rec, 'Each recovery code works only once.');
    recField.classList.add('tp-hidden');
    const sw = h('button', { class: 'tp-link', type: 'button', text: 'Lost your phone? Use a recovery code', onclick: () => {
      mode = mode === 'code' ? 'recovery' : 'code';
      codeField.classList.toggle('tp-hidden', mode !== 'code');
      recField.classList.toggle('tp-hidden', mode === 'code');
      sw.textContent = mode === 'code' ? 'Lost your phone? Use a recovery code' : 'Use the authenticator app instead';
    } });
    const btn = h('button', { class: 'tp-btn primary block', type: 'submit', text: 'Sign in' });
    const form = h('form', { class: 'tp-field', onsubmit: async (e) => {
      e.preventDefault(); err.textContent = ''; btn.disabled = true;
      try {
        const r = await api('POST', '/api/admin/mfa/verify', mode === 'code' ? { code: code.value } : { recovery_code: rec.value }, { auth: false });
        if (r.used_recovery) toast(`Recovery code used. ${r.recovery_remaining} left — make new ones in Settings.`, r.recovery_remaining < 4 ? 'bad' : '');
        finish(r);
      } catch (ex) {
        if (ex.status === 401 && ex.data.error === 'challenge_missing') return stepLogin(ex.message);
        if (ex.status === 429 && ex.data.error === 'challenge_locked') return stepLogin(ex.message);
        err.textContent = errorText(ex); btn.disabled = false; code.value = '';
      }
    } }, codeField, recField, err, btn, sw);
    put(clear(card), head('Two-step login'), form);
    setTimeout(() => code.focus(), 30);
  }

  function showCodes(codes, afterEnroll) {
    put(clear(card), head(afterEnroll ? 'Set up two-step login · 3 of 3' : 'Recovery codes'), afterEnroll ? steps(3) : null, recoveryCodesBlock(codes, () => done()));
  }

  // First run only: create the one admin account with the setup code (no command line needed).
  function stepCreate() {
    const err = h('p', { class: 'tp-error', role: 'alert' });
    const email = input({ type: 'email', autocomplete: 'username', required: true, inputmode: 'email', placeholder: 'you@example.com' });
    const pw = input({ type: 'password', autocomplete: 'new-password', required: true, minlength: 12 });
    const pw2 = input({ type: 'password', autocomplete: 'new-password', required: true });
    const code = input({ autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', placeholder: 'XXXX-XXXX-XXXX-XXXX' });
    const btn = h('button', { class: 'tp-btn primary block', type: 'submit', text: 'Create account' });
    const form = h('form', { class: 'tp-field', novalidate: true, onsubmit: async (e) => {
      e.preventDefault();
      err.textContent = '';
      const em = email.value.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) { err.textContent = 'Enter a valid email address.'; return; }
      if (pw.value.length < 12) { err.textContent = 'Use at least 12 characters for the password.'; return; }
      if (pw.value.length > 256) { err.textContent = 'The password is too long (max 256).'; return; }
      if (pw.value !== pw2.value) { err.textContent = 'The two passwords do not match.'; return; }
      if (!code.value.trim()) { err.textContent = 'Enter the setup code.'; return; }
      btn.disabled = true;
      btn.textContent = 'Creating…';
      try {
        const salt = b64u(crypto.getRandomValues(new Uint8Array(16)));
        const key = await stretch(pw.value, salt, KDF_ROUNDS);
        await api('POST', '/api/admin/setup', { email: em, setup_code: code.value, salt, iterations: KDF_ROUNDS, key }, { auth: false });
        pw.value = pw2.value = '';
        stepScan(await api('POST', '/api/admin/mfa/enroll/start', { bootstrap_code: code.value }, { auth: false }));
      } catch (ex) {
        if (ex.status === 409) return stepLogin('The admin account already exists. Please sign in.');
        err.textContent = errorText(ex); btn.disabled = false; btn.textContent = 'Create account';
      }
    } },
    h('p', { text: 'Welcome! Create the admin account for jullaytrails.com. Use the setup code you were given. Your password stays on this device — only a scrambled key is sent.' }),
    field('Your email', email), field('Choose a password', pw, 'At least 12 characters. A short sentence is easy to remember.'), field('Password again', pw2),
    field('Setup code', code), err, btn);
    put(clear(card), head('Create admin account · 1 of 3'), steps(1), form);
    setTimeout(() => email.focus(), 30);
  }

  if (overlay) stepLogin();
  else {
    put(clear(card), head('Private admin'), h('p', { class: 'tp-muted', text: 'Loading…' }));
    api('GET', '/api/admin/setup', undefined, { auth: false })
      .then((r) => (r && r.available ? stepCreate() : stepLogin()))
      .catch(() => stepLogin());
  }
  return host;
}

function steps(n) {
  return h('div', { class: 'tp-steps', 'aria-hidden': 'true' }, [1, 2, 3].map((i) => h('span', { class: i <= n ? 'on' : '' })));
}
function codeInput() {
  return input({ class: 'tp-input tp-code', inputmode: 'numeric', autocomplete: 'one-time-code', pattern: '[0-9]*', maxlength: 6, placeholder: '••••••', oninput: (e) => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 6); } });
}

function recoveryCodesBlock(codes, onDone) {
  const text = `Jullay Trails Studio — recovery codes\nCreated ${new Date().toISOString().slice(0, 10)}\nEach code works once. Keep them somewhere safe (not on the same phone).\n\n${codes.join('\n')}\n`;
  const ack = h('input', { type: 'checkbox' });
  const go = h('button', { class: 'tp-btn primary block', type: 'button', text: 'Continue', disabled: true, onclick: onDone });
  ack.addEventListener('change', () => { go.disabled = !ack.checked; });
  return h('div', { class: 'tp-field' },
    h('p', { text: 'If you lose your phone, these codes are the only way in. Save them now — they will not be shown again.' }),
    h('ul', { class: 'tp-codes' }, codes.map((c) => h('li', { text: c }))),
    h('div', { class: 'tp-row' },
      h('button', { class: 'tp-btn', type: 'button', text: 'Copy', onclick: async () => { try { await navigator.clipboard.writeText(text); toast('Copied'); } catch { toast('Copy failed — use Download', 'bad'); } } }),
      h('button', { class: 'tp-btn', type: 'button', text: 'Download .txt', onclick: () => { const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'text/plain' })), download: 'jullaytrails-recovery-codes.txt' }); put(document.body, a); a.click(); a.remove(); } })),
    h('label', { class: 'tp-switch' }, ack, h('i'), h('span', { text: 'I saved my recovery codes' })),
    go);
}

function sessionLost() {
  if (state.reauthOpen) return;
  state.reauthOpen = true;
  state.csrf = null;
  put(document.getElementById('studio'), authCard({ overlay: true }));
}
async function refreshAfterReauth() {
  try { const s = await api('GET', '/api/admin/session'); state.csrf = s.csrf; state.me = s.admin; } catch { /* handled */ }
}

// Silent session re-check when the app comes back to the foreground (e.g. after the phone's photo picker).
// It never changes state.phase and never re-renders the workspace, so selected files and edits survive.
let lastCheck = 0;
async function silentCheck() {
  if (state.phase !== 'app' || state.reauthOpen || Date.now() - lastCheck < 15000) return;
  lastCheck = Date.now();
  try {
    const s = await api('GET', '/api/admin/session');
    state.csrf = s.csrf;
  } catch { /* a 401 opens the sign-in overlay on top of the workspace */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') silentCheck(); });
window.addEventListener('focus', silentCheck);
window.addEventListener('beforeunload', (e) => { if (state.dirty) { e.preventDefault(); e.returnValue = ''; } });

// ================================================================= APP SHELL
// [key, label, icon, one-line help]
const TABS = [
  ['overview', 'Home', 'home', 'Your website at a glance'],
  ['trips', 'Trips', 'trips', 'Treks, tours and expeditions'],
  ['pages', 'Pages', 'pages', 'Texts and photos in every section'],
  ['photos', 'Photos', 'photos', 'Upload and organise photos'],
  ['prices', 'Prices', 'prices', 'Price per person by group size'],
  ['departures', 'Departures', 'calendar', 'Fixed group dates and seats'],
  ['enquiries', 'Enquiries', 'inbox', 'Messages from the contact form'],
  ['settings', 'Settings', 'settings', 'Contact details and security'],
];
const NAV_GROUPS = [[null, ['overview']], ['Website', ['pages', 'trips', 'photos']], ['Bookings', ['prices', 'departures', 'enquiries']], [null, ['settings']]];
const PHONE_TABS = ['overview', 'trips', 'photos', 'enquiries'];
const tabInfo = (k) => TABS.find((t) => t[0] === k);
let mainEl, navEl, tabEl, dockEl, syncEl;

async function enterApp() {
  state.phase = 'app';
  const root = clear(document.getElementById('studio'));
  root.classList.add('tp-app');
  syncEl = h('span', { class: 'tp-sync' });
  navEl = h('nav', { class: 'tp-nav', 'aria-label': 'Sections' });
  tabEl = h('nav', { class: 'tp-tabbar', 'aria-label': 'Sections' });
  mainEl = h('main', { class: 'tp-main', id: 'main' });
  const saveBtn = h('button', { class: 'tp-btn ghost', type: 'button', text: 'Save', onclick: () => saveDraft() });
  const prevBtn = h('button', { class: 'tp-btn ghost', type: 'button', onclick: () => previewDraft() }, icon('eye', 18), h('span', { class: 'tp-hide-sm', text: 'Preview' }));
  const pubBtn = h('button', { class: 'tp-btn primary', type: 'button', text: 'Publish', onclick: () => publishDraft(false) });
  const msg = h('span', { class: 'tp-dock-msg' });
  dockEl = h('div', { class: 'tp-dock', role: 'region', 'aria-label': 'Publish' }, h('div', { class: 'tp-dock-inner' }, msg, saveBtn, prevBtn, pubBtn));
  dockEl._btns = { saveBtn, prevBtn, pubBtn, msg };
  const side = h('aside', { class: 'tp-sidebar' },
    h('div', { class: 'tp-brand' }, LOGO(), h('div', {}, 'Studio', h('small', { text: 'jullaytrails.com' }))),
    navEl,
    h('div', { class: 'tp-side-foot' },
      h('a', { class: 'tp-side-link', href: SITE, target: '_blank', rel: 'noopener' }, icon('globe', 20), 'Open website'),
      h('button', { class: 'tp-side-link', type: 'button', 'data-theme-btn': '', onclick: toggleTheme }, themeIcon(), 'Light / dark'),
      h('button', { class: 'tp-side-link', type: 'button', onclick: signOut }, icon('logout', 20), 'Sign out')));
  put(root,
    side,
    h('div', { class: 'tp-shell' },
      h('header', { class: 'tp-top' },
        h('div', { class: 'tp-top-row' },
          h('div', { class: 'tp-brand' }, LOGO(), h('div', {}, 'Studio')),
          syncEl,
          h('a', { class: 'tp-btn tp-icon-btn ghost tp-top-site', href: SITE, target: '_blank', rel: 'noopener', 'aria-label': 'Open website', title: 'Open website' }, icon('globe', 20)))),
      mainEl),
    dockEl, tabEl);
  renderNav();
  try {
    const sess = await api('GET', '/api/admin/session');
    state.csrf = sess.csrf;
    state.me = sess.admin;
  } catch { /* overlay handles it */ }
  await loadContent();
  const hash = location.hash.slice(1);
  go(TABS.some(([k]) => k === hash) ? hash : 'overview');
}

function renderNav() {
  const newCount = state.overview?.enquiries?.counts?.new || 0;
  const badge = (k) => (k === 'enquiries' && newCount ? h('span', { class: 'tp-badge', text: newCount }) : null);
  const item = (k) => {
    const [key, label, ic] = tabInfo(k);
    return h('button', { type: 'button', class: state.tab === key ? 'on' : '', 'aria-current': state.tab === key ? 'page' : null, onclick: () => go(key) }, icon(ic, 20), h('span', { text: label }), badge(key));
  };
  clear(navEl);
  for (const [title, keys] of NAV_GROUPS) put(navEl, title ? h('div', { class: 'tp-nav-title', text: title }) : null, keys.map(item));
  clear(tabEl);
  const moreOn = !PHONE_TABS.includes(state.tab);
  put(tabEl, PHONE_TABS.map(item), h('button', { type: 'button', class: moreOn ? 'on' : '', 'aria-current': moreOn ? 'page' : null, onclick: openMore }, icon('more', 20), h('span', { text: moreOn ? tabInfo(state.tab)[1] : 'More' })));
}

// Phone: everything that is not in the tab bar, with a line saying what it is for.
function openMore() {
  const m = modal({
    title: 'Menu',
    body: [
      h('div', { class: 'tp-menu' }, TABS.filter(([k]) => !PHONE_TABS.includes(k)).map(([key, label, ic, help]) =>
        h('button', { type: 'button', class: state.tab === key ? 'on' : '', onclick: () => { m.close(); go(key); } },
          h('span', { class: 'tp-menu-ic' }, icon(ic, 22)), h('span', {}, h('b', { text: label }), h('small', { text: help })), icon('chevron', 18)))),
      h('div', { class: 'tp-menu tp-menu-quiet' },
        h('a', { href: SITE, target: '_blank', rel: 'noopener' }, h('span', { class: 'tp-menu-ic' }, icon('globe', 22)), h('span', {}, h('b', { text: 'Open website' }), h('small', { text: 'jullaytrails.com' })), icon('arrow', 18)),
        h('button', { type: 'button', 'data-theme-btn': '', onclick: toggleTheme }, h('span', { class: 'tp-menu-ic' }, themeIcon()), h('span', {}, h('b', { text: 'Light / dark' }), h('small', { text: 'Change how the studio looks' })), h('span')),
        h('button', { type: 'button', onclick: () => { m.close(); signOut(); } }, h('span', { class: 'tp-menu-ic' }, icon('logout', 22)), h('span', {}, h('b', { text: 'Sign out' }), h('small', { text: state.me?.email || '' })), h('span'))),
    ],
  });
}

function go(tab) {
  state.tab = tab;
  if (location.hash.slice(1) !== tab) history.replaceState(null, '', '#' + tab);
  renderNav();
  clear(mainEl);
  ({ overview: renderOverview, prices: renderPrices, departures: renderDepartures, trips: renderTrips, pages: renderPages, photos: renderPhotos, enquiries: renderEnquiries, settings: renderSettings })[tab]();
  window.scrollTo({ top: 0 });
  updateDock();
}

async function signOut() {
  if (state.dirty && !(await confirmBox('Sign out?', 'You have unsaved changes. They will be lost if you sign out now.', 'Sign out', true))) return;
  try { await api('POST', '/api/admin/logout', {}); } catch { /* ignore */ }
  state.dirty = false;
  location.reload();
}

// ================================================================= CONTENT (draft / publish)
function defaults() {
  return {
    content: { settings: clone(state.catalog.defaults.settings), pricing: {}, pages: {}, items: {} },
    collections: { departures: clone(state.catalog.defaults.departures) },
  };
}
function normalized(d) {
  const def = defaults();
  return {
    content: { settings: { ...def.content.settings, ...(d?.content?.settings || {}) }, pricing: d?.content?.pricing || {}, pages: d?.content?.pages || {}, items: d?.content?.items || {} },
    collections: { departures: d?.collections?.departures || def.collections.departures },
  };
}

async function loadContent() {
  const r = await api('GET', '/api/admin/content');
  applyServer(r, true);
}
function applyServer(r, replaceDraft) {
  // A save answers with the new draft only; the live copy is unchanged, so keep the one we have.
  if (r && r.partial && state.server) r = { ...r, published: { ...state.server.published, ...r.published } };
  state.server = r;
  state.base = { content: r.draft.content_meta.version, collections: r.draft.collections_meta.version };
  if (replaceDraft) {
    const src = r.has_draft ? r.draft : r.published.content || r.published.collections ? r.published : null;
    state.draft = normalized(src);
    state.dirty = false;
  }
  updateDock();
}
function publishedNormalized() {
  const p = state.server?.published;
  return p && (p.content || p.collections) ? normalized(p) : null;
}
function differsFromLive() {
  const live = publishedNormalized();
  return !live || stable(live) !== stable(state.draft);
}
function markDirty() {
  state.dirty = true;
  state.edits = (state.edits || 0) + 1;
  updateDock();
}
function updateDock() {
  if (!dockEl) return;
  const { saveBtn, prevBtn, pubBtn, msg } = dockEl._btns;
  const changes = state.draft ? differsFromLive() : false;
  saveBtn.disabled = !state.dirty;
  prevBtn.disabled = !changes && !state.dirty;
  pubBtn.disabled = !changes && !state.dirty;
  saveBtn.textContent = state.dirty ? 'Save' : 'Saved';
  saveBtn.classList.toggle('tp-hidden', !state.dirty);
  dockEl.classList.toggle('show', !!(state.dirty || changes));
  document.getElementById('studio')?.classList.toggle('has-dock', !!(state.dirty || changes));
  if (msg) msg.replaceChildren(h('i'), state.dirty ? 'Unsaved changes' : !publishedNormalized() ? 'Not live yet' : 'Ready to publish');
  if (syncEl) {
    const neverPublished = !publishedNormalized();
    syncEl.className = 'tp-sync ' + (state.dirty ? 'dirty' : changes ? 'draft' : 'live');
    syncEl.replaceChildren(h('i'), state.dirty ? 'Unsaved' : changes ? (neverPublished ? 'Not live yet' : 'Draft ≠ live') : 'Live');
  }
}

function validateLocally() {
  for (const [id, p] of Object.entries(state.draft.content.pricing)) {
    for (const t of p.tiers) {
      if (!Number.isInteger(t.pp) || t.pp < 0) return `Enter a price for every group size row (${itemName(id)}).`;
      if (!Number.isInteger(t.min) || t.min < 1) return `Group size must be at least 1 (${itemName(id)}).`;
    }
    if (p.published && !p.tiers.length) return `Add a price before showing it (${itemName(id)}).`;
  }
  for (const g of state.draft.collections.departures) {
    if (!g.title.trim()) return 'Every departure group needs a title.';
    for (const d of g.dates) if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date || '')) return `Pick a date for every row in "${g.title}".`;
  }
  return null;
}

async function saveDraft() {
  const problem = validateLocally();
  if (problem) { toast(problem, 'bad'); return false; }
  const { saveBtn } = dockEl._btns;
  saveBtn.disabled = true;
  const editsAtSend = state.edits || 0;
  try {
    const r = await api('PUT', '/api/admin/content/draft', { content: state.draft.content, collections: state.draft.collections, base: state.base });
    applyServer(r, false);
    // Take the server's cleaned copy (e.g. typographic quotes) unless something was edited meanwhile.
    if ((state.edits || 0) === editsAtSend) state.draft = normalized(r.draft);
    state.dirty = false;
    updateDock();
    toast('Draft saved');
    return true;
  } catch (e) {
    updateDock();
    if (e.status === 409) {
      if (await confirmBox('Draft changed elsewhere', 'The draft was saved from another window or device. Load the latest version? (Your unsaved changes here will be replaced.)', 'Load latest')) { await loadContent(); go(state.tab); }
    } else toast(errorText(e), 'bad');
    return false;
  }
}

function diffList() {
  const d = state.draft;
  const out = [];
  const add = (kind, label, text) => out.push({ kind, label, text });
  if (!publishedNormalized()) {
    const st = d.content.settings;
    add('add', 'Contact', [st.email, st.phone, st.whatsapp && 'WhatsApp ' + st.whatsapp, st.instagram && 'Instagram'].filter(Boolean).join(' · ') || 'contact details');
    for (const [id, p] of Object.entries(d.content.pricing)) if (p.published && p.tiers.length) add('add', 'Price', `${itemName(id)}: ${headline(p)}`);
    for (const g of d.collections.departures) if (g.published) add('add', 'Departures', `${g.title} (${g.dates.length} dates)`);
    cmsDiff(add, null);
    return out;
  }
  const live = publishedNormalized();
  for (const k of ['email', 'phone', 'whatsapp', 'instagram', 'location', 'hours']) {
    if ((live.content.settings[k] || '') !== (d.content.settings[k] || '')) add('chg', 'Contact', `${k}: “${live.content.settings[k] || '—'}” → “${d.content.settings[k] || '—'}”`);
  }
  const ids = new Set([...Object.keys(live.content.pricing), ...Object.keys(d.content.pricing)]);
  for (const id of ids) {
    const a = live.content.pricing[id], b = d.content.pricing[id];
    const name = itemName(id);
    const shown = (p) => !!(p && p.published && p.tiers.length);
    if (!shown(a) && shown(b)) add('add', 'Price', `${name}: now shown — ${headline(b)}`);
    else if (shown(a) && !shown(b)) add('del', 'Price', `${name}: hidden from the website`);
    else if (shown(a) && shown(b) && stable(a) !== stable(b)) add('chg', 'Price', `${name}: ${headline(a)} → ${headline(b)}`);
    else if (!shown(b) && stable(a || null) !== stable(b || null)) add('chg', 'Price', `${name}: hidden price edited (not shown)`);
  }
  const la = Object.fromEntries(live.collections.departures.map((g) => [g.id, g]));
  const lb = Object.fromEntries(d.collections.departures.map((g) => [g.id, g]));
  for (const id of new Set([...Object.keys(la), ...Object.keys(lb)])) {
    const a = la[id], b = lb[id];
    const vis = (g) => !!(g && g.published);
    if (!vis(a) && vis(b)) add('add', 'Departures', `${b.title}: shown (${b.dates.length} dates)`);
    else if (vis(a) && !vis(b)) add('del', 'Departures', `${a.title}: hidden`);
    else if (a && b && stable(a) !== stable(b)) {
      const ad = new Set(a.dates.map((x) => x.date)), bd = new Set(b.dates.map((x) => x.date));
      const plus = [...bd].filter((x) => !ad.has(x)).map(niceDate), minus = [...ad].filter((x) => !bd.has(x)).map(niceDate);
      add('chg', 'Departures', `${b.title}: ${[plus.length ? 'added ' + plus.join(', ') : '', minus.length ? 'removed ' + minus.join(', ') : '', !plus.length && !minus.length ? 'details changed' : ''].filter(Boolean).join('; ')}`);
    }
  }
  const order = (x) => x.map((g) => g.id).join('|');
  if (order(live.collections.departures.filter((g) => g.published)) !== order(d.collections.departures.filter((g) => g.published)) && live.collections.departures.length) add('chg', 'Departures', 'Order changed');
  cmsDiff(add, live);
  return out;
}

// Page and trip changes in the publish summary.
function cmsDiff(add, live) {
  const lp = (live && live.content.pages) || {}, dp = state.draft.content.pages || {};
  for (const sec of state.catalog.pages) {
    const a = lp[sec.id], b = dp[sec.id];
    if (stable(a || null) === stable(b || null)) continue;
    let n = 0;
    for (const k of new Set([...Object.keys(a || {}), ...Object.keys(b || {})])) if (stable((a || {})[k] ?? null) !== stable((b || {})[k] ?? null)) n++;
    add(b ? 'chg' : 'del', 'Page', `${sec.l}: ${b ? `${n} change${n === 1 ? '' : 's'}` : 'back to the original'}`);
  }
  const li = (live && live.content.items) || {}, di = state.draft.content.items || {};
  const orig = (id) => state.catalog.trips.concat(state.catalog.peaks).find((t) => t.id === id);
  for (const id of new Set([...Object.keys(li), ...Object.keys(di)])) {
    const a = li[id], b = di[id];
    if (stable(a || null) === stable(b || null)) continue;
    const nm = (b && b.data && b.data.n) || (a && a.data && a.data.n) || (orig(id) && orig(id).data.n) || id;
    if (id.startsWith('new-')) { add(!a ? 'add' : !b ? 'del' : 'chg', 'Trip', `${nm}: ${!a ? 'new' + (b.hidden ? ' (hidden)' : '') : !b ? 'removed' : 'edited'}`); continue; }
    if (b && b.hidden && !(a && a.hidden)) add('del', 'Trip', `${nm}: hidden from the website`);
    else if (a && a.hidden && !(b && b.hidden)) add('add', 'Trip', `${nm}: shown again`);
    if (!b) { if (!(a && a.hidden && !a.data && a.detail === undefined)) add('chg', 'Trip', `${nm}: back to the original`); }
    else if (stable((a && a.data) ?? null) !== stable(b.data ?? null) || stable(a && a.detail) !== stable(b.detail)) add('chg', 'Trip', `${nm}: edited`);
  }
}

async function openPreviewSite() {
  const win = window.open('about:blank', '_blank');
  if ((state.dirty || !state.base.content) && !(await saveDraft())) { if (win) win.close(); return; }
  const u = `${SITE}?jt-preview=draft#home`;
  if (win) win.location.href = u; else location.href = u;
}

function previewDraft() {
  const items = diffList();
  const m = modal({
    title: 'Preview changes',
    body: [
      h('p', { class: 'tp-muted', text: publishedNormalized() ? 'What will change on jullaytrails.com when you publish:' : 'Nothing has been published yet. Publishing will make these live:' }),
      items.length ? h('ul', { class: 'tp-diff' }, items.map((i) => h('li', { class: i.kind }, h('b', { text: i.label }), h('span', { text: i.text })))) : h('p', { class: 'tp-empty', text: 'No differences from the live website.' }),
      state.dirty ? h('p', { class: 'tp-banner', text: 'You have unsaved edits. Publishing saves them first.' }) : null,
    ],
    foot: [
      h('button', { class: 'tp-btn', type: 'button', text: 'Preview website', title: 'Opens jullaytrails.com with your unpublished changes (only you can see them)', onclick: () => openPreviewSite() }),
      h('button', { class: 'tp-btn primary', type: 'button', text: 'Publish now', disabled: !items.length && !state.dirty, onclick: () => { m.close(); publishDraft(true); } }),
    ],
  });
}

async function publishDraft(confirmed = false) {
  if (confirmed !== true) return previewDraft();
  // A draft row must exist on the server before publishing (first publish, or after a discard).
  if ((state.dirty || !state.base.content || !state.base.collections) && !(await saveDraft())) return;
  const { pubBtn } = dockEl._btns;
  pubBtn.disabled = true;
  try {
    const r = await api('POST', '/api/admin/content/publish', { draft: state.base });
    applyServer(r, false);
    toast('Published! Visitors see the changes within about a minute.', 'ok');
    if (state.tab === 'overview') go('overview');
  } catch (e) {
    toast(errorText(e), 'bad');
  } finally { updateDock(); }
}

// ================================================================= PRICES
// Prices also cover trips added in the studio (they are not in the bundled catalog).
function priceItems() {
  const extra = Object.entries(state.draft.content.items || {}).filter(([id, ov]) => id.startsWith('new-') && ov && ov.data)
    .map(([id, ov]) => ({ id, name: ov.data.n, group: 'New trips', duration: ov.kind === 'peak' ? `${ov.data.nd || ''} days` : ov.data.d || '', difficulty: ov.kind === 'peak' ? ov.data.grade || '' : ov.data.df || '' }));
  return state.catalog.items.concat(extra);
}
const itemById = (id) => priceItems().find((i) => i.id === id);
const itemName = (id) => (itemById(id) ? itemById(id).name : id);
function headlineTier(p) {
  if (!p || !p.tiers.length) return null;
  return p.tiers.find((t) => t.min <= 10 && (t.max === null || t.max >= 10)) || null;
}
function headline(p) {
  if (!p || !p.tiers.length) return 'no price';
  const t = headlineTier(p);
  if (t) return `${money(t.pp, p.currency)} pp (group of 10)`;
  return `from ${money(Math.min(...p.tiers.map((x) => x.pp)), p.currency)} pp`;
}
function priceFor(p, size) {
  const t = p.tiers.find((x) => x.min <= size && (x.max === null || x.max >= size));
  return t ? t.pp : null;
}

let priceFilter = 'all', priceQuery = '';
function renderPrices() {
  const list = h('div', { class: 'tp-list' });
  const counts = { all: 0, live: 0, hidden: 0, none: 0 };
  const status = (id) => { const p = state.draft.content.pricing[id]; return !p || !p.tiers.length ? 'none' : p.published ? 'live' : 'hidden'; };
  for (const it of priceItems()) { counts.all++; counts[status(it.id)]++; }
  const draw = () => {
    clear(list);
    let lastGroup = null;
    const q = priceQuery.toLowerCase();
    const shown = priceItems().filter((it) => (priceFilter === 'all' || status(it.id) === priceFilter) && (!q || it.name.toLowerCase().includes(q)));
    if (!shown.length) put(list, h('p', { class: 'tp-empty', text: 'No trips match.' }));
    for (const it of shown) {
      if (it.group !== lastGroup) { put(list, h('div', { class: 'tp-group-title', text: it.group })); lastGroup = it.group; }
      const p = state.draft.content.pricing[it.id];
      const st = status(it.id);
      put(list, h('button', { class: 'tp-item', type: 'button', onclick: () => editPrice(it.id) },
        h('span', { class: 't', text: it.name }),
        h('span', { class: 's', text: `${it.duration}${p && p.tiers.length ? ' · ' + headline(p) : ''}` }),
        h('span', { class: 'r' }, h('span', { class: `tp-pill ${st === 'live' ? 'ok' : st === 'hidden' ? 'warn' : ''}`, text: st === 'live' ? 'Live' : st === 'hidden' ? 'Hidden' : 'No price' }))));
    }
  };
  const chips = h('div', { class: 'tp-chips', role: 'group', 'aria-label': 'Filter' });
  for (const [k, label] of [['all', 'All'], ['live', 'Shown'], ['hidden', 'Hidden'], ['none', 'No price']]) {
    put(chips, h('button', { type: 'button', class: priceFilter === k ? 'on' : '', onclick: (e) => { priceFilter = k; chips.querySelectorAll('button').forEach((b) => b.classList.remove('on')); e.currentTarget.classList.add('on'); draw(); } }, label, h('em', { text: counts[k] })));
  }
  put(mainEl, 
    h('div', { class: 'tp-page-head' }, h('div', {}, h('h1', { text: 'Prices' }), h('p', { text: 'Per-person prices by group size. The website shows the group-of-10 price as the headline and lets visitors pick their group size.' }))),
    h('div', { class: 'tp-card' },
      h('div', { class: 'tp-toolbar' }, input({ type: 'search', placeholder: 'Search trips…', value: priceQuery, 'aria-label': 'Search trips', oninput: (e) => { priceQuery = e.target.value; draw(); } })),
      chips, list));
  draw();
}

const STANDARD_TIERS = [[1, 1], [2, 2], [3, 4], [5, 6], [7, 9], [10, 12], [13, null]];

function editPrice(id) {
  const it = itemById(id);
  const existing = state.draft.content.pricing[id];
  const p = existing ? clone(existing) : { published: false, currency: 'INR', tiers: [], note: '' };
  const tiersBox = h('div', { class: 'tp-tiers' });
  const preview = h('div', { class: 'tp-preview' });
  const err = h('p', { class: 'tp-error', role: 'alert' });

  const num = (v) => (v === '' || v === null || v === undefined ? null : Number(String(v).replace(/[^\d]/g, '')));
  function drawTiers() {
    clear(tiersBox);
    put(tiersBox, h('p', { class: 'tp-muted tp-small', text: p.tiers.length ? 'Group size from–to. Leave “To” empty to mean “and more”.' : 'No price rows yet. Use “Typical group sizes” or add a row.' }));
    p.tiers.forEach((t, i) => {
      const upd = () => { drawPreview(); };
      put(tiersBox, h('div', { class: 'tp-tier' },
        h('label', {}, h('span', { text: 'From' }), input({ inputmode: 'numeric', value: t.min ?? '', 'aria-label': 'Group size from', oninput: (e) => { t.min = num(e.target.value); upd(); } })),
        h('label', {}, h('span', { text: 'To' }), input({ inputmode: 'numeric', value: t.max ?? '', 'aria-label': 'Group size to', oninput: (e) => { t.max = num(e.target.value); upd(); } })),
        h('label', {}, h('span', { text: `${p.currency === 'USD' ? '$' : '₹'} per person` }), input({ inputmode: 'numeric', value: t.pp ?? '', 'aria-label': 'Price per person', oninput: (e) => { t.pp = num(e.target.value); upd(); } })),
        h('button', { class: 'tp-btn tp-icon-btn danger', type: 'button', 'aria-label': 'Remove row', text: '✕', onclick: () => { p.tiers.splice(i, 1); drawTiers(); drawPreview(); } })));
    });
  }
  let calcSize = 10;
  function drawPreview() {
    clear(preview);
    put(preview, h('div', { class: 'tp-preview-label', text: 'Preview on the website' }));
    const valid = p.tiers.length && p.tiers.every((t) => Number.isInteger(t.pp) && Number.isInteger(t.min));
    if (!valid) { put(preview, h('p', { class: 'tp-muted', text: 'Fill in the rows to see the preview.' })); return; }
    const sorted = { ...p, tiers: [...p.tiers].sort((a, b) => a.min - b.min) };
    const pp = priceFor(sorted, calcSize);
    const sel = h('select', { class: 'tp-select', 'aria-label': 'Group size', onchange: (e) => { calcSize = Number(e.target.value); drawPreview(); } },
      Array.from({ length: 20 }, (_, i) => h('option', { value: i + 1, selected: i + 1 === calcSize ? true : null, text: `${i + 1} ${i ? 'people' : 'person'}` })));
    put(preview, h('div', { class: 'tp-site-price' },
      h('div', { class: 'sub', text: headlineTier(sorted) ? 'Per person, group of 10' : 'Per person, from' }),
      h('div', { class: 'big', text: headline(sorted).replace(/ pp.*$/, '').replace(/^from /, '') }),
      p.note ? h('div', { class: 'sub', text: p.note }) : null,
      h('label', { class: 'tp-field' }, h('span', { text: 'Your group size' }), sel),
      h('div', { text: pp === null ? 'Ask us for this group size' : `${money(pp, p.currency)} per person · ${money(pp * calcSize, p.currency)} total` })),
    h('p', { class: 'tp-small tp-muted', text: p.published ? 'Shown on the website after you publish.' : 'Hidden — turn on “Show on website” to display it.' }));
  }
  const body = h('div', { class: 'tp-split' },
    h('div', { class: 'tp-field' },
      h('p', { class: 'tp-muted', text: `${it.group} · ${it.duration}` }),
      toggle('Show on website', p.published, (v) => { p.published = v; drawPreview(); }),
      field('Currency', seg([['INR', '₹ INR'], ['USD', '$ USD']], p.currency, (v) => { p.currency = v; drawTiers(); drawPreview(); })),
      h('div', { class: 'tp-card-head' }, h('h3', { text: 'Price per person by group size' }),
        h('button', { class: 'tp-btn sm', type: 'button', text: 'Typical group sizes', onclick: () => { const old = p.tiers; p.tiers = STANDARD_TIERS.map(([min, max]) => ({ min, max, pp: (old.find((t) => t.min === min) || {}).pp ?? null })); drawTiers(); drawPreview(); } })),
      tiersBox,
      h('button', { class: 'tp-btn sm', type: 'button', text: '+ Add row', onclick: () => { const last = p.tiers[p.tiers.length - 1]; const min = last ? (last.max ?? last.min) + 1 : 1; p.tiers.push({ min, max: null, pp: null }); drawTiers(); drawPreview(); } }),
      field('Note shown under the price (optional)', input({ value: p.note, maxlength: 200, placeholder: 'e.g. Leh to Leh · flights not included', oninput: (e) => { p.note = e.target.value; drawPreview(); } })),
      err),
    h('div', { class: 'tp-side' }, h('details', { class: 'tp-collapse', open: matchMedia('(min-width: 860px)').matches ? true : null }, h('summary', { text: 'Live preview' }), preview)));
  drawTiers();
  drawPreview();
  const m = modal({
    title: it.name, wide: true, body,
    foot: [
      existing ? h('button', { class: 'tp-btn danger', type: 'button', text: 'Remove price', onclick: async () => { if (await confirmBox('Remove price?', `Delete all prices for ${it.name}?`, 'Remove', true)) { delete state.draft.content.pricing[id]; markDirty(); m.close(); go('prices'); } } }) : null,
      h('button', { class: 'tp-btn primary', type: 'button', text: 'Done', onclick: () => {
        err.textContent = '';
        const tiers = p.tiers.map((t) => ({ min: t.min, max: t.max === null || t.max === undefined ? null : t.max, pp: t.pp })).sort((a, b) => (a.min || 0) - (b.min || 0));
        for (const t of tiers) {
          if (!Number.isInteger(t.min) || t.min < 1 || t.min > 99) { err.textContent = 'Each row needs a “from” group size between 1 and 99.'; return; }
          if (t.max !== null && (t.max < t.min || t.max > 99)) { err.textContent = '“To” must be at least “from” (or blank for “and up”).'; return; }
          if (!Number.isInteger(t.pp)) { err.textContent = 'Enter a price for every row.'; return; }
        }
        for (let i = 1; i < tiers.length; i++) if (tiers[i].min <= (tiers[i - 1].max ?? 99)) { err.textContent = 'Rows overlap — check the group sizes.'; return; }
        if (p.published && !tiers.length) { err.textContent = 'Add at least one price row before showing it.'; return; }
        const next = { published: p.published, currency: p.currency, tiers, note: p.note.trim() };
        if (!tiers.length && !p.note.trim() && !existing) { m.close(); return; }
        if (stable(next) !== stable(existing || null)) { state.draft.content.pricing[id] = next; markDirty(); }
        m.close();
        go('prices');
      } }),
    ],
  });
}

// ================================================================= DEPARTURES
function renderDepartures() {
  const deps = state.draft.collections.departures;
  const list = h('div', { class: 'tp-cards' });
  const move = (i, d) => { const j = i + d; if (j < 0 || j >= deps.length) return; [deps[i], deps[j]] = [deps[j], deps[i]]; markDirty(); go('departures'); };
  deps.forEach((g, i) => {
    const upcoming = g.dates.filter((d) => d.date >= new Date().toISOString().slice(0, 10)).length;
    put(list, h('div', { class: 'tp-card tp-dep-card' },
      h('div', { class: 'tp-card-head' }, h('h3', { text: g.title }), h('span', { class: `tp-pill ${g.published ? 'ok' : 'warn'}`, text: g.published ? 'Shown' : 'Hidden' })),
      h('div', { class: 'tp-enq-meta' }, h('span', { text: g.season === 'winter' ? '❄ Winter' : '☀ Summer' }), h('span', { text: `${g.dates.length} dates · ${upcoming} upcoming` }), g.trip_id ? h('span', { text: `Price from: ${itemName(g.trip_id)}` }) : null),
      h('div', { class: 'tp-dep-dates' }, g.dates.map((d) => h('span', { class: `tp-pill ${d.status === 'full' ? 'bad' : d.status === 'filling' ? 'warn' : ''}`, text: `${niceDate(d.date)}${d.status === 'full' ? ' · full' : d.status === 'filling' ? ' · filling' : ''}` }))),
      h('div', { class: 'tp-dep-actions' },
        h('button', { class: 'tp-btn sm primary', type: 'button', text: 'Edit', onclick: () => editDeparture(i) }),
        toggle('Show', g.published, (v) => { g.published = v; markDirty(); go('departures'); }),
        h('span', { class: 'tp-muted', text: ' ' }),
        h('button', { class: 'tp-btn sm', type: 'button', 'aria-label': 'Move up', text: '↑', disabled: i === 0, onclick: () => move(i, -1) }),
        h('button', { class: 'tp-btn sm', type: 'button', 'aria-label': 'Move down', text: '↓', disabled: i === deps.length - 1, onclick: () => move(i, 1) }))));
  });
  put(mainEl, 
    h('div', { class: 'tp-page-head' },
      h('div', {}, h('h1', { text: 'Group departures' }), h('p', { text: 'Fixed-date groups shown in the “Group Departures” section. Mark dates as filling or full as seats go.' })),
      h('button', { class: 'tp-btn primary', type: 'button', text: '+ New group', onclick: () => editDeparture(-1) })),
    deps.length ? list : h('p', { class: 'tp-empty', text: 'No departure groups yet.' }));
}

function depPreview(g) {
  return h('div', { class: `tp-site-dep ${g.season === 'winter' ? 'winter' : ''}` },
    h('h4', { text: g.title || 'Untitled trip' }),
    h('div', { class: 'meta' }, g.meta.filter(Boolean).map((m) => h('span', { text: m }))),
    h('ul', {}, g.dates.filter((d) => d.date).map((d) => h('li', {}, h('span', { text: niceDate(d.date) }),
      d.status === 'full' ? h('em', { class: 'full', text: 'Full' }) : d.status === 'filling' ? h('em', { text: d.seats_left !== null && d.seats_left !== undefined ? `${d.seats_left} seats left` : 'Filling fast' }) : h('span', { text: 'Reserve →' })))),
    g.trip_id && state.draft.content.pricing[g.trip_id]?.published ? h('div', { class: 'tp-small', text: headline(state.draft.content.pricing[g.trip_id]) }) : null);
}

function editDeparture(index) {
  const isNew = index < 0;
  const g = isNew ? { id: '', title: '', trip_id: '', season: 'summer', meta: ['', '', ''], dates: [], published: false } : clone(state.draft.collections.departures[index]);
  while (g.meta.length < 3) g.meta.push('');
  const datesBox = h('div', { class: 'tp-list' });
  const prev = h('div', { class: 'tp-preview' });
  const err = h('p', { class: 'tp-error', role: 'alert' });
  const drawPrev = () => { put(clear(prev), h('div', { class: 'tp-preview-label', text: 'Preview on the website' }), depPreview({ ...g, dates: [...g.dates].sort((a, b) => (a.date || '').localeCompare(b.date || '')) })); };
  function drawDates() {
    clear(datesBox);
    if (!g.dates.length) put(datesBox, h('p', { class: 'tp-muted tp-small', text: 'No dates yet.' }));
    g.dates.forEach((d, i) => {
      put(datesBox, h('div', { class: 'tp-date-row' },
        h('label', {}, h('span', { text: 'Start date' }), input({ type: 'date', value: d.date, onchange: (e) => { d.date = e.target.value; drawPrev(); } })),
        h('label', {}, h('span', { text: 'Status' }), h('select', { class: 'tp-select', onchange: (e) => { d.status = e.target.value; drawPrev(); } },
          [['open', 'Open'], ['filling', 'Filling fast'], ['full', 'Full']].map(([v, l]) => h('option', { value: v, selected: d.status === v ? true : null, text: l })))),
        h('label', { class: 'seats' }, h('span', { text: 'Seats left' }), input({ inputmode: 'numeric', value: d.seats_left ?? '', placeholder: '—', oninput: (e) => { const v = e.target.value.replace(/\D/g, ''); d.seats_left = v === '' ? null : Math.min(99, Number(v)); drawPrev(); } })),
        h('button', { class: 'tp-btn tp-icon-btn danger', type: 'button', 'aria-label': 'Remove date', text: '✕', onclick: () => { g.dates.splice(i, 1); drawDates(); drawPrev(); } })));
    });
  }
  const tripSelect = h('select', { class: 'tp-select', onchange: (e) => { g.trip_id = e.target.value; drawPrev(); } },
    h('option', { value: '', text: '— none —' }),
    state.catalog.items.map((it) => h('option', { value: it.id, selected: it.id === g.trip_id ? true : null, text: it.name })));
  const body = h('div', { class: 'tp-split' },
    h('div', { class: 'tp-field' },
      toggle('Show on website', g.published, (v) => { g.published = v; }),
      field('Title', input({ value: g.title, maxlength: 120, placeholder: 'e.g. Markha Valley Trek', oninput: (e) => { g.title = e.target.value; drawPrev(); } })),
      field('Season tab', seg([['summer', '☀ Summer'], ['winter', '❄ Winter']], g.season, (v) => { g.season = v; drawPrev(); })),
      field('Linked trip (shows its price)', tripSelect),
      h('div', { class: 'tp-grid2' }, g.meta.map((m, i) => field(`Detail ${i + 1}`, input({ value: m, maxlength: 80, placeholder: ['9 days · Moderate', 'Hemis National Park', 'Homestays & camps'][i], oninput: (e) => { g.meta[i] = e.target.value; drawPrev(); } })))),
      h('div', { class: 'tp-card-head' }, h('h3', { text: 'Dates' }), h('button', { class: 'tp-btn sm', type: 'button', text: '+ Add date', onclick: () => { g.dates.push({ date: '', status: 'open', seats_left: null }); drawDates(); } })),
      datesBox, err),
    h('div', { class: 'tp-side' }, h('details', { class: 'tp-collapse', open: matchMedia('(min-width: 860px)').matches ? true : null }, h('summary', { text: 'Live preview' }), prev)));
  drawDates();
  drawPrev();
  const m = modal({
    title: isNew ? 'New departure group' : g.title, wide: true, body,
    foot: [
      !isNew ? h('button', { class: 'tp-btn danger', type: 'button', text: 'Delete group', onclick: async () => { if (await confirmBox('Delete group?', `Delete “${g.title}” and all its dates?`, 'Delete', true)) { state.draft.collections.departures.splice(index, 1); markDirty(); m.close(); go('departures'); } } }) : null,
      h('button', { class: 'tp-btn primary', type: 'button', text: 'Done', onclick: () => {
        err.textContent = '';
        if (!g.title.trim()) { err.textContent = 'Add a title.'; return; }
        if (g.dates.some((d) => !d.date)) { err.textContent = 'Pick a date for every row (or remove empty rows).'; return; }
        const dupe = new Set();
        for (const d of g.dates) { if (dupe.has(d.date)) { err.textContent = `${niceDate(d.date)} is listed twice.`; return; } dupe.add(d.date); }
        const out = { ...g, title: g.title.trim(), meta: g.meta.map((x) => x.trim()).filter(Boolean), dates: [...g.dates].sort((a, b) => a.date.localeCompare(b.date)) };
        if (isNew) {
          let id = slug(out.title) || 'departure';
          const ids = new Set(state.draft.collections.departures.map((x) => x.id));
          let n = 2; const baseId = id.slice(0, 74);
          while (ids.has(id)) id = `${baseId}-${n++}`;
          out.id = id;
          state.draft.collections.departures.push(out);
          markDirty();
        } else if (stable(out) !== stable(state.draft.collections.departures[index])) {
          state.draft.collections.departures[index] = out;
          markDirty();
        }
        m.close();
        go('departures');
      } }),
    ],
  });
}

// ================================================================= ENQUIRIES
async function renderEnquiries() {
  const e = state.enq;
  const listBox = h('div', { class: 'tp-list' }, h('div', { class: 'tp-boot' }, h('div', { class: 'tp-spinner' })));
  const pager = h('div', { class: 'tp-pager' });
  const tabs = h('div', { class: 'tp-chips', role: 'tablist' });
  const search = input({ type: 'search', placeholder: 'Search name, email, phone, trip…', value: e.q, 'aria-label': 'Search enquiries' });
  const from = input({ type: 'date', value: e.from, 'aria-label': 'From date' });
  const to = input({ type: 'date', value: e.to, 'aria-label': 'To date' });
  let timer;
  search.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => { e.q = search.value.trim(); e.page = 1; load(); }, 300); });
  from.addEventListener('change', () => { e.from = from.value; e.page = 1; load(); });
  to.addEventListener('change', () => { e.to = to.value; e.page = 1; load(); });

  function drawTabs(c = {}) {
    clear(tabs);
    for (const [k, label] of [['new', 'New'], ['contacted', 'Contacted'], ['resolved', 'Resolved'], ['all', 'All']]) {
      put(tabs, h('button', { type: 'button', role: 'tab', 'aria-selected': e.status === k ? 'true' : 'false', class: e.status === k ? 'on' : '', onclick: () => { e.status = k; e.page = 1; load(); } }, label, h('em', { text: c[k] ?? '' })));
    }
  }
  async function load() {
    drawTabs(e.data?.counts);
    const qs = new URLSearchParams({ status: e.status, page: e.page, per: 15 });
    if (e.q) qs.set('q', e.q);
    if (e.from) qs.set('from', e.from);
    if (e.to) qs.set('to', e.to);
    try {
      e.data = await api('GET', '/api/admin/enquiries?' + qs);
    } catch (ex) { put(clear(listBox), h('p', { class: 'tp-empty', text: errorText(ex) })); return; }
    drawTabs(e.data.counts);
    clear(listBox);
    if (!e.data.items.length) put(listBox, h('p', { class: 'tp-empty', text: e.q || e.from || e.to ? 'No enquiries match these filters.' : e.status === 'new' ? 'No new enquiries. 🎉' : 'Nothing here yet.' }));
    for (const it of e.data.items) {
      put(listBox, h('button', { class: 'tp-item', type: 'button', onclick: () => openEnquiry(it.id, load) },
        h('span', { class: 't', text: `${flag(it.country)} ${it.name}`.trim() }),
        h('span', { class: 's', text: [it.trip, it.group_size && `${it.group_size} people`, it.travel_month].filter(Boolean).join(' · ') || it.email }),
        h('span', { class: 'r' }, h('span', { class: `tp-pill ${it.status === 'new' ? 'accent' : it.status === 'contacted' ? 'warn' : 'ok'}`, text: it.status }), h('span', { class: 'tp-small tp-muted', text: when(it.created_at) }))));
    }
    const pages = Math.max(1, Math.ceil(e.data.total / e.data.per));
    put(clear(pager), 
      h('button', { class: 'tp-btn sm', type: 'button', text: '← Newer', disabled: e.page <= 1, onclick: () => { e.page--; load(); } }),
      h('span', { class: 'tp-muted tp-small', text: `Page ${e.page} of ${pages} · ${e.data.total} total` }),
      h('button', { class: 'tp-btn sm', type: 'button', text: 'Older →', disabled: e.page >= pages, onclick: () => { e.page++; load(); } }));
  }
  put(mainEl, 
    h('div', { class: 'tp-page-head' }, h('div', {}, h('h1', { text: 'Enquiries' }), h('p', { text: 'Messages from the website contact form. Only you can see these.' }))),
    h('div', { class: 'tp-card' },
      tabs,
      h('div', { class: 'tp-toolbar' }, search),
      h('details', { class: 'tp-collapse', open: e.from || e.to ? true : null }, h('summary', { text: 'Filter by date' }),
        h('div', { class: 'tp-grid2' }, field('From', from), field('To', to)),
        h('button', { class: 'tp-btn sm', type: 'button', text: 'Clear dates', onclick: () => { e.from = e.to = ''; from.value = to.value = ''; e.page = 1; load(); } })),
      listBox, pager));
  load();
}

async function openEnquiry(id, onChange) {
  let it;
  try { it = await api('GET', `/api/admin/enquiries/${id}`); } catch (e) { toast(errorText(e), 'bad'); return; }
  const digits = (it.phone || '').replace(/\D/g, '');
  const notes = h('textarea', { class: 'tp-textarea', maxlength: 4000, placeholder: 'Private notes (only you see these)', value: it.notes });
  const setStatus = async (st) => {
    try { it = await api('PATCH', `/api/admin/enquiries/${id}`, { status: st }); toast(`Marked as ${st}`); onChange && onChange(); refreshOverviewBadge(); }
    catch (e) { toast(errorText(e), 'bad'); }
  };
  const subject = encodeURIComponent(`Your Ladakh trip enquiry${it.trip ? ' — ' + it.trip : ''}`);
  const m = modal({
    title: it.name,
    body: [
      h('div', { class: 'tp-enq-meta' }, h('span', { text: when(it.created_at) }), it.country ? h('span', { text: `${flag(it.country)} ${it.country}` }) : null, it.lang ? h('span', { text: `Site language: ${it.lang}` }) : null),
      h('div', { class: 'tp-row' },
        h('a', { class: 'tp-btn primary sm', href: `mailto:${it.email}?subject=${subject}`, text: 'Reply by email' }),
        digits.length >= 8 ? h('a', { class: 'tp-btn sm', href: `https://wa.me/${digits}`, target: '_blank', rel: 'noopener', text: 'WhatsApp' }) : null,
        digits.length >= 8 ? h('a', { class: 'tp-btn sm', href: `tel:+${digits}`, text: 'Call' }) : null),
      h('dl', { class: 'tp-kv' },
        h('dt', { text: 'Email' }), h('dd', { text: it.email }),
        h('dt', { text: 'Phone' }), h('dd', { text: it.phone || '—' }),
        h('dt', { text: 'Interested in' }), h('dd', { text: it.trip || '—' }),
        h('dt', { text: 'Group size' }), h('dd', { text: it.group_size || '—' }),
        h('dt', { text: 'When' }), h('dd', { text: it.travel_month || '—' })),
      h('div', { class: 'tp-msg', text: it.message || '(no message)' }),
      field('Status', seg([['new', 'New'], ['contacted', 'Contacted'], ['resolved', 'Resolved']], it.status, setStatus)),
      field('Notes', notes),
      h('button', { class: 'tp-btn sm', type: 'button', text: 'Save notes', onclick: async () => { try { it = await api('PATCH', `/api/admin/enquiries/${id}`, { notes: notes.value }); toast('Notes saved'); } catch (e) { toast(errorText(e), 'bad'); } } }),
    ],
    foot: [
      h('button', { class: 'tp-btn danger', type: 'button', text: 'Delete', onclick: async () => { if (!(await confirmBox('Delete enquiry?', `Permanently delete the enquiry from ${it.name}?`, 'Delete', true))) return; try { await api('DELETE', `/api/admin/enquiries/${id}`); m.close(); toast('Deleted'); onChange && onChange(); refreshOverviewBadge(); } catch (e) { toast(errorText(e), 'bad'); } } }),
      h('button', { class: 'tp-btn', type: 'button', text: 'Close', onclick: () => m.close() }),
    ],
  });
}

async function refreshOverviewBadge() {
  try { state.overview = await api('GET', '/api/admin/overview'); renderNav(); } catch { /* ignore */ }
}

// ================================================================= HOME (overview)
const IST = 'Asia/Kolkata';
const istHour = () => Number(new Intl.DateTimeFormat('en-GB', { timeZone: IST, hour: 'numeric', hour12: false }).format(new Date()));
const todayIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: IST }).format(new Date());
const daysUntil = (iso) => Math.round((Date.parse(iso + 'T00:00:00Z') - Date.parse(todayIso() + 'T00:00:00Z')) / 86400000);
function ago(ms) {
  const m = Math.max(0, Math.round((Date.now() - ms) / 60000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const hrs = Math.round(m / 60);
  if (hrs < 24) return `${hrs} h ago`;
  const d = Math.round(hrs / 24);
  return d === 1 ? 'yesterday' : `${d} days ago`;
}
// A tile: a small label, then whatever it shows. Tiles that lead somewhere are buttons.
function tile({ label, cls = '', to, onclick, ico }, ...body) {
  const go2 = onclick || (to ? () => go(to) : null);
  const head = h('div', { class: 'tp-tile-head' }, h('span', { text: label }), go2 ? h('span', { class: 'tp-tile-go' }, icon(ico || 'arrow', 16)) : null);
  return h(go2 ? 'button' : 'div', { class: `tp-tile ${cls}`, type: go2 ? 'button' : null, onclick: go2 }, head, body);
}
const big = (value, unit, sub) => h('div', { class: 'tp-big' }, h('b', { text: value }), unit ? h('em', { text: unit }) : null, sub ? h('small', { text: sub }) : null);

async function renderOverview() {
  const hello = istHour() < 12 ? 'Good morning' : istHour() < 17 ? 'Good afternoon' : 'Good evening';
  const today = new Intl.DateTimeFormat('en-GB', { timeZone: IST, weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
  const box = h('div', { class: 'tp-bento' }, h('div', { class: 'tp-boot tp-full' }, h('div', { class: 'tp-spinner' })));
  put(mainEl, h('div', { class: 'tp-page-head tp-home-head' }, h('div', {}, h('p', { class: 'tp-kicker', text: today }), h('h1', { text: hello }), h('p', { text: 'Here is how jullaytrails.com is doing.' }))), box);
  let o;
  try { o = await api('GET', '/api/admin/overview'); state.overview = o; renderNav(); }
  catch (e) { put(clear(box), h('p', { class: 'tp-empty tp-full', text: errorText(e) })); return; }
  if (state.tab !== 'overview') return;

  const live = publishedNormalized();
  const pricing = state.draft.content.pricing;
  const livePricing = live?.content.pricing || {};
  const totalItems = priceItems().length || state.catalog.items.length;
  const livePriced = Object.values(livePricing).filter((p) => p.published && p.tiers.length).length;
  const draftPriced = Object.values(pricing).filter((p) => p.published && p.tiers.length).length;
  const deps = (live ? live.collections.departures : state.draft.collections.departures).filter((g) => g.published);
  const t0 = todayIso();
  const upcoming = deps.flatMap((g) => g.dates.filter((d) => d.date >= t0).map((d) => ({ ...d, title: g.title }))).sort((a, b) => a.date.localeCompare(b.date));
  const next = upcoming.find((d) => d.status !== 'full') || upcoming[0];
  const pub = o.content.published.content;
  const changes = differsFromLive();
  const c = o.enquiries.counts;
  const week = o.enquiries.last7.reduce((n, d) => n + d.count, 0);
  const answered = c.all ? Math.round(((c.contacted + c.resolved) / c.all) * 100) : 0;
  const codes = o.security.recovery_remaining;

  put(clear(box),
    codes < 4 ? h('div', { class: 'tp-banner tp-full' }, h('span', { text: `Only ${codes} recovery codes left.` }), h('button', { class: 'tp-btn sm', type: 'button', text: 'Make new codes', onclick: () => go('settings') })) : null,

    // 1. enquiries — the dark tile
    tile({ label: 'New enquiries', cls: 'ink span2', to: 'enquiries' },
      h('div', { class: 'tp-tile-split' },
        big(String(c.new), null, `${week} this week · ${c.all} in total`),
        sparkline(o.enquiries.last7))),

    // 2. website status
    tile({ label: 'Website', onclick: changes ? () => publishDraft(false) : null },
      big(pub ? 'Live' : 'Not live', null, pub ? `Updated ${ago(pub.updated_at)}` : 'Publish to go live'),
      h('span', { class: `tp-pill ${state.dirty ? 'accent' : changes ? 'warn' : 'ok'}`, text: state.dirty ? 'Unsaved edits' : changes ? 'Changes to publish' : 'Up to date' })),

    // 3. prices dial
    tile({ label: 'Trips with prices', to: 'prices' },
      dial(livePriced, totalItems, draftPriced !== livePriced ? `${draftPriced} in draft` : `of ${totalItems}`)),

    // 4. quick actions — what you usually come here to do
    h('div', { class: 'tp-tile tp-actions tp-full' },
      h('div', { class: 'tp-tile-head' }, h('span', { text: 'What would you like to do?' })),
      h('div', { class: 'tp-action-grid' }, [
        ['trips', 'trips', 'Edit a trip', 'Days, photos, text'],
        ['pages', 'pen', 'Change website text', 'Any section'],
        ['photos', 'upload', 'Add photos', 'Straight to ImageKit'],
        ['prices', 'prices', 'Update prices', 'By group size'],
        ['departures', 'calendar', 'Add group dates', 'Seats and status'],
        ['settings', 'phone', 'Contact details', 'Email, WhatsApp'],
      ].map(([to, ic, t, sub]) => h('button', { type: 'button', onclick: () => go(to) }, h('span', { class: 'tp-action-ic' }, icon(ic, 22)), h('b', { text: t }), h('small', { text: sub }))))),

    // 5. next departure
    tile({ label: 'Next departure', to: 'departures' },
      next ? big(String(Math.max(0, daysUntil(next.date))), daysUntil(next.date) === 1 ? 'day' : 'days', `${next.title} · ${niceDate(next.date)}`) : big('—', null, 'No dates yet')),

    // 6. security
    tile({ label: 'Two-step login', to: 'settings' },
      big('On', null, `${codes} of 10 recovery codes left`),
      h('div', { class: 'tp-dots', role: 'img', 'aria-label': `${codes} of 10 recovery codes left` }, Array.from({ length: 10 }, (_, i) => h('i', { class: i < codes ? 'on' : '' })))),

    // 7. reply rate
    tile({ label: 'Enquiries answered', cls: 'span2 hot', to: 'enquiries' },
      big(String(answered), '%', c.all ? `${c.contacted + c.resolved} of ${c.all} contacted or resolved` : 'No enquiries yet'),
      segments([['New', c.new, 'accent'], ['Contacted', c.contacted, 'mid'], ['Resolved', c.resolved, 'ink']])),

    // 8. dates per month
    tile({ label: 'Group dates ahead', cls: 'span2', to: 'departures' },
      big(String(upcoming.length), upcoming.length === 1 ? 'date' : 'dates', `${deps.length} groups on the website · next 12 months`), monthBars(upcoming)),

    // 9. latest enquiries
    h('div', { class: 'tp-tile span2 tp-recent' },
      h('div', { class: 'tp-tile-head' }, h('span', { text: 'Latest enquiries' }), h('button', { class: 'tp-link', type: 'button', text: 'See all', onclick: () => { state.enq.status = 'all'; go('enquiries'); } })),
      o.enquiries.recent.length ? h('div', { class: 'tp-rows' }, o.enquiries.recent.slice(0, 4).map((it) => h('button', { type: 'button', onclick: () => openEnquiry(it.id, () => go('overview')) },
        h('span', { class: 'tp-avatar', text: (it.name || '?').trim().charAt(0).toUpperCase() }),
        h('span', { class: 'tp-row-main' }, h('b', { text: `${it.name} ${flag(it.country)}`.trim() }), h('small', { text: it.trip || 'General enquiry' })),
        h('span', { class: 'tp-row-end' }, h('span', { class: `tp-pill ${it.status === 'new' ? 'accent' : it.status === 'contacted' ? 'warn' : 'ok'}`, text: it.status }), h('small', { text: ago(it.created_at) })))))
        : h('p', { class: 'tp-muted tp-small', text: 'No enquiries yet. They appear here as soon as someone uses the contact form.' })),
  );
}

// ---- small charts, drawn in one thin-line style ----
function smoothPath(pts, floor = Infinity) {
  const c = (v) => Math.min(floor, v).toFixed(1);
  let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
    d += ` C${(p1[0] + (p2[0] - p0[0]) / 6).toFixed(1)},${c(p1[1] + (p2[1] - p0[1]) / 6)} ${(p2[0] - (p3[0] - p1[0]) / 6).toFixed(1)},${c(p2[1] - (p3[1] - p1[1]) / 6)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
  }
  return d;
}
function sparkline(days) {
  const W = 260, H = 96, P = { l: 6, r: 10, t: 14, b: 22 };
  const max = Math.max(2, ...days.map((d) => d.count));
  const x = (i) => P.l + (i * (W - P.l - P.r)) / (days.length - 1);
  const y = (v) => H - P.b - (v / max) * (H - P.t - P.b);
  const pts = days.map((d, i) => [x(i), y(d.count)]);
  const line = smoothPath(pts, H - P.b);
  const last = pts[pts.length - 1];
  return s('svg', { class: 'tp-spark', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `Enquiries in the last 7 days: ${days.map((d) => d.count).join(', ')}` },
    s('line', { class: 'base', x1: P.l, x2: W - P.r, y1: H - P.b, y2: H - P.b }),
    days.map((d, i) => s('line', { class: 'tick', x1: x(i), x2: x(i), y1: H - P.b, y2: H - P.b + 4 })),
    s('path', { class: 'area', d: `${line} L${last[0]},${H - P.b} L${pts[0][0]},${H - P.b} Z` }),
    s('path', { class: 'line', d: line }),
    s('circle', { class: 'halo', cx: last[0], cy: last[1], r: 8 }),
    s('circle', { class: 'dot', cx: last[0], cy: last[1], r: 4 }),
    days.map((d, i) => s('text', { class: 'axis', x: x(i), y: H - 4, 'text-anchor': 'middle' }, dayLabel(d.day).charAt(0))));
}
function dial(value, total, sub) {
  const N = 40, start = 135, sweep = 270, R1 = 46, R2 = 54, on = total ? Math.round((value / total) * N) : 0;
  const ticks = Array.from({ length: N + 1 }, (_, i) => {
    const a = ((start + (i * sweep) / N) * Math.PI) / 180;
    const long = i % 5 === 0;
    return s('line', { class: i <= on && value ? 'on' : '', x1: (60 + Math.cos(a) * (long ? R1 - 4 : R1)).toFixed(2), y1: (60 + Math.sin(a) * (long ? R1 - 4 : R1)).toFixed(2), x2: (60 + Math.cos(a) * R2).toFixed(2), y2: (60 + Math.sin(a) * R2).toFixed(2) });
  });
  return h('div', { class: 'tp-dial' },
    s('svg', { viewBox: '0 0 120 120', role: 'img', 'aria-label': `${value} of ${total}` }, ticks,
      s('text', { class: 'num', x: 60, y: 64 }, String(value)), s('text', { class: 'sub', x: 60, y: 80 }, sub || '')));
}
function segments(parts) {
  const total = parts.reduce((n, p) => n + p[1], 0);
  return h('div', { class: 'tp-seg-bar-wrap' },
    h('div', { class: 'tp-seg-bar', role: 'img', 'aria-label': parts.map((p) => `${p[0]} ${p[1]}`).join(', ') },
      total ? parts.filter((p) => p[1]).map(([, v, k]) => { const b = h('i', { class: k }); b.style.flexGrow = v; return b; }) : h('i', { class: 'empty' })),
    h('div', { class: 'tp-seg-legend' }, parts.map(([l, v, k]) => h('span', {}, h('i', { class: k }), `${l} `, h('b', { text: v })))));
}
function monthBars(dates) {
  const now = todayIso();
  let y = Number(now.slice(0, 4)), m = Number(now.slice(5, 7));
  const months = [];
  for (let i = 0; i < 12; i++) { months.push([y, m]); m++; if (m > 12) { m = 1; y++; } }
  const counts = months.map(([yy, mm]) => dates.filter((d) => Number(d.date.slice(0, 4)) === yy && Number(d.date.slice(5, 7)) === mm).length);
  const max = Math.max(1, ...counts);
  const W = 520, H = 120, bw = 22, gap = (W - 12 * bw) / 11;
  const top = counts.indexOf(Math.max(...counts));
  return s('svg', { class: 'tp-bars', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': months.map(([yy, mm], i) => `${new Date(Date.UTC(yy, mm - 1, 1)).toLocaleString('en-GB', { month: 'short', timeZone: 'UTC' })}: ${counts[i]}`).join(', ') },
    months.map(([yy, mm], i) => {
      const bh = counts[i] ? 10 + (counts[i] / max) * (H - 36) : 4;
      const x = i * (bw + gap);
      return [s('rect', { class: counts[i] && i === top ? 'top' : counts[i] ? 'on' : '', x: x.toFixed(1), y: (H - 18 - bh).toFixed(1), width: bw, height: bh.toFixed(1), rx: 11 }),
        s('text', { class: 'axis', x: (x + bw / 2).toFixed(1), y: H - 4, 'text-anchor': 'middle' }, new Date(Date.UTC(yy, mm - 1, 1)).toLocaleString('en-GB', { month: 'narrow', timeZone: 'UTC' }))];
    }));
}

// ================================================================= SETTINGS
function renderSettings() {
  const st = state.draft.content.settings;
  const links = h('div', { class: 'tp-links' });
  const drawLinks = () => {
    clear(links);
    const wa = (st.whatsapp || '').replace(/\D/g, '');
    const items = [
      st.email && [`mailto:${st.email}`, st.email, 'Email'],
      st.phone && [`tel:${st.phone.replace(/[^\d+]/g, '')}`, st.phone, 'Call'],
      wa && [`https://wa.me/${wa}`, `wa.me/${wa}`, 'WhatsApp'],
      st.instagram && /^https:\/\//.test(st.instagram) && [st.instagram, st.instagram.replace(/^https:\/\/(www\.)?/, ''), 'Instagram'],
    ].filter(Boolean);
    for (const [href, text, kind] of items) put(links, h('a', { href, target: href.startsWith('http') ? '_blank' : null, rel: 'noopener' }, text, h('span', { text: `${kind} ↗` })));
  };
  const f = (key, label, attrs, hint) => field(label, input({ value: st[key] || '', ...attrs, oninput: (e) => { st[key] = e.target.value; markDirty(); drawLinks(); } }), hint);
  drawLinks();
  const sec = h('div', { class: 'tp-card' }, h('h2', { text: 'Two-step login' }), h('div', { class: 'tp-boot' }, h('div', { class: 'tp-spinner' })));
  put(mainEl, 
    h('div', { class: 'tp-page-head' }, h('div', {}, h('h1', { text: 'Settings' }), h('p', { text: 'Contact details shown on the website, and the security of this studio.' }))),
    h('div', { class: 'tp-split' },
      h('div', { class: 'tp-card' }, h('h2', { text: 'Website contact details' }),
        h('p', { class: 'tp-muted tp-small', text: 'Used in the contact section, footer and all WhatsApp buttons. Save and publish to update the website.' }),
        h('div', { class: 'tp-grid2' },
          f('email', 'Email', { type: 'email', maxlength: 254, inputmode: 'email' }),
          f('phone', 'Phone', { type: 'tel', maxlength: 30, placeholder: '+91 60065 58079' }),
          f('whatsapp', 'WhatsApp number', { inputmode: 'numeric', maxlength: 20, placeholder: '916006558079' }, 'Country code + number, digits only'),
          f('instagram', 'Instagram link', { type: 'url', maxlength: 300, placeholder: 'https://www.instagram.com/jullaytrails/' }),
          f('location', 'Based in', { maxlength: 120 }),
          f('hours', 'Best reached', { maxlength: 120 }))),
      h('div', { class: 'tp-side tp-card' }, h('h3', { text: 'Link check' }), h('p', { class: 'tp-muted tp-small', text: 'Tap to test each link before publishing.' }), links)),
    sec);
  loadSecurity(sec);
}

async function loadSecurity(card) {
  let info;
  try { info = await api('GET', '/api/admin/security'); } catch (e) { put(clear(card), h('p', { class: 'tp-empty', text: errorText(e) })); return; }
  const labels = { login: 'Signed in', login_failed: 'Wrong password attempt', login_recovery_code: 'Signed in with a recovery code', mfa_enrolled: 'Two-step login turned on', mfa_reset: 'Authenticator changed', mfa_reset_started: 'Authenticator change started', recovery_regenerated: 'New recovery codes made', password_changed: 'Password changed', account_created: 'Admin account created', reauth_failed: 'Wrong password in settings', mfa_bootstrap_failed: 'Wrong setup code', published: 'Published changes', draft_saved: 'Saved draft', draft_discarded: 'Discarded draft', media_uploaded: 'Uploaded a photo', media_deleted: 'Deleted a photo', enquiry_updated: 'Updated an enquiry', enquiry_deleted: 'Deleted an enquiry' };
  put(clear(card), 
    h('div', { class: 'tp-card-head' }, h('h2', { text: 'Security' }), h('span', { class: 'tp-pill ok', text: 'Two-step login on' })),
    h('dl', { class: 'tp-kv' },
      h('dt', { text: 'Account' }), h('dd', { text: info.email }),
      h('dt', { text: 'Recovery codes left' }), h('dd', { text: `${info.recovery_remaining} of 10` }),
      h('dt', { text: 'Active sign-ins' }), h('dd', { text: info.active_sessions })),
    h('div', { class: 'tp-row' },
      h('button', { class: 'tp-btn', type: 'button', text: 'New recovery codes', onclick: () => reauthFlow('codes') }),
      h('button', { class: 'tp-btn', type: 'button', text: 'Move to a new phone', onclick: () => reauthFlow('reset') }),
      h('button', { class: 'tp-btn', type: 'button', text: 'Change password', onclick: () => reauthFlow('password') })),
    h('details', { class: 'tp-collapse' }, h('summary', { text: 'Recent activity' }),
      h('ul', { class: 'tp-diff' }, info.recent_events.map((ev) => h('li', {}, h('b', { text: when(ev.created_at) }), h('span', { text: labels[ev.action] || ev.action }))))));
}

function reauthFlow(kind) {
  const titles = { codes: 'New recovery codes', reset: 'Move to a new phone', password: 'Change password' };
  const pw = input({ type: 'password', autocomplete: 'current-password' });
  const code = codeInput();
  const npw = input({ type: 'password', autocomplete: 'new-password', minlength: 12 });
  const npw2 = input({ type: 'password', autocomplete: 'new-password' });
  const err = h('p', { class: 'tp-error', role: 'alert' });
  const body = h('div', { class: 'tp-field' },
    h('p', { class: 'tp-muted', text: kind === 'codes' ? 'Your old recovery codes stop working.' : kind === 'reset' ? 'You will scan a new QR code with your new phone. Other sign-ins will be signed out.' : 'Other sign-ins will be signed out.' }),
    field('Current password', pw),
    field('Code from your current authenticator app', code, 'Wait for a fresh code if you just signed in.'),
    kind === 'password' ? [field('New password (min 12 characters)', npw), field('New password again', npw2)] : null,
    err);
  const go2 = h('button', { class: 'tp-btn primary', type: 'button', text: 'Continue' });
  const m = modal({ title: titles[kind], body, foot: [h('button', { class: 'tp-btn', type: 'button', text: 'Cancel', onclick: () => m.close() }), go2] });
  go2.addEventListener('click', async () => {
    err.textContent = '';
    if (!pw.value) { err.textContent = 'Enter your current password.'; return; }
    if (kind === 'password' && npw.value.length < 12) { err.textContent = 'Use at least 12 characters for the new password.'; return; }
    if (kind === 'password' && npw.value.length > 256) { err.textContent = 'The new password is too long (max 256).'; return; }
    if (kind === 'password' && npw.value !== npw2.value) { err.textContent = 'The new passwords do not match.'; return; }
    go2.disabled = true;
    const label = go2.textContent;
    go2.textContent = 'Checking…';
    try {
      const key = await passwordKey(state.me?.email || '', pw.value);
      go2.textContent = label;
      if (kind === 'codes') {
        const r = await api('POST', '/api/admin/security/recovery-codes', { key, code: code.value });
        put(clear(body), recoveryCodesBlock(r.recovery_codes, () => { m.close(); go('settings'); }));
        go2.remove();
      } else if (kind === 'password') {
        go2.textContent = 'Saving…';
        const salt = b64u(crypto.getRandomValues(new Uint8Array(16)));
        const newKey = await stretch(npw.value, salt, KDF_ROUNDS);
        await api('POST', '/api/admin/security/password', { current_key: key, code: code.value, new_key: newKey, new_salt: salt, new_iterations: KDF_ROUNDS });
        pw.value = npw.value = npw2.value = '';
        m.close(); toast('Password changed', 'ok'); go('settings');
      } else {
        const r = await api('POST', '/api/admin/security/mfa/reset/start', { key, code: code.value });
        const ncode = codeInput();
        const e2 = h('p', { class: 'tp-error', role: 'alert' });
        put(clear(body), 
          h('p', { text: 'On your new phone, open the authenticator app, tap +, and scan:' }),
          h('img', { class: 'tp-qr', alt: 'QR code for your new authenticator', src: qrSrc(r.otpauth) }),
          h('details', { class: 'tp-collapse' }, h('summary', { text: "Can't scan? Enter this key" }), h('p', { class: 'tp-secret', text: r.secret })),
          field('Code shown on the NEW phone', ncode), e2);
        go2.disabled = false;
        go2.textContent = 'Confirm new phone';
        const fresh = go2.cloneNode(true);
        go2.replaceWith(fresh);
        fresh.addEventListener('click', async () => {
          fresh.disabled = true; e2.textContent = '';
          try {
            const v = await api('POST', '/api/admin/security/mfa/reset/verify', { code: ncode.value });
            put(clear(body), recoveryCodesBlock(v.recovery_codes, () => { m.close(); go('settings'); }));
            fresh.remove();
            toast('Authenticator changed', 'ok');
          } catch (ex) { e2.textContent = errorText(ex); fresh.disabled = false; }
        });
      }
    } catch (ex) { err.textContent = errorText(ex); go2.disabled = false; go2.textContent = label; }
  });
}

// ================================================================= PHOTOS (ImageKit, through the API)
const MEDIA_ROOT = '/jullaytrails';
const isIK = (u) => typeof u === 'string' && /^https:\/\/ik\.imagekit\.io\//.test(u);
const thumb = (u, w = 360) => (isIK(u) && !u.includes('?') ? `${u}?tr=w-${w}` : u);
const IMG_TYPES = /^image\/(jpe?g|png|webp|heic|heif|gif|avif)$/i;
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/heic': 'heic', 'image/heif': 'heif', 'image/avif': 'avif', 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm' };
const prettySize = (n) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

// Shrinks big phone photos before upload (max 2400 px, JPEG 86%) and strips their metadata, including GPS location.
async function preparePhoto(file) {
  if (!IMG_TYPES.test(file.type) || /gif/i.test(file.type)) return file;
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { return file; }
  const scale = Math.min(1, 2400 / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * scale)), ht = Math.max(1, Math.round(bmp.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = ht;
  canvas.getContext('2d').drawImage(bmp, 0, 0, w, ht);
  if (bmp.close) bmp.close();
  const keepPng = /png/i.test(file.type) && file.size < 1500000;
  const blob = await new Promise((r) => canvas.toBlob(r, keepPng ? 'image/png' : 'image/jpeg', 0.86));
  if (!blob) return file;
  return new File([blob], file.name.replace(/\.[^.]+$/, '') + (keepPng ? '.png' : '.jpg'), { type: blob.type });
}

function uploadFile(file, folder, onProgress = () => {}) {
  return preparePhoto(file).then((f) => new Promise((resolve, reject) => {
    if (f.size > 95 * 1048576) { reject(new ApiError(413, { message: 'That file is too big (max 95 MB).' })); return; }
    const ext = EXT[f.type] || (f.name.match(/\.([a-z0-9]{2,5})$/i) || [, 'jpg'])[1].toLowerCase();
    const name = `u-${(slug(f.name.replace(/\.[^.]+$/, '')) || 'photo').slice(0, 50)}.${ext}`;
    const fd = new FormData();
    fd.append('file', f, name);
    fd.append('fileName', name);
    fd.append('folder', folder);
    fd.append('useUniqueFileName', 'true');
    fd.append('tags', 'jullaytrails,studio');
    const xhr = new XMLHttpRequest();
    xhr.open('POST', API + '/api/admin/media/upload');
    xhr.withCredentials = true;
    if (state.csrf) xhr.setRequestHeader('X-CSRF-Token', state.csrf);
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    xhr.onload = () => {
      let d = null;
      try { d = JSON.parse(xhr.responseText); } catch { /* empty */ }
      if (xhr.status === 201 && d && d.url) { resolve(d); return; }
      const err = new ApiError(xhr.status, d);
      if (xhr.status === 401 && d && d.error === 'unauthenticated' && state.phase === 'app') sessionLost();
      reject(err);
    };
    xhr.onerror = () => reject(new ApiError(0, { message: 'Upload failed. Check your connection and try again.' }));
    xhr.send(fd);
  }));
}

function progressRow(name) {
  const bar = h('i');
  const row = h('div', { class: 'tp-progress' }, h('span', { text: name }), h('b', {}, bar));
  return { row, set: (p) => { bar.style.width = `${Math.round(p * 100)}%`; }, done: (ok, msg) => { row.classList.add(ok ? 'ok' : 'bad'); if (msg) row.title = msg; } };
}

// Uploads chosen files one after another (phones on mobile data cope better), showing progress.
async function uploadMany(files, folder, box) {
  const out = [];
  for (const file of files) {
    const pr = progressRow(file.name);
    put(box, pr.row);
    try { const r = await uploadFile(file, folder, pr.set); pr.set(1); pr.done(true); out.push(r); }
    catch (e) { pr.done(false, errorText(e)); toast(`${file.name}: ${errorText(e)}`, 'bad'); }
  }
  return out;
}

function fileButton(label, { accept = 'image/*', multiple = false, onFiles, cls = 'tp-btn' }) {
  const inp = h('input', { type: 'file', accept, multiple: multiple || null, class: 'tp-hidden', onchange: (e) => { const fs = [...e.target.files]; e.target.value = ''; if (fs.length) onFiles(fs); } });
  return h('label', { class: cls, role: 'button', tabindex: 0, onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inp.click(); } } }, label, inp);
}

const folderLabel = (p) => (p === MEDIA_ROOT ? 'All photos' : p.slice(MEDIA_ROOT.length + 1).split('/').join(' › '));

// Folder browser used by the Photos tab and the photo picker.
function mediaBrowser({ folder = MEDIA_ROOT, accept = 'image', onPick, multiple = false, showUsage = false }) {
  const root = h('div', { class: 'tp-media' });
  const bar = h('div', { class: 'tp-media-bar' });
  const chips = h('div', { class: 'tp-chips' });
  const grid = h('div', { class: 'tp-thumbs' });
  const prog = h('div', { class: 'tp-progress-box' });
  let cur = folder;
  async function load(f) {
    cur = f;
    clear(bar); clear(chips); clear(grid);
    put(bar,
      cur !== MEDIA_ROOT ? h('button', { class: 'tp-btn sm', type: 'button', text: '← Back', onclick: () => load(cur.replace(/\/[^/]+$/, '') || MEDIA_ROOT) }) : null,
      h('strong', { class: 'tp-media-path', text: folderLabel(cur) }),
      fileButton(accept === 'video' ? 'Upload video' : multiple ? 'Upload photos' : 'Upload photo', {
        cls: 'tp-btn primary sm', accept: accept === 'video' ? 'video/mp4,video/*' : 'image/*', multiple,
        onFiles: async (files) => {
          const done = await uploadMany(files, cur, prog);
          if (!done.length) return;
          toast(done.length === 1 ? 'Uploaded' : `${done.length} files uploaded`, 'ok');
          if (onPick && !multiple) { onPick(done[0]); return; }
          if (onPick && multiple) { onPick(done); return; }
          load(cur);
        } }),
      h('button', { class: 'tp-btn sm', type: 'button', text: '+ Folder', onclick: () => newFolder() }));
    put(grid, h('p', { class: 'tp-muted', text: 'Loading…' }));
    let r;
    try { r = await api('GET', `/api/admin/media?folder=${encodeURIComponent(cur)}`); }
    catch (e) { clear(grid); put(grid, h('p', { class: 'tp-error', text: errorText(e) })); return; }
    if (cur !== f) return;
    clear(grid);
    for (const sub of r.folders) put(chips, h('button', { type: 'button', onclick: () => load(sub.path) }, s('svg', { class: 'tp-ico', width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6, 'stroke-linejoin': 'round', 'aria-hidden': 'true' }, s('path', { d: 'M3.5 6.5h6l2 2h9v10h-17z' })), sub.name));
    const files = r.files.filter((x) => (accept === 'video' ? x.type === 'video' : accept === 'any' ? true : x.type === 'image'));
    if (!files.length) put(grid, h('p', { class: 'tp-empty', text: r.folders.length ? 'No files here — open a folder above, or upload.' : 'No files in this folder yet. Upload one.' }));
    for (const x of files) {
      put(grid, h('button', { class: 'tp-thumb', type: 'button', title: x.name, onclick: () => (onPick ? onPick(x) : photoSheet(x, () => load(cur))) },
        x.type === 'video' ? h('span', { class: 'tp-thumb-vid', text: '▶' }) : h('img', { src: thumb(x.url, 300), alt: x.name, loading: 'lazy' }),
        h('span', { text: x.name }),
        showUsage && whereUsed(x.path).length ? h('em', { class: 'tp-pill ok', text: 'In use' }) : null));
    }
  }
  function newFolder() {
    const inp = input({ placeholder: 'e.g. winter-2027', maxlength: 60 });
    const err = h('p', { class: 'tp-error', role: 'alert' });
    const m = modal({ title: 'New folder', body: [h('p', { class: 'tp-muted', text: `Inside: ${folderLabel(cur)}. The folder appears once you upload into it.` }), field('Folder name', inp), err],
      foot: [h('button', { class: 'tp-btn', type: 'button', text: 'Cancel', onclick: () => m.close() }),
        h('button', { class: 'tp-btn primary', type: 'button', text: 'Open folder', onclick: () => {
          const name = slug(inp.value).slice(0, 60);
          if (!name) { err.textContent = 'Type a name (letters and numbers).'; return; }
          if (cur.split('/').length > 5) { err.textContent = 'Folders can only be 4 levels deep.'; return; }
          m.close(); load(`${cur}/${name}`);
        } })] });
  }
  put(root, bar, chips, prog, grid);
  load(cur);
  return { el: root, reload: () => load(cur), folder: () => cur };
}

// Opens the picker; resolves with { url, ... } (or an array when multiple) or null.
function pickMedia({ title = 'Choose a photo', folder = MEDIA_ROOT, accept = 'image', multiple = false } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (done) return; done = true; m.close(); resolve(v); };
    const br = mediaBrowser({ folder, accept, multiple, onPick: (x) => finish(multiple ? (Array.isArray(x) ? x : [x]) : x) });
    const m = modal({ title, wide: true, body: [h('p', { class: 'tp-muted tp-small', text: multiple ? 'Upload new photos (they are added straight away), or tap one from your library.' : 'Upload a new photo, or tap one from your library.' }), br.el],
      foot: [h('button', { class: 'tp-btn', type: 'button', text: 'Cancel', onclick: () => finish(null) })], onClose: () => { if (!done) { done = true; resolve(null); } } });
  });
}

// A photo slot in a form: preview, "Choose photo", optional description and remove.
function photoField(label, get, set, { folder, alt = false, accept = 'image', required = false } = {}) {
  const wrap = h('div', { class: 'tp-field tp-photo' });
  const draw = () => {
    clear(wrap);
    const v = get();
    const src = v && (typeof v === 'string' ? v : v.src);
    put(wrap, h('span', { text: label }),
      h('div', { class: 'tp-photo-row' },
        src ? (accept === 'video' ? h('span', { class: 'tp-thumb-vid big', text: '▶' }) : h('img', { src: thumb(src, 360), alt: '' })) : h('span', { class: 'tp-photo-empty', text: accept === 'video' ? 'No video' : 'No photo' }),
        h('div', { class: 'tp-photo-actions' },
          h('button', { class: 'tp-btn sm primary', type: 'button', text: src ? (accept === 'video' ? 'Change video' : 'Change photo') : (accept === 'video' ? 'Choose video' : 'Choose photo'), onclick: async () => {
            const x = await pickMedia({ title: label, folder: typeof folder === 'function' ? folder() : folder || MEDIA_ROOT, accept });
            if (!x) return;
            set(alt ? { src: x.url, alt: (v && v.alt) || '' } : x.url);
            draw();
          } }),
          src && !required ? h('button', { class: 'tp-btn sm', type: 'button', text: 'Remove', onclick: () => { set(alt ? null : ''); draw(); } }) : null)),
      alt && src ? input({ value: (v && v.alt) || '', maxlength: 300, placeholder: 'Short description (for Google and screen readers)', 'aria-label': 'Photo description', oninput: (e) => set({ src, alt: e.target.value }) }) : null);
  };
  draw();
  return wrap;
}

// Generic list editor: cards with ↑ ↓ ✕, optional collapsed summaries, and an add button.
function listEditor({ items, renderItem, summary, add, addLabel = '+ Add', max = 60, onChange = () => {}, open = false }) {
  const box = h('div', { class: 'tp-list-ed' });
  const draw = (focusIndex = -1) => {
    clear(box);
    items.forEach((it, i) => {
      const controls = h('div', { class: 'tp-li-ctl' },
        h('button', { class: 'tp-btn tp-icon-btn sm', type: 'button', 'aria-label': 'Move up', text: '↑', disabled: i === 0 || null, onclick: (e) => { e.preventDefault(); [items[i - 1], items[i]] = [items[i], items[i - 1]]; onChange(); draw(i - 1); } }),
        h('button', { class: 'tp-btn tp-icon-btn sm', type: 'button', 'aria-label': 'Move down', text: '↓', disabled: i === items.length - 1 || null, onclick: (e) => { e.preventDefault(); [items[i + 1], items[i]] = [items[i], items[i + 1]]; onChange(); draw(i + 1); } }),
        h('button', { class: 'tp-btn tp-icon-btn sm danger', type: 'button', 'aria-label': 'Remove', text: '✕', onclick: (e) => { e.preventDefault(); items.splice(i, 1); onChange(); draw(); } }));
      if (summary) {
        const sum = h('summary', {}, h('span', { class: 'tp-li-sum', text: summary(it, i) || `Item ${i + 1}` }), controls);
        const det = h('details', { class: 'tp-li', open: open || i === focusIndex ? true : null }, sum, h('div', { class: 'tp-li-body' }, renderItem(it, i, () => { sum.firstChild.textContent = summary(it, i) || `Item ${i + 1}`; onChange(); })));
        put(box, det);
      } else {
        put(box, h('div', { class: 'tp-li flat' }, h('div', { class: 'tp-li-body' }, renderItem(it, i, onChange)), controls));
      }
    });
    if (items.length < max) {
      put(box, h('button', { class: 'tp-btn sm', type: 'button', text: addLabel, onclick: async () => {
        const v = await add();
        if (v === null || v === undefined) return;
        (Array.isArray(v) && v.__many ? v : [v]).forEach((x) => items.push(x));
        onChange();
        draw(items.length - 1);
      } }));
    } else put(box, h('p', { class: 'tp-muted tp-small', text: `Maximum ${max}.` }));
  };
  draw();
  return box;
}
const many = (arr) => { arr.__many = true; return arr; };
const ta = (attrs) => h('textarea', { class: 'tp-input tp-textarea', rows: 3, ...attrs });
const RICH_HINT = 'Tip: **bold**, *italic*, [link text](https://…). A new line starts a new line.';

// Where a photo (by its path inside ImageKit) appears on the site: draft edits and untouched originals.
function whereUsed(path) {
  if (!path || !state.catalog) return [];
  const p = path.replace(/^\/+/, '');
  // The site also uses hidden companions of a photo: "<name>-sm.jpg" thumbnails and "<video>-poster.jpg".
  const variants = [p];
  if (/-sm\.jpg$/.test(p)) variants.push(p.replace(/-sm\.jpg$/, '.jpg'));
  if (/-poster\.jpg$/.test(p)) variants.push(p.replace(/-poster\.jpg$/, '.mp4'));
  const hit = (v) => { const j = JSON.stringify(v ?? null); return variants.some((x) => j.includes(x)); };
  const out = [];
  for (const t of allTrips()) if (!t.hidden && (hit(t.data) || hit(t.detail))) out.push(`${t.kind === 'peak' ? 'Expedition' : 'Trip'}: ${t.data.n}`);
  for (const sec of state.catalog.pages) if (hit(pageValues(sec))) out.push(`Page: ${sec.l}`);
  return out;
}

function photoSheet(x, onChange) {
  const used = whereUsed(x.path);
  const m = modal({
    title: x.name, wide: true,
    body: h('div', { class: 'tp-split' },
      h('div', {}, x.type === 'video' ? h('video', { src: x.url, controls: true, playsinline: true, class: 'tp-photo-big' }) : h('img', { class: 'tp-photo-big', src: thumb(x.url, 1200), alt: x.name })),
      h('div', { class: 'tp-field' },
        h('dl', { class: 'tp-kv' },
          h('dt', { text: 'Folder' }), h('dd', { text: folderLabel(x.path.replace(/\/[^/]+$/, '')) }),
          x.width ? [h('dt', { text: 'Size' }), h('dd', { text: `${x.width} × ${x.height} px${x.size ? ' · ' + prettySize(x.size) : ''}` })] : null,
          x.created ? [h('dt', { text: 'Uploaded' }), h('dd', { text: when(Date.parse(x.created)) })] : null),
        h('h3', { text: 'Used on the website' }),
        used.length ? h('ul', { class: 'tp-diff' }, used.map((u) => h('li', { class: 'chg' }, h('span', { text: u })))) : h('p', { class: 'tp-muted', text: 'Not used anywhere (in your draft or the live site).' }),
        h('button', { class: 'tp-btn sm', type: 'button', text: 'Copy link', onclick: async () => { try { await navigator.clipboard.writeText(x.url); toast('Link copied'); } catch { toast('Copy failed', 'bad'); } } }))),
    foot: [
      h('button', { class: 'tp-btn danger', type: 'button', text: 'Delete', disabled: used.length ? true : null, title: used.length ? 'Remove it from the website first' : null, onclick: async () => {
        if (!(await confirmBox('Delete this file?', `${x.name} will be permanently deleted from ImageKit. This cannot be undone.`, 'Delete permanently', true))) return;
        // force=1: the studio has checked the original website texts too (the server only sees edits).
        try { await api('DELETE', `/api/admin/media/${encodeURIComponent(x.id)}?force=1`); toast('Deleted', 'ok'); m.close(); onChange && onChange(); }
        catch (e) { toast(errorText(e), 'bad'); }
      } }),
      h('button', { class: 'tp-btn primary', type: 'button', text: 'Close', onclick: () => m.close() }),
    ],
  });
}

function renderPhotos() {
  const br = mediaBrowser({ folder: MEDIA_ROOT, accept: 'any', multiple: true, showUsage: true });
  put(mainEl,
    h('div', { class: 'tp-page-head' }, h('div', {}, h('h1', { text: 'Photos' }), h('p', { text: 'Your ImageKit library. Upload photos here or straight from any “Choose photo” button. Big phone photos are shrunk before upload and their location data is removed.' }))),
    h('div', { class: 'tp-card' }, br.el));
}

// ================================================================= PAGES (texts & photos of each section)
function pageValues(sec) {
  const ov = state.draft.content.pages[sec.id] || {};
  const o = {};
  for (const f of sec.fields) o[f.k] = ov[f.k] !== undefined ? ov[f.k] : f.def;
  for (const L of sec.lists) o[L.k] = ov[L.k] !== undefined ? ov[L.k] : L.def;
  return o;
}
const dirOf = (u) => (isIK(u) ? u.replace(/^https:\/\/ik\.imagekit\.io\/[^/]+/, '').split('?')[0].replace(/\/[^/]+$/, '') : '');
function pageFolder(sec) {
  const first = sec.lists.flatMap((L) => L.def).map((it) => it && it.photo && it.photo.src).find(Boolean);
  const d = first && dirOf(first);
  return d && d.startsWith(MEDIA_ROOT + '/') ? d : `${MEDIA_ROOT}/site/${sec.id}`;
}
function pageFieldInput(f, obj, key, folder, onChange) {
  const set = (v) => { obj[key] = v; onChange(); };
  if (f.t === 'text') return field(f.l, input({ value: obj[key] ?? '', maxlength: 600, oninput: (e) => set(e.target.value) }));
  if (f.t === 'rich') return field(f.l, ta({ rows: Math.min(8, Math.max(2, Math.ceil(String(obj[key] || '').length / 70))), value: obj[key] ?? '', oninput: (e) => set(e.target.value) }), RICH_HINT);
  if (f.t === 'lines') return field(f.l, ta({ rows: 5, value: obj[key] ?? '', oninput: (e) => set(e.target.value) }), 'One point per line.');
  if (f.t === 'img') return photoField(f.l, () => obj[key], (v) => set(v), { folder, alt: true, required: true });
  if (f.t === 'bg') return photoField(f.l, () => obj[key], (v) => set(v ? { src: v.src || v, alt: '' } : v), { folder, alt: false, required: true });
  if (f.t === 'class') return field(f.l, seg(f.o, obj[key] || '', (v) => set(v)));
  return null;
}

function renderPages() {
  const list = h('div', { class: 'tp-list' });
  for (const sec of state.catalog.pages) {
    const ov = state.draft.content.pages[sec.id];
    const n = ov ? Object.keys(ov).length : 0;
    put(list, h('button', { class: 'tp-item', type: 'button', onclick: () => editPage(sec) },
      h('span', { class: 't', text: sec.l }),
      h('span', { class: 's', text: [sec.fields.length ? `${sec.fields.length} texts & photos` : '', ...sec.lists.map((L) => `${(pageValues(sec)[L.k] || []).length} ${L.l.toLowerCase()}`)].filter(Boolean).join(' · ') }),
      h('span', { class: 'r' }, n ? h('span', { class: 'tp-pill warn', text: 'Edited' }) : h('span', { class: 'tp-pill', text: 'Original' }))));
  }
  put(mainEl,
    h('div', { class: 'tp-page-head' }, h('div', {}, h('h1', { text: 'Pages' }), h('p', { text: 'Every text and photo on the website, section by section from top to bottom. Trips and expeditions are edited under Trips.' }))),
    h('div', { class: 'tp-card' }, list),
    h('p', { class: 'tp-muted tp-small', text: 'Edited texts show in the language you type them in. Translations into the other 6 languages only exist for the original texts.' }));
}

function editPage(sec) {
  const w = clone(pageValues(sec));
  const folder = pageFolder(sec);
  const body = h('div', { class: 'tp-field' });
  for (const f of sec.fields) put(body, pageFieldInput(f, w, f.k, folder, () => {}));
  for (const L of sec.lists) {
    const items = w[L.k];
    const blank = () => Object.fromEntries(L.f.map((f) => [f.k, f.t === 'img' ? null : f.t === 'class' ? '' : '']));
    put(body, h('h3', { class: 'tp-sec-title', text: L.l }),
      listEditor({
        items, max: L.max || 40, addLabel: L.gallery ? '+ Add photos' : `+ Add ${L.l.toLowerCase().replace(/s$/, '')}`,
        summary: (it, i) => (L.gallery ? (it.caption || `Photo ${i + 1}`) : String(it[L.f[0].k] || it[L.f[1] ? L.f[1].k : L.f[0].k] || '').slice(0, 70)),
        renderItem: (it, i, changed) => {
          const wrap = h('div', { class: 'tp-field' });
          for (const f of L.f) put(wrap, pageFieldInput(f, it, f.k, folder, changed));
          return wrap;
        },
        add: async () => {
          if (!L.gallery) return blank();
          const picked = await pickMedia({ title: 'Add photos to the gallery', folder, multiple: true });
          if (!picked || !picked.length) return null;
          return many(picked.map((x) => ({ ...blank(), photo: { src: x.url, alt: '' }, caption: '' })));
        },
      }));
  }
  const ov = state.draft.content.pages[sec.id];
  const m = modal({
    title: sec.l, wide: true, body,
    foot: [
      ov ? h('button', { class: 'tp-btn danger', type: 'button', text: 'Reset section', onclick: async () => {
        if (!(await confirmBox('Reset this section?', `All your edits in “${sec.l}” go back to the original website texts and photos.`, 'Reset', true))) return;
        delete state.draft.content.pages[sec.id]; markDirty(); m.close(); go('pages');
      } }) : null,
      h('button', { class: 'tp-btn', type: 'button', text: 'Cancel', onclick: () => m.close() }),
      h('button', { class: 'tp-btn primary', type: 'button', text: 'Done', onclick: () => {
        for (const L of sec.lists) {
          if (L.gallery && w[L.k].some((it) => !it.photo || !it.photo.src)) { toast('Every gallery item needs a photo.', 'bad'); return; }
        }
        const out = {};
        for (const f of sec.fields) if (stable(w[f.k] ?? null) !== stable(f.def ?? null)) out[f.k] = w[f.k];
        for (const L of sec.lists) if (stable(w[L.k]) !== stable(L.def)) out[L.k] = w[L.k];
        const before = stable(state.draft.content.pages[sec.id] || null);
        if (Object.keys(out).length) state.draft.content.pages[sec.id] = out; else delete state.draft.content.pages[sec.id];
        if (stable(state.draft.content.pages[sec.id] || null) !== before) markDirty();
        m.close(); go('pages');
      } }),
    ],
  });
}

// ================================================================= TRIPS & EXPEDITIONS
const CAT_GROUP = { trek: 'Treks', tour: 'Tours & road journeys', photo: 'Photography tours', exp: 'Experiential travel' };
const CAT_FOLDER = { trek: 'treks', tour: 'tours', photo: 'photography', exp: 'experiences' };
const TIER_LABEL = { intro: 'First 6,000er', mid: 'Intermediate', tech: 'Technical', big: '7,000 m' };
const folderFor = (kind, data) => `${MEDIA_ROOT}/${kind === 'peak' ? 'expeditions' : CAT_FOLDER[data.c] || 'treks'}/${slug(data.n || 'new-trip').slice(0, 60) || 'new-trip'}`;

function allTrips() {
  const items = state.draft.content.items || {};
  const out = [];
  for (const t of state.catalog.trips) {
    const ov = items[t.id] || {};
    out.push({ id: t.id, kind: 'trip', orig: t, data: ov.data || t.data, detail: ov.detail !== undefined ? ov.detail : t.detail, hidden: !!ov.hidden, edited: !!(ov.data || ov.detail !== undefined), isNew: false, folder: t.folder });
  }
  for (const e of state.catalog.peaks) {
    const ov = items[e.id] || {};
    out.push({ id: e.id, kind: 'peak', orig: e, data: ov.data || e.data, detail: null, hidden: !!ov.hidden, edited: !!ov.data, isNew: false, folder: e.folder });
  }
  for (const [id, ov] of Object.entries(items)) {
    if (!id.startsWith('new-') || !ov || !ov.data) continue;
    out.push({ id, kind: ov.kind === 'peak' ? 'peak' : 'trip', orig: null, data: ov.data, detail: ov.detail || null, hidden: !!ov.hidden, edited: true, isNew: true, folder: folderFor(ov.kind, ov.data) });
  }
  return out;
}
const tripGroup = (t) => (t.kind === 'peak' ? '6,000 m+ expeditions' : CAT_GROUP[t.data.c] || 'Trips');
const tripCover = (t) => t.data.img || (t.data.gallery && t.data.gallery[0] && t.data.gallery[0][0]) || '';

let tripFilter = 'all', tripQuery = '';
function renderTrips() {
  const list = h('div', { class: 'tp-list' });
  const all = allTrips();
  const kindOf = (t) => (t.kind === 'peak' ? 'peak' : t.data.c);
  const match = (t) => (tripFilter === 'all' || (tripFilter === 'edited' ? t.edited && !t.isNew : tripFilter === 'hidden' ? t.hidden : tripFilter === 'new' ? t.isNew : kindOf(t) === tripFilter));
  const draw = () => {
    clear(list);
    const q = tripQuery.toLowerCase();
    const shown = all.filter((t) => match(t) && (!q || String(t.data.n).toLowerCase().includes(q)));
    if (!shown.length) put(list, h('p', { class: 'tp-empty', text: 'No trips match.' }));
    let last = null;
    for (const t of shown) {
      const g = tripGroup(t);
      if (g !== last) { put(list, h('div', { class: 'tp-group-title', text: g })); last = g; }
      const cover = tripCover(t);
      put(list, h('button', { class: 'tp-item has-thumb', type: 'button', onclick: () => editTrip(t) },
        cover ? h('img', { class: 'tp-item-thumb', src: thumb(cover, 160), alt: '', loading: 'lazy' }) : h('span', { class: 'tp-item-thumb empty' }, icon('trips', 22)),
        h('span', { class: 't', text: t.data.n }),
        h('span', { class: 's', text: t.kind === 'peak' ? `${(t.data.h || 0).toLocaleString('en-IN')} m · ${t.data.nd} days` : `${t.data.d || ''}${t.data.df ? ' · ' + t.data.df : ''}` }),
        h('span', { class: 'r' },
          t.hidden ? h('span', { class: 'tp-pill', text: 'Hidden' }) : null,
          t.isNew ? h('span', { class: 'tp-pill ok', text: 'New' }) : t.edited ? h('span', { class: 'tp-pill warn', text: 'Edited' }) : null)));
    }
  };
  const counts = { all: all.length };
  for (const t of all) { counts[kindOf(t)] = (counts[kindOf(t)] || 0) + 1; if (t.edited && !t.isNew) counts.edited = (counts.edited || 0) + 1; if (t.hidden) counts.hidden = (counts.hidden || 0) + 1; if (t.isNew) counts.new = (counts.new || 0) + 1; }
  const chips = h('div', { class: 'tp-chips', role: 'group', 'aria-label': 'Filter' });
  for (const [k, label] of [['all', 'All'], ['trek', 'Treks'], ['tour', 'Tours'], ['photo', 'Photography'], ['exp', 'Experiences'], ['peak', 'Expeditions'], ['edited', 'Edited'], ['new', 'New'], ['hidden', 'Hidden']]) {
    if (k !== 'all' && !counts[k] && ['edited', 'new', 'hidden'].includes(k)) continue;
    put(chips, h('button', { type: 'button', class: tripFilter === k ? 'on' : '', onclick: (e) => { tripFilter = k; chips.querySelectorAll('button').forEach((b) => b.classList.remove('on')); e.currentTarget.classList.add('on'); draw(); } }, label, h('em', { text: counts[k] || 0 })));
  }
  put(mainEl,
    h('div', { class: 'tp-page-head' },
      h('div', {}, h('h1', { text: 'Trips' }), h('p', { text: 'Every itinerary and expedition on the website: texts, photos, highlights and the day-by-day plan. Add new trips or hide old ones.' })),
      h('div', { class: 'tp-row' },
        h('button', { class: 'tp-btn primary', type: 'button', text: '+ New trip', onclick: () => newTrip('trip') }),
        h('button', { class: 'tp-btn', type: 'button', text: '+ New expedition', onclick: () => newTrip('peak') }))),
    h('div', { class: 'tp-card' },
      h('div', { class: 'tp-toolbar' }, input({ type: 'search', placeholder: 'Search trips…', value: tripQuery, 'aria-label': 'Search trips', oninput: (e) => { tripQuery = e.target.value; draw(); } })),
      chips, list));
  draw();
}

function newTrip(kind) {
  const name = input({ maxlength: 160, placeholder: kind === 'peak' ? 'e.g. Stok Kangri' : 'e.g. Nubra Valley Camel Safari' });
  let cat = 'trek';
  const err = h('p', { class: 'tp-error', role: 'alert' });
  const m = modal({ title: kind === 'peak' ? 'New expedition' : 'New trip',
    body: [field('Name', name), kind === 'trip' ? field('Type', seg(Object.entries(CAT_GROUP), cat, (v) => { cat = v; })) : null, err],
    foot: [h('button', { class: 'tp-btn', type: 'button', text: 'Cancel', onclick: () => m.close() }),
      h('button', { class: 'tp-btn primary', type: 'button', text: 'Continue', onclick: () => {
        const n = name.value.trim();
        if (!n) { err.textContent = 'Give it a name.'; return; }
        const id = `new-${slug(n).slice(0, 50) || 'trip'}-${Math.random().toString(36).slice(2, 6)}`;
        const data = kind === 'peak'
          ? { n, h: 6000, tier: 'mid', grade: '', nd: 10, region: '', bc: '', sd: '', season: 'July – September', exp: '', scene: 'mountains', tag: '', story: '', days: [{ d: 'Day 1', t: 'Arrive in Leh', km: '—', h: 'Rest', x: '', p: [['Leh', 3500, 'c']] }], prep: [], avoid: [] }
          : { c: cat, n, t: '', d: '', df: '', al: '', s: '', h: [], days: [['Day 1', '']], scene: 'mountains' };
        m.close();
        editTrip({ id, kind, orig: null, data, detail: null, hidden: false, edited: true, isNew: true, folder: folderFor(kind, data) });
      } })] });
}

// Small bound inputs used by the trip editor.
const tIn = (label, obj, k, opts = {}) => field(label, input({ value: obj[k] ?? '', maxlength: opts.max || 300, placeholder: opts.ph || '', inputmode: opts.num ? 'numeric' : null, oninput: (e) => { obj[k] = opts.num ? (e.target.value === '' ? '' : Number(e.target.value.replace(/[^\d]/g, ''))) : e.target.value; opts.on && opts.on(obj[k]); } }), opts.hint);
const tTa = (label, obj, k, opts = {}) => field(label, ta({ rows: opts.rows || 4, value: obj[k] ?? '', oninput: (e) => { obj[k] = e.target.value; opts.on && opts.on(); } }), opts.hint);
const tSel = (label, obj, k, options) => field(label, h('select', { class: 'tp-input', onchange: (e) => { obj[k] = e.target.value; } }, options.map(([v, l]) => h('option', { value: v, selected: obj[k] === v ? true : null, text: l }))));
const section = (title, ...kids) => h('details', { class: 'tp-sec' }, h('summary', { text: title }), h('div', { class: 'tp-sec-body' }, ...kids));

function detailDayEditor(days, folder) {
  return listEditor({
    items: days, max: 60, addLabel: '+ Add day',
    summary: (d) => [d.d, d.t].filter(Boolean).join(' · '),
    add: () => { const last = days[days.length - 1]; const p = last && last.p && last.p.length ? last.p[last.p.length - 1] : ['Leh', 3500, 'c']; return { d: `Day ${days.length + 1}`, t: '', km: '', h: '', x: '', p: [[p[0], p[1], 'c']] }; },
    renderItem: (d, i, changed) => {
      d.p = Array.isArray(d.p) ? d.p : [];
      d.imgs = Array.isArray(d.imgs) ? d.imgs : [];
      return h('div', { class: 'tp-field' },
        h('div', { class: 'tp-grid2' }, tIn('Day label', d, 'd', { max: 80, on: changed }), tIn('Title', d, 't', { max: 240, on: changed })),
        h('div', { class: 'tp-grid3' }, tIn('Distance', d, 'km', { max: 80 }), tIn('Walking time', d, 'h', { max: 120 }), tIn('Height gain', d, 'up', { max: 60, ph: 'e.g. +550 m' })),
        tTa('Description', d, 'x', { rows: 5 }),
        h('h4', { class: 'tp-sec-title', text: 'Altitude chart points' }),
        listEditor({ items: d.p, max: 16, addLabel: '+ Add point', add: () => ['', d.p.length ? d.p[d.p.length - 1][1] : 3500, 'c'],
          renderItem: (q) => h('div', { class: 'tp-grid3' },
            field('Place', input({ value: q[0] ?? '', maxlength: 100, oninput: (e) => { q[0] = e.target.value; } })),
            field('Metres', input({ value: q[1] ?? '', inputmode: 'numeric', oninput: (e) => { q[1] = Number(e.target.value.replace(/[^\d]/g, '')) || 0; } })),
            field('Type', h('select', { class: 'tp-input', onchange: (e) => { q[2] = e.target.value; } }, [['c', 'Camp / night'], ['h', 'Pass / high point']].map(([v, l]) => h('option', { value: v, selected: q[2] === v ? true : null, text: l }))))) }),
        h('h4', { class: 'tp-sec-title', text: 'Photos for this day' }),
        photoListEditor(d.imgs, folder, 12));
    },
  });
}
function photoListEditor(arr, folder, max = 60) {
  return listEditor({
    items: arr, max, addLabel: '+ Add photos',
    add: async () => { const p = await pickMedia({ title: 'Add photos', folder: typeof folder === 'function' ? folder() : folder, multiple: true }); return p && p.length ? many(p.map((x) => [x.url, ''])) : null; },
    renderItem: (g) => h('div', { class: 'tp-photo-li' },
      h('img', { src: thumb(g[0], 240), alt: '' }),
      input({ value: g[1] ?? '', maxlength: 300, placeholder: 'Caption', 'aria-label': 'Caption', oninput: (e) => { g[1] = e.target.value; } })),
  });
}

function editTrip(entry) {
  const w = { data: clone(entry.data), detail: entry.detail ? clone(entry.detail) : null, hidden: entry.hidden };
  const d = w.data;
  const peak = entry.kind === 'peak';
  const folder = () => (entry.isNew ? folderFor(entry.kind, d) : entry.folder);
  d.gallery = Array.isArray(d.gallery) ? d.gallery : [];
  const body = h('div', { class: 'tp-field' });
  const visible = toggle('Show on the website', !w.hidden, (v) => { w.hidden = !v; });
  // When a trip has a detailed plan, its duration / altitude / difficulty come from there on the site.
  const both = (k) => () => { if (w.detail && w.detail[k] !== undefined) w.detail[k] = d[k]; };
  const basics = peak
    ? section('Basics',
      tIn('Name', d, 'n', { max: 160 }),
      h('div', { class: 'tp-grid2' }, tIn('Summit height (m)', d, 'h', { num: true }), tIn('Number of days', d, 'nd', { num: true })),
      tSel('Level', d, 'tier', Object.entries(TIER_LABEL)),
      tIn('Grade', d, 'grade', { max: 200, ph: 'e.g. PD+ · Glacier, crevasses' }),
      tIn('Region', d, 'region', { max: 200 }),
      h('div', { class: 'tp-grid2' }, tIn('Base camp', d, 'bc', { max: 200 }), tIn('Summit day', d, 'sd', { max: 120 })),
      tIn('Season', d, 'season', { max: 160 }),
      tIn('Experience needed', d, 'exp', { max: 400 }),
      tTa('Short description (on the card)', d, 'tag', { rows: 2 }))
    : section('Basics',
      tIn('Name', d, 'n', { max: 160 }),
      tSel('Type', d, 'c', Object.entries(CAT_GROUP)),
      tTa('Short description (on the card)', d, 't', { rows: 2 }),
      h('div', { class: 'tp-grid2' }, tIn('Duration', d, 'd', { max: 120, on: both('d') }), tIn('Difficulty', d, 'df', { max: 160, on: both('df') })),
      h('div', { class: 'tp-grid2' }, tIn('Max altitude', d, 'al', { max: 120, on: both('al') }), tIn('Best season', d, 's', { max: 160 })));
  const photos = section('Photos',
    photoField('Cover photo', () => d.img || '', (v) => { if (v) d.img = v; else { delete d.img; delete d.imgCap; } }, { folder }),
    tIn('Cover caption', d, 'imgCap', { max: 300 }),
    h('h4', { class: 'tp-sec-title', text: 'Gallery' }),
    photoListEditor(d.gallery, folder, 60),
    !peak && d.video ? [h('h4', { class: 'tp-sec-title', text: 'Video' }),
      photoField('Video file', () => d.video[0], (v) => { d.video[0] = v; }, { folder, accept: 'video', required: true }),
      photoField('Video cover picture', () => d.video[1], (v) => { d.video[1] = v; }, { folder }),
      field('Video caption', input({ value: d.video[2] || '', maxlength: 200, oninput: (e) => { d.video[2] = e.target.value; } }))] : null);
  const story = peak
    ? section('Story', tTa('Story', d, 'story', { rows: 6 }))
    : w.detail ? section('Story & facts', tTa('Story', w.detail, 'story', { rows: 6 }),
      h('h4', { class: 'tp-sec-title', text: 'Key facts' }),
      listEditor({ items: (w.detail.facts = w.detail.facts || []), max: 30, addLabel: '+ Add fact', add: () => ['', ''],
        renderItem: (f) => h('div', { class: 'tp-grid2' }, field('Label', input({ value: f[0] ?? '', maxlength: 100, oninput: (e) => { f[0] = e.target.value; } })), field('Value', input({ value: f[1] ?? '', maxlength: 400, oninput: (e) => { f[1] = e.target.value; } }))) })) : null;
  const lists = peak
    ? section('Preparation',
      h('h4', { class: 'tp-sec-title', text: 'How to prepare' }), strListEditor((d.prep = d.prep || []), 'point'),
      h('h4', { class: 'tp-sec-title', text: 'Things to avoid' }), strListEditor((d.avoid = d.avoid || []), 'point'))
    : section('Highlights', strListEditor((d.h = d.h || []), 'highlight'));
  const daysBox = h('div');
  const drawDays = () => {
    clear(daysBox);
    if (peak) { d.days = d.days || []; put(daysBox, detailDayEditor(d.days, folder)); return; }
    if (w.detail) {
      w.detail.days = w.detail.days || [];
      put(daysBox, h('p', { class: 'tp-muted tp-small', text: 'Detailed plan with altitude chart.' }), detailDayEditor(w.detail.days, folder));
      return;
    }
    d.days = d.days || [];
    put(daysBox,
      listEditor({ items: d.days, max: 60, addLabel: '+ Add day', summary: (x) => [x[0], String(x[1] || '').slice(0, 60)].filter(Boolean).join(' · '),
        add: () => [`Day ${d.days.length + 1}`, ''],
        renderItem: (x, i, changed) => h('div', { class: 'tp-field' },
          field('Day label', input({ value: x[0] ?? '', maxlength: 80, oninput: (e) => { x[0] = e.target.value; changed(); } })),
          field('What happens', ta({ rows: 4, value: x[1] ?? '', oninput: (e) => { x[1] = e.target.value; changed(); } }))) }),
      h('button', { class: 'tp-btn sm', type: 'button', text: 'Switch to a detailed plan with altitude chart', onclick: () => {
        w.detail = { story: '', facts: [], d: d.d, al: d.al, df: d.df, days: d.days.map((x) => ({ d: x[0], t: '', km: '', h: '', x: x[1], p: [] })) };
        drawDays();
      } }));
  };
  drawDays();
  const more = section('More', tSel('Picture style when there is no photo', d, 'scene', (state.catalog.enums.scenes || ['mountains']).map((x) => [x, x])));
  put(body, h('p', { class: 'tp-muted', text: `${tripGroup(entry)}${entry.isNew ? ' · new' : ''}` }), visible, basics, photos, story, lists, section('Day by day', daysBox), more);
  body.querySelector('details.tp-sec').open = true;
  const err = h('p', { class: 'tp-error', role: 'alert' });
  put(body, err);
  const items = state.draft.content.items;
  const m = modal({
    title: entry.data.n || 'Trip', wide: true, body,
    foot: [
      entry.isNew ? h('button', { class: 'tp-btn danger', type: 'button', text: 'Delete', onclick: async () => {
        if (!(await confirmBox('Delete this new trip?', `“${d.n}” has not been published as long as you don't publish. Delete it from the draft?`, 'Delete', true))) return;
        delete items[entry.id]; markDirty(); m.close(); go('trips');
      } }) : entry.edited ? h('button', { class: 'tp-btn', type: 'button', text: 'Reset to original', onclick: async () => {
        if (!(await confirmBox('Undo all edits?', `“${entry.orig.data.n}” goes back to the original text and photos.`, 'Reset', true))) return;
        delete items[entry.id]; markDirty(); m.close(); go('trips');
      } }) : null,
      h('button', { class: 'tp-btn', type: 'button', text: 'Cancel', onclick: () => m.close() }),
      h('button', { class: 'tp-btn primary', type: 'button', text: 'Done', onclick: () => {
        err.textContent = '';
        if (!String(d.n || '').trim()) { err.textContent = 'The trip needs a name.'; return; }
        if (peak && !(Number(d.h) >= 1000 && Number(d.h) <= 9000)) { err.textContent = 'Summit height must be between 1,000 and 9,000 m.'; return; }
        if (peak && !(Number(d.nd) >= 1 && Number(d.nd) <= 90)) { err.textContent = 'Number of days must be between 1 and 90.'; return; }
        const bad = JSON.stringify([d, w.detail]).match(/[<>`]/);
        if (bad) { err.textContent = 'Texts can’t contain the characters < > or `.'; return; }
        // Drop empty optional bits the editor added, so an untouched trip compares equal to the original.
        if (!d.gallery.length) delete d.gallery;
        if (!d.img) { delete d.img; delete d.imgCap; }
        const tidyDays = (days) => (days || []).forEach((x) => { if (x && typeof x === 'object' && !Array.isArray(x)) { if (!x.up) delete x.up; if (Array.isArray(x.imgs) && !x.imgs.length) delete x.imgs; } });
        tidyDays(d.days); if (w.detail) tidyDays(w.detail.days);
        const before = stable(items[entry.id] || null);
        if (entry.isNew) items[entry.id] = { kind: entry.kind, data: d, ...(w.detail ? { detail: w.detail } : {}), ...(w.hidden ? { hidden: true } : {}) };
        else {
          const o = entry.orig;
          const dataChanged = stable(d) !== stable(o.data);
          const detailChanged = !peak && stable(w.detail) !== stable(o.detail);
          if (!dataChanged && !detailChanged && !w.hidden) delete items[entry.id];
          else items[entry.id] = { kind: entry.kind, ...(w.hidden ? { hidden: true } : {}), ...(dataChanged ? { data: d } : {}), ...(detailChanged ? { detail: w.detail } : {}) };
        }
        if (stable(items[entry.id] || null) !== before) markDirty();
        m.close(); go('trips');
      } }),
    ],
  });
}
function strListEditor(arr, noun) {
  return listEditor({ items: arr, max: 40, addLabel: `+ Add ${noun}`, add: () => '',
    renderItem: (v, i) => ta({ rows: 2, value: v ?? '', 'aria-label': noun, oninput: (e) => { arr[i] = e.target.value; } }) });
}

// ================================================================= BOOT
async function boot() {
  applyTheme(currentTheme());
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/admin-sw.js', { scope: '/admin/' }).catch(() => {});
  try {
    const r = await fetch('/admin/catalog.json', { cache: 'no-cache' });
    state.catalog = await r.json();
  } catch {
    put(clear(document.getElementById('studio')), h('div', { class: 'tp-auth' }, h('p', { text: 'Could not load the studio. Check your connection and reload.' })));
    return;
  }
  try {
    const sess = await api('GET', '/api/admin/session', undefined, { auth: false });
    state.csrf = sess.csrf;
    state.me = sess.admin;
    await enterApp();
  } catch (e) {
    state.phase = 'auth';
    const root = clear(document.getElementById('studio'));
    if (e.status === 0) put(root, h('div', { class: 'tp-banner', text: 'Cannot reach the API right now. You can still try to sign in.' }));
    put(root, authCard());
  }
}
boot();
