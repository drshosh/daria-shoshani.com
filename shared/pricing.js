/* =========================================
   DARIA SHOSHANI — PRICING ENGINE
   shared/pricing.js  (used by /archive; runs in Node for checks)

   Method (Contemporary Art Issue + ArtConnect):
   1. Base price
      - imported / manual works: the price set at base_date
      - new works: (H + W [+ D for 3D]) × index[category]
                   × framed × mixed-media premiums × parts
                   + production cost, never below the minimum
   2. + career milestones dated after base_date   (grants, shows, awards…)
   3. + exhibition bonus for shows of this work after base_date (capped)
   4. rounded, never below the highest price already published
   5. a manual price (override) always wins
   ========================================= */
(function (root) {
  'use strict';

  const CATEGORIES = [
    ['paper', 'Works on paper'],
    ['painting', 'Painting'],
    ['textile', 'Textile'],
    ['sculpture', 'Sculpture'],
    ['print', 'Print'],
    ['installation', 'Installation'],
    ['video', 'Video'],
  ];

  const STATUSES = [
    ['available', 'Available'],
    ['reserved', 'Reserved'],
    ['sold', 'Sold'],
    ['not_for_sale', 'Not for sale'],
    ['collection', 'In a collection'],
    ['gifted', 'Gifted'],
    ['traded', 'Traded'],
  ];

  const EXHIBITION_KINDS = [
    ['solo', 'Solo'],
    ['duo', 'Duo'],
    ['group', 'Group'],
    ['institutional', 'Museum / institution'],
    ['fair', 'Fair'],
    ['screening', 'Screening'],
  ];

  // Indexes are € per linear cm, fitted to the March 2026 catalogue.
  const DEFAULT_SETTINGS = {
    index: { paper: 9, painting: 10, textile: 11, sculpture: 9, print: 6, installation: 8, video: 0 },
    minPrice: 200,
    framedPct: 10,
    mixedMediaPct: 10,
    exhibitionPct: { solo: 10, duo: 10, institutional: 10, group: 5, fair: 5, screening: 0 },
    exhibitionCapPct: 25,
    roundSmall: 10,      // step below the threshold
    roundLarge: 50,      // step from the threshold up
    roundThreshold: 300,
    // The per-cm rates were fitted to the March 2026 catalogue, so formula
    // prices count career milestones from that date, like the imported works.
    formulaDate: '2026-03-31',
  };

  const num = (v) => (v === null || v === undefined || v === '' || isNaN(+v) ? null : +v);

  function mergeSettings(s) {
    s = s || {};
    return Object.assign({}, DEFAULT_SETTINGS, s, {
      index: Object.assign({}, DEFAULT_SETTINGS.index, s.index),
      exhibitionPct: Object.assign({}, DEFAULT_SETTINGS.exhibitionPct, s.exhibitionPct),
    });
  }

  function isThreeD(w) {
    return w.category === 'sculpture' || w.category === 'installation' || num(w.depth) > 0;
  }

  function isMixedMedia(medium) {
    return /mixed|collage|\band\b|,/i.test(medium || '');
  }

  function linearSize(w) {
    const h = num(w.height), wd = num(w.width);
    if (!h || !wd) return null;
    return h + wd + (isThreeD(w) ? num(w.depth) || 0 : 0);
  }

  function roundPrice(p, s) {
    if (p === null) return null;
    const step = p >= s.roundThreshold ? s.roundLarge : s.roundSmall;
    return Math.round(p / step) * step;
  }

  /** Formula price for a work, with the steps that produced it. */
  function formulaPrice(w, settings) {
    const s = mergeSettings(settings);
    const lin = linearSize(w);
    const idx = s.index[w.category] || 0;
    if (!lin || !idx) return { price: null, lines: ['Add height, width and category to get a formula price'] };
    const parts = Math.max(1, num(w.parts) || 1);
    let p = lin * idx;
    const lines = [`${fmtNum(lin)} linear cm × €${idx} = €${Math.round(p)}`];
    if (w.framed) { p *= 1 + s.framedPct / 100; lines.push(`framed +${s.framedPct}%`); }
    if (isMixedMedia(w.medium)) { p *= 1 + s.mixedMediaPct / 100; lines.push(`mixed media +${s.mixedMediaPct}%`); }
    if (parts > 1) { p *= parts; lines.push(`× ${parts} parts`); }
    const prod = num(w.production_cost) || 0;
    if (prod) { p += prod; lines.push(`+ €${prod} production`); }
    if (p < s.minPrice) { p = s.minPrice; lines.push(`minimum €${s.minPrice}`); }
    return { price: roundPrice(p, s), lines };
  }

  const after = (date, base) => !!date && (!base || String(date).slice(0, 10) > String(base).slice(0, 10));

  /** Sum of career milestone % dated after the work's base date. */
  function careerPct(w, milestones) {
    return (milestones || [])
      .filter((m) => after(m.date, w.base_date))
      .reduce((t, m) => t + (num(m.increase_pct) || 0), 0);
  }

  /** Bonus % for exhibitions of this work after its base date, capped. */
  function exhibitionPct(w, exhibitions, settings) {
    const s = mergeSettings(settings);
    const total = (exhibitions || [])
      .filter((e) => after(e.date, w.base_date))
      .reduce((t, e) => t + (s.exhibitionPct[e.kind] || 0), 0);
    return Math.min(total, s.exhibitionCapPct);
  }

  /**
   * Full price for a work.
   * ctx: { settings, milestones, exhibitions (linked to this work), floor (highest published) }
   * Returns { base, career, exhibition, suggested, floor, final, isOverride, onRequest, lines }
   */
  function computePrice(w, ctx) {
    ctx = ctx || {};
    const s = mergeSettings(ctx.settings);
    const lines = [];
    let base;
    const byFormula = w.base_source === 'formula' || num(w.base_price) === null;
    if (byFormula) w = Object.assign({}, w, { base_date: s.formulaDate });
    if (byFormula) {
      const f = formulaPrice(w, s);
      base = f.price;
      lines.push('Formula: ' + f.lines.join(', '));
    } else {
      base = num(w.base_price);
      const src = w.base_source === 'march2026' ? 'March 2026 catalogue' : 'set price';
      lines.push(`Base: €${fmtNum(base)} (${src}${w.base_date ? ', ' + w.base_date : ''})`);
    }
    const career = careerPct(w, ctx.milestones);
    const exhibition = exhibitionPct(w, ctx.exhibitions, s);
    if (career) lines.push(`Career since base date +${fmtNum(career)}%`);
    if (exhibition) lines.push(`Exhibited since base date +${fmtNum(exhibition)}%`);
    const suggestedRaw = base === null ? null : roundPrice(base * (1 + (career + exhibition) / 100), s);
    const floor = num(ctx.floor);
    let suggested = suggestedRaw;
    if (suggested !== null && floor !== null && floor > suggested) {
      suggested = floor;
      lines.push(`Kept at €${fmtNum(floor)} — prices are never lowered`);
    }
    const override = num(w.price_override);
    const final = override !== null ? override : suggested;
    if (override !== null) lines.push(`Your price: €${fmtNum(override)}`);
    return {
      base, career, exhibition, suggested, floor,
      final, isOverride: override !== null, onRequest: !!w.price_on_request, lines,
    };
  }

  function fmtNum(n) {
    return Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10);
  }

  function fmtPrice(n, currency) {
    if (n === null || n === undefined || n === '') return '';
    const v = Math.round(+n).toLocaleString('en-US');
    return (currency && currency !== 'EUR' ? currency + ' ' : '€') + v;
  }

  function fmtDims(w) {
    if (w.dims_note) return w.dims_note;
    const d = [w.height, w.width, w.depth].map(num).filter((v) => v);
    return d.length ? d.map(fmtNum).join(' × ') + ' cm' : '';
  }

  const api = {
    CATEGORIES, STATUSES, EXHIBITION_KINDS, DEFAULT_SETTINGS,
    mergeSettings, linearSize, isMixedMedia, roundPrice, formulaPrice,
    careerPct, exhibitionPct, computePrice, fmtPrice, fmtDims, fmtNum,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.DSPricing = api;
})(this);
