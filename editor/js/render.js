/**
 * Bethany Editor — render.js
 *
 * Turns a page model (content/pages/*.json) plus the site settings
 * (content/site.json) into a complete, static HTML document that matches
 * the hand-built pages exactly: same head, header, nav, footer, scripts.
 *
 * Pure functions, no DOM. Runs in the browser (editor preview + publish)
 * and under bun (editor/tools/build.js) so the developer can regenerate
 * pages from the command line.
 *
 * Safety rules enforced here, not in the UI:
 *   - every piece of client text is HTML-escaped
 *   - only a tiny inline markup subset is allowed: **bold**, _italic_, [text](url)
 *   - URLs are allow-listed (http/https/mailto/tel, site-relative, #anchors)
 *   - external links always get rel="noopener noreferrer" target="_blank"
 *   - images always carry alt text (or alt="" when marked decorative)
 *   - heading order is fixed by the templates (h1 once, then h2/h3)
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BethanyRender = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ── Text helpers ─────────────────────────────────────── */

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function escAttr(s) { return esc(s); }

  function isExternal(url) {
    return /^(https?:)?\/\//i.test(url);
  }

  /** Returns a safe href or null. */
  function safeUrl(raw) {
    const url = String(raw == null ? '' : raw).trim();
    if (!url) return null;
    if (/^(https?:\/\/|mailto:|tel:)/i.test(url)) return url;
    if (/^#[\w-]*$/.test(url)) return url;
    if (/^\.\/[\w./-]+$/.test(url)) return url;            // ./page.html, ./images/x.jpg
    if (/^[\w-]+\.html(#[\w-]+)?$/.test(url)) return './' + url; // page.html
    return null;
  }

  function linkAttrs(url, extra) {
    let a = 'href="' + escAttr(url) + '"';
    if (isExternal(url)) a += ' rel="noopener noreferrer" target="_blank"';
    if (extra) a += ' ' + extra;
    return a;
  }

  /**
   * Inline markup: escape first, then convert **bold**, _italic_, [text](url).
   * Single newlines become <br>.
   */
  function inline(s) {
    let out = esc(s);
    out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, function (m, text, url) {
      const u = safeUrl(url.replace(/&amp;/g, '&'));
      return u ? '<a ' + linkAttrs(u) + '>' + text + '</a>' : text;
    });
    out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    out = out.replace(/(^|[\s(])_([^_\n]+)_(?=[\s.,;:!?)]|$)/g, '$1<em>$2</em>');
    out = out.replace(/\n/g, '<br>\n');
    return out;
  }

  /** Blank-line separated text → array of inline-rendered paragraphs. */
  function paragraphs(s) {
    return String(s == null ? '' : s).replace(/\r/g, '').split(/\n{2,}/)
      .map(function (p) { return p.trim(); }).filter(Boolean).map(inline);
  }

  function slugify(s) {
    return String(s || '').toLowerCase().normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  }

  function youtubeId(url) {
    const m = String(url || '').match(/(?:youtu\.be\/|v=|\/embed\/|\/shorts\/|\/live\/)([\w-]{11})/);
    return m ? m[1] : null;
  }

  /* ── Shared fragments ─────────────────────────────────── */

  const CROSS = '<span class="divider__cross">✛</span>';

  function divider(tone, style) {
    return '<div class="divider divider--' + tone + '" aria-hidden="true"' +
      (style ? ' style="' + style + '"' : '') + '>\n' + CROSS + '\n</div>';
  }

  const ICONS = {
    clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>',
    heart: '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>',
    video: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 10l4.553-2.276A1 1 0 0121 8.723v6.554a1 1 0 01-1.447.894L15 14M3 8a2 2 0 012-2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V8z"/></svg>',
    give: '<svg viewBox="-3 -3 30 30" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>',
    pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M21 10c0 7-9 13-9 13S3 17 3 10a9 9 0 1118 0z"/><circle cx="12" cy="10" r="3"/></svg>',
    phone: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 01-2.18 2 19.79 19.79 0 01-8.63-3.07A19.5 19.5 0 013.07 9.81a19.79 19.79 0 01-3.07-8.68A2 2 0 012 .08h3a2 2 0 012 1.72c.127.96.361 1.903.7 2.81a2 2 0 01-.45 2.11L6.09 7.91a16 16 0 006 6l1.27-1.27a2 2 0 012.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0122 14.92v2z"/></svg>',
    mail: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>',
    calendar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>',
    clockThin: '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>',
    facebook: '<svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/></svg>',
    youtube: '<svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><path d="M23.498 6.186a3.016 3.016 0 00-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 00.502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 002.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 002.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/></svg>'
  };

  function liveButton(site, label, aria) {
    return '<a href="' + escAttr(site.liveUrl) + '" class="btn btn--live" rel="noopener noreferrer" target="_blank" aria-label="' + escAttr(aria) + '">\n' +
      '<span class="live-dot" aria-hidden="true"></span>\n' + esc(label) + '\n</a>';
  }

  function giveButton(site, label) {
    return '<a href="' + escAttr(site.giveUrl) + '" class="btn btn--give" rel="noopener noreferrer" target="_blank" aria-label="Give online to Bethany Presbyterian Church">\n' +
      ICONS.heart + '\n' + esc(label) + '\n</a>';
  }

  function button(b, cls) {
    const url = safeUrl(b.url);
    if (!url || !b.label) return '';
    return '<a ' + linkAttrs(url) + ' class="btn ' + cls + '">' + esc(b.label) + '</a>';
  }

  const BTN_CLASS = { primary: 'btn--primary', live: 'btn--live', give: 'btn--give', outline: 'btn--outline-ivory', small: 'btn--primary btn--sm' };

  /* ── Block renderers ──────────────────────────────────── */
  /* Each receives (block, ctx) where ctx = { site, id, page }. */

  const blocks = {};

  blocks.hero = function (b, ctx) {
    const site = ctx.site;
    return '<section class="hero" aria-label="Welcome to Bethany Presbyterian Church">\n<div class="hero__content">\n' +
      '<p class="hero__eyebrow">' + inline(b.eyebrow) + '</p>\n' + divider('ivory') + '\n' +
      '<h1 class="hero__title">' + esc(b.title) + '</h1>\n' +
      '<p class="hero__subtitle">' + esc(b.subtitle) + '</p>\n' +
      '<p class="hero__location">' + esc(b.location) + '</p>\n' + divider('ivory') + '\n' +
      '<div class="hero__actions">\n' +
      liveButton(site, b.liveLabel || 'Watch Live', 'Watch our Sunday worship service live on Facebook') + '\n' +
      giveButton(site, b.giveLabel || 'Give Online') + '\n' +
      '</div>\n</div>\n</section>';
  };

  blocks.banner = function (b, ctx) {
    const img = b.image && b.image.src ? safeUrl(b.image.src) : null;
    const style = img ? ' style="background-image: linear-gradient(rgba(0,40,100,0.72), rgba(0,30,80,0.82)), url(\'' + escAttr(img) + '\');"' : '';
    return '<div class="page-banner" role="banner" aria-label="' + escAttr(b.title) + '"' + style + '>\n<div class="page-banner__content">\n' +
      divider('ivory', 'max-width:200px; margin-inline:auto; margin-bottom:1rem;') + '\n' +
      '<h1 class="page-banner__title">' + esc(b.title) + '</h1>\n' +
      (b.subtitle ? '<p class="page-banner__subtitle">' + inline(b.subtitle) + '</p>\n' : '') +
      '</div>\n</div>';
  };

  function sectionOpen(tone, extraClass, id, center) {
    return '<section class="section section--' + tone + (extraClass ? ' ' + extraClass : '') + '" aria-labelledby="' + id + '-heading"' +
      (center ? ' style="text-align:center;"' : '') + '>';
  }

  blocks.text = function (b, ctx) {
    const tone = b.tone === 'cobalt' || b.tone === 'lavender' ? b.tone : 'ivory';
    const dark = tone === 'cobalt';
    const center = b.align !== 'left';
    const headCls = 'section__heading' + (dark ? ' section__heading--light' : (tone === 'ivory' ? ' section__heading--cobalt' : ''));
    const divTone = dark ? 'ivory' : 'cobalt';
    const bodyStyle = dark ? 'color:rgba(255,255,240,0.85); max-width:60ch;' + (center ? ' margin-inline:auto;' : ' margin-inline:0;')
                           : (center ? '' : 'margin-inline:0;');
    let h = sectionOpen(tone, '', ctx.id, center) + '\n<div class="container container--narrow">\n';
    if (b.heading) {
      h += '<h2 id="' + ctx.id + '-heading" class="' + headCls + '">' + esc(b.heading) + '</h2>\n' +
           divider(divTone, 'max-width:240px;' + (center ? ' margin-inline:auto;' : '')) + '\n';
    }
    if (b.lead) h += '<p class="section__lead"' + (dark ? ' style="color:var(--clr-gold-light);' + (center ? ' margin-inline:auto;' : ' margin-inline:0;') + '"' : (center ? '' : ' style="margin-inline:0;"')) + '>' + inline(b.lead) + '</p>\n';
    paragraphs(b.body).forEach(function (p) {
      h += '<p class="section__body"' + (bodyStyle ? ' style="' + bodyStyle + '"' : '') + '>' + p + '</p>\n';
    });
    const btns = (b.buttons || []).map(function (x) { return button(x, dark ? BTN_CLASS.outline : BTN_CLASS.primary); }).filter(Boolean);
    if (btns.length) h += '<div class="block-buttons' + (center ? ' block-buttons--center' : '') + '">\n' + btns.join('\n') + '\n</div>\n';
    return h + '</div>\n</section>';
  };

  blocks.image = function (b, ctx) {
    const src = b.image && b.image.src ? safeUrl(b.image.src) : null;
    if (!src) return '';
    const alt = b.image.decorative ? '' : (b.image.alt || '');
    const tone = b.tone === 'lavender' ? 'lavender' : 'ivory';
    return '<section class="section section--' + tone + ' block-image" aria-label="' + escAttr(b.caption || alt || 'Photo') + '">\n<div class="container container--narrow">\n<figure class="block-image__figure">\n' +
      '<img src="' + escAttr(src) + '" alt="' + escAttr(alt) + '" loading="lazy">\n' +
      (b.caption ? '<figcaption class="block-image__caption">' + inline(b.caption) + '</figcaption>\n' : '') +
      '</figure>\n</div>\n</section>';
  };

  blocks.buttons = function (b, ctx) {
    const tone = b.tone === 'cobalt' ? 'cobalt' : (b.tone === 'lavender' ? 'lavender' : 'ivory');
    const dark = tone === 'cobalt';
    const btns = (b.buttons || []).map(function (x) {
      return button(x, dark ? BTN_CLASS.outline : (BTN_CLASS[x.style] || BTN_CLASS.primary));
    }).filter(Boolean);
    if (!btns.length) return '';
    let h = sectionOpen(tone, 'block-buttons-section', ctx.id, true) + '\n<div class="container container--narrow">\n';
    if (b.heading) h += '<h2 id="' + ctx.id + '-heading" class="section__heading' + (dark ? ' section__heading--light' : '') + '">' + esc(b.heading) + '</h2>\n';
    h += '<div class="block-buttons block-buttons--center">\n' + btns.join('\n') + '\n</div>\n</div>\n</section>';
    return h;
  };

  blocks.list = function (b, ctx) {
    const items = (b.items || '').split('\n').map(function (s) { return s.trim(); }).filter(Boolean);
    const tone = b.tone === 'lavender' ? 'lavender' : 'ivory';
    let h = sectionOpen(tone, 'block-list-section', ctx.id, false) + '\n<div class="container container--narrow">\n';
    if (b.heading) h += '<h2 id="' + ctx.id + '-heading" class="section__heading section__heading--cobalt">' + esc(b.heading) + '</h2>\n' + divider('cobalt', 'max-width:240px;') + '\n';
    if (b.intro) h += '<p class="section__body" style="margin-inline:0;">' + inline(b.intro) + '</p>\n';
    if (items.length) h += '<ul class="block-list">\n' + items.map(function (i) { return '<li>' + inline(i) + '</li>'; }).join('\n') + '\n</ul>\n';
    return h + '</div>\n</section>';
  };

  blocks.video = function (b, ctx) {
    const id = youtubeId(b.url);
    if (!id) return '';
    let h = sectionOpen('ivory', '', ctx.id, false) + '\n<div class="container">\n<header class="section__header">\n' +
      '<h2 id="' + ctx.id + '-heading" class="section__heading">' + esc(b.heading || b.title) + '</h2>\n' + divider('cobalt') + '\n' +
      (b.lead ? '<p class="section__lead" style="margin-inline:auto; max-width:55ch; text-align:center;">' + inline(b.lead) + '</p>\n' : '') +
      '</header>\n<div class="video-container' + (b.portrait ? ' video-container--portrait' : '') + '">\n' +
      '<iframe src="https://www.youtube-nocookie.com/embed/' + id + '" title="' + escAttr(b.title || b.heading) + '" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen loading="lazy"></iframe>\n' +
      '</div>\n</div>\n</section>';
    return h;
  };

  blocks.announcement = function (b, ctx) {
    let h = '<section class="section section--lavender" aria-labelledby="' + ctx.id + '-heading" style="text-align:center;">\n<div class="container container--narrow">\n';
    if (b.eyebrow) h += '<p class="eyebrow">' + esc(b.eyebrow) + '</p>\n';
    h += '<h2 id="' + ctx.id + '-heading" class="section__heading">' + esc(b.heading) + '</h2>\n' +
      divider('cobalt', 'max-width:240px; margin-inline:auto;') + '\n';
    paragraphs(b.body).forEach(function (p, i) {
      h += '<p class="' + (i === 0 ? 'section__lead' : 'section__body') + '" style="margin-inline:auto;">' + p + '</p>\n';
    });
    const btn = b.button ? button(b.button, BTN_CLASS.primary) : '';
    if (btn) h += '<div style="margin-top:var(--space-8);">\n' + btn + '\n</div>\n';
    return h + '</div>\n</section>';
  };

  blocks.schedule = function (b, ctx) {
    let h = '<section class="section section--lavender preaching" aria-labelledby="' + ctx.id + '-heading">\n<div class="container" style="text-align:center;">\n<header class="section__header">\n' +
      '<h2 id="' + ctx.id + '-heading" class="section__heading section__heading--cobalt">' + esc(b.heading) + '</h2>\n' + divider('cobalt') + '\n' +
      (b.note ? '<p class="section__lead preaching__note">' + inline(b.note) + '</p>\n' : '');
    if (b.time) {
      h += '<p class="preach-time">\n<svg class="preach-time__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>\n' +
        '<span class="preach-time__label">' + esc(b.timeLabel || 'Sundays at') + '</span>\n<span class="preach-time__value">' + esc(b.time) + '</span>\n</p>\n';
    }
    h += '</header>\n<div class="preach-grid">\n';
    (b.cards || []).forEach(function (c) {
      h += '<article class="preach-card' + ((c.alt || c.advent) ? ' preach-card--alt' : '') + '">\n<div class="preach-card__header">\n' +
        '<h3 class="preach-card__month">' + esc(c.month) + '</h3>\n' +
        (c.tagline ? '<p class="preach-card__tagline">' + esc(c.tagline) + '</p>\n' : '') + '</div>\n<ul class="preach-list">\n';
      (c.rows || []).forEach(function (r) {
        h += '<li class="preach-row">\n<span class="preach-row__date">' + esc(r.date) + '</span>\n<span class="preach-row__who">' + esc(r.who) +
          (r.tag ? '<span class="preach-row__tag' + (r.tagStyle === 'gold' ? ' preach-row__tag--gold' : '') + '">' + esc(r.tag) + '</span>' : '') +
          '</span>\n</li>\n';
      });
      h += '</ul>\n' + (c.footer ? '<p class="preach-card__footer">' + inline(c.footer) + '</p>\n' : '') + '</article>\n';
    });
    return h + '</div>\n</div>\n</section>';
  };

  blocks.welcome = function (b, ctx) {
    let h = '<section class="section section--ivory welcome" aria-labelledby="' + ctx.id + '-heading">\n<div class="container container--narrow" style="text-align:center;">\n' +
      '<h2 id="' + ctx.id + '-heading" class="section__heading section__heading--cobalt">' + esc(b.heading) + '</h2>\n' + divider('cobalt') + '\n' +
      (b.lead ? '<p class="section__lead">' + inline(b.lead) + '</p>\n' : '');
    paragraphs(b.body).forEach(function (p) { h += '<p class="section__body" style="margin-top: 1.5rem;">' + p + '</p>\n'; });
    const btn = b.button ? button(b.button, BTN_CLASS.primary) : '';
    if (btn) h += '<div style="margin-top: 2.5rem;">\n' + btn + '\n</div>\n';
    return h + '</div>\n</section>';
  };

  blocks.worship = function (b, ctx) {
    const site = ctx.site;
    return '<section class="section section--lavender" aria-labelledby="' + ctx.id + '-heading">\n<div class="container" style="text-align:center;">\n<header class="section__header">\n' +
      '<h2 id="' + ctx.id + '-heading" class="section__heading">' + esc(b.heading) + '</h2>\n' + divider('cobalt') + '\n</header>\n' +
      '<div class="worship-card">\n<div class="worship-card__icon" aria-hidden="true">\n' + ICONS.clock + '\n</div>\n' +
      '<p class="worship-card__day">' + esc(b.day) + '</p>\n<p class="worship-card__time">' + esc(b.time) + '</p>\n' +
      (b.note ? '<p class="worship-card__note">' + inline(b.note) + '</p>\n' : '') +
      '<hr class="worship-card__rule">\n<p class="worship-card__address">\n' + esc(site.addressLine1) + '<br>\n' + esc(site.addressLine2) + '\n</p>\n' +
      '<a href="' + escAttr(site.mapsUrl) + '" class="btn btn--primary btn--sm" rel="noopener noreferrer" target="_blank" aria-label="Get directions to Bethany Presbyterian Church in Google Maps">\n' + esc(b.buttonLabel || 'Get Directions') + '\n</a>\n' +
      '</div>\n</div>\n</section>';
  };

  blocks.connect = function (b, ctx) {
    const site = ctx.site;
    return '<section class="section section--cobalt connect" aria-labelledby="' + ctx.id + '-heading">\n<div class="container">\n<header class="section__header">\n' +
      '<h2 id="' + ctx.id + '-heading" class="section__heading section__heading--light">' + esc(b.heading) + '</h2>\n' + divider('ivory') + '\n' +
      (b.lead ? '<p>' + inline(b.lead) + '</p>\n' : '') + '</header>\n<div class="grid-cards">\n' +
      '<article class="action-card" aria-label="Watch our live worship service">\n<div class="action-card__icon" aria-hidden="true">\n' + ICONS.video + '\n</div>\n' +
      '<h3 class="action-card__title">' + esc(b.liveTitle) + '</h3>\n<p class="action-card__body">' + inline(b.liveBody) + '</p>\n' +
      liveButton(site, b.liveLabel || 'Watch on Facebook', 'Watch our Sunday worship live on Facebook') + '\n</article>\n' +
      '<article class="action-card" aria-label="Give online to support our ministry">\n<div class="action-card__icon" aria-hidden="true">\n' + ICONS.give + '\n</div>\n' +
      '<h3 class="action-card__title">' + esc(b.giveTitle) + '</h3>\n<p class="action-card__body">' + inline(b.giveBody) + '</p>\n' +
      giveButton(site, b.giveLabel || 'Give Online') + '\n</article>\n' +
      '</div>\n</div>\n</section>';
  };

  blocks.location = function (b, ctx) {
    const site = ctx.site;
    function detail(icon, label, value, after) {
      return '<div class="contact-detail">\n<div class="contact-detail__icon" aria-hidden="true">\n' + icon + '\n</div>\n<div>\n<p class="contact-detail__label">' + label + '</p>\n<p class="contact-detail__value">\n' + value + '\n</p>\n' + (after || '') + '</div>\n</div>\n';
    }
    return '<section class="section section--ivory" aria-labelledby="' + ctx.id + '-heading">\n<div class="container">\n<header class="section__header">\n' +
      '<h2 id="' + ctx.id + '-heading" class="section__heading">' + esc(b.heading) + '</h2>\n' + divider('cobalt') + '\n</header>\n<div class="location__grid">\n' +
      '<div class="map-container">\n<iframe title="Map showing Bethany Presbyterian Church at ' + escAttr(site.addressLine1 + ', ' + site.addressLine2) + '" src="' + escAttr(site.mapsEmbed) + '" width="100%" height="340" allowfullscreen loading="lazy" referrerpolicy="no-referrer-when-downgrade"></iframe>\n</div>\n' +
      '<address class="contact-details">\n' +
      detail(ICONS.pin, 'Address', esc(site.addressLine1) + '<br>' + esc(site.addressShort),
        '<a href="' + escAttr(site.mapsUrl) + '" class="contact-detail__maplink" rel="noopener noreferrer" target="_blank">Open in Google Maps ↗</a>\n') +
      detail(ICONS.phone, 'Phone', '<a href="#" data-obf="phone-church" data-obf-text></a>') +
      detail(ICONS.mail, 'Email', '<a href="#" data-obf="email-office" data-obf-text></a>') +
      detail(ICONS.calendar, 'Worship', esc(site.worshipSummary)) +
      '</address>\n</div>\n</div>\n</section>';
  };

  blocks.social = function (b, ctx) {
    const site = ctx.site;
    return '<section class="section social section--ivory" aria-labelledby="' + ctx.id + '-heading">\n<div class="container container--narrow" style="text-align:center;">\n' +
      '<h2 id="' + ctx.id + '-heading" class="section__heading">' + esc(b.heading) + '</h2>\n' +
      (b.body ? '<p style="color:var(--clr-slate); margin-inline:auto; margin-top:0.75rem;">' + inline(b.body) + '</p>\n' : '') +
      '<div class="social__links">\n' +
      '<a href="' + escAttr(site.facebookUrl) + '" class="social__link social__link--facebook" rel="noopener noreferrer" target="_blank" aria-label="Bethany Presbyterian Church on Facebook">\n' + ICONS.facebook + '\nFacebook\n</a>\n' +
      '<a href="' + escAttr(site.youtubeUrl) + '" class="social__link social__link--youtube" rel="noopener noreferrer" target="_blank" aria-label="Bethany Presbyterian Church on YouTube">\n' + ICONS.youtube + '\nYouTube\n</a>\n' +
      '</div>\n</div>\n</section>';
  };

  /* ── Document shell ───────────────────────────────────── */

  function head(page, site, opts) {
    const isHome = page.kind === 'home';
    const fileName = isHome ? 'index.html' : page.slug + '.html';
    const title = isHome ? site.name + ' — Ontario, Oregon' : page.title + ' — ' + site.name;
    const ogTitle = isHome ? site.name : page.title + ' · ' + site.name;
    const url = site.domain + '/' + (isHome ? '' : fileName);
    let h = '<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="UTF-8">\n<meta name="viewport" content="width=device-width, initial-scale=1.0">\n';
    if (opts.preview) h += '<base href="../">\n';
    h += '<meta name="description" content="' + escAttr(page.description || '') + '">\n' +
      '<title>' + esc(title) + '</title>\n' +
      '<meta property="og:title" content="' + escAttr(ogTitle) + '">\n' +
      '<meta property="og:description" content="' + escAttr(page.shareDescription || page.description || '') + '">\n' +
      '<meta property="og:type" content="website">\n' +
      '<meta property="og:url" content="' + escAttr(url) + '">\n' +
      '<link rel="icon" type="image/svg+xml" href="./images/emblem-color.svg">\n' +
      '<link rel="preconnect" href="https://fonts.googleapis.com">\n<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n' +
      '<link href="https://fonts.googleapis.com/css2?family=Playfair+Display:ital,wght@0,400;0,600;0,700;1,400;1,600&family=Inter:wght@300;400;500;600&display=swap" rel="stylesheet">\n' +
      '<link rel="stylesheet" href="./css/style.css">\n';
    if (isHome) {
      h += '<script type="application/ld+json">\n' + JSON.stringify({
        '@context': 'https://schema.org', '@type': 'Church', name: site.name,
        address: { '@type': 'PostalAddress', streetAddress: site.addressLine1, addressLocality: 'Ontario', addressRegion: 'OR', postalCode: site.postalCode, addressCountry: 'US' },
        telephone: site.phoneSchema, email: site.emailSchema, url: site.domain, openingHours: site.openingHours
      }, null, 2) + '\n</script>\n';
    }
    return h + '</head>\n';
  }

  function header(page, site) {
    const current = page.kind === 'home' ? './index.html' : './' + page.slug + '.html';
    let h = '<body>\n<a class="skip-link" href="#main-content">Skip to main content</a>\n<div class="nav-overlay" aria-hidden="true"></div>\n' +
      '<header class="site-header" role="banner">\n<div class="container header__inner">\n' +
      '<a href="./index.html" class="header__logo" aria-label="Bethany Presbyterian Church — Home">\n<img src="./images/emblem-color.svg" alt="" aria-hidden="true" width="31" height="44">\n' +
      '<span class="header__church-name">\n<span class="header__name-main">Bethany</span>\n<span class="header__name-sub">Presbyterian Church</span>\n</span>\n</a>\n' +
      '<button class="nav-toggle" aria-expanded="false" aria-controls="main-nav" aria-label="Open navigation menu">\n<span class="nav-toggle__bar"></span>\n<span class="nav-toggle__bar"></span>\n<span class="nav-toggle__bar"></span>\n</button>\n' +
      '<nav id="main-nav" class="main-nav" aria-label="Main navigation">\n<ul class="nav__list" role="list">\n';
    site.nav.forEach(function (n) {
      h += '<li><a href="' + escAttr(n.url) + '" class="nav__link"' + (n.url === current ? ' aria-current="page"' : '') + '>' + esc(n.label) + '</a></li>\n';
    });
    h += '<li><a href="' + escAttr(site.giveUrl) + '" class="nav__link nav__link--give" rel="noopener noreferrer" target="_blank" aria-label="Give online to Bethany Presbyterian Church">Give</a></li>\n' +
      '</ul>\n</nav>\n</div>\n</header>\n\n<main id="main-content">\n';
    return h;
  }

  function footer(site, opts) {
    let h = '</main>\n\n<footer class="site-footer" role="contentinfo">\n<div class="container">\n<div class="footer__inner">\n' +
      '<div>\n<div class="footer__brand">\n<img src="./images/emblem-white.svg" alt="" aria-hidden="true" width="34" height="48">\n<p class="footer__church-name">Bethany Presbyterian<br>Church</p>\n</div>\n' +
      '<p class="footer__tagline">' + esc(site.tagline) + '</p>\n</div>\n' +
      '<nav aria-label="Footer navigation">\n<p class="footer__nav-heading">Pages</p>\n<ul class="footer__nav-list" role="list">\n';
    site.footerNav.forEach(function (n) {
      h += '<li><a href="' + escAttr(n.url) + '" class="footer__nav-link">' + esc(n.label) + '</a></li>\n';
    });
    h += '</ul>\n</nav>\n<address>\n<p class="footer__nav-heading">Contact</p>\n<ul class="footer__contact-list" role="list">\n' +
      '<li class="footer__contact-item">\n' + ICONS.pin.replace('<svg', '<svg aria-hidden="true"') + '\n<a href="' + escAttr(site.mapsUrl) + '" rel="noopener noreferrer" target="_blank">\n' + esc(site.addressLine1 + ', ' + site.addressShort) + '\n</a>\n</li>\n' +
      '<li class="footer__contact-item">\n' + ICONS.phone.replace('<svg', '<svg aria-hidden="true"') + '\n<a href="#" data-obf="phone-church" data-obf-text></a>\n</li>\n' +
      '<li class="footer__contact-item">\n' + ICONS.mail.replace('<svg', '<svg aria-hidden="true"') + '\n<a href="#" data-obf="email-office" data-obf-text></a>\n</li>\n' +
      '<li class="footer__contact-item">\n' + ICONS.clockThin + '\n<span>' + esc(site.worshipSummary) + '</span>\n</li>\n' +
      '</ul>\n</address>\n</div>\n' +
      '<div class="footer__bottom">\n<p class="footer__copyright">\n<small>&copy; <span id="footer-year"></span> ' + esc(site.name) + ' · Ontario, Oregon · All rights reserved. · <a href="./privacy.html" class="footer__privacy-link">Privacy Policy</a></small>\n</p>\n' +
      '<div class="footer__social-links" aria-label="Social media links">\n' +
      '<a href="' + escAttr(site.facebookUrl) + '" class="footer__social-link" aria-label="Facebook" rel="noopener noreferrer" target="_blank">\n' + ICONS.facebook + '\n</a>\n' +
      '<a href="' + escAttr(site.youtubeUrl) + '" class="footer__social-link" aria-label="YouTube" rel="noopener noreferrer" target="_blank">\n' + ICONS.youtube + '\n</a>\n' +
      '</div>\n</div>\n</div>\n</footer>\n\n' +
      '<script>\ndocument.getElementById(\'footer-year\').textContent = new Date().getFullYear();\n</script>\n<script src="./js/main.js"></script>\n';
    if (!opts.preview) h += '<script data-goatcounter="https://bethanyweb.goatcounter.com/count" async src="https://gc.zgo.at/count.js"></script>\n';
    return h + '</body>\n</html>\n';
  }

  /* ── Public API ───────────────────────────────────────── */

  /**
   * renderPage(page, site, opts) → HTML string
   *   page: { kind: 'home'|'page', slug, title, description, blocks: [...] }
   *   opts: { preview: bool }
   */
  function renderPage(page, site, opts) {
    opts = opts || {};
    let body = '';
    (page.blocks || []).forEach(function (b, i) {
      if (!b || b.hidden) return;
      const fn = blocks[b.type];
      if (!fn) return;
      const html = fn(b, { site: site, page: page, id: b.type + '-' + (i + 1) });
      if (html) body += '\n<!-- ─── ' + b.type.toUpperCase() + ' ─── -->\n' + html + '\n';
    });
    return head(page, site, opts).replace('<html lang="en">', '<!-- Generated by the Bethany Editor from content/pages/' + (page.kind === 'home' ? 'home' : page.slug) + '.json. Edit there, not here. -->\n<html lang="en">') + header(page, site) + body + footer(site, opts);
  }

  return {
    renderPage: renderPage,
    renderBlock: function (b, site, page, i) { const fn = blocks[b.type]; return fn ? fn(b, { site: site, page: page, id: b.type + '-' + (i + 1) }) : ''; },
    esc: esc, inline: inline, paragraphs: paragraphs, safeUrl: safeUrl, slugify: slugify, youtubeId: youtubeId,
    blockTypes: Object.keys(blocks)
  };
}));
