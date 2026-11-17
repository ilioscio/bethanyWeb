/**
 * Bethany Editor — app.js
 *
 * The editor screen. Loads page models from the repository, builds forms
 * from the block catalogue (blocks.js), shows a live preview rendered by
 * render.js, and publishes by committing JSON + HTML (+ photos) to GitHub.
 *
 * Drafts are autosaved to localStorage so nothing is lost if the tab closes.
 */
(function () {
  'use strict';

  const R = BethanyRender, B = BethanyBlocks;

  const CONFIG = {
    owner: 'ilioscio',
    repo: 'bethanyWeb',
    branch: 'main',
    liveBase: 'https://www.bethanypresbyterianontario.com/',
    author: { name: 'Bethany Office', email: 'bethanypresoffice@users.noreply.github.com' },
    commitPrefix: 'editor: ',
    maxImageWidth: 1600,
    jpegQuality: 0.85,
    draftWarnBytes: 4 * 1024 * 1024
  };

  const LOCAL = new URLSearchParams(location.search).has("local");
  const gh = LOCAL ? new BethanyLocalRepo() : new BethanyGitHub(CONFIG);

  const state = {
    site: null, siteSha: null,
    pages: [],            // [{ slug, file, title, kind, sha }]
    current: null,        // { slug, file, page, sha, isNew }
    dirty: false,
    previewMode: 'desktop'
  };

  /* ── DOM helpers ──────────────────────────────────────── */

  const $ = function (sel, el) { return (el || document).querySelector(sel); };
  function h(tag, attrs, children) {
    const el = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'class') el.className = attrs[k];
      else if (k === 'text') el.textContent = attrs[k];
      else if (k === 'html') el.innerHTML = attrs[k];
      else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] === true) el.setAttribute(k, '');
      else if (attrs[k] !== false && attrs[k] != null) el.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) { if (c != null) el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return el;
  }
  let uid = 0;
  function nextId() { return 'f' + (++uid); }

  function toast(msg, kind) {
    const t = $('#toast');
    t.textContent = msg;
    t.className = 'toast is-visible' + (kind ? ' toast--' + kind : '');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(function () { t.className = 'toast'; }, kind === 'error' ? 9000 : 4500);
  }

  function setBusy(on, msg) {
    const b = $('#busy');
    b.hidden = !on;
    $('#busy-msg').textContent = msg || 'Working…';
  }

  function modal(opts) {
    return new Promise(function (resolve) {
      const dlg = $('#modal');
      $('#modal-title').textContent = opts.title;
      const body = $('#modal-body');
      body.innerHTML = '';
      if (typeof opts.body === 'string') body.appendChild(h('p', { text: opts.body }));
      else if (opts.body) body.appendChild(opts.body);
      const ok = $('#modal-ok'), cancel = $('#modal-cancel');
      ok.textContent = opts.okLabel || 'OK';
      ok.className = 'btn-e ' + (opts.danger ? 'btn-e--danger' : 'btn-e--primary');
      cancel.hidden = opts.noCancel === true;
      function done(v) { dlg.close(); ok.onclick = cancel.onclick = null; resolve(v); }
      ok.onclick = function () { done(true); };
      cancel.onclick = function () { done(false); };
      dlg.onclose = function () { resolve(false); };
      dlg.showModal();
    });
  }

  /* ── Drafts ───────────────────────────────────────────── */

  function draftKey(slug) { return 'bethany-editor-draft:' + slug; }
  function saveDraft() {
    if (!state.current) return;
    try {
      const json = JSON.stringify({ page: state.current.page, baseSha: state.current.sha, isNew: state.current.isNew, savedAt: Date.now() });
      localStorage.setItem(draftKey(state.current.slug), json);
      $('#draft-status').textContent = 'Draft saved ' + new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      if (json.length > CONFIG.draftWarnBytes) toast('This draft holds several large photos. Publish soon so nothing is lost.', 'warn');
    } catch (e) {
      $('#draft-status').textContent = 'Could not autosave (browser storage full). Publish soon.';
    }
  }
  function loadDraft(slug) { try { const d = localStorage.getItem(draftKey(slug)); return d ? JSON.parse(d) : null; } catch (e) { return null; } }
  function clearDraft(slug) { try { localStorage.removeItem(draftKey(slug)); } catch (e) {} }

  function markDirty() {
    state.dirty = true;
    saveDraft();
    schedulePreview();
  }

  /* ── Connect screen ───────────────────────────────────── */

  async function connect(token) {
    gh.setToken(token);
    setBusy(true, 'Checking the key…');
    try {
      await gh.verify();
      await loadSite();
      showEditor();
    } catch (e) {
      gh.setToken('');
      $('#connect-error').textContent = /401|Bad credentials/.test(e.message) ? 'That key was not accepted. Check for missing characters and try again.' : e.message;
      $('#connect-error').hidden = false;
    } finally { setBusy(false); }
  }

  function showConnect() {
    $('#screen-connect').hidden = false;
    $('#screen-editor').hidden = true;
    $('#token-input').focus();
  }

  function showEditor() {
    $('#screen-connect').hidden = true;
    $('#screen-editor').hidden = false;
    renderPageList();
    const last = sessionStorage.getItem('bethany-editor-last') || 'home';
    openPage(state.pages.some(function (p) { return p.slug === last; }) ? last : 'home');
  }

  /* ── Loading ──────────────────────────────────────────── */

  async function loadSite() {
    const s = await gh.getJson('content/site.json');
    state.site = s.data; state.siteSha = s.sha;
    const entries = await gh.listDir('content/pages');
    state.pages = [];
    for (const e of entries) {
      if (!e.name.endsWith('.json')) continue;
      const slug = e.name.replace(/\.json$/, '');
      state.pages.push({ slug: slug, file: e.path, sha: e.sha, title: slug === 'home' ? 'Home' : slug, kind: slug === 'home' ? 'home' : 'page' });
    }
    // Titles need the file contents; fetch lazily but cheaply (small files).
    await Promise.all(state.pages.map(async function (p) {
      if (p.slug === 'home') return;
      try { const j = await gh.getJson(p.file); p.title = j.data.title || p.slug; } catch (e) {}
    }));
    state.pages.sort(function (a, b) { return a.slug === 'home' ? -1 : b.slug === 'home' ? 1 : a.title.localeCompare(b.title); });
  }

  function renderPageList() {
    const ul = $('#page-list');
    ul.innerHTML = '';
    state.pages.forEach(function (p) {
      const hasDraft = !!loadDraft(p.slug);
      ul.appendChild(h('li', null, [
        h('button', { class: 'page-item' + (state.current && state.current.slug === p.slug ? ' is-current' : ''), type: 'button', onclick: function () { openPage(p.slug); } }, [
          h('span', { class: 'page-item__title', text: p.title }),
          h('span', { class: 'page-item__meta', text: p.slug === 'home' ? 'index.html' : p.slug + '.html' }),
          hasDraft ? h('span', { class: 'page-item__draft', text: 'draft' }) : null
        ])
      ]));
    });
    const dev = $('#dev-pages');
    dev.innerHTML = '';
    (state.site.protectedFiles || []).filter(function (f) { return !['index', 'editor', 'content', 'css', 'js', 'images'].includes(f); }).forEach(function (f) {
      dev.appendChild(h('li', { text: f + '.html' }));
    });
  }

  async function openPage(slug) {
    if (state.current && state.current.slug !== slug && state.dirty) saveDraft();
    const entry = state.pages.find(function (p) { return p.slug === slug; });
    if (!entry) return;
    setBusy(true, 'Opening ' + entry.title + '…');
    try {
      const draft = loadDraft(slug);
      let page, sha = entry.sha;
      if (draft) {
        page = draft.page;
        $('#draft-banner').hidden = false;
      } else {
        const j = await gh.getJson(entry.file);
        page = j.data; sha = j.sha;
        $('#draft-banner').hidden = true;
      }
      state.current = { slug: slug, file: entry.file, page: page, sha: sha, isNew: !!(draft && draft.isNew) };
      state.dirty = !!draft;
      sessionStorage.setItem('bethany-editor-last', slug);
      renderEditor();
      renderPageList();
      renderPreview();
    } catch (e) { toast('Could not open that page: ' + e.message, 'error'); }
    finally { setBusy(false); }
  }

  /* ── Editor form ──────────────────────────────────────── */

  function renderEditor() {
    const cur = state.current, page = cur.page, isHome = page.kind === 'home';
    $('#editor-title').textContent = isHome ? 'Home page' : page.title;
    $('#editor-file').textContent = isHome ? 'index.html' : page.slug + '.html';
    $('#btn-delete').hidden = isHome;
    $('#btn-view-live').href = CONFIG.liveBase + (isHome ? '' : page.slug + '.html');

    // Page settings
    const settings = $('#page-settings');
    settings.innerHTML = '';
    if (!isHome) {
      settings.appendChild(field({ key: 'title', kind: 'text', label: 'Page name (shown in the browser tab and when shared)', required: true }, page, function () {
        $('#editor-title').textContent = page.title; const e = state.pages.find(function (p) { return p.slug === cur.slug; }); if (e) e.title = page.title; renderPageList();
      }));
    }
    settings.appendChild(field({ key: 'description', kind: 'textarea', rows: 2, label: 'One-sentence summary for search engines and social media' }, page));

    // Blocks
    const list = $('#block-list');
    list.innerHTML = '';
    page.blocks.forEach(function (block, i) { list.appendChild(blockCard(block, i)); });
    $('#block-count').textContent = page.blocks.length + (page.blocks.length === 1 ? ' section' : ' sections');
  }

  function blockCard(block, i) {
    const page = state.current.page, t = B.types[block.type] || { label: block.type, fields: [] };
    const isHome = page.kind === 'home';
    const locked = !!t.home || !!t.single;
    const card = h('article', { class: 'block' + (block.hidden ? ' is-hidden' : ''), 'data-index': i, 'aria-label': t.label });
    const body = h('div', { class: 'block__body', id: nextId() });
    const open = !!block._open;

    const toggle = h('button', { type: 'button', class: 'block__toggle', 'aria-expanded': String(open), 'aria-controls': body.id, onclick: function () {
      block._open = !block._open; body.hidden = !block._open; toggle.setAttribute('aria-expanded', String(block._open)); card.classList.toggle('is-open', block._open);
    } }, [
      h('span', { class: 'block__icon', 'aria-hidden': 'true', text: t.icon || '▪' }),
      h('span', { class: 'block__label', text: t.label }),
      h('span', { class: 'block__summary', text: summary(block) })
    ]);

    const tools = h('div', { class: 'block__tools' }, [
      h('button', { type: 'button', class: 'icon-btn', title: 'Move up', 'aria-label': 'Move ' + t.label + ' up', disabled: i === 0 || (block.type === 'hero' || block.type === 'banner'), onclick: function () { move(i, -1); } }, ['↑']),
      h('button', { type: 'button', class: 'icon-btn', title: 'Move down', 'aria-label': 'Move ' + t.label + ' down', disabled: i === page.blocks.length - 1 || (block.type === 'hero' || block.type === 'banner'), onclick: function () { move(i, 1); } }, ['↓']),
      h('label', { class: 'switch', title: block.hidden ? 'Hidden from the website' : 'Shown on the website' }, [
        h('input', { type: 'checkbox', checked: !block.hidden, onchange: function (e) { block.hidden = !e.target.checked; card.classList.toggle('is-hidden', block.hidden); markDirty(); } }),
        h('span', { text: 'Show' })
      ]),
      locked ? null : h('button', { type: 'button', class: 'icon-btn icon-btn--danger', title: 'Remove this section', 'aria-label': 'Remove ' + t.label, onclick: async function () {
        if (await modal({ title: 'Remove this section?', body: 'The "' + t.label + '" section will be removed from this page. You can still Discard draft to get it back before publishing.', okLabel: 'Remove', danger: true })) {
          page.blocks.splice(i, 1); markDirty(); renderEditor();
        }
      } }, ['✕'])
    ]);

    if (t.help) body.appendChild(h('p', { class: 'block__help', text: t.help }));
    t.fields.forEach(function (f) { body.appendChild(field(f, block, function () { $('.block__summary', card).textContent = summary(block); })); });
    body.hidden = !open;
    if (open) card.classList.add('is-open');

    card.appendChild(h('header', { class: 'block__head' }, [toggle, tools]));
    card.appendChild(body);
    return card;
  }

  function summary(block) {
    const s = block.title || block.heading || block.month || (block.image && block.image.alt) || (block.buttons && block.buttons[0] && block.buttons[0].label) || '';
    return block.hidden ? '(hidden) ' + s : s;
  }

  function move(i, dir) {
    const blocks = state.current.page.blocks, j = i + dir;
    if (j < 0 || j >= blocks.length) return;
    if (blocks[j].type === 'hero' || blocks[j].type === 'banner') return;
    const tmp = blocks[i]; blocks[i] = blocks[j]; blocks[j] = tmp;
    markDirty(); renderEditor();
    const el = $('#block-list').children[j]; if (el) $('.block__toggle', el).focus();
  }

  /* ── Fields ───────────────────────────────────────────── */

  function field(f, data, onChange) {
    const id = nextId();
    const wrap = h('div', { class: 'field field--' + f.kind });
    const change = function () { markDirty(); if (onChange) onChange(); };
    const labelText = f.label + (f.required ? ' *' : '');

    if (f.kind === 'text' || f.kind === 'url') {
      wrap.appendChild(h('label', { for: id, text: labelText }));
      const input = h('input', { type: 'text', id: id, value: data[f.key] || '', placeholder: f.placeholder || '', autocomplete: 'off', spellcheck: f.kind === 'url' ? 'false' : 'true', oninput: function (e) { data[f.key] = e.target.value; change(); } });
      if (f.kind === 'url') {
        const row = h('div', { class: 'url-row' });
        row.appendChild(input);
        row.appendChild(pagePicker(function (url) { input.value = url; data[f.key] = url; change(); }));
        wrap.appendChild(row);
        wrap.appendChild(h('p', { class: 'field__hint', text: 'Pick one of our pages, or paste a full web address starting with https://' }));
      } else wrap.appendChild(input);
      return wrap;
    }

    if (f.kind === 'textarea') {
      wrap.appendChild(h('label', { for: id, text: labelText }));
      wrap.appendChild(h('textarea', { id: id, rows: f.rows || 4, oninput: function (e) { data[f.key] = e.target.value; change(); } }, [data[f.key] || '']));
      if (f.rich) wrap.appendChild(h('p', { class: 'field__hint', html: 'Leave an empty line between paragraphs. <b>**bold**</b>, <i>_italic_</i>, and links like [our history](./history.html).' }));
      return wrap;
    }

    if (f.kind === 'bool') {
      wrap.appendChild(h('label', { class: 'check' }, [
        h('input', { type: 'checkbox', id: id, checked: !!data[f.key], onchange: function (e) { data[f.key] = e.target.checked; change(); } }),
        h('span', { text: f.label })
      ]));
      return wrap;
    }

    if (f.kind === 'select') {
      wrap.appendChild(h('label', { for: id, text: labelText }));
      const sel = h('select', { id: id, onchange: function (e) { data[f.key] = e.target.value; change(); } },
        f.options.map(function (o) { return h('option', { value: o.value, selected: (data[f.key] || f.options[0].value) === o.value, text: o.label }); }));
      wrap.appendChild(sel);
      return wrap;
    }

    if (f.kind === 'link') {
      if (!data[f.key]) data[f.key] = { label: '', url: '' };
      wrap.appendChild(h('fieldset', { class: 'group' }, [
        h('legend', { text: f.label }),
        field({ key: 'label', kind: 'text', label: 'Button text' }, data[f.key], onChange),
        field({ key: 'url', kind: 'url', label: 'Goes to' }, data[f.key], onChange)
      ]));
      return wrap;
    }

    if (f.kind === 'image') return imageField(f, data, onChange);

    if (f.kind === 'list') {
      if (!Array.isArray(data[f.key])) data[f.key] = [];
      const arr = data[f.key];
      const fs = h('fieldset', { class: 'group group--list' }, [h('legend', { text: f.label })]);
      const items = h('div', { class: 'list-items' });
      function renderItems() {
        items.innerHTML = '';
        arr.forEach(function (item, i) {
          const row = h('div', { class: 'list-item' });
          const head = h('div', { class: 'list-item__head' }, [
            h('span', { class: 'list-item__n', text: '#' + (i + 1) }),
            h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Move up', disabled: i === 0, onclick: function () { arr.splice(i - 1, 0, arr.splice(i, 1)[0]); change(); renderItems(); } }, ['↑']),
            h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Move down', disabled: i === arr.length - 1, onclick: function () { arr.splice(i + 1, 0, arr.splice(i, 1)[0]); change(); renderItems(); } }, ['↓']),
            h('button', { type: 'button', class: 'icon-btn icon-btn--danger', 'aria-label': 'Remove', onclick: function () { arr.splice(i, 1); change(); renderItems(); } }, ['✕'])
          ]);
          row.appendChild(head);
          f.fields.forEach(function (sub) { row.appendChild(field(sub, item, onChange)); });
          items.appendChild(row);
        });
        addBtn.disabled = !!(f.max && arr.length >= f.max);
      }
      const addBtn = h('button', { type: 'button', class: 'btn-e btn-e--small', onclick: function () {
        const blank = {};
        f.fields.forEach(function (sub) { blank[sub.key] = sub.kind === 'list' ? [] : sub.kind === 'bool' ? false : sub.kind === 'select' ? sub.options[0].value : sub.kind === 'link' ? { label: '', url: '' } : sub.kind === 'image' ? { src: '', alt: '', decorative: false } : ''; });
        arr.push(blank); change(); renderItems();
        const last = items.lastElementChild; if (last) { const inp = $('input, textarea', last); if (inp) inp.focus(); }
      } }, ['+ Add ' + (f.label.replace(/s$/, '').toLowerCase())]);
      renderItems();
      fs.appendChild(items);
      fs.appendChild(addBtn);
      wrap.appendChild(fs);
      return wrap;
    }
    return wrap;
  }

  function pagePicker(onPick) {
    const sel = h('select', { 'aria-label': 'Pick a page', onchange: function (e) { if (e.target.value) { onPick(e.target.value); e.target.value = ''; } } }, [h('option', { value: '', text: 'Pick a page…' })]);
    const all = [{ label: 'Home', url: './index.html' }].concat(
      (state.site.protectedFiles || []).filter(function (f) { return !['index', 'editor', 'content', 'css', 'js', 'images'].includes(f); }).map(function (f) { return { label: f.replace(/-/g, ' ') + ' (' + f + '.html)', url: './' + f + '.html' }; }),
      state.pages.filter(function (p) { return p.slug !== 'home'; }).map(function (p) { return { label: p.title, url: './' + p.slug + '.html' }; }),
      [{ label: 'Give online', url: state.site.giveUrl }, { label: 'Watch live on Facebook', url: state.site.liveUrl }, { label: 'Facebook page', url: state.site.facebookUrl }, { label: 'YouTube channel', url: state.site.youtubeUrl }, { label: 'Google Maps', url: state.site.mapsUrl }]
    );
    all.forEach(function (o) { sel.appendChild(h('option', { value: o.url, text: o.label })); });
    return sel;
  }

  function imageField(f, data, onChange) {
    if (!data[f.key]) data[f.key] = { src: '', alt: '', decorative: false };
    const img = data[f.key];
    const id = nextId();
    const wrap = h('div', { class: 'field field--image' });
    const fs = h('fieldset', { class: 'group' }, [h('legend', { text: f.label + (f.required ? ' *' : '') })]);
    const thumb = h('img', { class: 'image-thumb', alt: '', hidden: !img.src });
    if (img.src) thumb.src = img.src.indexOf('data:') === 0 ? img.src : '../' + img.src.replace(/^\.\//, '');
    const fileInput = h('input', { type: 'file', id: id, accept: 'image/*', onchange: async function (e) {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      setBusy(true, 'Preparing photo…');
      try {
        img.src = await resizeImage(file, CONFIG.maxImageWidth, CONFIG.jpegQuality);
        img._name = file.name;
        thumb.src = img.src; thumb.hidden = false; removeBtn.hidden = false;
        markDirty(); if (onChange) onChange();
        altInput.focus();
      } catch (err) { toast('That file could not be used as a photo: ' + err.message, 'error'); }
      finally { setBusy(false); e.target.value = ''; }
    } });
    const removeBtn = h('button', { type: 'button', class: 'btn-e btn-e--small', hidden: !img.src, onclick: function () { img.src = ''; thumb.hidden = true; removeBtn.hidden = true; markDirty(); if (onChange) onChange(); } }, ['Remove photo']);
    const altInput = h('input', { type: 'text', id: id + 'alt', value: img.alt || '', placeholder: 'e.g. Members gathered on the church steps after the Easter service', oninput: function (e) { img.alt = e.target.value; markDirty(); if (onChange) onChange(); } });
    fs.appendChild(h('div', { class: 'image-row' }, [thumb, h('div', null, [
      h('label', { for: id, class: 'btn-e btn-e--small btn-e--file', text: img.src ? 'Choose a different photo' : 'Choose a photo' }), fileInput, ' ', removeBtn,
      h('p', { class: 'field__hint', text: 'JPG or PNG from your computer. Large photos are shrunk automatically.' })
    ])]));
    fs.appendChild(h('div', { class: 'field' }, [h('label', { for: id + 'alt', text: 'Describe the photo for blind visitors *' }), altInput]));
    fs.appendChild(h('div', { class: 'field' }, [h('label', { class: 'check' }, [
      h('input', { type: 'checkbox', checked: !!img.decorative, onchange: function (e) { img.decorative = e.target.checked; altInput.disabled = img.decorative; markDirty(); } }),
      h('span', { text: 'This photo is only decorative (no description needed)' })
    ])]));
    altInput.disabled = !!img.decorative;
    wrap.appendChild(fs);
    return wrap;
  }

  function resizeImage(file, maxW, quality) {
    return new Promise(function (resolve, reject) {
      if (!/^image\//.test(file.type)) return reject(new Error('not an image file'));
      const url = URL.createObjectURL(file);
      const im = new Image();
      im.onload = function () {
        const scale = Math.min(1, maxW / im.naturalWidth);
        const w = Math.round(im.naturalWidth * scale), hgt = Math.round(im.naturalHeight * scale);
        const c = document.createElement('canvas'); c.width = w; c.height = hgt;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, hgt);
        ctx.drawImage(im, 0, 0, w, hgt);
        URL.revokeObjectURL(url);
        resolve(c.toDataURL('image/jpeg', quality));
      };
      im.onerror = function () { URL.revokeObjectURL(url); reject(new Error('the browser could not read it')); };
      im.src = url;
    });
  }

  /* ── Add block ────────────────────────────────────────── */

  function renderAddMenu() {
    const menu = $('#add-menu');
    menu.innerHTML = '';
    B.addable.forEach(function (type) {
      const t = B.types[type];
      menu.appendChild(h('li', null, [h('button', { type: 'button', class: 'add-item', onclick: function () {
        const page = state.current.page;
        const b = B.create(type); b._open = true;
        page.blocks.push(b); markDirty(); renderEditor();
        const last = $('#block-list').lastElementChild; if (last) { last.scrollIntoView({ behavior: 'smooth', block: 'start' }); const inp = $('input, textarea', last); if (inp) inp.focus(); }
        $('#add-details').open = false;
      } }, [h('span', { class: 'add-item__icon', 'aria-hidden': 'true', text: t.icon }), h('span', null, [h('strong', { text: t.label }), h('small', { text: t.help || '' })])])]));
    });
  }

  /* ── Preview ──────────────────────────────────────────── */

  let previewTimer = null;
  function schedulePreview() { clearTimeout(previewTimer); previewTimer = setTimeout(renderPreview, 400); }

  function renderPreview() {
    if (!state.current) return;
    const frame = $('#preview');
    const page = cleanPage(state.current.page);
    let html;
    try { html = R.renderPage(page, state.site, { preview: true }); }
    catch (e) { html = '<p style="font-family:sans-serif;padding:2rem">Preview error: ' + R.esc(e.message) + '</p>'; }
    // Keep scroll position between re-renders
    let y = 0; try { y = frame.contentWindow.scrollY; } catch (e) {}
    frame.onload = function () { try { frame.contentWindow.scrollTo(0, y); } catch (e) {} };
    frame.srcdoc = html;
  }

  /** Strip editor-only keys (leading underscore) before render/publish. */
  function cleanPage(page) {
    return JSON.parse(JSON.stringify(page, function (k, v) { return k.charAt(0) === '_' ? undefined : v; }));
  }

  /* ── Validation ───────────────────────────────────────── */

  function validatePage(page) {
    const problems = [];
    if (page.kind !== 'home' && !(page.title || '').trim()) problems.push('Give the page a name.');
    if (page.kind !== 'home' && !(page.blocks[0] && page.blocks[0].type === 'banner')) problems.push('The page must start with a title banner.');
    if (!page.blocks.some(function (b) { return !b.hidden; })) problems.push('Every section is hidden; the page would be empty.');
    page.blocks.forEach(function (b, i) {
      if (b.hidden) return;
      const t = B.types[b.type];
      B.validate(b).forEach(function (p) { problems.push((t ? t.label : b.type) + ' (section ' + (i + 1) + '): ' + p); });
    });
    return problems;
  }

  /* ── Publish ──────────────────────────────────────────── */

  async function publish() {
    const cur = state.current, page = cleanPage(cur.page);
    const problems = validatePage(page);
    if (problems.length) {
      const ul = h('ul', { class: 'problems' }, problems.map(function (p) { return h('li', { text: p }); }));
      await modal({ title: 'A few things to fix first', body: h('div', null, [h('p', { text: 'Fix these and try again:' }), ul]), okLabel: 'OK', noCancel: true });
      return;
    }
    const isHome = page.kind === 'home';
    const htmlPath = isHome ? 'index.html' : page.slug + '.html';
    const ok = await modal({
      title: 'Publish to the website?',
      body: h('div', null, [
        h('p', { text: (cur.isNew ? 'This creates the new page ' : 'This updates ') + htmlPath + ' on the live website. It takes about a minute to appear.' }),
        h('p', { class: 'muted', text: 'You can undo the last publish from the ⋯ menu if something looks wrong.' })
      ]),
      okLabel: 'Publish'
    });
    if (!ok) return;

    setBusy(true, 'Publishing…');
    try {
      // Someone else may have changed this page since we loaded it.
      if (!cur.isNew) {
        const live = await gh.getFile(cur.file);
        if (live && cur.sha && live.sha !== cur.sha) {
          const proceed = await modal({ title: 'This page changed on the website', body: 'Someone published a different version of this page after you started editing. Publishing now will replace their version with yours. Continue?', okLabel: 'Replace it', danger: true });
          if (!proceed) return;
        }
      }
      // Photos: data URLs → committed files
      const files = [];
      let n = 0;
      walkImages(page, function (img) {
        if (!img.src || img.src.indexOf('data:image/jpeg;base64,') !== 0) return;
        n++;
        const name = 'images/uploads/' + (isHome ? 'home' : page.slug) + '-' + Date.now().toString(36) + '-' + n + '.jpg';
        files.push({ path: name, base64: img.src.slice('data:image/jpeg;base64,'.length) });
        img.src = './' + name;
        delete img._name;
      });
      const html = R.renderPage(page, state.site, {});
      files.push({ path: cur.file, text: JSON.stringify(page, null, 2) + '\n' });
      files.push({ path: htmlPath, text: html });
      const msg = CONFIG.commitPrefix + (cur.isNew ? 'add page ' : 'update ') + (isHome ? 'home page' : '"' + page.title + '" (' + htmlPath + ')');
      await gh.commit(msg, files, []);

      // Commit done: refresh local state
      cur.page = page; cur.isNew = false; state.dirty = false;
      clearDraft(cur.slug);
      const fresh = await gh.getFile(cur.file);
      cur.sha = fresh ? fresh.sha : null;
      const entry = state.pages.find(function (p) { return p.slug === cur.slug; }); if (entry) { entry.sha = cur.sha; entry.title = page.title; }
      $('#draft-banner').hidden = true;
      $('#draft-status').textContent = 'Published ' + new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      renderEditor(); renderPageList(); renderPreview();
      toast('Published. The live site updates in about a minute.', 'ok');
    } catch (e) {
      toast('Publishing failed: ' + e.message, 'error');
    } finally { setBusy(false); }
  }

  function walkImages(obj, fn) {
    if (!obj || typeof obj !== 'object') return;
    if (obj.src !== undefined && obj.alt !== undefined) { fn(obj); return; }
    Object.keys(obj).forEach(function (k) { walkImages(obj[k], fn); });
  }

  /* ── New page / delete / undo / discard ───────────────── */

  async function newPage() {
    const nameInput = h('input', { type: 'text', id: 'np-name', placeholder: 'e.g. Christmas Eve Service', autocomplete: 'off' });
    const addrPreview = h('p', { class: 'muted', text: 'Web address: …' });
    nameInput.addEventListener('input', function () { const s = R.slugify(nameInput.value); addrPreview.textContent = 'Web address: ' + CONFIG.liveBase + (s || '…') + '.html'; });
    const ok = await modal({ title: 'New page', body: h('div', null, [h('label', { for: 'np-name', text: 'What is the page called?' }), nameInput, addrPreview]), okLabel: 'Create' });
    if (!ok) return;
    const title = nameInput.value.trim();
    const slug = R.slugify(title);
    if (!slug) { toast('Please give the page a name with letters in it.', 'error'); return; }
    if ((state.site.protectedFiles || []).includes(slug) || state.pages.some(function (p) { return p.slug === slug; })) {
      toast('A page with that address already exists. Pick a different name.', 'error'); return;
    }
    const page = { kind: 'page', slug: slug, title: title, description: '', blocks: [Object.assign(B.create('banner'), { title: title, _open: true }), Object.assign(B.create('text'), { _open: true })] };
    state.pages.push({ slug: slug, file: 'content/pages/' + slug + '.json', sha: null, title: title, kind: 'page' });
    state.current = { slug: slug, file: 'content/pages/' + slug + '.json', page: page, sha: null, isNew: true };
    state.dirty = true;
    saveDraft();
    sessionStorage.setItem('bethany-editor-last', slug);
    $('#draft-banner').hidden = true;
    renderEditor(); renderPageList(); renderPreview();
    toast('New page started. It is not on the website until you publish it.');
  }

  async function deletePage() {
    const cur = state.current;
    if (cur.page.kind === 'home') return;
    const ok = await modal({ title: 'Remove this page from the website?', body: '"' + cur.page.title + '" will be taken off the website. Any links to it from other pages will stop working, so check those afterwards.', okLabel: 'Remove page', danger: true });
    if (!ok) return;
    setBusy(true, 'Removing…');
    try {
      if (!cur.isNew) await gh.commit(CONFIG.commitPrefix + 'remove page "' + cur.page.title + '" (' + cur.slug + '.html)', [], [cur.file, cur.slug + '.html']);
      clearDraft(cur.slug);
      state.pages = state.pages.filter(function (p) { return p.slug !== cur.slug; });
      state.current = null; state.dirty = false;
      renderPageList();
      openPage('home');
      toast(cur.isNew ? 'Draft discarded.' : 'Page removed. The website updates in about a minute.', 'ok');
    } catch (e) { toast('Could not remove the page: ' + e.message, 'error'); }
    finally { setBusy(false); }
  }

  async function discardDraft() {
    const cur = state.current;
    if (!cur) return;
    if (cur.isNew) return deletePage();
    const ok = await modal({ title: 'Discard your unpublished changes?', body: 'This page will go back to what is currently on the website.', okLabel: 'Discard', danger: true });
    if (!ok) return;
    clearDraft(cur.slug);
    state.dirty = false;
    openPage(cur.slug);
  }

  async function undoLast() {
    setBusy(true, 'Looking at the last change…');
    try {
      const list = await gh.recentCommits(1);
      const last = list[0];
      const line = last ? (last.commit.message || '').split('\n')[0] : '';
      const isEditor = line.indexOf(CONFIG.commitPrefix) === 0 && line.indexOf('undo') !== CONFIG.commitPrefix.length;
      setBusy(false);
      if (!isEditor) {
        await modal({ title: 'Nothing to undo', body: last ? 'The most recent change to the website was "' + line + '", which was not made with this editor, so it cannot be undone here.' : 'No changes found.', okLabel: 'OK', noCancel: true });
        return;
      }
      const ok = await modal({ title: 'Undo the last publish?', body: 'This reverses "' + line.replace(CONFIG.commitPrefix, '') + '" and puts the website back to how it was before. Your current draft on screen is kept.', okLabel: 'Undo it', danger: true });
      if (!ok) return;
      setBusy(true, 'Undoing…');
      await gh.undoLast(function () { return true; });
      const slug = state.current ? state.current.slug : 'home';
      await loadSite();
      if (state.pages.some(function (p) { return p.slug === slug; })) { clearDraft(slug); openPage(slug); } else openPage('home');
      toast('Undone. The website updates in about a minute.', 'ok');
    } catch (e) { toast('Undo failed: ' + e.message, 'error'); }
    finally { setBusy(false); }
  }

  /* ── Wire up ──────────────────────────────────────────── */

  function init() {
    $('#connect-form').addEventListener('submit', function (e) { e.preventDefault(); $('#connect-error').hidden = true; connect($('#token-input').value); });
    $('#btn-publish').addEventListener('click', publish);
    $('#btn-new-page').addEventListener('click', newPage);
    $('#btn-delete').addEventListener('click', deletePage);
    $('#btn-discard').addEventListener('click', discardDraft);
    $('#btn-undo').addEventListener('click', undoLast);
    $('#btn-refresh-preview').addEventListener('click', renderPreview);
    $('#btn-disconnect').addEventListener('click', async function () {
      if (await modal({ title: 'Disconnect this computer?', body: 'You will need to paste the key again to publish from here. Drafts on this computer are kept.', okLabel: 'Disconnect' })) { gh.setToken(''); location.reload(); }
    });
    document.querySelectorAll('[data-preview-mode]').forEach(function (b) {
      b.addEventListener('click', function () {
        state.previewMode = b.getAttribute('data-preview-mode');
        $('#preview-wrap').setAttribute('data-mode', state.previewMode);
        document.querySelectorAll('[data-preview-mode]').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
      });
    });
    renderAddMenu();
    window.addEventListener('beforeunload', function (e) { if (state.dirty) saveDraft(); });

    if (LOCAL) window.__bethanyEditor = { gh: gh, state: state };
    if (gh.getToken()) connect(gh.getToken()); else showConnect();
  }

  document.addEventListener('DOMContentLoaded', init);
}());
