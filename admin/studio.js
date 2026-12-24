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
  if (meta) meta.setAttribute('content', t === 'dark' ? '#121110' : '#f6f3ee');
}
function toggleTheme() {
  const next = currentTheme() === 'dark' ? 'light' : 'dark';
  try { localStorage.setItem(THEME_KEY, next); } catch { /* private mode */ }
  applyTheme(next);
  document.querySelectorAll('[data-theme-btn]').forEach((b) => b.replaceChildren(themeIcon()));
}
function themeIcon() {
  return currentTheme() === 'dark'
    ? s('svg', { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'aria-hidden': 'true' }, s('circle', { cx: 12, cy: 12, r: 4 }), s('path', { d: 'M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4' }))
    : s('svg', { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'aria-hidden': 'true' }, s('path', { d: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z' }));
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
const TABS = [
  ['overview', 'Overview'],
  ['prices', 'Prices'],
  ['departures', 'Departures'],
  ['enquiries', 'Enquiries'],
  ['settings', 'Settings'],
];
let mainEl, navEl, dockEl, syncEl;

async function enterApp() {
  state.phase = 'app';
  const root = clear(document.getElementById('studio'));
  syncEl = h('span', { class: 'tp-sync' });
  navEl = h('nav', { class: 'tp-nav', 'aria-label': 'Sections' });
  mainEl = h('main', { class: 'tp-main', id: 'main' });
  const saveBtn = h('button', { class: 'tp-btn', type: 'button', text: 'Save draft', onclick: () => saveDraft() });
  const prevBtn = h('button', { class: 'tp-btn', type: 'button', text: 'Preview', onclick: () => previewDraft() });
  const pubBtn = h('button', { class: 'tp-btn primary', type: 'button', text: 'Publish', onclick: () => publishDraft(false) });
  dockEl = h('div', { class: 'tp-dock' }, h('div', { class: 'tp-dock-inner' }, saveBtn, prevBtn, pubBtn));
  dockEl._btns = { saveBtn, prevBtn, pubBtn };
  put(root, 
    h('header', { class: 'tp-top' },
      h('div', { class: 'tp-top-row' },
        h('div', { class: 'tp-brand' }, LOGO(), h('div', {}, 'Studio', h('small', { text: 'jullaytrails.com' }))),
        syncEl, themeButton(),
        h('button', { class: 'tp-btn tp-icon-btn ghost', type: 'button', 'aria-label': 'Sign out', title: 'Sign out', onclick: signOut },
          s('svg', { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'aria-hidden': 'true' }, s('path', { d: 'M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l5-5-5-5M15 12H3' })))),
      navEl),
    mainEl, dockEl);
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
  clear(navEl);
  const newCount = state.overview?.enquiries?.counts?.new || 0;
  for (const [key, label] of TABS) {
    put(navEl, h('button', { type: 'button', class: state.tab === key ? 'on' : '', 'aria-current': state.tab === key ? 'page' : null, onclick: () => go(key) },
      label, key === 'enquiries' && newCount ? h('span', { class: 'tp-badge', text: newCount }) : null));
  }
}

function go(tab) {
  state.tab = tab;
  if (location.hash.slice(1) !== tab) history.replaceState(null, '', '#' + tab);
  renderNav();
  clear(mainEl);
  ({ overview: renderOverview, prices: renderPrices, departures: renderDepartures, enquiries: renderEnquiries, settings: renderSettings })[tab]();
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
    content: { settings: clone(state.catalog.defaults.settings), pricing: {} },
    collections: { departures: clone(state.catalog.defaults.departures) },
  };
}
function normalized(d) {
  const def = defaults();
  return {
    content: { settings: { ...def.content.settings, ...(d?.content?.settings || {}) }, pricing: d?.content?.pricing || {} },
    collections: { departures: d?.collections?.departures || def.collections.departures },
  };
}

async function loadContent() {
  const r = await api('GET', '/api/admin/content');
  applyServer(r, true);
}
function applyServer(r, replaceDraft) {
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
  updateDock();
}
function updateDock() {
  if (!dockEl) return;
  const { saveBtn, prevBtn, pubBtn } = dockEl._btns;
  const changes = state.draft ? differsFromLive() : false;
  saveBtn.disabled = !state.dirty;
  prevBtn.disabled = !changes && !state.dirty;
  pubBtn.disabled = !changes;
  saveBtn.textContent = state.dirty ? 'Save draft' : 'Saved';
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
  try {
    const r = await api('PUT', '/api/admin/content/draft', { content: state.draft.content, collections: state.draft.collections, base: state.base });
    applyServer(r, false);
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
  return out;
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
      h('a', { class: 'tp-btn', href: SITE, target: '_blank', rel: 'noopener', text: 'Open website' }),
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
const itemById = (id) => state.catalog.items.find((i) => i.id === id);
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
  for (const it of state.catalog.items) { counts.all++; counts[status(it.id)]++; }
  const draw = () => {
    clear(list);
    let lastGroup = null;
    const q = priceQuery.toLowerCase();
    const shown = state.catalog.items.filter((it) => (priceFilter === 'all' || status(it.id) === priceFilter) && (!q || it.name.toLowerCase().includes(q)));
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

// ================================================================= OVERVIEW
async function renderOverview() {
  const box = h('div', { class: 'tp-main-inner tp-field' }, h('div', { class: 'tp-boot' }, h('div', { class: 'tp-spinner' })));
  put(mainEl, h('div', { class: 'tp-page-head' }, h('div', {}, h('h1', { text: 'Overview' }), h('p', { text: `Signed in as ${state.me?.email || ''}` }))), box);
  let o;
  try { o = await api('GET', '/api/admin/overview'); state.overview = o; renderNav(); }
  catch (e) { put(clear(box), h('p', { class: 'tp-empty', text: errorText(e) })); return; }
  if (state.tab !== 'overview') return;
  const pricing = state.draft.content.pricing;
  const livePricing = publishedNormalized()?.content.pricing || {};
  const liveDeps = publishedNormalized()?.collections.departures || [];
  const totalItems = state.catalog.items.length;
  const livePriced = Object.values(livePricing).filter((p) => p.published && p.tiers.length).length;
  const draftPriced = Object.values(pricing).filter((p) => p.published && p.tiers.length).length;
  const today = new Date().toISOString().slice(0, 10);
  const upcoming = liveDeps.filter((g) => g.published).reduce((n, g) => n + g.dates.filter((d) => d.date >= today).length, 0);
  const pub = o.content.published.content;
  const changes = differsFromLive();
  const c = o.enquiries.counts;

  put(clear(box), 
    o.security.recovery_remaining < 4 ? h('div', { class: 'tp-banner' }, h('span', { text: `Only ${o.security.recovery_remaining} recovery codes left.` }), h('button', { class: 'tp-btn sm', type: 'button', text: 'Make new codes', onclick: () => go('settings') })) : null,
    h('div', { class: 'tp-cards three' },
      h('div', { class: 'tp-card tp-stat' }, h('span', { class: 'tp-muted tp-small', text: 'System' }), h('b', {}, h('span', { class: 'tp-dot' }), 'Online'), h('span', { class: 'tp-small tp-muted', text: 'API and database are healthy' })),
      h('div', { class: 'tp-card tp-stat' }, h('span', { class: 'tp-muted tp-small', text: 'Website content' }),
        h('b', { text: pub ? `Live v${pub.version}` : 'Not published' }),
        h('span', { class: `tp-pill ${state.dirty ? 'accent' : changes ? 'warn' : 'ok'}`, text: state.dirty ? 'Unsaved edits' : changes ? 'Draft has unpublished changes' : 'Draft = live' })),
      h('div', { class: 'tp-card tp-stat' }, h('span', { class: 'tp-muted tp-small', text: 'New enquiries' }), h('b', { text: c.new }), h('span', { class: 'tp-small tp-muted', text: `${c.all} total` }))),
    h('div', { class: 'tp-cards' },
      h('div', { class: 'tp-card' }, h('div', { class: 'tp-card-head' }, h('h3', { text: 'Enquiry pulse' }), h('span', { class: 'tp-muted tp-small', text: 'Last 7 days' })), pulseChart(o.enquiries.last7)),
      h('div', { class: 'tp-card' }, h('h3', { text: 'Enquiry pipeline' }), donut([['New', c.new, 'var(--accent)'], ['Contacted', c.contacted, 'var(--warn)'], ['Resolved', c.resolved, 'var(--ok)']]))),
    h('div', { class: 'tp-card' }, h('h3', { text: 'Website coverage' }),
      bar('Trips with a live price', livePriced, totalItems, draftPriced !== livePriced ? `${draftPriced} in draft` : ''),
      bar('Departure groups shown', liveDeps.filter((g) => g.published).length, Math.max(liveDeps.length, state.draft.collections.departures.length)),
      bar('Upcoming departure dates', upcoming, Math.max(upcoming, 12), 'goal: 12+')),
    h('div', { class: 'tp-card' }, h('h3', { text: 'Jump to' }),
      h('div', { class: 'tp-jump' }, [
        ['prices', 'Prices', `${draftPriced}/${totalItems} trips priced`],
        ['departures', 'Departures', `${state.draft.collections.departures.length} groups`],
        ['enquiries', 'Enquiries', `${c.new} new`],
        ['settings', 'Contact details', 'Email, WhatsApp, Instagram'],
        ['settings', 'Security', 'Two-step login'],
      ].map(([tab, t, sub]) => h('button', { type: 'button', onclick: () => go(tab) }, h('b', { text: t }), h('span', { text: sub }))))),
    h('div', { class: 'tp-card' }, h('div', { class: 'tp-card-head' }, h('h3', { text: 'Recent enquiries' }), h('button', { class: 'tp-btn sm', type: 'button', text: 'See all', onclick: () => { state.enq.status = 'all'; go('enquiries'); } })),
      o.enquiries.recent.length ? h('div', { class: 'tp-list' }, o.enquiries.recent.map((it) => h('button', { class: 'tp-item', type: 'button', onclick: () => openEnquiry(it.id, () => go('overview')) },
        h('span', { class: 't', text: `${flag(it.country)} ${it.name}`.trim() }), h('span', { class: 's', text: it.trip || '—' }),
        h('span', { class: 'r' }, h('span', { class: `tp-pill ${it.status === 'new' ? 'accent' : it.status === 'contacted' ? 'warn' : 'ok'}`, text: it.status }), h('span', { class: 'tp-small tp-muted', text: when(it.created_at) })))))
        : h('p', { class: 'tp-empty', text: 'No enquiries yet. They appear here as soon as someone uses the contact form.' })),
  );
  requestAnimationFrame(() => box.querySelectorAll('.tp-bar-fill').forEach((b) => { b.style.width = b.dataset.w; }));
}

function bar(label, value, total, extra = '') {
  const pct = total ? Math.min(100, Math.round((value / total) * 100)) : 0;
  return h('div', { class: 'tp-bar' },
    h('div', { class: 'tp-bar-head' }, h('span', { text: label }), h('b', { text: `${value}/${total}${extra ? ' · ' + extra : ''}` })),
    h('div', { class: 'tp-bar-track', role: 'progressbar', 'aria-valuenow': pct, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-label': label }, h('div', { class: 'tp-bar-fill', dataset: { w: pct + '%' } })));
}

function pulseChart(days) {
  const W = 320, H = 150, P = { l: 10, r: 14, t: 24, b: 26 };
  const max = Math.max(2, ...days.map((d) => d.count));
  const x = (i) => P.l + (i * (W - P.l - P.r)) / (days.length - 1);
  const y = (v) => H - P.b - (v / max) * (H - P.t - P.b);
  const pts = days.map((d, i) => [x(i), y(d.count)]);
  // Catmull-Rom → cubic Bézier for a smooth curve
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, Math.min(H - P.b, p1[1] + (p2[1] - p0[1]) / 6)];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, Math.min(H - P.b, p2[1] - (p3[1] - p1[1]) / 6)];
    d += ` C${c1[0].toFixed(1)},${c1[1].toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
  }
  const gid = 'g' + Math.random().toString(36).slice(2, 8);
  const last = pts[pts.length - 1];
  const total = days.reduce((n, x2) => n + x2.count, 0);
  return h('div', {},
    s('svg', { class: 'tp-chart', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `Enquiries per day for the last 7 days: ${days.map((x2) => x2.count).join(', ')}` },
      s('defs', {}, s('linearGradient', { id: gid, x1: 0, y1: 0, x2: 0, y2: 1 }, s('stop', { offset: '0%', 'stop-color': 'var(--accent)', 'stop-opacity': '.32' }), s('stop', { offset: '100%', 'stop-color': 'var(--accent)', 'stop-opacity': '0' }))),
      [0, .5, 1].map((f) => s('line', { class: 'grid', x1: P.l, x2: W - P.r, y1: y(max * f), y2: y(max * f) })),
      s('path', { d: `${d} L${last[0]},${H - P.b} L${pts[0][0]},${H - P.b} Z`, fill: `url(#${gid})` }),
      s('path', { class: 'line', d }),
      pts.slice(0, -1).map(([cx, cy]) => s('circle', { class: 'node', cx, cy, r: 3.2 })),
      s('circle', { class: 'halo', cx: last[0], cy: last[1], r: 9 }),
      s('circle', { class: 'focal', cx: last[0], cy: last[1], r: 5 }),
      s('text', { class: 'val', x: last[0], y: last[1] - 12, 'text-anchor': 'end' }, `${days[days.length - 1].count} today`),
      days.map((dd, i) => s('text', { class: 'axis', x: x(i), y: H - 6, 'text-anchor': i === 0 ? 'start' : i === days.length - 1 ? 'end' : 'middle' }, dayLabel(dd.day)))),
    h('p', { class: 'tp-small tp-muted', text: `${total} enquir${total === 1 ? 'y' : 'ies'} this week` }));
}

function donut(parts) {
  const total = parts.reduce((n, p) => n + p[1], 0);
  const R = 52, C = 2 * Math.PI * R;
  let off = 0;
  const segs = total ? parts.filter((p) => p[1] > 0).map(([, v, color]) => {
    const len = (v / total) * C;
    const el = s('circle', { cx: 70, cy: 70, r: R, fill: 'none', stroke: color, 'stroke-width': 16, 'stroke-dasharray': `${Math.max(0, len - 2)} ${C}`, 'stroke-dashoffset': -off, transform: 'rotate(-90 70 70)', 'stroke-linecap': 'butt' });
    off += len;
    return el;
  }) : [];
  return h('div', { class: 'tp-donut-wrap' },
    s('svg', { class: 'tp-donut', viewBox: '0 0 140 140', role: 'img', 'aria-label': parts.map((p) => `${p[0]} ${p[1]}`).join(', ') },
      s('circle', { class: 'track', cx: 70, cy: 70, r: R, 'stroke-width': 16 }), segs,
      s('text', { class: 'num', x: 70, y: 74 }, String(total)), s('text', { class: 'lbl', x: 70, y: 92 }, 'enquiries')),
    h('div', { class: 'tp-legend' }, parts.map(([l, v, color]) => { const sw = h('i'); sw.style.background = color; return h('div', {}, sw, `${l}: `, h('b', { text: v })); })));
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
  const labels = { login: 'Signed in', login_failed: 'Wrong password attempt', login_recovery_code: 'Signed in with a recovery code', mfa_enrolled: 'Two-step login turned on', mfa_reset: 'Authenticator changed', mfa_reset_started: 'Authenticator change started', recovery_regenerated: 'New recovery codes made', password_changed: 'Password changed', account_created: 'Admin account created', reauth_failed: 'Wrong password in settings', mfa_bootstrap_failed: 'Wrong setup code', published: 'Published changes', draft_saved: 'Saved draft', draft_discarded: 'Discarded draft', enquiry_updated: 'Updated an enquiry', enquiry_deleted: 'Deleted an enquiry' };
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
