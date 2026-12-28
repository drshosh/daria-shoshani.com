/* =========================================
   DARIA SHOSHANI — PUBLIC CATALOGUE
   catalogue/catalogue.js
   Opens only with a secret link: /catalogue/?c=<token>
   Reads everything through the get_catalogue(token) function, which
   returns only available, non-hidden works — never sales or buyers.
   ========================================= */
(function () {
  'use strict';

  const CFG = window.DS_SUPABASE || {};
  const P = window.DSPricing;
  const root = document.getElementById('cat-root');
  const statusEl = document.getElementById('cat-status');
  const pdfBtn = document.getElementById('pdf-btn');

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const imgUrl = (path) => /^https?:/.test(path) ? path
    : `${CFG.url}/storage/v1/object/public/${CFG.bucket || 'works'}/${path.split('/').map(encodeURIComponent).join('/')}`;

  const invalid = () => { statusEl.textContent = 'This catalogue link is invalid'; };

  const token = new URLSearchParams(location.search).get('c') || '';
  if (!CFG.url || !CFG.anonKey || !/^[a-f0-9]{32,}$/i.test(token)) { invalid(); return; }

  fetch(`${CFG.url}/rest/v1/rpc/get_catalogue`, {
    method: 'POST',
    headers: { apikey: CFG.anonKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_token: token }),
  })
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => (data ? render(data) : invalid()))
    .catch(invalid);

  function render(cat) {
    document.title = `Daria Shoshani — ${cat.title || 'Catalogue'}`;
    const today = new Date().toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
    const works = cat.works || [];

    root.innerHTML = `
      <div class="cat-cover" id="top">
        <span class="cat-cover-name">Daria Shoshani</span>
        <span class="cat-cover-title">${esc(cat.title || 'Catalogue')}</span>
        <span class="label">${esc(today)}</span>
        <a class="cat-cover-email" href="mailto:daria.l.sh@gmail.com?subject=${encodeURIComponent('Inquiry: ' + (cat.title || 'Catalogue'))}">For inquiries: daria.l.sh@gmail.com</a>
      </div>
      ${cat.intro ? `
      <section class="cat-intro-section">
        <div class="section-head"><span class="label">Introduction</span></div>
        <div class="cat-intro"><p>${esc(cat.intro)}</p></div>
      </section>` : ''}
      <section id="works" class="cat-works">
        <div class="section-head"><span class="label" id="works-count">Works</span></div>
        ${works.length > 1 ? filtersHtml(works, cat) : ''}
        <div class="works-grid" id="works-grid"></div>
        <div class="cat-full-nav no-print" id="full-nav" hidden>
          <button type="button" class="ds-btn" id="full-prev" aria-label="Previous work">&#8592;</button>
          <span class="label" id="full-pos"></span>
          <button type="button" class="ds-btn" id="full-next" aria-label="Next work">&#8594;</button>
        </div>
      </section>
      <section id="contact" class="cat-contact-section">
        <div class="cat-contact">
          <span class="contact-label">Contact</span>
          <a href="mailto:daria.l.sh@gmail.com" class="contact-email">daria.l.sh@gmail.com</a>
          <a href="https://www.instagram.com/daria.sho/" target="_blank" rel="noopener" class="contact-instagram">@daria.sho</a>
          <a href="https://www.daria-shoshani.com" target="_blank" rel="noopener" class="contact-instagram">daria-shoshani.com</a>
          ${cat.show_prices ? '<p class="ds-note" style="margin-top:2rem">Prices in euro.</p>' : ''}
        </div>
      </section>
      <footer><span>© ${new Date().getFullYear()} Daria Shoshani</span><span>${esc(cat.title || '')}</span></footer>`;

    pdfBtn.hidden = false;
    shown = works.map((w, i) => i);
    bindViewer(works, cat);
    bindFilters(works);
  }

  // --- Filters (like the archive's, for the visitor). The PDF prints what is shown. ---
  let shown = [];   // indexes of the works currently shown, in order (the viewer follows it)
  const F = { q: '', category: '', year: '', exhibited: '', sort: 'order', view: 'grid' };
  const pairs = (arr) => arr.map((v) => (Array.isArray(v) ? v : [v, v]));
  const opts = (list, sel) => pairs(list).map(([v, t]) => `<option value="${esc(v)}"${String(v) === String(sel) ? ' selected' : ''}>${esc(t)}</option>`).join('');

  function filtersHtml(works, cat) {
    const cats = P.CATEGORIES.filter(([k]) => works.some((w) => w.category === k));
    const years = [...new Set(works.map((w) => w.year).filter(Boolean))].sort((a, b) => b - a);
    const hasEx = works.some((w) => 'exhibited' in w);
    const sorts = [['order', 'Catalogue order'], ['newest', 'Newest first'], ['oldest', 'Oldest first'], ['title', 'Title']];
    if (cat.show_prices && works.some((w) => w.price != null)) sorts.push(['price-asc', 'Price: low to high'], ['price-desc', 'Price: high to low']);
    sorts.push(['size-desc', 'Size: large to small'], ['size-asc', 'Size: small to large']);
    return `
        <div class="ds-toolbar cat-filters no-print">
          <label class="ds-field grow"><span class="label">Search</span><input type="text" id="f-q" placeholder="Title, medium, year"></label>
          ${cats.length > 1 ? `<label class="ds-field"><span class="label">Category</span><select id="f-category"><option value="">All</option>${opts(cats, '')}</select></label>` : ''}
          ${years.length > 1 ? `<label class="ds-field"><span class="label">Year</span><select id="f-year"><option value="">All</option>${opts(years, '')}</select></label>` : ''}
          ${hasEx ? `<label class="ds-field"><span class="label">Exhibited</span><select id="f-exhibited">${opts([['', 'All'], ['yes', 'Exhibited'], ['no', 'Not exhibited']], '')}</select></label>` : ''}
          <label class="ds-field"><span class="label">Order</span><select id="f-sort">${opts(sorts, 'order')}</select></label>
          <label class="ds-field"><span class="label">View</span><select id="f-view">${opts([['grid', 'Grid'], ['list', 'List'], ['full', 'Full']], 'grid')}</select></label>
        </div>`;
  }

  function bindFilters(works) {
    const grid = document.getElementById('works-grid');
    const count = document.getElementById('works-count');
    const size = (w) => P.linearSize(w) || 0;
    const price = (w) => (w.price == null || w.price_on_request ? null : w.price);
    const byPrice = (dir) => (a, b) => (price(a) == null) - (price(b) == null) || dir * ((price(a) || 0) - (price(b) || 0));
    const SORT = {
      newest: (a, b) => (b.year || 0) - (a.year || 0),
      oldest: (a, b) => (a.year || 9999) - (b.year || 9999),
      title: (a, b) => String(a.title).localeCompare(String(b.title)),
      'price-asc': byPrice(1), 'price-desc': byPrice(-1),
      'size-desc': (a, b) => size(b) - size(a), 'size-asc': (a, b) => size(a) - size(b),
    };
    const draw = () => {
      const q = F.q.trim().toLowerCase();
      let list = works.map((w, i) => ({ w, i })).filter(({ w }) =>
        (!q || [w.title, w.medium, w.year, w.description].join(' ').toLowerCase().includes(q)) &&
        (!F.category || w.category === F.category) &&
        (!F.year || String(w.year) === F.year) &&
        (!F.exhibited || !!w.exhibited === (F.exhibited === 'yes')));
      if (SORT[F.sort]) list = list.slice().sort((a, b) => SORT[F.sort](a.w, b.w) || a.i - b.i);
      shown = list.map((x) => x.i);
      count.textContent = list.length === works.length ? `Works · ${works.length}` : `Works · ${list.length} of ${works.length}`;
      grid.classList.toggle('as-grid', F.view === 'grid');
      grid.classList.toggle('as-full', F.view === 'full');
      grid.scrollLeft = 0;
      fullNav.hidden = F.view !== 'full' || list.length < 2;
      grid.innerHTML = works.length
        ? (list.map(({ w, i }) => (F.view === 'full' ? fullHtml(w, i) : workHtml(w, i, F.view === 'grid'))).join('') || '<p class="ds-note" style="padding:0 3rem">No works match.</p>')
        : '<p class="ds-note" style="padding:0 3rem">No works in this catalogue at the moment.</p>';
      updatePos();
    };

    // --- Full view: one work per screen, moving sideways ---
    const fullNav = document.getElementById('full-nav');
    const posEl = document.getElementById('full-pos');
    const cards = () => grid.querySelectorAll('.work-card');
    const current = () => Math.round(grid.scrollLeft / Math.max(1, grid.clientWidth));
    function updatePos() {
      if (F.view === 'full') posEl.textContent = `${Math.min(current() + 1, cards().length)} / ${cards().length}`;
    }
    const go = (d) => {
      const n = cards().length;
      const to = Math.max(0, Math.min(n - 1, current() + d));
      grid.scrollTo({ left: to * grid.clientWidth, behavior: 'smooth' });
    };
    document.getElementById('full-prev').addEventListener('click', () => go(-1));
    document.getElementById('full-next').addEventListener('click', () => go(1));
    grid.addEventListener('scroll', () => updatePos(), { passive: true });
    // mouse wheel / trackpad: up-down moves between works (page scrolls on at the first/last work)
    let wheelLock = 0, wheelSum = 0;
    grid.addEventListener('wheel', (ev) => {
      if (F.view !== 'full' || Math.abs(ev.deltaX) > Math.abs(ev.deltaY)) return;
      const n = cards().length, i = current();
      if ((ev.deltaY > 0 && i >= n - 1) || (ev.deltaY < 0 && i <= 0)) return;
      ev.preventDefault();
      if (Date.now() < wheelLock) return;
      wheelSum += ev.deltaY;
      if (Math.abs(wheelSum) > 30) { go(wheelSum > 0 ? 1 : -1); wheelSum = 0; wheelLock = Date.now() + 650; }
    }, { passive: false });
    document.addEventListener('keydown', (ev) => {
      if (F.view !== 'full' || document.getElementById('viewer').classList.contains('open')) return;
      if (/input|select|textarea/i.test(ev.target.tagName)) return;
      if (ev.key === 'ArrowRight') { ev.preventDefault(); go(1); }
      if (ev.key === 'ArrowLeft') { ev.preventDefault(); go(-1); }
    });
    for (const [id, key] of [['f-q', 'q'], ['f-category', 'category'], ['f-year', 'year'], ['f-exhibited', 'exhibited'], ['f-sort', 'sort'], ['f-view', 'view']]) {
      const el = document.getElementById(id);
      if (el) el.addEventListener('input', () => { F[key] = el.value; draw(); });
    }
    draw();
    // the PDF always uses full-size images, one work per page
    pdfBtn.addEventListener('click', () => { if (F.view !== 'list') { const v = F.view; F.view = 'list'; draw(); F.view = v; } }, true);
    window.addEventListener('afterprint', () => { if (F.view !== 'list') draw(); });
  }

  // Details block shared by the Full view and the viewer
  const catLabel = (k) => (P.CATEGORIES.find((c) => c[0] === k) || [k, ''])[1];
  const field = (label, value) => (value ? `<div class="cat-viewer-field"><span class="label">${esc(label)}</span><p>${value}</p></div>` : '');
  function infoHtml(w, counter) {
    let price = '';
    if (w.price_on_request) price = 'Price on request';
    else if (w.price != null) price = P.fmtPrice(w.price);
    const subject = encodeURIComponent(`Inquiry: ${w.title}${w.year ? ', ' + w.year : ''}`);
    return `
          ${counter ? `<span class="label">${esc(counter)}</span>` : ''}
          <h2 class="cat-viewer-title">${esc(w.title)}</h2>
          <div class="cat-viewer-grid">
            ${field('Year', esc(w.year || ''))}
            ${field('Category', esc(catLabel(w.category)))}
          </div>
          ${field('Medium', esc((w.medium || '') + (w.framed ? ', framed' : '')))}
          ${field('Size', esc(P.fmtDims(w)))}
          ${price ? `<div class="cat-viewer-field"><span class="label">Price</span><p class="cat-viewer-price">${esc(price)}</p></div>` : ''}
          ${w.description ? field('About the work', esc(w.description)) : ''}
          <a class="cat-cover-email" href="mailto:daria.l.sh@gmail.com?subject=${subject}">Inquire about this work</a>`;
  }

  function fullHtml(w, i) {
    const img = (w.images || [])[0];
    return `
      <article class="work-card cat-full-card" data-i="${i}">
        <div class="cat-full-media">${img ? `<img src="${esc(imgUrl(img))}" class="work-cover" loading="lazy" alt="${esc(w.title)}" data-i="${i}" />` : '<div class="work-no-img"></div>'}</div>
        <div class="cat-viewer-info">${infoHtml(w)}</div>
      </article>`;
  }

  function workHtml(w, i, small) {
    const img0 = (w.images || [])[0];
    const img = img0 && small && !/^https?:/.test(img0) ? 'thumbs/' + img0 : img0;
    const dims = P.fmtDims(w);
    const sub = [w.year, dims].filter(Boolean).map(esc).join(' &nbsp;—&nbsp; ');
    let price = '';
    if (w.price_on_request) price = 'Price on request';
    else if (w.price != null) price = P.fmtPrice(w.price);
    return `
      <article class="work-card" data-i="${i}">
        <div class="work-foot">
          <h2 class="work-title">${esc(w.title)}</h2>
        </div>
        <div class="work-img-wrap">
          ${img ? `<img src="${esc(imgUrl(img))}" class="work-cover" loading="lazy" alt="${esc(w.title)}" data-i="${i}" />` : '<div class="work-no-img"></div>'}
        </div>
        <div class="work-overlay">
          ${sub ? `<p class="work-sub">${sub}</p>` : ''}
          ${w.medium ? `<p class="work-medium">${esc(w.medium)}${w.framed ? ', framed' : ''}</p>` : ''}
          ${price ? `<p class="work-price">${esc(price)}</p>` : ''}
          ${w.description ? `<p class="work-text">${esc(w.description)}</p>` : ''}
        </div>
      </article>`;
  }

  // --- PDF: load every image first, then the browser's print → Save as PDF ---
  pdfBtn.addEventListener('click', async () => {
    pdfBtn.disabled = true;
    const label = pdfBtn.textContent;
    pdfBtn.textContent = 'Preparing…';
    const imgs = [...document.querySelectorAll('img')];
    imgs.forEach((im) => { im.loading = 'eager'; });
    await Promise.all(imgs.map((im) => (im.complete && im.naturalWidth ? null
      : new Promise((res) => { im.addEventListener('load', res, { once: true }); im.addEventListener('error', res, { once: true }); }))));
    pdfBtn.textContent = label;
    pdfBtn.disabled = false;
    window.print();
  });

  // --- Viewer: a work's picture with its details, like the archive's work page; arrows go to the next work ---
  function bindViewer(works, cat) {
    const v = document.createElement('div');
    v.id = 'viewer';
    v.className = 'cat-viewer';
    v.setAttribute('role', 'dialog');
    v.setAttribute('aria-modal', 'true');
    v.innerHTML = `
      <button type="button" class="cat-viewer-close ds-btn" aria-label="Close">&#215;</button>
      <button type="button" class="cat-viewer-arrow prev ds-btn" aria-label="Previous work">&#8592;</button>
      <button type="button" class="cat-viewer-arrow next ds-btn" aria-label="Next work">&#8594;</button>
      <div class="cat-viewer-body"></div>`;
    document.body.appendChild(v);
    const body = v.querySelector('.cat-viewer-body');
    let pos = 0, img = 0;
    const render = () => {
      const i = shown[pos];
      const w = works[i];
      const imgs = w.images || [];
      img = Math.min(img, Math.max(0, imgs.length - 1));
      body.innerHTML = `
        <div class="cat-viewer-media">
          ${imgs.length ? `<img class="cat-viewer-img" src="${esc(imgUrl(imgs[img]))}" alt="${esc(w.title)}">` : '<div class="work-no-img"></div>'}
          ${imgs.length > 1 ? `<div class="cat-viewer-thumbs">${imgs.map((p, k) => `
            <button type="button" class="cat-viewer-thumb${k === img ? ' on' : ''}" data-img="${k}"><img src="${esc(imgUrl(/^https?:/.test(p) ? p : 'thumbs/' + p))}" alt=""></button>`).join('')}</div>` : ''}
        </div>
        <div class="cat-viewer-info">${infoHtml(w, `${pos + 1} / ${shown.length}`)}
        </div>`;
      v.querySelector('.prev').hidden = shown.length < 2;
      v.querySelector('.next').hidden = shown.length < 2;
      body.scrollTop = 0;
    };
    const open = (i) => {
      pos = Math.max(0, shown.indexOf(i));
      img = 0;
      render();
      v.classList.add('open');
      document.documentElement.style.overflow = 'hidden';
    };
    const close = () => { v.classList.remove('open'); document.documentElement.style.overflow = ''; };
    const step = (d) => { if (shown.length > 1) { pos = (pos + d + shown.length) % shown.length; img = 0; render(); } };
    root.addEventListener('click', (ev) => {
      const c = ev.target.closest('.work-cover');
      if (c) open(+c.dataset.i);
    });
    v.querySelector('.cat-viewer-close').addEventListener('click', close);
    v.querySelector('.prev').addEventListener('click', () => step(-1));
    v.querySelector('.next').addEventListener('click', () => step(1));
    body.addEventListener('click', (ev) => {
      const t = ev.target.closest('[data-img]');
      if (t) { img = +t.dataset.img; render(); }
    });
    // swipe on phones
    let x0 = null;
    v.addEventListener('touchstart', (ev) => { x0 = ev.touches[0].clientX; }, { passive: true });
    v.addEventListener('touchend', (ev) => {
      if (x0 == null) return;
      const dx = ev.changedTouches[0].clientX - x0;
      if (Math.abs(dx) > 60) step(dx < 0 ? 1 : -1);
      x0 = null;
    });
    document.addEventListener('keydown', (ev) => {
      if (!v.classList.contains('open')) return;
      if (ev.key === 'Escape') close();
      if (ev.key === 'ArrowLeft') step(-1);
      if (ev.key === 'ArrowRight') step(1);
    });
  }
})();
