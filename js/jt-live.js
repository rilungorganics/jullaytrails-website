/* Jullay Trails — live content from the admin studio.
   Loads published prices, group departures and contact details from the API and layers them onto
   the page. If the API is slow or unreachable, the bundled content already on the page stays as is.
   Data from the API is only ever inserted as text (textContent), never as HTML. */
(function () {
  'use strict';
  var LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  var API = LOCAL ? 'http://localhost:8787' : 'https://api.jullaytrails.com';
  var CACHE_KEY = 'jt-live-v1';
  var data = null;

  function T(s) { try { return window.JT_tr ? window.JT_tr(s) : s; } catch (e) { return s; } }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function slug(t) {
    return String(t).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' and ')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80).replace(/-+$/, '');
  }
  function money(n, cur) {
    try { return new Intl.NumberFormat(cur === 'USD' ? 'en-US' : 'en-IN', { style: 'currency', currency: cur || 'INR', maximumFractionDigits: 0 }).format(n); }
    catch (e) { return (cur === 'USD' ? '$' : '₹') + n; }
  }
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function niceDate(iso) { var p = iso.split('-'); return Number(p[2]) + ' ' + MON[Number(p[1]) - 1] + ' ' + p[0]; }
  function waNumber() { return (data && data.settings && data.settings.whatsapp) || (typeof WA !== 'undefined' ? WA : '916006558079'); }
  function waHref(text) { return 'https://wa.me/' + waNumber() + '?text=' + encodeURIComponent(text); }

  // ---------- styles (scoped to jt- classes, using the site's own colour variables) ----------
  var css = '' +
    '.jt-price{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 8px;margin:2px 0 10px;padding:8px 12px;border-radius:10px;background:var(--sand,#F4EDE1);color:var(--text,#26201b)}' +
    '.jt-price b{font-size:1.05rem;color:var(--maroon,#7A2E2E)}.jt-price small{color:var(--text-soft,#6e655c);font-size:.76rem}' +
    '.jt-pricebox{margin:18px 0 6px;padding:16px;border-radius:14px;border:1px solid var(--line,#ddceac);background:var(--sand,#F4EDE1);display:grid;gap:10px}' +
    '.jt-pricebox .jt-big{font-size:1.6rem;font-weight:800;color:var(--maroon,#7A2E2E);line-height:1.1}' +
    '.jt-pricebox .jt-sub{color:var(--text-soft,#6e655c);font-size:.88rem}' +
    '.jt-pricebox label{display:flex;align-items:center;gap:10px;flex-wrap:wrap;font-weight:600;font-size:.92rem}' +
    '.jt-pricebox select{font:inherit;font-size:16px;padding:8px 10px;border-radius:10px;border:1.5px solid var(--line,#ddceac);background:var(--surface,#fff);color:var(--text,#26201b)}' +
    '.jt-pricebox .jt-calc{font-weight:700}.jt-pricebox a{justify-self:start;background:#25D366;color:#fff;font-weight:700;padding:10px 14px;border-radius:10px;text-decoration:none;font-size:.9rem}' +
    '.jt-dep-badge{font-size:.7rem;font-weight:800;padding:2px 8px;border-radius:999px;background:#fbf0d8;color:#8a5a00;margin-left:6px;white-space:nowrap}' +
    '.jt-dep-full{font-size:.78rem;font-weight:800;color:#c0392b;white-space:nowrap}' +
    '.jt-dep-price{font-size:.9rem;color:var(--text-soft,#6e655c)}.jt-dep-price b{color:var(--text,#26201b)}' +
    '.jt-hp{position:absolute!important;left:-9999px!important;width:1px;height:1px;overflow:hidden}' +
    '.jt-form-status{margin-top:12px;font-weight:600;min-height:1.2em}.jt-form-status.ok{color:#1a7a3e}.jt-form-status.bad{color:#c0392b}';
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  // ---------- pricing helpers ----------
  function priceForId(id) { return data && data.pricing && data.pricing[id]; }
  function headTier(p) {
    for (var i = 0; i < p.tiers.length; i++) { var t = p.tiers[i]; if (t.min <= 10 && (t.max === null || t.max >= 10)) return t; }
    return null;
  }
  function minPp(p) { return Math.min.apply(null, p.tiers.map(function (t) { return t.pp; })); }
  function ppFor(p, n) {
    for (var i = 0; i < p.tiers.length; i++) { var t = p.tiers[i]; if (t.min <= n && (t.max === null || t.max >= n)) return t.pp; }
    return null;
  }
  function priceLine(p) {
    var box = el('div', 'jt-price');
    var t = headTier(p);
    if (t) { box.appendChild(el('b', null, money(t.pp, p.currency))); box.appendChild(el('small', null, T('per person · group of 10'))); }
    else { box.appendChild(el('small', null, T('From'))); box.appendChild(el('b', null, money(minPp(p), p.currency))); box.appendChild(el('small', null, T('per person'))); }
    return box;
  }
  function tripIdByIndex(i) { return (typeof TRIPS !== 'undefined' && TRIPS[i]) ? slug(TRIPS[i].n) : null; }
  function expIdByIndex(i) { return (typeof EXPEDITIONS !== 'undefined' && EXPEDITIONS[i]) ? 'peak-' + EXPEDITIONS[i].id : null; }

  function decorateCards() {
    if (!data) return;
    document.querySelectorAll('#tripGrid .trip-card').forEach(function (card) {
      var m = (card.getAttribute('onclick') || '').match(/openModal\((\d+)\)/);
      var old = card.querySelector('.jt-price'); if (old) old.remove();
      if (!m) return;
      var p = priceForId(tripIdByIndex(Number(m[1])));
      var actions = card.querySelector('.trip-actions');
      if (p && actions) actions.parentNode.insertBefore(priceLine(p), actions);
    });
    document.querySelectorAll('#expGrid .exp-card').forEach(function (card) {
      var m = (card.getAttribute('onclick') || '').match(/openExp\((\d+)\)/);
      var old = card.querySelector('.jt-price'); if (old) old.remove();
      if (!m) return;
      var p = priceForId(expIdByIndex(Number(m[1])));
      var btn = card.querySelector('.ec-btn');
      if (p && btn) btn.parentNode.insertBefore(priceLine(p), btn);
    });
  }

  function priceBox(p, name) {
    var box = el('div', 'jt-pricebox');
    var t = headTier(p);
    box.appendChild(el('div', 'jt-sub', t ? T('Price per person, group of 10') : T('Price per person, from')));
    box.appendChild(el('div', 'jt-big', money(t ? t.pp : minPp(p), p.currency)));
    if (p.note) box.appendChild(el('div', 'jt-sub', p.note));
    var label = el('label', null, T('Your group size'));
    var sel = document.createElement('select');
    sel.setAttribute('aria-label', T('Your group size'));
    for (var n = 1; n <= 20; n++) { var o = document.createElement('option'); o.value = n; o.textContent = n + ' ' + T(n === 1 ? 'person' : 'people'); if (n === 2) o.selected = true; sel.appendChild(o); }
    label.appendChild(sel);
    box.appendChild(label);
    var calc = el('div', 'jt-calc');
    var link = el('a', null, T('Ask about this price on WhatsApp'));
    link.target = '_blank'; link.rel = 'noopener';
    function upd() {
      var size = Number(sel.value), pp = ppFor(p, size);
      calc.textContent = pp === null ? T('Ask us for a price for this group size') : money(pp, p.currency) + ' ' + T('per person') + ' · ' + money(pp * size, p.currency) + ' ' + T('total');
      link.href = waHref('Hi Jullay Trails, I\'d like to book ' + name + ' for ' + size + ' ' + (size === 1 ? 'person' : 'people') + (pp === null ? '. What is the price?' : ' (' + money(pp, p.currency) + ' per person on your website).'));
    }
    sel.addEventListener('change', upd);
    upd();
    box.appendChild(calc);
    box.appendChild(link);
    return box;
  }

  function decorateModal(kind, i) {
    var panel = document.getElementById('modalPanel');
    if (!panel) return;
    applySettingsTo(panel);
    if (!data) return;
    var id = kind === 'trip' ? tripIdByIndex(i) : expIdByIndex(i);
    var p = priceForId(id);
    if (!p) return;
    var name = kind === 'trip' ? TRIPS[i].n : EXPEDITIONS[i].n;
    var anchor = panel.querySelector('.modal-qf') || panel.querySelector('.fact-grid') || panel.querySelector('.m-story');
    var body = panel.querySelector('.modal-body');
    var box = priceBox(p, name);
    if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(box, anchor.nextSibling);
    else if (body) body.insertBefore(box, body.firstChild);
  }

  // Wrap the page's own functions so prices also appear after filtering and inside the trip pop-ups.
  function wrap(name, after) {
    var orig = window[name];
    if (typeof orig !== 'function' || orig.__jtWrapped) return;
    var w = function () { var r = orig.apply(this, arguments); try { after.apply(null, arguments); } catch (e) { /* never break the page */ } return r; };
    w.__jtWrapped = true;
    window[name] = w;
  }
  wrap('render', decorateCards);
  wrap('renderExp', decorateCards);
  wrap('openModal', function (i) { decorateModal('trip', Number(i)); });
  wrap('openExp', function (i) { decorateModal('exp', Number(i)); });

  // ---------- departures ----------
  function renderDepartures() {
    var grid = document.getElementById('depGrid');
    if (!grid || !data || !Array.isArray(data.departures) || !data.departures.length) return;
    var frag = document.createDocumentFragment();
    data.departures.forEach(function (g) {
      var card = el('div', 'dep-card' + (g.season === 'winter' ? ' winter' : ''));
      card.setAttribute('data-season', g.season === 'winter' ? 'winter' : 'summer');
      card.appendChild(el('h3', null, g.title));
      var meta = el('div', 'dep-meta');
      (g.meta || []).forEach(function (m) { meta.appendChild(el('span', null, m)); });
      card.appendChild(meta);
      var ul = el('ul', 'dep-dates');
      (g.dates || []).forEach(function (d) {
        var li = el('li');
        var left = el('span', null, niceDate(d.date));
        if (d.status === 'filling') left.appendChild(el('span', 'jt-dep-badge', d.seats_left != null ? d.seats_left + ' ' + T('seats left') : T('Filling fast')));
        li.appendChild(left);
        if (d.status === 'full') li.appendChild(el('span', 'jt-dep-full', T('Full')));
        else {
          var a = el('a', null, T('Reserve →'));
          a.href = waHref('Hi Jullay Trails, I\'d like to join the ' + g.title + ' group departure on ' + niceDate(d.date) + '.');
          a.target = '_blank'; a.rel = 'noopener';
          li.appendChild(a);
        }
        ul.appendChild(li);
      });
      card.appendChild(ul);
      var p = g.trip_id && priceForId(g.trip_id);
      if (p) {
        var pl = el('div', 'jt-dep-price');
        var t = headTier(p);
        pl.appendChild(el('span', null, T(t ? 'From' : 'From') + ' '));
        pl.appendChild(el('b', null, money(t ? t.pp : minPp(p), p.currency)));
        pl.appendChild(el('span', null, ' ' + T('per person')));
        card.appendChild(pl);
      }
      var ask = el('a', 'btn btn-gold', T('Ask price & seats'));
      ask.href = waHref('Hi Jullay Trails, please send me the price and details for the ' + g.title + ' group departures.');
      ask.target = '_blank'; ask.rel = 'noopener';
      card.appendChild(ask);
      frag.appendChild(card);
    });
    grid.textContent = '';
    grid.appendChild(frag);
    var on = document.querySelector('#depTabs .dep-tab.on');
    var f = on ? on.getAttribute('data-f') : 'all';
    grid.querySelectorAll('.dep-card').forEach(function (c) { c.style.display = (f === 'all' || c.getAttribute('data-season') === f) ? '' : 'none'; });
  }

  // ---------- contact details ----------
  var ORIG = {
    email: typeof MAIL !== 'undefined' ? MAIL : 'jullaytrails@gmail.com',
    wa: typeof WA !== 'undefined' ? WA : '916006558079',
  };
  function applySettingsTo(root) {
    var s = data && data.settings;
    if (!s) return;
    root.querySelectorAll('a[href]').forEach(function (a) {
      var href = a.getAttribute('href');
      if (s.whatsapp && href.indexOf('wa.me/' + ORIG.wa) >= 0) a.setAttribute('href', href.replace('wa.me/' + ORIG.wa, 'wa.me/' + s.whatsapp));
      if (s.email && /^mailto:/i.test(href) && href.indexOf(ORIG.email) >= 0) {
        a.setAttribute('href', href.replace(ORIG.email, s.email));
        if (a.textContent.trim() === ORIG.email) a.textContent = s.email;
      }
      if (s.phone && /^tel:/i.test(href)) {
        a.setAttribute('href', 'tel:' + s.phone.replace(/[^\d+]/g, ''));
        if (/^\+?[\d\s()-]{6,}$/.test(a.textContent.trim())) a.textContent = s.phone;
      }
      if (s.instagram && /instagram\.com\//i.test(href)) a.setAttribute('href', s.instagram);
    });
  }

  function apply(fresh) {
    data = fresh;
    try { applySettingsTo(document); } catch (e) {}
    try { decorateCards(); } catch (e) {}
    try { renderDepartures(); } catch (e) {}
  }

  // ---------- load: cached copy first (instant), then the network ----------
  try {
    var cached = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
    if (cached && cached.published && Date.now() - cached._t < 24 * 3600 * 1000) apply(cached);
  } catch (e) {}
  var ctrl = 'AbortController' in window ? new AbortController() : null;
  var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 6000);
  fetch(API + '/api/content', { signal: ctrl ? ctrl.signal : undefined, credentials: 'omit' })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (j) {
      clearTimeout(timer);
      if (!j || !j.published) { try { localStorage.removeItem(CACHE_KEY); } catch (e) {} return; }
      j._t = Date.now();
      try { localStorage.setItem(CACHE_KEY, JSON.stringify(j)); } catch (e) {}
      apply(j);
    })
    .catch(function () { clearTimeout(timer); /* keep bundled content */ });

  // ---------- enquiry form → private enquiries desk (email app as fallback) ----------
  var form = document.getElementById('enquiryForm');
  if (form) {
    var started = Date.now();
    var status = el('p', 'jt-form-status'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
    form.appendChild(status);
    var hp = el('div', 'jt-hp'); hp.setAttribute('aria-hidden', 'true');
    var hpi = document.createElement('input'); hpi.name = 'company'; hpi.id = 'fCompany'; hpi.tabIndex = -1; hpi.autocomplete = 'off';
    hp.appendChild(hpi); form.appendChild(hp);
    var val = function (id) { var e = document.getElementById(id); return e ? e.value.trim() : ''; };
    var mailFallback = function (body) {
      var to = (data && data.settings && data.settings.email) || ORIG.email;
      var subj = encodeURIComponent('Ladakh trip enquiry — ' + body.name);
      var text = encodeURIComponent('Name: ' + body.name + '\nEmail: ' + body.email + (body.phone ? '\nPhone/WhatsApp: ' + body.phone : '') + (body.group_size ? '\nGroup size: ' + body.group_size : '') + '\nInterested in: ' + body.trip + '\n\nMessage:\n' + body.message);
      window.location.href = 'mailto:' + to + '?subject=' + subj + '&body=' + text;
    };
    document.addEventListener('submit', function (e) {
      if (e.target !== form) return;
      e.preventDefault();
      e.stopPropagation(); // replaces the page's original email-only handler
      var btn = form.querySelector('button[type=submit]');
      var body = {
        name: val('fName'), email: val('fEmail'), phone: val('fPhone'), group_size: val('fGroup'),
        trip: val('fTrip'), message: val('fMsg'), company: hpi.value,
        lang: (document.documentElement.lang || 'en').slice(0, 5), page: location.pathname + location.hash,
        elapsed_ms: Date.now() - started,
      };
      if (!body.name || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(body.email)) {
        status.className = 'jt-form-status bad'; status.textContent = T('Please add your name and a valid email.'); return;
      }
      if (btn) btn.disabled = true;
      status.className = 'jt-form-status'; status.textContent = T('Sending…');
      var c2 = 'AbortController' in window ? new AbortController() : null;
      var t2 = setTimeout(function () { if (c2) c2.abort(); }, 10000);
      fetch(API + '/api/enquiries', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: c2 ? c2.signal : undefined, credentials: 'omit' })
        .then(function (r) {
          clearTimeout(t2);
          if (r.ok) {
            status.className = 'jt-form-status ok';
            status.textContent = T('Thank you! We have your message and will reply within 24 hours.');
            form.reset(); started = Date.now();
            return;
          }
          return r.json().catch(function () { return {}; }).then(function (j) {
            if (r.status === 400) { status.className = 'jt-form-status bad'; status.textContent = (j && j.message) || T('Please check the form.'); return; }
            throw new Error('server'); // 429 / 5xx: never lose the lead — fall back to email
          });
        })
        .catch(function () {
          clearTimeout(t2);
          status.className = 'jt-form-status'; status.textContent = T('Opening your email app instead…');
          mailFallback(body);
        })
        .then(function () { if (btn) btn.disabled = false; });
    }, true);
  }
})();
