/* Jullay Trails — live content from the admin studio.
   Loads published prices, group departures, contact details, page texts/photos and trip edits from
   the API and layers them onto the page. If the API is slow or unreachable, the bundled content
   already on the page stays as is. Page texts are inserted as text nodes (never as HTML); trip data
   is cleaned (no < > ` characters, straight quotes made typographic, photo links limited to
   ImageKit) before the page's own templates draw it.
   ?jt-preview=draft shows the studio's unpublished draft to a signed-in admin only. */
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
  // Stable ids (the studio's catalog ids), fixed before any edit can rename a trip.
  try { TRIPS.forEach(function (t) { if (!t.__id) t.__id = slug(t.n); }); } catch (e) {}
  try { EXPEDITIONS.forEach(function (x) { if (!x.__id) x.__id = 'peak-' + x.id; }); } catch (e) {}
  function tripIdByIndex(i) { return (typeof TRIPS !== 'undefined' && TRIPS[i]) ? (TRIPS[i].__id || slug(TRIPS[i].n)) : null; }
  function expIdByIndex(i) { return (typeof EXPEDITIONS !== 'undefined' && EXPEDITIONS[i]) ? (EXPEDITIONS[i].__id || 'peak-' + EXPEDITIONS[i].id) : null; }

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


  // ---------- safe values ----------
  var IK_RE = /^https:\/\/ik\.imagekit\.io\/[A-Za-z0-9_-]+\/[A-Za-z0-9._~\/%-]+(\?tr=[A-Za-z0-9,._:-]+)?$/;
  function safeUrl(u) { return typeof u === 'string' && IK_RE.test(u) ? u : ''; }
  function safeText(v) {
    if (typeof v === 'number' && isFinite(v)) return v;
    if (typeof v !== 'string') return '';
    return v.replace(/[<>`]/g, '').replace(/(^|[\s(\[{\u2014\u2013-])"/g, '$1\u201C').replace(/"/g, '\u201D');
  }
  function sized(u, w) { return (u && /^https:\/\/ik\.imagekit\.io\//.test(u) && u.indexOf('?') < 0) ? u + '?tr=w-' + w : u; }
  function pairs(a, max) {
    return (Array.isArray(a) ? a : []).slice(0, max).map(function (g) { return Array.isArray(g) ? [safeUrl(g[0]), safeText(g[1])] : null; })
      .filter(function (g) { return g && g[0]; });
  }
  function cleanDays(days) {
    var lastM = 3500;
    return (Array.isArray(days) ? days : []).slice(0, 60).map(function (d) {
      if (!d || typeof d !== 'object') return null;
      var o = { d: safeText(d.d), t: safeText(d.t), km: safeText(d.km), h: safeText(d.h), x: safeText(d.x) };
      if (d.up) o.up = safeText(d.up);
      o.p = (Array.isArray(d.p) ? d.p : []).slice(0, 16).map(function (q) {
        if (!Array.isArray(q)) return null;
        var m = Number(q[1]); if (!isFinite(m) || m <= 0) return null; lastM = m;
        return [safeText(q[0]), m, q[2] === 'h' ? 'h' : 'c'];
      }).filter(Boolean);
      if (!o.p.length) o.p = [[o.t || '', lastM, 'c']];
      var im = pairs(d.imgs, 12); if (im.length) o.imgs = im;
      return o;
    }).filter(Boolean);
  }
  function strList(a, max) { return (Array.isArray(a) ? a : []).slice(0, max).map(safeText).filter(function (s) { return s !== ''; }); }
  function cleanTrip(d) {
    var o = {
      c: (typeof CAT_LABEL !== 'undefined' && CAT_LABEL[d.c]) ? d.c : 'trek',
      n: safeText(d.n), t: safeText(d.t), d: safeText(d.d), df: safeText(d.df), al: safeText(d.al), s: safeText(d.s),
      h: strList(d.h, 40),
      days: (Array.isArray(d.days) ? d.days : []).slice(0, 60).map(function (x) { return Array.isArray(x) ? [safeText(x[0]), safeText(x[1])] : null; }).filter(Boolean),
      scene: (typeof SCENES !== 'undefined' && SCENES[d.scene]) ? d.scene : 'mountains',
    };
    if (safeUrl(d.img)) { o.img = safeUrl(d.img); o.imgCap = safeText(d.imgCap); }
    var g = pairs(d.gallery, 60); if (g.length) o.gallery = g;
    if (Array.isArray(d.video) && safeUrl(d.video[0])) o.video = [safeUrl(d.video[0]), safeUrl(d.video[1]), safeText(d.video[2])];
    return o;
  }
  function cleanDetail(d) {
    var o = { story: safeText(d.story), facts: pairs2(d.facts, 24), days: cleanDays(d.days) };
    ['d', 'al', 'df'].forEach(function (k) { if (d[k]) o[k] = safeText(d[k]); });
    return o;
  }
  function pairs2(a, max) { return (Array.isArray(a) ? a : []).slice(0, max).map(function (x) { return Array.isArray(x) ? [safeText(x[0]), safeText(x[1])] : null; }).filter(Boolean); }
  function cleanPeak(d, id) {
    var o = {
      id: id, n: safeText(d.n), h: Number(d.h) > 0 ? Math.round(Number(d.h)) : 6000,
      tier: (typeof EXP_TIERS !== 'undefined' && EXP_TIERS[d.tier]) ? d.tier : 'mid',
      grade: safeText(d.grade), nd: Number(d.nd) > 0 ? Math.round(Number(d.nd)) : 1, region: safeText(d.region),
      bc: safeText(d.bc), sd: safeText(d.sd), season: safeText(d.season), exp: safeText(d.exp),
      scene: (typeof SCENES !== 'undefined' && SCENES[d.scene]) ? d.scene : 'mountains',
      tag: safeText(d.tag), story: safeText(d.story), days: cleanDays(d.days), prep: strList(d.prep, 40), avoid: strList(d.avoid, 40),
    };
    if (!o.days.length) o.days = [{ d: 'Day 1', t: '', km: '', h: '', x: '', p: [['', o.h, 'h']] }];
    if (safeUrl(d.img)) { o.img = safeUrl(d.img); o.imgCap = safeText(d.imgCap); }
    var g = pairs(d.gallery, 60); if (g.length) o.gallery = g;
    return o;
  }

  // ---------- trips & expeditions ----------
  function applyItems(items) {
    if (!items || typeof items !== 'object' || typeof TRIPS === 'undefined') return;
    var hasDetail = typeof TREK_DETAIL !== 'undefined', hasFeat = typeof FEATURED_NAMES !== 'undefined';
    var renamed = {};
    var trips = [];
    TRIPS.forEach(function (t) {
      var ov = items[t.__id];
      if (!ov || ov.kind === 'peak') { trips.push(t); return; }
      if (ov.hidden === true) return;
      var oldName = t.n;
      var det = hasDetail ? TREK_DETAIL[oldName] : null;
      if (ov.data && typeof ov.data === 'object') {
        var nd = cleanTrip(ov.data);
        if (nd.n) { Object.keys(t).forEach(function (k) { if (k !== '__id') delete t[k]; }); Object.assign(t, nd); }
      }
      if (ov.detail === null) det = null;
      else if (ov.detail && typeof ov.detail === 'object') det = cleanDetail(ov.detail);
      if (hasDetail) {
        delete TREK_DETAIL[oldName];
        if (det) { TREK_DETAIL[t.n] = det; if (det.d) t.d = det.d; if (det.al) t.al = det.al; if (det.df) t.df = det.df; }
      }
      if (oldName !== t.n) renamed[oldName] = t.n;
      trips.push(t);
    });
    var exps = [];
    if (typeof EXPEDITIONS !== 'undefined') {
      EXPEDITIONS.forEach(function (x) {
        var ov = items[x.__id];
        if (!ov || ov.kind !== 'peak') { exps.push(x); return; }
        if (ov.hidden === true) return;
        if (ov.data && typeof ov.data === 'object') {
          var np = cleanPeak(ov.data, x.id);
          if (np.n) { Object.keys(x).forEach(function (k) { if (k !== '__id') delete x[k]; }); Object.assign(x, np); }
        }
        exps.push(x);
      });
    }
    Object.keys(items).forEach(function (id) {
      if (!/^new-[a-z0-9-]+$/.test(id)) return;
      var ov = items[id];
      if (!ov || ov.hidden === true || !ov.data || typeof ov.data !== 'object') return;
      if (ov.kind === 'peak') { var p = cleanPeak(ov.data, id); if (p.n) { p.__id = id; exps.push(p); } return; }
      var t = cleanTrip(ov.data);
      if (!t.n) return;
      t.__id = id;
      if (hasDetail && ov.detail && typeof ov.detail === 'object') { var dt = cleanDetail(ov.detail); TREK_DETAIL[t.n] = dt; if (dt.d) t.d = dt.d; if (dt.al) t.al = dt.al; if (dt.df) t.df = dt.df; }
      trips.push(t);
    });
    TRIPS.splice.apply(TRIPS, [0, TRIPS.length].concat(trips));
    if (typeof EXPEDITIONS !== 'undefined') EXPEDITIONS.splice.apply(EXPEDITIONS, [0, EXPEDITIONS.length].concat(exps));
    if (hasFeat) for (var i = 0; i < FEATURED_NAMES.length; i++) if (renamed[FEATURED_NAMES[i]]) FEATURED_NAMES[i] = renamed[FEATURED_NAMES[i]];
    try { var fb = document.querySelector('#filterBar button.active'); if (typeof render === 'function') render(fb ? fb.getAttribute('data-f') : 'all'); } catch (e) {}
    try { var eb = document.querySelector('#expFilter button.active'); if (typeof renderExp === 'function') renderExp(eb ? eb.getAttribute('data-f') : 'all'); } catch (e) {}
    try { if (typeof renderFeatured === 'function') renderFeatured(); } catch (e) {}
    try {
      document.querySelectorAll('#filterBar button[data-f]').forEach(function (b) {
        var f = b.getAttribute('data-f');
        var n = TRIPS.filter(function (t) { return f === 'all' || t.c === f; }).length;
        b.textContent = b.textContent.replace(/\(\d+\)/, '(' + n + ')');
      });
    } catch (e) {}
  }

  // ---------- page texts & photos (sections, by CSS selector; the studio uses the same list) ----------
  function HEAD(s) {
    return [
      { k: 'eyebrow', l: 'Small heading', s: s + ' .section-head .eyebrow', t: 'text' },
      { k: 'title', l: 'Title', s: s + ' .section-head h2', t: 'text' },
      { k: 'intro', l: 'Intro', s: s + ' .section-head > p', t: 'rich' },
    ];
  }
  var NUMS = [{ k: 'num', l: 'Number', s: 'strong', t: 'text' }, { k: 'label', l: 'Label', s: 'span', t: 'text' }];
  var CMS = [
    { id: 'hero', l: 'Top banner', f: [
      { k: 'eyebrow', l: 'Small line above the title', s: '#home .hero-inner > .eyebrow', t: 'text' },
      { k: 'title', l: 'Main title (use *…* for the gold words)', s: '#home .hero-inner > h1', t: 'rich' },
      { k: 'intro', l: 'Intro text', s: '#home .hero-inner > p', t: 'rich' },
      { k: 'btn1', l: 'Gold button', s: '#home .hero-btns > a:nth-of-type(1)', t: 'text' },
      { k: 'btn2', l: 'WhatsApp button', s: '#home .hero-btns > a:nth-of-type(2)', t: 'text' },
      { k: 'photo', l: 'Background photo', s: '#home', t: 'bg' },
      { k: 'credit', l: 'Photo note (bottom corner)', s: '#home > .credit', t: 'text' }],
      lists: [{ k: 'stats', l: 'Numbers under the buttons', s: '#home .hero-stats', item: 'div', f: NUMS, max: 6 }] },
    { id: 'about', l: 'Our story', f: [
      { k: 'eyebrow', l: 'Small heading', s: '#about .about-grid > div > .eyebrow', t: 'text' },
      { k: 'title', l: 'Title', s: '#about h2', t: 'text' },
      { k: 'p1', l: 'Paragraph 1', s: '#about .about-grid > div > p:nth-of-type(1)', t: 'rich' },
      { k: 'p2', l: 'Paragraph 2', s: '#about .about-grid > div > p:nth-of-type(2)', t: 'rich' },
      { k: 'p3', l: 'Paragraph 3', s: '#about .about-grid > div > p:nth-of-type(3)', t: 'rich' },
      { k: 'initials', l: 'Initials badge', s: '#about .sig-mark', t: 'text' },
      { k: 'name', l: 'Name', s: '#about .about-signature strong', t: 'text' },
      { k: 'role', l: 'Role', s: '#about .about-signature span', t: 'text' },
      { k: 'photo', l: 'Photo', s: '#about .about-photo img', t: 'img' },
      { k: 'caption', l: 'Photo caption', s: '#about .about-photo figcaption', t: 'text' }] },
    { id: 'why', l: 'Why travel with us', f: HEAD('section.why'),
      lists: [{ k: 'cards', l: 'Cards', s: 'section.why .why-grid', item: '.why-card', max: 8,
        f: [{ k: 'icon', l: 'Icon (emoji)', s: '.ic', t: 'text' }, { k: 'title', l: 'Title', s: 'h4', t: 'text' }, { k: 'text', l: 'Text', s: 'p', t: 'rich' }] }] },
    { id: 'journeys', l: 'Signature journeys', f: HEAD('#journeys') },
    { id: 'gallery', l: 'Tour photo gallery', f: HEAD('#gallery'),
      lists: [{ k: 'photos', l: 'Photos', s: '#gallery .tg-grid', item: 'figure', max: 40, gallery: true,
        f: [{ k: 'photo', l: 'Photo', s: 'img', t: 'img' }, { k: 'caption', l: 'Caption', s: 'figcaption', t: 'text' },
          { k: 'shape', l: 'Shape', t: 'class', o: [['', 'Normal'], ['tall', 'Tall'], ['wide', 'Wide']] }] }] },
    { id: 'explorer', l: 'All itineraries', f: HEAD('#explorer') },
    { id: 'departures', l: 'Group departures', f: HEAD('#departures') },
    { id: 'expeditions', l: 'Expeditions', f: HEAD('#expeditions'),
      lists: [{ k: 'stats', l: 'Numbers', s: '#expeditions .exp-stats', item: 'div', f: NUMS, max: 6 },
        { k: 'standards', l: 'Our standards', s: '#expeditions .exp-standards', item: 'div', max: 12,
          f: [{ k: 'title', l: 'Title', s: 'h4', t: 'text' }, { k: 'text', l: 'Text', s: 'p', t: 'rich' }] }] },
    { id: 'when', l: 'When to go', f: HEAD('#when') },
    { id: 'festivals', l: 'Festival calendar', f: HEAD('section.fest'),
      lists: [{ k: 'items', l: 'Festivals', s: 'section.fest .fest-row', item: '.fest-item', max: 24,
        f: [{ k: 'when', l: 'When', s: '.dt', t: 'text' }, { k: 'name', l: 'Festival', s: 'h4', t: 'text' }, { k: 'place', l: 'Where', s: 'p', t: 'text' }] }] },
    { id: 'planning', l: 'Planning your trip', f: HEAD('#planning'),
      lists: [{ k: 'items', l: 'Topics', s: '#planning .acc', item: 'details', max: 24,
        f: [{ k: 'q', l: 'Heading', s: 'summary', t: 'text' }, { k: 'a', l: 'Text', s: '.acc-body', t: 'rich' }] }] },
    { id: 'safety', l: 'Safety & responsibility', f: HEAD('#safety').concat([1, 2, 3, 4].map(function (n) {
      return [{ k: 'p' + n + 'icon', l: 'Card ' + n + ' icon', s: '#safety .pillar:nth-of-type(' + n + ') .pi', t: 'text' },
        { k: 'p' + n + 'title', l: 'Card ' + n + ' title', s: '#safety .pillar:nth-of-type(' + n + ') h4', t: 'text' },
        n === 4 ? { k: 'p4list', l: 'Card 4 points (one per line)', s: '#safety .pillar:nth-of-type(4) ul', t: 'lines' }
          : { k: 'p' + n + 'text', l: 'Card ' + n + ' text', s: '#safety .pillar:nth-of-type(' + n + ') p', t: 'rich' }];
    }).reduce(function (a, b) { return a.concat(b); }, []), [
      { k: 'amsTitle', l: 'Altitude box title', s: '#safety .ams-box h4', t: 'text' },
      { k: 'ams1', l: 'Altitude box paragraph 1', s: '#safety .ams-box p:nth-of-type(1)', t: 'rich' },
      { k: 'ams2', l: 'Altitude box paragraph 2', s: '#safety .ams-box p:nth-of-type(2)', t: 'rich' },
      { k: 'ams3', l: 'Altitude box paragraph 3', s: '#safety .ams-box p:nth-of-type(3)', t: 'rich' }]) },
    { id: 'faq', l: 'FAQ', f: HEAD('#faq'),
      lists: [{ k: 'items', l: 'Questions', s: '#faq .acc', item: 'details', max: 60,
        f: [{ k: 'q', l: 'Question', s: 'summary', t: 'text' }, { k: 'a', l: 'Answer', s: '.acc-body', t: 'rich' }] }] },
    { id: 'contact', l: 'Contact section', f: HEAD('#contact').concat([
      { k: 'formTitle', l: 'Form title', s: '#contact .form-card h3', t: 'text' },
      { k: 'formText', l: 'Form text', s: '#contact .form-card > p', t: 'rich' },
      { k: 'waBtn', l: 'WhatsApp button', s: '#contact .c-card > a.btn', t: 'text' }]) },
    { id: 'footer', l: 'Footer', f: [
      { k: 'about', l: 'About text', s: 'footer .foot-grid > div:first-child > p:nth-of-type(1)', t: 'rich' },
      { k: 'since', l: 'History line', s: 'footer .foot-grid > div:first-child > p:nth-of-type(2)', t: 'rich' },
      { k: 'copy', l: 'Copyright', s: 'footer .foot-bottom > span:nth-of-type(1)', t: 'text' },
      { k: 'legal', l: 'Photo & text notice', s: 'footer .foot-legal', t: 'text' },
      { k: 'motto', l: 'Motto', s: 'footer .foot-bottom > span:nth-of-type(3)', t: 'text' }] },
  ];
  window.__JT_CMS = CMS;

  // Mini formatting for page texts: **bold**, *italic*, [link text](https://…), new line = line break.
  var LINK_OK = /^(https:\/\/|mailto:|tel:|#)[^\s"'<>`]*$/;
  function richNodes(text) {
    var out = document.createDocumentFragment();
    String(text).split('\n').forEach(function (line, li) {
      if (li) out.appendChild(document.createElement('br'));
      var re = /\*\*([^*]+)\*\*|\*([^*]+)\*|\[([^\]]+)\]\(([^)\s]+)\)/g, last = 0, m;
      while ((m = re.exec(line))) {
        if (m.index > last) out.appendChild(document.createTextNode(line.slice(last, m.index)));
        if (m[1] != null) out.appendChild(el('strong', null, m[1]));
        else if (m[2] != null) out.appendChild(el('em', null, m[2]));
        else {
          var a = el('a', null, m[3]);
          if (LINK_OK.test(m[4])) { a.href = m[4]; if (/^https:/.test(m[4])) { a.target = '_blank'; a.rel = 'noopener'; } }
          out.appendChild(a);
        }
        last = re.lastIndex;
      }
      if (last < line.length) out.appendChild(document.createTextNode(line.slice(last)));
    });
    return out;
  }
  function setField(node, f, v) {
    if (!node || v == null) return;
    if (f.t === 'text') { if (typeof v === 'string') node.textContent = v; }
    else if (f.t === 'rich') { if (typeof v === 'string') { node.textContent = ''; node.appendChild(richNodes(v)); } }
    else if (f.t === 'lines') {
      if (typeof v !== 'string') return;
      node.textContent = '';
      v.split('\n').map(function (x) { return x.trim(); }).filter(Boolean).forEach(function (x) { node.appendChild(el('li', null, x)); });
    }
    else if (f.t === 'img') {
      var src = v && safeUrl(v.src);
      if (src) { node.src = sized(src, 1400); node.removeAttribute('srcset'); }
      if (v && typeof v.alt === 'string') node.alt = v.alt;
    }
    else if (f.t === 'bg') {
      var u = v && safeUrl(v.src);
      if (u) node.style.setProperty('--hero-photo', 'url("' + sized(u, window.matchMedia('(max-width:760px)').matches ? '1300,h-1800,fo-center' : 2400) + '")');
    }
    else if (f.t === 'class') { if (typeof v === 'string' && /^[a-z-]{0,20}$/.test(v)) node.className = v; }
  }
  function fill(root, fields, vals) {
    fields.forEach(function (f) {
      if (!vals || vals[f.k] == null) return;
      var node = f.s ? root.querySelector(f.s) : root;
      setField(node, f, vals[f.k]);
    });
  }
  function applyPages(pages) {
    if (!pages || typeof pages !== 'object') return;
    CMS.forEach(function (sec) {
      var v = pages[sec.id];
      if (!v || typeof v !== 'object') return;
      try { fill(document, sec.f || [], v); } catch (e) {}
      (sec.lists || []).forEach(function (L) {
        var items = v[L.k];
        if (!Array.isArray(items)) return;
        try {
          var box = document.querySelector(L.s);
          if (!box) return;
          var tpl = box.querySelector(':scope > ' + L.item);
          if (!tpl) return;
          tpl = tpl.cloneNode(true);
          var frag = document.createDocumentFragment();
          items.slice(0, L.max || 40).forEach(function (it) {
            if (!it || typeof it !== 'object') return;
            var node = tpl.cloneNode(true);
            node.removeAttribute('open');
            fill(node, L.f, it);
            if (L.gallery) {
              var full = it.photo && safeUrl(it.photo.src);
              if (!full) return;
              var img = node.querySelector('img');
              if (img) { img.src = typeof window.sm === 'function' ? window.sm(full) : sized(full, 720); img.alt = (it.photo && it.photo.alt) || it.caption || ''; }
              node.removeAttribute('onclick');
              node.addEventListener('click', function () { if (typeof window.openLightbox === 'function') window.openLightbox(sized(full, 2000), it.caption || ''); });
            }
            frag.appendChild(node);
          });
          box.textContent = '';
          box.appendChild(frag);
        } catch (e) {}
      });
    });
  }

  // Thumbnails for photos uploaded from the studio (the page's own helper only knows the original files).
  try {
    if (typeof window.sm === 'function' && !window.sm.__jt) {
      var origSm = window.sm;
      var sm2 = function (p) { var r = origSm(p); return (r === p) ? sized(p, 720) : r; };
      sm2.__jt = true;
      window.sm = sm2;
    }
  } catch (e) {}

  var structuralDone = false;
  function applyStructural(d) {
    if (structuralDone || !d) return;
    structuralDone = true;
    try { applyItems(d.items); } catch (e) {}
    try { applyPages(d.pages); } catch (e) {}
    try { decorateCards(); } catch (e) {}
  }

  function apply(fresh) {
    data = fresh;
    try { applySettingsTo(document); } catch (e) {}
    try { decorateCards(); } catch (e) {}
    try { renderDepartures(); } catch (e) {}
  }

  // ---------- preview of the studio's unpublished draft (signed-in admin only) ----------
  var PREVIEW = /[?&]jt-preview=draft\b/.test(location.search);
  function previewBanner(msg, ok) {
    var b = el('div');
    b.setAttribute('data-noi18n', '');
    b.style.cssText = 'position:fixed;left:12px;right:12px;bottom:12px;z-index:99999;padding:12px 16px;border-radius:12px;font:600 14px/1.35 system-ui,sans-serif;display:flex;gap:12px;align-items:center;justify-content:space-between;box-shadow:0 8px 30px rgba(0,0,0,.25);' + (ok ? 'background:#1f3a5f;color:#fff' : 'background:#fdecea;color:#8a1c1c');
    b.appendChild(el('span', null, msg));
    var x = el('a', null, 'Exit preview');
    x.href = location.pathname; x.style.cssText = 'color:inherit;text-decoration:underline;white-space:nowrap';
    b.appendChild(x);
    document.body.appendChild(b);
  }
  function draftView(r) {
    var dc = (r && r.draft && r.draft.content) || {}, dl = (r && r.draft && r.draft.collections) || {};
    var pricing = {};
    Object.keys(dc.pricing || {}).forEach(function (id) { var p = dc.pricing[id]; if (p && p.published && p.tiers && p.tiers.length) pricing[id] = p; });
    return { published: true, settings: dc.settings || {}, pricing: pricing, pages: dc.pages || {}, items: dc.items || {},
      departures: (dl.departures || []).filter(function (g) { return g && g.published; }) };
  }
  if (PREVIEW) {
    fetch(API + '/api/admin/content', { credentials: 'include', cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
      .then(function (r) { var d = draftView(r); apply(d); applyStructural(d); previewBanner('Preview — these changes are not published yet.', true); })
      .catch(function () { previewBanner('Preview needs you to be signed in to the studio in this browser. Showing the live site.', false); });
  } else {
    // ---------- load: cached copy first (instant), then the network ----------
    var cached = null;
    try {
      cached = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
      if (cached && cached.published && Date.now() - cached._t < 24 * 3600 * 1000) {
        apply(cached);
        // Page texts and trip edits are applied once per visit; a recent copy is used straight away.
        if (Date.now() - cached._t < 10 * 60 * 1000) applyStructural(cached);
      } else cached = null;
    } catch (e) { cached = null; }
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
        applyStructural(j);
      })
      .catch(function () { clearTimeout(timer); if (cached) applyStructural(cached); /* else keep bundled content */ });
  }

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
