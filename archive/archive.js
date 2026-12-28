/* =========================================
   DARIA SHOSHANI — PRIVATE ARCHIVE
   archive/archive.js
   Works, prices, sales, catalogues. Data in Supabase (owner only).
   ========================================= */
(function () {
  'use strict';

  const CFG = window.DS_SUPABASE || {};
  const P = window.DSPricing;
  const BUCKET = CFG.bucket || 'works';
  const app = document.getElementById('app');
  const navLinks = document.getElementById('nav-links');
  const modal = document.getElementById('modal');
  const modalBody = document.getElementById('modal-body');

  let sb = null;
  const S = {
    works: [], exhibitions: [], links: [], milestones: [], history: [],
    floors: new Map(), sales: [], catalogues: [], settingsRaw: {}, settings: P.mergeSettings({}),
  };
  const F = { q: '', category: '', status: '', exhibited: '', visibility: '', sort: 'order' };

  // ---------- helpers ----------
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (v) => (v === null || v === undefined || v === '' || isNaN(+v) ? null : +v);
  const today = () => new Date().toISOString().slice(0, 10);
  const byId = (list, id) => list.find((x) => x.id === id);
  const label = (pairs, key) => (pairs.find((p) => p[0] === key) || [key, key || ''])[1];
  const options = (pairs, sel) => pairs.map(([v, t]) => `<option value="${esc(v)}"${v === sel ? ' selected' : ''}>${esc(t)}</option>`).join('');
  const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
  const yearOf = (d) => (d ? String(d).slice(0, 4) : '—');

  function publicUrl(path) {
    if (!path) return '';
    if (/^https?:/.test(path)) return path;
    return `${CFG.url}/storage/v1/object/public/${BUCKET}/${path.split('/').map(encodeURIComponent).join('/')}`;
  }
  const thumbUrl = (path) => publicUrl(path && !/^https?:/.test(path) ? 'thumbs/' + path : path);

  let toastTimer;
  function toast(msg, ms) {
    const t = document.getElementById('ds-toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), ms || 2600);
  }

  async function q(promise) {
    const { data, error } = await promise;
    if (error) { console.error(error); toast('Error: ' + error.message, 5000); throw error; }
    return data;
  }

  async function fetchAll(table, select, order) {
    const out = [];
    for (let from = 0; ; from += 1000) {
      let req = sb.from(table).select(select || '*').range(from, from + 999);
      if (order) req = req.order(order, { ascending: true, nullsFirst: true });
      const rows = await q(req);
      out.push(...rows);
      if (rows.length < 1000) return out;
    }
  }

  function openModal(html) { modalBody.innerHTML = html; modal.classList.add('open'); document.body.style.overflow = 'hidden'; }
  function closeModal() { modal.classList.remove('open'); modalBody.innerHTML = ''; document.body.style.overflow = ''; }
  document.getElementById('modal-close').addEventListener('click', closeModal);
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && modal.classList.contains('open')) closeModal(); });

  // ---------- images: resize in the browser before upload ----------
  function loadImage(blob) {
    return new Promise((res, rej) => {
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); res(img); };
      img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('Could not read image')); };
      img.src = url;
    });
  }
  async function toJpeg(img, max, quality) {
    const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * s);
    c.height = Math.round(img.naturalHeight * s);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return new Promise((res) => c.toBlob(res, 'image/jpeg', quality));
  }
  /** Uploads one image (+ a 600px thumbnail). Returns the storage path. */
  async function uploadImage(file) {
    const img = await loadImage(file);
    const [main, thumb] = await Promise.all([toJpeg(img, 2000, 0.86), toJpeg(img, 600, 0.82)]);
    const id = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2)).replace(/-/g, '');
    const path = `${id}.jpg`;
    const opts = { contentType: 'image/jpeg', cacheControl: '31536000', upsert: false };
    await q(sb.storage.from(BUCKET).upload(path, main, opts));
    await q(sb.storage.from(BUCKET).upload('thumbs/' + path, thumb, opts));
    return path;
  }
  /** Deletes image files, except ones another work still uses (duplicates share photos). */
  async function removeImages(paths, skipWorkId) {
    const inUse = new Set(S.works.filter((x) => x.id !== skipWorkId).flatMap((x) => x.images || []));
    const own = paths.filter((p) => p && !/^https?:/.test(p) && !inUse.has(p));
    if (own.length) await sb.storage.from(BUCKET).remove(own.concat(own.map((p) => 'thumbs/' + p)));
  }

  // ---------- data ----------
  async function loadAll() {
    const [works, exhibitions, links, milestones, history, sales, catalogues, settings] = await Promise.all([
      fetchAll('works', '*', 'sort_order'),
      fetchAll('exhibitions', '*', 'date'),
      fetchAll('work_exhibitions'),
      fetchAll('milestones', '*', 'date'),
      fetchAll('price_history', 'id,work_id,date,price,reason', 'date'),
      fetchAll('sales', '*', 'date'),
      fetchAll('catalogues', '*', 'created_at'),
      q(sb.from('settings').select('data').eq('id', 1).maybeSingle()),
    ]);
    Object.assign(S, { works, exhibitions, links, milestones, history, sales, catalogues });
    S.exhibitions.sort((a, b) => String(b.date || '9999').localeCompare(String(a.date || '9999')));
    S.sales.reverse();
    S.catalogues.reverse();
    S.settingsRaw = (settings && settings.data) || {};
    S.settings = P.mergeSettings(S.settingsRaw);
    rebuildFloors();
  }

  // "Never lower" floor = highest price recorded for the work, except:
  //  - 'Duplicated' rows (a copy inherits nothing; older versions wrote these)
  //  - rows before the latest RESET (the size or details were corrected, so the old price no longer applies)
  const RESET = 'Size or details changed';
  const DETAIL_KEYS = ['category', 'medium', 'height', 'width', 'depth', 'parts', 'framed', 'production_cost'];
  const detailsChanged = (a, b) => DETAIL_KEYS.some((k) => String(a[k] == null ? '' : a[k]) !== String(b[k] == null ? '' : b[k]));
  function rebuildFloors() {
    S.floors = new Map();
    const rows = S.history.filter((h) => h.reason !== 'Duplicated')
      .slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));
    for (const h of rows) {
      const cur = S.floors.get(h.work_id);
      if (h.reason === RESET || cur == null || +h.price > cur) S.floors.set(h.work_id, +h.price);
    }
  }

  const exhibitionsOf = (workId) => S.links.filter((l) => l.work_id === workId)
    .map((l) => byId(S.exhibitions, l.exhibition_id)).filter(Boolean);

  function priceFor(w, overrides) {
    return P.computePrice(w, {
      settings: S.settings,
      milestones: S.milestones,
      exhibitions: overrides && overrides.exhibitions ? overrides.exhibitions : exhibitionsOf(w.id),
      floor: w.id && !(overrides && overrides.noFloor) ? S.floors.get(w.id) : null,
    });
  }

  /** Recompute current_price for works; write changes + price history. */
  async function recalc(ids, reason) {
    const targets = ids ? S.works.filter((w) => ids.includes(w.id)) : S.works;
    const changed = [];
    for (const w of targets) {
      const r = priceFor(w);
      const next = r.final;
      if (next !== num(w.current_price)) changed.push([w, next]);
    }
    for (let i = 0; i < changed.length; i += 10) {
      await Promise.all(changed.slice(i, i + 10).map(async ([w, next]) => {
        await q(sb.from('works').update({ current_price: next, updated_at: new Date().toISOString() }).eq('id', w.id));
        w.current_price = next;
        if (next != null) {
          const row = await q(sb.from('price_history').insert({ work_id: w.id, price: next, reason }).select().single());
          S.history.push(row);
        }
      }));
    }
    rebuildFloors();
    return changed.length;
  }

  // ---------- auth ----------
  async function init() {
    if (!CFG.url || !CFG.anonKey || !window.supabase) {
      app.innerHTML = `<section><div class="section-head"><span class="label">Archive</span></div>
        <p class="ds-note">The archive is not connected yet. Fill in <em>shared/supabase-config.js</em> — see <em>tools/supabase/README.md</em>.</p></section>`;
      return;
    }
    sb = window.supabase.createClient(CFG.url, CFG.anonKey, { auth: { persistSession: true } });
    const { data } = await sb.auth.getSession();
    if (data.session) await enter();
    else renderLogin();
  }

  function renderLogin(msg) {
    navLinks.hidden = true;
    app.innerHTML = `
      <section class="ds-login">
        <form id="login-form" autocomplete="on">
          <span class="label">Archive</span>
          <div class="ds-field"><span class="label">Email</span><input type="email" name="email" autocomplete="username" required></div>
          <div class="ds-field"><span class="label">Password</span><input type="password" name="password" autocomplete="current-password" required></div>
          <div class="ds-actions"><button class="ds-btn" type="submit">Enter</button></div>
          ${msg ? `<p class="ds-note">${esc(msg)}</p>` : ''}
        </form>
      </section>`;
    document.getElementById('login-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const fd = new FormData(ev.target);
      const btn = ev.target.querySelector('button');
      btn.disabled = true;
      const { error } = await sb.auth.signInWithPassword({ email: String(fd.get('email')).trim(), password: fd.get('password') });
      if (error) {
        btn.disabled = false;
        const code = error.code || '';
        renderLogin(code === 'invalid_credentials' ? 'Wrong email or password.'
          : code === 'email_not_confirmed' ? 'This email is not confirmed yet. Confirm the user in Supabase (Authentication → Users).'
          : `Login failed: ${error.message || code || 'unknown error'}`);
        return;
      }
      await enter();
    });
  }

  async function enter() {
    const { data: owner } = await sb.rpc('is_owner');
    if (!owner) {
      await sb.auth.signOut();
      renderLogin('This account has no access to the archive.');
      return;
    }
    app.innerHTML = '<div class="cat-empty"><span class="label">Loading archive…</span></div>';
    await loadAll();
    navLinks.hidden = false;
    route();
  }

  async function logout() {
    await sb.auth.signOut();
    location.hash = '';
    renderLogin();
  }

  // ---------- router ----------
  window.addEventListener('hashchange', () => { if (!navLinks.hidden) route(); });

  function route() {
    closeModal();
    const [view, id] = (location.hash.slice(1) || 'works').split('/');
    document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('active',
      a.dataset.nav === view || (a.dataset.nav === 'works' && (view === 'work' || view === 'new')) ||
      (a.dataset.nav === 'catalogues' && view === 'catalogue') || (a.dataset.nav === 'settings' && view === 'import')));
    window.scrollTo(0, 0);
    if (view === 'work' && id) return renderWork(byId(S.works, id));
    if (view === 'new') return renderWork(null);
    if (view === 'sold') return renderSold();
    if (view === 'catalogues') return renderCatalogues();
    if (view === 'catalogue') return renderCatalogueEditor(id === 'new' ? null : byId(S.catalogues, id));
    if (view === 'settings') return renderSettings();
    if (view === 'import') return renderImport();
    return renderWorks();
  }

  // =========================================
  // WORKS
  // =========================================
  function statusTag(w) {
    const tags = [];
    if (w.hidden) tags.push('Hidden');
    if (w.status !== 'available') tags.push(label(P.STATUSES, w.status));
    if (w.price_on_request) tags.push('Price on request');
    else if (w.current_price == null && !GONE.includes(w.status)) tags.push('Price TBD');
    return tags.map((t) => `<span class="ds-tag">${esc(t)}</span>`).join('');
  }

  function filteredWorks() {
    const qs = F.q.trim().toLowerCase();
    let list = S.works.filter((w) => {
      if (qs && !`${w.title} ${w.medium || ''} ${w.year || ''} ${w.location || ''}`.toLowerCase().includes(qs)) return false;
      if (F.category && w.category !== F.category) return false;
      if (F.status && w.status !== F.status) return false;
      const ex = S.links.some((l) => l.work_id === w.id);
      if (F.exhibited === 'yes' && !ex) return false;
      if (F.exhibited === 'no' && ex) return false;
      if (F.visibility === 'hidden' && !w.hidden) return false;
      if (F.visibility === 'visible' && w.hidden) return false;
      return true;
    });
    const by = {
      order: (a, b) => a.sort_order - b.sort_order,
      newest: (a, b) => (b.year || 0) - (a.year || 0) || a.sort_order - b.sort_order,
      oldest: (a, b) => (a.year || 0) - (b.year || 0) || a.sort_order - b.sort_order,
      title: (a, b) => a.title.localeCompare(b.title),
      price: (a, b) => (num(b.current_price) || 0) - (num(a.current_price) || 0),
      added: (a, b) => String(b.created_at).localeCompare(String(a.created_at)),
    }[F.sort] || (() => 0);
    return list.sort(by);
  }

  function renderWorks() {
    if (!S.works.length) {
      app.innerHTML = `<section>
        <div class="section-head"><span class="label">Works</span></div>
        <div class="ds-actions">
          <a class="ds-btn" href="#new">Add a work</a>
          <a class="ds-btn muted" href="#import">Import the March 2026 catalogue</a>
        </div></section>`;
      return;
    }
    app.innerHTML = `
      <section>
        <div class="section-head"><span class="label" id="works-count"></span></div>
        <div class="ds-toolbar">
          <label class="ds-field grow"><span class="label">Search</span><input type="text" id="f-q" value="${esc(F.q)}" placeholder="Title, medium, year, location"></label>
          <label class="ds-field"><span class="label">Category</span><select id="f-category"><option value="">All</option>${options(P.CATEGORIES, F.category)}</select></label>
          <label class="ds-field"><span class="label">Status</span><select id="f-status"><option value="">All</option>${options(P.STATUSES, F.status)}</select></label>
          <label class="ds-field"><span class="label">Exhibited</span><select id="f-exhibited">${options([['', 'All'], ['yes', 'Exhibited'], ['no', 'Not exhibited']], F.exhibited)}</select></label>
          <label class="ds-field"><span class="label">Visibility</span><select id="f-visibility">${options([['', 'All'], ['visible', 'Visible'], ['hidden', 'Hidden only']], F.visibility)}</select></label>
          <label class="ds-field"><span class="label">Order</span><select id="f-sort">${options([['order', 'Catalogue order'], ['newest', 'Newest first'], ['oldest', 'Oldest first'], ['title', 'Title'], ['price', 'Price'], ['added', 'Recently added']], F.sort)}</select></label>
          <a class="ds-btn" href="#new">+ Add work</a>
        </div>
        <div class="ds-works" id="works-grid"></div>
      </section>`;
    const draw = () => {
      const list = filteredWorks();
      const avail = list.filter((w) => w.status === 'available' && !w.hidden);
      const total = avail.reduce((t, w) => t + (num(w.current_price) || 0), 0);
      document.getElementById('works-count').textContent =
        `${list.length} works · ${avail.length} available · ${P.fmtPrice(total)}`;
      document.getElementById('works-grid').innerHTML = list.map((w) => {
        const img = (w.images || [])[0];
        return `<a class="ds-card" href="#work/${w.id}">
          <div class="ds-card-img${img ? '' : ' empty'}">${img ? `<img src="${esc(thumbUrl(img))}" loading="lazy" alt="">` : ''}</div>
          <div class="ds-card-title">${esc(w.title)}</div>
          <div class="ds-card-sub">${esc([w.year, P.fmtDims(w), w.medium].filter(Boolean).join(' — '))}</div>
          <div class="ds-card-price">${w.current_price != null && !w.price_on_request ? esc(P.fmtPrice(w.current_price)) : ''}</div>
          <div>${statusTag(w)}</div>
        </a>`;
      }).join('') || '<p class="ds-note">No works match.</p>';
    };
    const bind = (id, key) => document.getElementById(id).addEventListener('input', (ev) => { F[key] = ev.target.value; draw(); });
    bind('f-q', 'q'); bind('f-category', 'category'); bind('f-status', 'status');
    bind('f-exhibited', 'exhibited'); bind('f-visibility', 'visibility'); bind('f-sort', 'sort');
    draw();
  }

  // ---------- one work ----------
  function renderWork(w) {
    if (!w && location.hash.startsWith('#work/')) { app.innerHTML = '<section><p class="ds-note">Work not found.</p></section>'; return; }
    const isNew = !w;
    const d = w ? Object.assign({}, w) : {
      title: '', year: new Date().getFullYear(), category: 'paper', medium: '', height: null, width: null, depth: null,
      parts: 1, dims_note: '', framed: false, location: '', images: [], description: '', notes: '',
      status: 'available', hidden: false, base_price: null, base_source: 'formula', base_date: today(),
      production_cost: 0, price_override: null, price_on_request: false, sort_order: 0,
    };
    let images = (d.images || []).slice();
    const newFiles = [];         // { file, url }
    const removed = [];
    let linked = new Set(w ? S.links.filter((l) => l.work_id === w.id).map((l) => l.exhibition_id) : []);
    const history = w ? S.history.filter((h) => h.work_id === w.id).slice().reverse() : [];
    const sales = w ? S.sales.filter((s) => s.work_id === w.id) : [];

    app.innerHTML = `
      <section>
        <div class="section-head"><span class="label"><a href="#works">Works</a> &nbsp;/&nbsp; ${isNew ? 'New work' : esc(d.title)}</span></div>
        <form class="ds-work-layout" id="work-form" autocomplete="off">
          <div class="ds-work-media">
            <div id="media-main"></div>
            <div class="ds-thumbs" id="media-thumbs"></div>
            <label class="ds-btn small" style="cursor:pointer">+ Add images<input type="file" id="img-input" accept="image/*" multiple hidden></label>
          </div>

          <div class="ds-work-fields">
            <div class="ds-block">
              <h3 class="cv-category">Work</h3>
              <label class="ds-field"><span class="label">Title</span><input type="text" name="title" value="${esc(d.title)}" required></label>
              <div class="ds-grid-3">
                <label class="ds-field"><span class="label">Year</span><input type="number" name="year" value="${esc(d.year)}"></label>
                <label class="ds-field"><span class="label">Category</span><select name="category">${options(P.CATEGORIES, d.category)}</select></label>
                <label class="ds-field"><span class="label">Location</span><input type="text" name="location" value="${esc(d.location)}" placeholder="Vienna"></label>
              </div>
              <label class="ds-field"><span class="label">Medium</span><input type="text" name="medium" value="${esc(d.medium)}" placeholder="Gouache on paper"></label>
              <div class="ds-grid-4">
                <label class="ds-field"><span class="label">Height cm</span><input type="number" step="0.1" name="height" value="${esc(d.height)}"></label>
                <label class="ds-field"><span class="label">Width cm</span><input type="number" step="0.1" name="width" value="${esc(d.width)}"></label>
                <label class="ds-field"><span class="label">Depth cm</span><input type="number" step="0.1" name="depth" value="${esc(d.depth)}"></label>
                <label class="ds-field"><span class="label">Parts</span><input type="number" min="1" name="parts" value="${esc(d.parts || 1)}"></label>
              </div>
              <div class="ds-actions" id="paper-sizes"${d.category === 'paper' ? '' : ' hidden'}>
                <span class="label">Paper size</span>
                ${[['A5', 21, 14.8], ['A4', 29.7, 21], ['A3', 42, 29.7], ['A2', 59.4, 42]].map(([n, h, wd]) => `<button type="button" class="ds-btn small" data-size="${h},${wd}">${n}</button>`).join('')}
                <button type="button" class="ds-btn small muted" data-size="swap" title="Swap height and width">Landscape ⇄</button>
              </div>
              <label class="ds-field"><span class="label">Dimensions as written (optional — shown instead of the sizes above)</span><input type="text" name="dims_note" value="${esc(d.dims_note)}" placeholder="e.g. Triptych, 22×21 cm each"></label>
              <label class="ds-check"><input type="checkbox" name="framed"${d.framed ? ' checked' : ''}> Framed</label>
            </div>

            <div class="ds-block">
              <h3 class="cv-category">Price</h3>
              <div class="ds-price-big" id="price-big"></div>
              <ul class="ds-price-lines" id="price-lines"></ul>
              <div class="ds-grid-2">
                <label class="ds-field"><span class="label">Base</span>
                  <select name="base_source">
                    ${options([['formula', 'Formula (size × medium)'], ['manual', 'A base price I set'], ...(d.base_source === 'march2026' ? [['march2026', 'March 2026 catalogue']] : [])], d.base_source)}
                  </select></label>
                <label class="ds-field" id="base-price-field"><span class="label">Base price €</span><input type="number" name="base_price" value="${esc(d.base_price)}"></label>
                <label class="ds-field" id="prod-field"><span class="label">Production cost €</span><input type="number" name="production_cost" value="${esc(d.production_cost || '')}" placeholder="Materials, casting, fabrication"></label>
                <label class="ds-field"><span class="label">My own price € (overrides)</span><input type="number" name="price_override" value="${esc(d.price_override)}" placeholder="Leave empty to use the suggestion"></label>
              </div>
              <label class="ds-check"><input type="checkbox" name="price_on_request"${d.price_on_request ? ' checked' : ''}> Price on request (no price shown in catalogues)</label>
            </div>

            <div class="ds-block">
              <h3 class="cv-category">Exhibited</h3>
              <ul class="ds-rows check" id="ex-list"></ul>
              <button type="button" class="ds-btn small" id="ex-add">+ Add exhibition</button>
            </div>

            <div class="ds-block">
              <h3 class="cv-category">Status</h3>
              <div class="ds-grid-2">
                <label class="ds-field"><span class="label">Status</span><select name="status">${options(P.STATUSES, d.status)}</select></label>
                <label class="ds-check" style="align-self:end"><input type="checkbox" name="hidden"${d.hidden ? ' checked' : ''}> Hidden — only you can see it</label>
              </div>
            </div>

            <div class="ds-block">
              <h3 class="cv-category">Texts</h3>
              <label class="ds-field"><span class="label">Text (shown in catalogues)</span><textarea name="description" rows="4">${esc(d.description)}</textarea></label>
              <label class="ds-field"><span class="label">Private notes</span><textarea name="notes" rows="3">${esc(d.notes)}</textarea></label>
            </div>

            <div class="ds-actions">
              <button class="ds-btn" type="submit" id="save-btn">Save</button>
              ${!isNew && !GONE.includes(d.status) ? '<button class="ds-btn" type="button" id="sold-btn">Sold / gifted / traded</button>' : ''}
              ${!isNew ? '<button class="ds-btn" type="button" id="dup-btn">Duplicate</button>' : ''}
              ${!isNew ? '<button class="ds-btn muted" type="button" id="delete-btn">Delete</button>' : ''}
              <a class="ds-btn muted" href="#works">Back</a>
            </div>

            ${sales.length ? `<div class="ds-block"><h3 class="cv-category">Sold / gifted / traded</h3><ul class="ds-rows">${sales.map(saleRow).join('')}</ul></div>` : ''}
            ${history.length ? `<div class="ds-block"><h3 class="cv-category">Price history</h3><ul class="ds-rows">${history.map((h) => `
              <li><span class="cv-year">${esc(fmtDate(h.date))}</span><div>${esc(P.fmtPrice(h.price))} <span class="muted">— ${esc(h.reason || '')}</span></div><span></span></li>`).join('')}</ul></div>` : ''}
          </div>
        </form>
      </section>`;

    const form = document.getElementById('work-form');

    // media
    const drawMedia = () => {
      const all = images.map((p) => ({ key: p, url: publicUrl(p), thumb: thumbUrl(p) }))
        .concat(newFiles.map((f) => ({ key: f.url, url: f.url, thumb: f.url })));
      document.getElementById('media-main').innerHTML = all.length
        ? `<img class="ds-main-img" src="${esc(all[0].url)}" alt="">` : '<div class="ds-card-img empty" style="max-width:36rem"></div>';
      document.getElementById('media-thumbs').innerHTML = all.map((m, i) => `
        <div class="ds-thumb${i === 0 ? ' cover' : ''}" data-key="${esc(m.key)}">
          <img src="${esc(m.thumb)}" alt="" title="Make this the main image">
          <button type="button" class="ds-btn small muted" data-remove>Remove</button>
        </div>`).join('');
    };
    document.getElementById('media-thumbs').addEventListener('click', (ev) => {
      const box = ev.target.closest('.ds-thumb');
      if (!box) return;
      const key = box.dataset.key;
      const iImg = images.indexOf(key);
      const iNew = newFiles.findIndex((f) => f.url === key);
      if (ev.target.closest('[data-remove]')) {
        if (iImg >= 0) removed.push(...images.splice(iImg, 1));
        if (iNew >= 0) newFiles.splice(iNew, 1);
      } else if (iImg > 0) {
        images.unshift(images.splice(iImg, 1)[0]);
      } else if (iNew >= 0) {
        toast('Save first, then choose the main image');
      }
      drawMedia();
    });
    document.getElementById('img-input').addEventListener('change', (ev) => {
      for (const file of ev.target.files) newFiles.push({ file, url: URL.createObjectURL(file) });
      ev.target.value = '';
      drawMedia();
    });
    drawMedia();

    // exhibitions
    const drawEx = () => {
      document.getElementById('ex-list').innerHTML = S.exhibitions.map((e) => `
        <li><input type="checkbox" data-ex="${e.id}"${linked.has(e.id) ? ' checked' : ''}>
          <span class="cv-year">${esc(e.date ? yearOf(e.date) : 'Upcoming')}</span>
          <div>${esc(e.title)}<span class="muted">${esc([e.venue, e.city].filter(Boolean).map((x) => ', ' + x).join(''))} — ${esc(label(P.EXHIBITION_KINDS, e.kind))}</span></div></li>`).join('')
        || '<li><div class="muted">No exhibitions yet.</div></li>';
    };
    document.getElementById('ex-list').addEventListener('click', (ev) => {
      const li = ev.target.closest('li');
      const cb = li && li.querySelector('[data-ex]');
      if (!cb) return;
      if (ev.target !== cb) cb.checked = !cb.checked;
      cb.checked ? linked.add(cb.dataset.ex) : linked.delete(cb.dataset.ex);
      updatePrice();
    });
    document.getElementById('ex-add').addEventListener('click', () => exhibitionModal(null, (e) => { linked.add(e.id); drawEx(); updatePrice(); }));
    drawEx();

    // live price
    const read = () => {
      const fd = new FormData(form);
      const o = Object.assign({}, d);
      for (const k of ['title', 'medium', 'dims_note', 'location', 'description', 'notes', 'category', 'status', 'base_source']) o[k] = (fd.get(k) || '').trim();
      for (const k of ['year', 'height', 'width', 'depth', 'base_price', 'production_cost', 'price_override']) o[k] = num(fd.get(k));
      o.parts = Math.max(1, num(fd.get('parts')) || 1);
      o.production_cost = o.production_cost || 0;
      for (const k of ['framed', 'hidden', 'price_on_request']) o[k] = fd.get(k) === 'on';
      return o;
    };
    const updatePrice = () => {
      const o = read();
      const manualBase = o.base_source !== 'formula';
      document.getElementById('base-price-field').style.display = manualBase ? '' : 'none';
      document.getElementById('prod-field').style.display = !manualBase && ['sculpture', 'installation'].includes(o.category) ? '' : 'none';
      if (o.base_source === 'manual' && (d.base_source !== 'manual' || o.base_price !== num(d.base_price))) o.base_date = today();
      if (o.base_source === 'formula' && d.base_source !== 'formula') o.base_date = today();
      const r = priceFor(o, { exhibitions: S.exhibitions.filter((e) => linked.has(e.id)), noFloor: !isNew && detailsChanged(o, d) });
      document.getElementById('price-big').textContent = o.price_on_request ? 'Price on request'
        : r.final != null ? P.fmtPrice(r.final) : 'Price TBD';
      const suggestion = r.isOverride && r.suggested != null ? [`Suggested: ${P.fmtPrice(r.suggested)}`] : [];
      document.getElementById('price-lines').innerHTML = r.lines.concat(suggestion).map((l) => `<li>${esc(l)}</li>`).join('');
    };
    form.addEventListener('input', updatePrice);
    // "Dimensions as written" is shown instead of the numbers, so a stale one
    // (e.g. copied by Duplicate) would hide a new size: clear it when the size changes.
    const clearStaleNote = () => {
      const note = form.elements.dims_note;
      if (note.value.trim()) { note.value = ''; toast('Cleared “Dimensions as written” so the new size is shown', 3500); }
    };
    ['height', 'width', 'depth'].forEach((n) => form.elements[n].addEventListener('change', clearStaleNote));
    // A-size buttons for works on paper (portrait; "Landscape" swaps)
    const sizes = document.getElementById('paper-sizes');
    form.elements.category.addEventListener('change', () => { sizes.hidden = form.elements.category.value !== 'paper'; });
    sizes.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-size]');
      if (!b) return;
      const H = form.elements.height, W = form.elements.width;
      clearStaleNote();
      if (b.dataset.size === 'swap') [H.value, W.value] = [W.value, H.value];
      else {
        const [h, wd] = b.dataset.size.split(',');
        const landscape = num(W.value) > num(H.value);
        [H.value, W.value] = landscape ? [wd, h] : [h, wd];
      }
      updatePrice();
    });
    updatePrice();

    // save
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const btn = document.getElementById('save-btn');
      btn.disabled = true;
      btn.textContent = 'Saving…';
      try {
        const o = read();
        const resetFloor = !isNew && detailsChanged(o, d);
        if (!o.title) throw new Error('A title is needed');
        if (o.base_source === 'manual' && o.base_price == null) throw new Error('Enter the base price, or choose Formula');
        const baseChanged = o.base_source !== d.base_source || (o.base_source === 'manual' && o.base_price !== num(d.base_price));
        if (baseChanged && o.base_source !== 'march2026') o.base_date = today();
        if (o.base_source === 'formula') o.base_price = null;
        for (let i = 0; i < newFiles.length; i++) {
          btn.textContent = `Uploading ${i + 1}/${newFiles.length}…`;
          images.push(await uploadImage(newFiles[i].file));
        }
        newFiles.length = 0;
        const row = {
          title: o.title, year: o.year, category: o.category, medium: o.medium || null,
          height: o.height, width: o.width, depth: o.depth, parts: o.parts, dims_note: o.dims_note || null,
          framed: o.framed, location: o.location || null, images, description: o.description || null,
          notes: o.notes || null, status: o.status, hidden: o.hidden, base_price: o.base_price,
          base_source: o.base_source, base_date: o.base_date, production_cost: o.production_cost,
          price_override: o.price_override, price_on_request: o.price_on_request,
          updated_at: new Date().toISOString(),
        };
        let saved;
        if (isNew) {
          row.sort_order = S.works.reduce((m, x) => Math.max(m, x.sort_order || 0), 0) + 1;
          saved = await q(sb.from('works').insert(row).select().single());
          S.works.push(saved);
        } else {
          saved = await q(sb.from('works').update(row).eq('id', w.id).select().single());
          Object.assign(w, saved);
          saved = w;
        }
        const before = new Set(S.links.filter((l) => l.work_id === saved.id).map((l) => l.exhibition_id));
        const add = [...linked].filter((x) => !before.has(x));
        const del = [...before].filter((x) => !linked.has(x));
        if (add.length) await q(sb.from('work_exhibitions').insert(add.map((exhibition_id) => ({ work_id: saved.id, exhibition_id }))));
        if (del.length) await q(sb.from('work_exhibitions').delete().eq('work_id', saved.id).in('exhibition_id', del));
        S.links = S.links.filter((l) => !(l.work_id === saved.id && del.includes(l.exhibition_id)))
          .concat(add.map((exhibition_id) => ({ work_id: saved.id, exhibition_id })));
        if (removed.length) await removeImages(removed);
        if (resetFloor) {
          // corrected size/details: price starts fresh from the new details
          const next = priceFor(saved, { noFloor: true }).final;
          await q(sb.from('works').update({ current_price: next }).eq('id', saved.id));
          saved.current_price = next;
          if (next != null) S.history.push(await q(sb.from('price_history').insert({ work_id: saved.id, price: next, reason: RESET }).select().single()));
          rebuildFloors();
        } else {
          await recalc([saved.id], isNew ? 'Added' : 'Edited');
        }
        toast('Saved');
        if (isNew) location.hash = '#work/' + saved.id; else renderWork(saved);
      } catch (e) {
        toast(e.message || 'Could not save', 4000);
        btn.disabled = false;
        btn.textContent = 'Save';
      }
    });

    const soldBtn = document.getElementById('sold-btn');
    if (soldBtn) soldBtn.addEventListener('click', () => saleModal(w, null));
    form.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-sale-edit]');
      if (b) saleModal(null, byId(S.sales, b.dataset.saleEdit));
    });
    const dupBtn = document.getElementById('dup-btn');
    if (dupBtn) dupBtn.addEventListener('click', async () => {
      if (!confirm(`Make a copy of “${w.title}”? It gets the same photos, details, exhibitions and price. Sales are not copied.`)) return;
      dupBtn.disabled = true;
      try {
        const row = {};
        for (const k of ['title', 'year', 'category', 'medium', 'height', 'width', 'depth', 'parts', 'dims_note',
          'framed', 'location', 'images', 'description', 'notes', 'status', 'hidden', 'base_price', 'base_source',
          'base_date', 'production_cost', 'price_override', 'price_on_request', 'current_price', 'sort_order']) row[k] = w[k];
        if (GONE.includes(row.status)) row.status = 'available';
        const copy = await q(sb.from('works').insert(row).select().single());
        S.works.push(copy);
        const exIds = S.links.filter((l) => l.work_id === w.id).map((l) => l.exhibition_id);
        if (exIds.length) {
          const rows = exIds.map((exhibition_id) => ({ work_id: copy.id, exhibition_id }));
          await q(sb.from('work_exhibitions').insert(rows));
          S.links.push(...rows);
        }
        rebuildFloors();
        toast('Copy made — you are now editing the copy');
        location.hash = '#work/' + copy.id;
      } catch (e) {
        toast(e.message || 'Could not duplicate', 4000);
        dupBtn.disabled = false;
      }
    });
    const delBtn = document.getElementById('delete-btn');
    if (delBtn) delBtn.addEventListener('click', async () => {
      if (!confirm(`Delete “${w.title}” and its images? Sales records are kept.`)) return;
      await q(sb.from('works').delete().eq('id', w.id));
      await removeImages(w.images || [], w.id);
      S.works = S.works.filter((x) => x.id !== w.id);
      S.links = S.links.filter((l) => l.work_id !== w.id);
      S.history = S.history.filter((h) => h.work_id !== w.id);
      toast('Deleted');
      location.hash = '#works';
    });
  }

  // ---------- exhibition modal ----------
  function exhibitionModal(e, done) {
    const d = e || { title: '', venue: '', city: '', date: '', kind: 'group' };
    openModal(`
      <span class="label">${e ? 'Edit exhibition' : 'New exhibition'}</span>
      <form id="ex-form" class="ds-block">
        <label class="ds-field"><span class="label">Title</span><input type="text" name="title" value="${esc(d.title)}" required></label>
        <div class="ds-grid-2">
          <label class="ds-field"><span class="label">Venue</span><input type="text" name="venue" value="${esc(d.venue)}"></label>
          <label class="ds-field"><span class="label">City</span><input type="text" name="city" value="${esc(d.city)}"></label>
          <label class="ds-field"><span class="label">Opening date (empty = upcoming)</span><input type="date" name="date" value="${esc(d.date || '')}"></label>
          <label class="ds-field"><span class="label">Kind</span><select name="kind">${options(P.EXHIBITION_KINDS, d.kind)}</select></label>
        </div>
        <p class="ds-note">Works shown in an exhibition after their price was set go up by the exhibition bonus in Settings.</p>
        <div class="ds-actions"><button class="ds-btn" type="submit">Save</button></div>
      </form>`);
    document.getElementById('ex-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const fd = new FormData(ev.target);
      const row = { title: fd.get('title').trim(), venue: fd.get('venue').trim() || null, city: fd.get('city').trim() || null, date: fd.get('date') || null, kind: fd.get('kind') };
      let saved;
      if (e) { saved = await q(sb.from('exhibitions').update(row).eq('id', e.id).select().single()); Object.assign(e, saved); saved = e; }
      else { saved = await q(sb.from('exhibitions').insert(row).select().single()); S.exhibitions.unshift(saved); }
      closeModal();
      done && done(saved);
    });
  }

  // =========================================
  // SALES
  // =========================================
  // A sales row is a sale, a gift or a trade (column `kind`).
  const KINDS = [['sale', 'Sold'], ['gift', 'Gifted'], ['trade', 'Traded']];
  const KIND_STATUS = { sale: 'sold', gift: 'gifted', trade: 'traded' };
  const GONE = ['sold', 'gifted', 'traded'];
  const kindOf = (s) => s.kind || 'sale';

  function saleRow(s) {
    const net = s.commission_pct ? ` <span class="muted">(${esc(s.commission_pct)}% commission → ${esc(P.fmtPrice(s.price * (1 - s.commission_pct / 100), s.currency))})</span>` : '';
    return `<li><span class="cv-year">${esc(fmtDate(s.date))}</span>
      <div><a href="${s.work_id ? '#work/' + s.work_id : '#sold'}">${esc(s.work_title || 'Untitled')}</a>${kindOf(s) === 'sale' ? ' — ' + esc(P.fmtPrice(s.price, s.currency)) + net
          : ` — ${esc(label(KINDS, kindOf(s)))}${s.price != null ? ` <span class="muted">(value ${esc(P.fmtPrice(s.price, s.currency))})</span>` : ''}`}
        <br><span class="muted">${esc([s.buyer_name, s.buyer_contact, kindOf(s) === 'sale' ? s.channel : null].filter(Boolean).join(' · '))}</span>
        ${s.received ? `<br><span class="muted">Received: ${esc(s.received)}</span>` : ''}
        ${s.notes ? `<br><span class="muted">${esc(s.notes)}</span>` : ''}</div>
      <span class="ds-row-actions"><button type="button" class="ds-btn small muted" data-sale-edit="${s.id}">Edit</button></span></li>`;
  }

  function saleModal(w, sale) {
    const d = sale || { kind: 'sale', date: today(), price: w ? w.current_price : null, currency: 'EUR', buyer_name: '', buyer_contact: '', channel: 'Studio', commission_pct: null, received: '', notes: '' };
    const kind0 = kindOf(d);
    openModal(`
      <span class="label">${sale ? 'Edit record' : 'Sold / gifted / traded'} — ${esc(sale ? sale.work_title : w.title)}</span>
      <form id="sale-form" class="ds-block">
        <label class="ds-field"><span class="label">What happened</span><select name="kind">${options([['sale', 'Sold'], ['gift', 'Gifted'], ['trade', 'Traded']], kind0)}</select></label>
        <div class="ds-grid-3">
          <label class="ds-field"><span class="label">Date</span><input type="date" name="date" value="${esc(d.date)}" required></label>
          <label class="ds-field"><span class="label" data-k-label="price">Price</span><input type="number" name="price" value="${esc(d.price)}"></label>
          <label class="ds-field"><span class="label">Currency</span><select name="currency">${options([['EUR', 'EUR'], ['ILS', 'ILS'], ['USD', 'USD'], ['GBP', 'GBP'], ['CHF', 'CHF']], d.currency)}</select></label>
        </div>
        <div class="ds-grid-2">
          <label class="ds-field"><span class="label" data-k-label="buyer">Buyer</span><input type="text" name="buyer_name" value="${esc(d.buyer_name)}"></label>
          <label class="ds-field"><span class="label">Contact</span><input type="text" name="buyer_contact" value="${esc(d.buyer_contact)}" placeholder="Email, phone, address"></label>
          <label class="ds-field" data-k="sale"><span class="label">Sold through</span><select name="channel">${options([['Studio', 'Studio / direct'], ['Gallery', 'Gallery'], ['Fair', 'Fair'], ['Exhibition', 'Exhibition'], ['Online', 'Online'], ['Other', 'Other']], d.channel)}</select></label>
          <label class="ds-field" data-k="sale"><span class="label">Commission %</span><input type="number" name="commission_pct" value="${esc(d.commission_pct)}" placeholder="e.g. 50 for a gallery"></label>
        </div>
        <label class="ds-field" data-k="trade"><span class="label">What you received in return</span><input type="text" name="received" value="${esc(d.received || '')}" placeholder="e.g. a drawing by …"></label>
        <label class="ds-field"><span class="label">Notes</span><textarea name="notes" rows="3">${esc(d.notes)}</textarea></label>
        <p class="ds-note">This is private: it never appears in a catalogue, and the work leaves every catalogue.</p>
        <div class="ds-actions">
          <button class="ds-btn" type="submit">Save</button>
          ${sale ? '<button class="ds-btn muted" type="button" id="sale-del">Delete this record</button>' : ''}
        </div>
      </form>`);
    const form = document.getElementById('sale-form');
    const priceInput = form.elements.price;
    const sync = () => {
      const k = form.elements.kind.value;
      form.querySelectorAll('[data-k]').forEach((el) => { el.hidden = el.dataset.k !== k; });
      form.querySelector('[data-k-label="price"]').textContent = k === 'sale' ? 'Price' : 'Value (optional)';
      form.querySelector('[data-k-label="buyer"]').textContent = k === 'sale' ? 'Buyer' : k === 'gift' ? 'Given to' : 'Traded with';
      priceInput.required = k === 'sale';
    };
    form.elements.kind.addEventListener('change', sync);
    sync();
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const fd = new FormData(form);
      const kind = fd.get('kind');
      const row = {
        kind, date: fd.get('date'), price: num(fd.get('price')), currency: fd.get('currency'),
        buyer_name: fd.get('buyer_name').trim() || null, buyer_contact: fd.get('buyer_contact').trim() || null,
        channel: kind === 'sale' ? fd.get('channel') : null,
        commission_pct: kind === 'sale' ? num(fd.get('commission_pct')) : null,
        received: kind === 'trade' ? (fd.get('received').trim() || null) : null,
        notes: fd.get('notes').trim() || null,
      };
      try {
        const work = w || byId(S.works, sale && sale.work_id);
        if (sale) {
          Object.assign(sale, await q(sb.from('sales').update(row).eq('id', sale.id).select().single()));
        } else {
          Object.assign(row, { work_id: w.id, work_title: `${w.title}${w.year ? ', ' + w.year : ''}` });
          S.sales.unshift(await q(sb.from('sales').insert(row).select().single()));
        }
        // keep the work's status in step with what happened
        if (work && (!sale || GONE.includes(work.status)) && work.status !== KIND_STATUS[kind]) {
          await q(sb.from('works').update({ status: KIND_STATUS[kind], updated_at: new Date().toISOString() }).eq('id', work.id));
          work.status = KIND_STATUS[kind];
        }
        closeModal();
        toast(sale ? 'Updated' : `Marked as ${label(KINDS, kind).toLowerCase()}`);
        route();
      } catch (e) {
        toast(/kind|received|status/.test(e.message || '') ? 'Run the Gifted/Traded SQL in Supabase first (see tools/supabase/README.md)' : (e.message || 'Could not save'), 6000);
      }
    });
    const del = document.getElementById('sale-del');
    if (del) del.addEventListener('click', async () => {
      if (!confirm('Delete this record? The work keeps its current status.')) return;
      await q(sb.from('sales').delete().eq('id', sale.id));
      S.sales = S.sales.filter((s) => s.id !== sale.id);
      closeModal();
      route();
    });
  }

  function renderSold() {
    const years = {};
    const salesOnly = S.sales.filter((s) => kindOf(s) === 'sale');
    const gifts = S.sales.filter((s) => kindOf(s) === 'gift');
    const trades = S.sales.filter((s) => kindOf(s) === 'trade');
    for (const s of salesOnly) {
      const y = yearOf(s.date);
      years[y] = years[y] || { n: 0, byCur: {} };
      years[y].n++;
      years[y].byCur[s.currency] = (years[y].byCur[s.currency] || 0) + (num(s.price) || 0);
    }
    const yearRows = Object.keys(years).sort().reverse().map((y) => `
      <li><span class="cv-year">${esc(y)}</span><div>${years[y].n} ${years[y].n === 1 ? 'work' : 'works'} — ${Object.entries(years[y].byCur).map(([c, t]) => esc(P.fmtPrice(t, c))).join(' + ')}</div><span></span></li>`).join('');
    app.innerHTML = `
      <section>
        <div class="section-head"><span class="label">Sold, gifted &amp; traded — private</span></div>
        ${S.sales.length ? `
        <div class="cv-layout">
          <div class="cv-col">
            <h3 class="cv-category">By year</h3>
            ${yearRows ? `<ul class="ds-rows">${yearRows}</ul>` : '<p class="ds-note">No sales yet.</p>'}
            <p class="ds-note" style="margin-top:2rem">Totals count sales only, not gifts or trades.</p>
            <div class="ds-actions" style="margin-top:4rem"><button class="ds-btn small" id="csv-btn">Export CSV</button></div>
          </div>
          <div class="cv-col">
            <div id="sales-list">
              ${salesOnly.length ? `<h3 class="cv-category">Sold</h3><ul class="ds-rows">${salesOnly.map(saleRow).join('')}</ul>` : ''}
              ${gifts.length ? `<h3 class="cv-category" style="margin-top:5rem">Gifted</h3><ul class="ds-rows">${gifts.map(saleRow).join('')}</ul>` : ''}
              ${trades.length ? `<h3 class="cv-category" style="margin-top:5rem">Traded</h3><ul class="ds-rows">${trades.map(saleRow).join('')}</ul>` : ''}
            </div>
          </div>
        </div>` : '<p class="ds-note">Nothing recorded yet. Open a work and choose “Sold / gifted / traded”.</p>'}
      </section>`;
    const list = document.getElementById('sales-list');
    if (list) list.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-sale-edit]');
      if (b) saleModal(null, byId(S.sales, b.dataset.saleEdit));
    });
    const csv = document.getElementById('csv-btn');
    if (csv) csv.addEventListener('click', () => {
      const cols = ['kind', 'date', 'work_title', 'price', 'currency', 'buyer_name', 'buyer_contact', 'channel', 'commission_pct', 'received', 'notes'];
      const cell = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
      const text = [cols.join(','), ...S.sales.map((s) => cols.map((c) => cell(s[c])).join(','))].join('\n');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(['\ufeff' + text], { type: 'text/csv' }));
      a.download = `daria-shoshani-sold-gifted-traded-${today()}.csv`;
      a.click();
    });
  }

  // =========================================
  // CATALOGUES
  // =========================================
  const catalogueUrl = (c) => new URL(`../catalogue/?c=${c.token}`, location.href).href;
  const inCatalogue = (w) => w.status === 'available' && !w.hidden;

  function renderCatalogues() {
    app.innerHTML = `
      <section>
        <div class="section-head"><span class="label">Catalogues</span></div>
        <p class="ds-note" style="max-width:60rem;margin-bottom:4rem">Each catalogue has its own secret link. It is not linked from the site and search engines are told not to index it. Only available works that aren’t hidden appear — sold and hidden works never do.</p>
        <div class="ds-actions" style="margin-bottom:5rem"><a class="ds-btn" href="#catalogue/new">+ New catalogue</a></div>
        <ul class="ds-rows" id="cat-list">${S.catalogues.map((c) => {
          const n = c.work_ids ? S.works.filter((w) => c.work_ids.includes(w.id) && inCatalogue(w)).length : S.works.filter(inCatalogue).length;
          return `<li><span class="cv-year">${esc(fmtDate(c.created_at))}</span>
            <div>${esc(c.title)}${c.active ? '' : ' <span class="ds-tag">Link off</span>'}<br>
              <span class="muted">${c.work_ids ? `${n} selected works` : `All available works (${n})`} · ${c.show_prices ? 'with prices' : 'without prices'}</span></div>
            <span class="ds-row-actions">
              ${c.active ? `<button class="ds-btn small" data-copy="${c.id}">Copy link</button><a class="ds-btn small" href="${esc(catalogueUrl(c))}" target="_blank" rel="noopener">Open</a>` : ''}
              <a class="ds-btn small muted" href="#catalogue/${c.id}">Edit</a>
            </span></li>`;
        }).join('') || '<li><div class="muted">No catalogues yet.</div></li>'}</ul>
      </section>`;
    document.getElementById('cat-list').addEventListener('click', async (ev) => {
      const b = ev.target.closest('[data-copy]');
      if (!b) return;
      const url = catalogueUrl(byId(S.catalogues, b.dataset.copy));
      try { await navigator.clipboard.writeText(url); toast('Link copied'); } catch (e) { prompt('Copy this link:', url); }
    });
  }

  function renderCatalogueEditor(c) {
    if (!c && !location.hash.endsWith('/new')) { location.hash = '#catalogues'; return; }
    const d = c || { title: 'Catalogue', intro: '', work_ids: null, show_prices: true, active: true };
    const pool = S.works.filter(inCatalogue).sort((a, b) => a.sort_order - b.sort_order);
    const chosen = new Set(d.work_ids || []);
    app.innerHTML = `
      <section>
        <div class="section-head"><span class="label"><a href="#catalogues">Catalogues</a> &nbsp;/&nbsp; ${c ? esc(c.title) : 'New'}</span></div>
        <form id="cat-form" class="ds-block" style="max-width:110rem">
          <div class="ds-grid-2">
            <label class="ds-field"><span class="label">Title (shown on the cover)</span><input type="text" name="title" value="${esc(d.title)}" required></label>
            <div class="ds-block" style="gap:1rem;justify-content:flex-end">
              <label class="ds-check"><input type="checkbox" name="show_prices"${d.show_prices ? ' checked' : ''}> Show prices</label>
              ${c ? `<label class="ds-check"><input type="checkbox" name="active"${d.active ? ' checked' : ''}> Link is on</label>` : ''}
            </div>
          </div>
          <label class="ds-field"><span class="label">Introduction (optional)</span><textarea name="intro" rows="5">${esc(d.intro)}</textarea></label>
          <div class="ds-block" style="gap:1rem">
            <span class="label">Works</span>
            <label class="ds-check"><input type="radio" name="scope" value="all"${d.work_ids ? '' : ' checked'}> All available works — new works join automatically</label>
            <label class="ds-check"><input type="radio" name="scope" value="pick"${d.work_ids ? ' checked' : ''}> Choose works</label>
          </div>
          <div id="pick-wrap" ${d.work_ids ? '' : 'hidden'}>
            <div class="ds-actions" style="margin-bottom:2rem">
              <span class="label" id="pick-count"></span>
              <button type="button" class="ds-btn small muted" id="pick-all">Select all</button>
              <button type="button" class="ds-btn small muted" id="pick-none">Clear</button>
            </div>
            <div class="ds-pick" id="pick">${pool.map((w) => `
              <label><input type="checkbox" value="${w.id}"${chosen.has(w.id) ? ' checked' : ''}>
                <img src="${esc(thumbUrl((w.images || [])[0]))}" loading="lazy" alt="">
                <span>${esc(w.title)}<br><span class="muted">${esc([w.year, P.fmtPrice(w.current_price)].filter(Boolean).join(' · '))}</span></span></label>`).join('')}</div>
          </div>
          <div class="ds-actions">
            <button class="ds-btn" type="submit">Save</button>
            ${c ? `<a class="ds-btn" href="${esc(catalogueUrl(c))}" target="_blank" rel="noopener">Open</a><button type="button" class="ds-btn muted" id="cat-del">Delete</button>` : ''}
            <a class="ds-btn muted" href="#catalogues">Back</a>
          </div>
        </form>
      </section>`;
    const form = document.getElementById('cat-form');
    const pick = document.getElementById('pick');
    const count = () => { document.getElementById('pick-count').textContent = `${pick.querySelectorAll('input:checked').length} selected`; };
    pick.addEventListener('change', count);
    document.getElementById('pick-all').addEventListener('click', () => { pick.querySelectorAll('input').forEach((i) => { i.checked = true; }); count(); });
    document.getElementById('pick-none').addEventListener('click', () => { pick.querySelectorAll('input').forEach((i) => { i.checked = false; }); count(); });
    form.addEventListener('change', (ev) => { if (ev.target.name === 'scope') document.getElementById('pick-wrap').hidden = ev.target.value !== 'pick'; });
    count();
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const fd = new FormData(form);
      const ids = [...pick.querySelectorAll('input:checked')].map((i) => i.value);
      if (fd.get('scope') === 'pick' && !ids.length) { toast('Choose at least one work'); return; }
      // keep works already chosen that are currently sold/hidden (they stay out of the page anyway)
      const keep = (d.work_ids || []).filter((id) => !pool.some((w) => w.id === id) && byId(S.works, id));
      const row = {
        title: fd.get('title').trim() || 'Catalogue', intro: fd.get('intro').trim() || null,
        show_prices: fd.get('show_prices') === 'on',
        work_ids: fd.get('scope') === 'pick' ? ids.concat(keep) : null,
      };
      if (c) row.active = fd.get('active') === 'on';
      if (c) Object.assign(c, await q(sb.from('catalogues').update(row).eq('id', c.id).select().single()));
      else S.catalogues.unshift(await q(sb.from('catalogues').insert(row).select().single()));
      toast('Saved');
      location.hash = '#catalogues';
    });
    const del = document.getElementById('cat-del');
    if (del) del.addEventListener('click', async () => {
      if (!confirm('Delete this catalogue? Its link stops working.')) return;
      await q(sb.from('catalogues').delete().eq('id', c.id));
      S.catalogues = S.catalogues.filter((x) => x.id !== c.id);
      location.hash = '#catalogues';
    });
  }

  // =========================================
  // SETTINGS
  // =========================================
  function renderSettings() {
    const s = S.settings;
    const n = (name, v, step) => `<input type="number" name="${name}" value="${esc(v)}" step="${step || 'any'}">`;
    app.innerHTML = `
      <section>
        <div class="section-head"><span class="label">Settings</span></div>
        <div class="cv-layout">
          <div class="cv-col">
            <form id="set-form" class="ds-block">
              <h3 class="cv-category">Price per linear cm (€)</h3>
              <p class="ds-note">For new works priced by formula: (height + width [+ depth for 3D]) × this number. Fitted to the March 2026 prices. Raising a number raises every formula-priced work; prices never go down.</p>
              <div class="ds-grid-3">${P.CATEGORIES.map(([k, t]) => `<label class="ds-field"><span class="label">${esc(t)}</span>${n('index.' + k, s.index[k])}</label>`).join('')}</div>
              <div class="ds-grid-3">
                <label class="ds-field"><span class="label">Minimum €</span>${n('minPrice', s.minPrice)}</label>
                <label class="ds-field"><span class="label">Framed +%</span>${n('framedPct', s.framedPct)}</label>
                <label class="ds-field"><span class="label">Mixed media +%</span>${n('mixedMediaPct', s.mixedMediaPct)}</label>
              </div>
              <h3 class="cv-category">Exhibition bonus per show (%)</h3>
              <div class="ds-grid-3">${P.EXHIBITION_KINDS.map(([k, t]) => `<label class="ds-field"><span class="label">${esc(t)}</span>${n('exhibitionPct.' + k, s.exhibitionPct[k])}</label>`).join('')}
                <label class="ds-field"><span class="label">Maximum %</span>${n('exhibitionCapPct', s.exhibitionCapPct)}</label>
              </div>
              <h3 class="cv-category">Rounding</h3>
              <div class="ds-grid-3">
                <label class="ds-field"><span class="label">Below €</span>${n('roundThreshold', s.roundThreshold)}</label>
                <label class="ds-field"><span class="label">round to €</span>${n('roundSmall', s.roundSmall)}</label>
                <label class="ds-field"><span class="label">above, round to €</span>${n('roundLarge', s.roundLarge)}</label>
              </div>
              <div class="ds-actions"><button class="ds-btn" type="submit">Save settings</button></div>
            </form>
          </div>
          <div class="cv-col">
            <div class="ds-block">
              <h3 class="cv-category">Career milestones</h3>
              <p class="ds-note">Grants, awards, solo shows, museum shows, representation. Each one raises every work priced before its date by its %.</p>
              <ul class="ds-rows" id="ms-list"></ul>
              <form id="ms-form" class="ds-grid-3" style="align-items:end">
                <label class="ds-field"><span class="label">Date</span><input type="date" name="date" value="${today()}" required></label>
                <label class="ds-field"><span class="label">Milestone</span><input type="text" name="title" required placeholder="e.g. Solo show, Gallery X"></label>
                <label class="ds-field"><span class="label">Raise %</span><input type="number" name="increase_pct" value="5" step="any" required></label>
                <div class="ds-actions ds-span"><button class="ds-btn small" type="submit">+ Add milestone</button></div>
              </form>
            </div>
            <div class="ds-block" style="margin-top:6rem">
              <h3 class="cv-category">Exhibitions</h3>
              <ul class="ds-rows" id="ex-admin"></ul>
              <button type="button" class="ds-btn small" id="ex-new">+ Add exhibition</button>
            </div>
            <div class="ds-block" style="margin-top:6rem">
              <h3 class="cv-category">Archive</h3>
              <div class="ds-actions">
                <a class="ds-btn small" href="#import">Import</a>
                <button type="button" class="ds-btn small muted" id="logout">Log out</button>
              </div>
            </div>
          </div>
        </div>
      </section>`;

    document.getElementById('set-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const data = { index: {}, exhibitionPct: {} };
      for (const [k, v] of new FormData(ev.target)) {
        const val = num(v) || 0;
        const [a, b] = k.split('.');
        if (b) data[a][b] = val; else data[a] = val;
      }
      await q(sb.from('settings').upsert({ id: 1, data }));
      S.settingsRaw = data;
      S.settings = P.mergeSettings(data);
      const n2 = await recalc(null, 'Settings changed');
      toast(n2 ? `Saved — ${n2} prices updated` : 'Saved');
    });

    const drawMs = () => {
      document.getElementById('ms-list').innerHTML = S.milestones.slice().reverse().map((m) => `
        <li><span class="cv-year">${esc(fmtDate(m.date))}</span><div>${esc(m.title)} <span class="muted">+${esc(m.increase_pct)}%</span></div>
          <span class="ds-row-actions"><button class="ds-btn small muted" data-ms-del="${m.id}">Remove</button></span></li>`).join('')
        || '<li><div class="muted">None yet.</div></li>';
    };
    drawMs();
    document.getElementById('ms-list').addEventListener('click', async (ev) => {
      const b = ev.target.closest('[data-ms-del]');
      if (!b || !confirm('Remove this milestone? Prices already published stay where they are.')) return;
      await q(sb.from('milestones').delete().eq('id', b.dataset.msDel));
      S.milestones = S.milestones.filter((m) => m.id !== b.dataset.msDel);
      await recalc(null, 'Milestone removed');
      drawMs();
    });
    document.getElementById('ms-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const fd = new FormData(ev.target);
      const row = await q(sb.from('milestones').insert({ date: fd.get('date'), title: fd.get('title').trim(), increase_pct: num(fd.get('increase_pct')) || 0 }).select().single());
      S.milestones.push(row);
      S.milestones.sort((a, b) => String(a.date).localeCompare(String(b.date)));
      const n2 = await recalc(null, `Milestone: ${row.title}`);
      ev.target.reset();
      ev.target.date.value = today();
      drawMs();
      toast(`Milestone added — ${n2} prices updated`);
    });

    const drawEx = () => {
      document.getElementById('ex-admin').innerHTML = S.exhibitions.map((e) => {
        const count = S.links.filter((l) => l.exhibition_id === e.id).length;
        return `<li><span class="cv-year">${esc(e.date ? yearOf(e.date) : 'Upcoming')}</span>
          <div>${esc(e.title)}<span class="muted">${esc([e.venue, e.city].filter(Boolean).map((x) => ', ' + x).join(''))} — ${esc(label(P.EXHIBITION_KINDS, e.kind))}${count ? ` · ${count} works` : ''}</span></div>
          <span class="ds-row-actions"><button class="ds-btn small muted" data-ex-edit="${e.id}">Edit</button></span></li>`;
      }).join('');
    };
    drawEx();
    document.getElementById('ex-admin').addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-ex-edit]');
      if (b) exhibitionModal(byId(S.exhibitions, b.dataset.exEdit), async () => {
        const ids = S.links.filter((l) => l.exhibition_id === b.dataset.exEdit).map((l) => l.work_id);
        if (ids.length) await recalc(ids, 'Exhibition updated');
        drawEx();
      });
    });
    document.getElementById('ex-new').addEventListener('click', () => exhibitionModal(null, drawEx));
    document.getElementById('logout').addEventListener('click', logout);
  }

  // =========================================
  // IMPORT (one time: tools/import-march.py output)
  // =========================================
  function renderImport() {
    app.innerHTML = `
      <section>
        <div class="section-head"><span class="label"><a href="#settings">Settings</a> &nbsp;/&nbsp; Import</span></div>
        <div class="ds-block" style="max-width:70rem">
          <p class="ds-note">Choose <em>seed.json</em> together with all its images (made by <em>tools/import-march.py</em>). Works already imported are skipped, so it is safe to run again.</p>
          <label class="ds-btn" style="cursor:pointer">Choose files<input type="file" id="imp-files" multiple accept=".json,image/*" hidden></label>
          <div class="ds-log" id="imp-log"></div>
        </div>
      </section>`;
    const log = document.getElementById('imp-log');
    const say = (t) => { log.insertAdjacentHTML('beforeend', `<div>${esc(t)}</div>`); log.scrollTop = log.scrollHeight; };
    document.getElementById('imp-files').addEventListener('change', async (ev) => {
      const files = [...ev.target.files];
      const seedFile = files.find((f) => f.name.endsWith('.json'));
      if (!seedFile) { say('seed.json is missing from the selection.'); return; }
      const seed = JSON.parse(await seedFile.text());
      const imgs = new Map(files.filter((f) => f.type.startsWith('image/')).map((f) => [f.name, f]));
      const existing = new Map(S.works.filter((w) => w.import_key).map((w) => [w.import_key, w]));
      const exByTitle = new Map(S.exhibitions.map((e) => [e.title.toLowerCase(), e]));
      let done = 0, skipped = 0, photosAdded = 0;
      say(`${seed.works.length} works, ${imgs.size} images selected.`);
      for (const sw of seed.works) {
        const old = existing.get(sw.import_key);
        if (old) {
          // already imported: only fill in photos if it has none yet
          const names = (sw.images || []).filter((n) => imgs.has(n));
          if (!(old.images || []).length && names.length) {
            try {
              const paths = [];
              for (const name of names) paths.push(await uploadImage(imgs.get(name)));
              const w = await q(sb.from('works').update({ images: paths }).eq('id', old.id).select().single());
              Object.assign(old, w);
              photosAdded++;
              say(`✓ photos added: ${old.title} — ${paths.length} images`);
            } catch (e) { say(`✕ ${old.title}: ${e.message}`); }
          } else skipped++;
          continue;
        }
        try {
          const paths = [];
          for (const name of sw.images || []) {
            const f = imgs.get(name);
            if (f) paths.push(await uploadImage(f)); else say(`  missing image ${name}`);
          }
          const row = Object.assign({}, sw, { images: paths, current_price: sw.base_price });
          delete row.exhibitions;
          const w = await q(sb.from('works').insert(row).select().single());
          S.works.push(w);
          if (sw.base_price != null) {
            S.history.push(await q(sb.from('price_history').insert({ work_id: w.id, price: sw.base_price, date: sw.base_date, reason: seed.source || 'Imported' }).select().single()));
          }
          const exIds = (sw.exhibitions || []).map((t) => exByTitle.get(t.toLowerCase())).filter(Boolean).map((e) => e.id);
          if (exIds.length) {
            const rows = exIds.map((exhibition_id) => ({ work_id: w.id, exhibition_id }));
            await q(sb.from('work_exhibitions').insert(rows));
            S.links.push(...rows);
          }
          done++;
          say(`✓ ${w.title} (${w.year || ''}) — ${paths.length} images`);
        } catch (e) {
          say(`✕ ${sw.title}: ${e.message}`);
        }
      }
      rebuildFloors();
      say(`Imported ${done}, added photos to ${photosAdded}, skipped ${skipped} already in the archive. Updating prices…`);
      const n = await recalc(null, 'Career milestones since March 2026');
      say(`${n} prices updated. Done.`);
    });
  }

  init();
})();
