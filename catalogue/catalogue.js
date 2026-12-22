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
      </div>
      ${cat.intro ? `
      <section class="cat-intro-section">
        <div class="section-head"><span class="label">Introduction</span></div>
        <div class="cat-intro"><p>${esc(cat.intro)}</p></div>
      </section>` : ''}
      <section id="works" class="cat-works">
        <div class="section-head"><span class="label">Works</span></div>
        <div class="works-grid">
          ${works.length ? works.map(workHtml).join('') : '<p class="ds-note" style="padding:0 3rem">No works in this catalogue at the moment.</p>'}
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
    bindLightbox(works);
  }

  function workHtml(w, i) {
    const img = (w.images || [])[0];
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

  // --- Lightbox (same structure as the homepage) ---
  function bindLightbox(works) {
    const lb = document.getElementById('lightbox');
    const media = document.getElementById('lb-media');
    const caption = document.getElementById('lb-caption');
    const counter = document.getElementById('lb-counter');
    let list = [], pos = 0;
    const show = () => {
      media.innerHTML = `<img src="${esc(imgUrl(list[pos].src))}" alt="">`;
      caption.textContent = list[pos].caption;
      counter.textContent = list.length > 1 ? `${pos + 1} / ${list.length}` : '';
      caption.style.color = 'rgba(0,0,0,0.75)';
      counter.style.color = 'rgba(0,0,0,0.55)';
    };
    root.addEventListener('click', (ev) => {
      const img = ev.target.closest('.work-cover');
      if (!img) return;
      const w = works[+img.dataset.i];
      list = (w.images || []).map((src) => ({ src, caption: [w.title, w.year].filter(Boolean).join(', ') }));
      pos = 0;
      show();
      lb.classList.add('open');
    });
    const close = () => lb.classList.remove('open');
    const step = (d) => { if (list.length) { pos = (pos + d + list.length) % list.length; show(); } };
    document.getElementById('lb-close').addEventListener('click', close);
    document.getElementById('lb-prev').addEventListener('click', () => step(-1));
    document.getElementById('lb-next').addEventListener('click', () => step(1));
    lb.addEventListener('click', (ev) => { if (ev.target === lb || ev.target.id === 'lb-bg') close(); });
    document.addEventListener('keydown', (ev) => {
      if (!lb.classList.contains('open')) return;
      if (ev.key === 'Escape') close();
      if (ev.key === 'ArrowLeft') step(-1);
      if (ev.key === 'ArrowRight') step(1);
    });
  }
})();
