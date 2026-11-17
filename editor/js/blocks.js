/**
 * Bethany Editor — blocks.js
 *
 * The block catalogue: what each block is called, which fields it has,
 * and what a new one looks like. The editor UI builds its forms from
 * this; render.js turns the resulting data into HTML.
 *
 * Field kinds:
 *   text      single line
 *   textarea  multi-line; `rich: true` allows paragraphs + **bold**, _italic_, [text](url)
 *   url       link target (page picker + free entry)
 *   image     { src, alt, decorative }
 *   bool      checkbox
 *   select    options: [{value,label}]
 *   link      { label, url }
 *   list      repeatable group of fields (`fields`), `max` optional
 *
 * `home: true`  → block belongs to the home page template; cannot be deleted, only hidden.
 * `single: true` → at most one per page (banner, hero).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BethanyBlocks = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const TONES = [
    { value: 'ivory', label: 'Light (ivory)' },
    { value: 'lavender', label: 'Soft (lavender)' },
    { value: 'cobalt', label: 'Dark (blue)' }
  ];

  const LINK = [
    { key: 'label', kind: 'text', label: 'Button text', placeholder: 'Learn more' },
    { key: 'url', kind: 'url', label: 'Goes to' }
  ];

  const types = {

    /* ── Generic blocks (any page) ─────────────────────── */

    banner: {
      label: 'Page title banner', icon: '🏷', single: true,
      help: 'The big blue title at the top of the page. Every page has exactly one.',
      fields: [
        { key: 'title', kind: 'text', label: 'Page title', required: true },
        { key: 'subtitle', kind: 'text', label: 'Subtitle', placeholder: 'One short line under the title' },
        { key: 'image', kind: 'image', label: 'Background photo (optional)', optional: true }
      ],
      defaults: { title: 'New Page', subtitle: '' }
    },

    text: {
      label: 'Text section', icon: '¶',
      help: 'A heading with one or more paragraphs. Leave a blank line between paragraphs.',
      fields: [
        { key: 'heading', kind: 'text', label: 'Heading' },
        { key: 'lead', kind: 'text', label: 'Lead line (optional, shown in italics)' },
        { key: 'body', kind: 'textarea', label: 'Text', rich: true, rows: 8 },
        { key: 'buttons', kind: 'list', label: 'Buttons (optional)', fields: LINK, max: 3 },
        { key: 'tone', kind: 'select', label: 'Background', options: TONES },
        { key: 'align', kind: 'select', label: 'Alignment', options: [{ value: 'center', label: 'Centered' }, { value: 'left', label: 'Left' }] }
      ],
      defaults: { heading: 'Section heading', lead: '', body: '', buttons: [], tone: 'ivory', align: 'center' }
    },

    image: {
      label: 'Photo', icon: '🖼',
      help: 'One photo with an optional caption. Photos are resized automatically.',
      fields: [
        { key: 'image', kind: 'image', label: 'Photo', required: true },
        { key: 'caption', kind: 'text', label: 'Caption (optional)' },
        { key: 'tone', kind: 'select', label: 'Background', options: TONES.slice(0, 2) }
      ],
      defaults: { image: { src: '', alt: '', decorative: false }, caption: '', tone: 'ivory' }
    },

    buttons: {
      label: 'Buttons', icon: '▭',
      help: 'A row of one to four buttons linking to other pages or websites.',
      fields: [
        { key: 'heading', kind: 'text', label: 'Heading (optional)' },
        { key: 'buttons', kind: 'list', label: 'Buttons', fields: LINK.concat([
          { key: 'style', kind: 'select', label: 'Style', options: [{ value: 'primary', label: 'Blue' }, { value: 'live', label: 'Red' }, { value: 'give', label: 'Gold' }] }
        ]), max: 4, min: 1 },
        { key: 'tone', kind: 'select', label: 'Background', options: TONES }
      ],
      defaults: { heading: '', buttons: [{ label: 'Contact us', url: './contact.html', style: 'primary' }], tone: 'ivory' }
    },

    list: {
      label: 'Bullet list', icon: '☰',
      help: 'A heading and a list of items, one per line.',
      fields: [
        { key: 'heading', kind: 'text', label: 'Heading' },
        { key: 'intro', kind: 'text', label: 'Intro sentence (optional)' },
        { key: 'items', kind: 'textarea', label: 'Items, one per line', rows: 6 },
        { key: 'tone', kind: 'select', label: 'Background', options: TONES.slice(0, 2) }
      ],
      defaults: { heading: 'List heading', intro: '', items: '', tone: 'ivory' }
    },

    video: {
      label: 'YouTube video', icon: '▶',
      help: 'Paste the link from the YouTube address bar. The video must be public or unlisted.',
      fields: [
        { key: 'heading', kind: 'text', label: 'Heading', required: true },
        { key: 'lead', kind: 'text', label: 'Short description (optional)' },
        { key: 'url', kind: 'text', label: 'YouTube link', required: true, placeholder: 'https://www.youtube.com/watch?v=…', validate: 'youtube' },
        { key: 'title', kind: 'text', label: 'Video title for screen readers', required: true, placeholder: 'e.g. Easter Sunday worship service 2026' },
        { key: 'portrait', kind: 'bool', label: 'Filmed on a phone (tall video)' }
      ],
      defaults: { heading: 'Watch the service', lead: '', url: '', title: '', portrait: false }
    },

    announcement: {
      label: 'Announcement', icon: '📣',
      help: 'A highlighted notice with a small label, heading, text and a button.',
      fields: [
        { key: 'eyebrow', kind: 'text', label: 'Small label', placeholder: 'Announcement' },
        { key: 'heading', kind: 'text', label: 'Heading', required: true },
        { key: 'body', kind: 'textarea', label: 'Text', rich: true, rows: 5 },
        { key: 'button', kind: 'link', label: 'Button (optional)' }
      ],
      defaults: { eyebrow: 'Announcement', heading: 'Announcement heading', body: '', button: { label: '', url: '' } }
    },

    schedule: {
      label: 'Preaching schedule', icon: '📅',
      help: 'One card per month. Add a tag such as "Communion" to a row when it applies.',
      fields: [
        { key: 'heading', kind: 'text', label: 'Heading', required: true },
        { key: 'note', kind: 'text', label: 'Note under the heading' },
        { key: 'timeLabel', kind: 'text', label: 'Time label', placeholder: 'Sundays at' },
        { key: 'time', kind: 'text', label: 'Service time', placeholder: '10:00 AM' },
        { key: 'cards', kind: 'list', label: 'Months', max: 4, fields: [
          { key: 'month', kind: 'text', label: 'Month', required: true },
          { key: 'tagline', kind: 'text', label: 'Tagline' },
          { key: 'advent', kind: 'bool', label: 'Dark blue header (Advent style)' },
          { key: 'rows', kind: 'list', label: 'Sundays', max: 6, fields: [
            { key: 'date', kind: 'text', label: 'Date', placeholder: 'Nov 1' },
            { key: 'who', kind: 'text', label: 'Preacher' },
            { key: 'tag', kind: 'text', label: 'Tag (optional)', placeholder: 'Communion' },
            { key: 'tagStyle', kind: 'select', label: 'Tag color', options: [{ value: 'sage', label: 'Green' }, { value: 'gold', label: 'Gold' }] }
          ] },
          { key: 'footer', kind: 'text', label: 'Closing line' }
        ] }
      ],
      defaults: { heading: 'Preaching Schedule', note: 'Who is in the pulpit this season.', timeLabel: 'Sundays at', time: '10:00 AM',
        cards: [{ month: 'Month', tagline: '', advent: false, rows: [{ date: '', who: '', tag: '', tagStyle: 'sage' }], footer: '' }] }
    },

    /* ── Home page blocks (fixed, can be hidden) ───────── */

    hero: {
      label: 'Welcome banner', icon: '⛪', home: true, single: true,
      help: 'The large opening banner. The Watch Live and Give buttons are fixed.',
      fields: [
        { key: 'eyebrow', kind: 'text', label: 'Small line above the name' },
        { key: 'title', kind: 'text', label: 'Big title', required: true },
        { key: 'subtitle', kind: 'text', label: 'Under the title' },
        { key: 'location', kind: 'text', label: 'Address line' },
        { key: 'liveLabel', kind: 'text', label: 'Red button text' },
        { key: 'giveLabel', kind: 'text', label: 'Gold button text' }
      ]
    },

    welcome: {
      label: 'Welcome text', icon: '✛', home: true,
      fields: [
        { key: 'heading', kind: 'text', label: 'Heading', required: true },
        { key: 'lead', kind: 'text', label: 'Lead line' },
        { key: 'body', kind: 'textarea', label: 'Text', rich: true, rows: 6 },
        { key: 'button', kind: 'link', label: 'Button' }
      ]
    },

    worship: {
      label: 'Worship times card', icon: '🕙', home: true,
      help: 'The address and map button come from the site settings.',
      fields: [
        { key: 'heading', kind: 'text', label: 'Heading', required: true },
        { key: 'day', kind: 'text', label: 'Service name' },
        { key: 'time', kind: 'text', label: 'Time' },
        { key: 'note', kind: 'text', label: 'Note' },
        { key: 'buttonLabel', kind: 'text', label: 'Directions button text' }
      ]
    },

    connect: {
      label: 'Watch Live + Give cards', icon: '📺', home: true,
      fields: [
        { key: 'heading', kind: 'text', label: 'Heading', required: true },
        { key: 'lead', kind: 'text', label: 'Line under the heading' },
        { key: 'liveTitle', kind: 'text', label: 'Live card title' },
        { key: 'liveBody', kind: 'textarea', label: 'Live card text', rows: 2 },
        { key: 'liveLabel', kind: 'text', label: 'Live button text' },
        { key: 'giveTitle', kind: 'text', label: 'Give card title' },
        { key: 'giveBody', kind: 'textarea', label: 'Give card text', rows: 2 },
        { key: 'giveLabel', kind: 'text', label: 'Give button text' }
      ]
    },

    location: {
      label: 'Map and contact details', icon: '📍', home: true,
      help: 'Address, phone and email come from the site settings and cannot be edited here.',
      fields: [
        { key: 'heading', kind: 'text', label: 'Heading', required: true }
      ]
    },

    social: {
      label: 'Facebook + YouTube links', icon: '👍', home: true,
      fields: [
        { key: 'heading', kind: 'text', label: 'Heading', required: true },
        { key: 'body', kind: 'text', label: 'Line under the heading' }
      ]
    }
  };

  /** Blocks the "Add a block" menu offers. */
  const addable = ['text', 'announcement', 'image', 'buttons', 'list', 'video', 'schedule'];

  function create(type) {
    const t = types[type];
    const b = JSON.parse(JSON.stringify(t && t.defaults ? t.defaults : {}));
    b.type = type;
    return b;
  }

  /** Walk fields and collect human-readable problems. Returns [] when valid. */
  function validate(block, pageTitle) {
    const t = types[block.type];
    const problems = [];
    if (!t) return ['Unknown block type "' + block.type + '"'];
    function check(fields, data, path) {
      fields.forEach(function (f) {
        const v = data ? data[f.key] : undefined;
        const where = path + f.label;
        if (f.kind === 'image') {
          if (v && v.src && !v.decorative && !(v.alt || '').trim()) problems.push(where + ': describe the photo for blind visitors, or tick "decorative".');
          if (f.required && !(v && v.src)) problems.push(where + ': choose a photo.');
          return;
        }
        if (f.kind === 'list') {
          const arr = Array.isArray(v) ? v : [];
          if (f.min && arr.length < f.min) problems.push(where + ': add at least ' + f.min + '.');
          arr.forEach(function (item, i) { check(f.fields, item, where + ' #' + (i + 1) + ' › '); });
          return;
        }
        if (f.kind === 'link') {
          if (v && v.label && !v.url) problems.push(where + ': the button needs a link.');
          if (v && v.url && !v.label) problems.push(where + ': the button needs text.');
          return;
        }
        if (f.kind === 'url') {
          if ((v || '').trim() && !BethanyRenderRef().safeUrl(v)) problems.push(where + ': that link does not look right. Use a full web address starting with https://, or pick a page.');
          if (f.required && !(v || '').trim()) problems.push(where + ' is required.');
          return;
        }
        if (f.required && !(v == null ? '' : String(v)).trim()) problems.push(where + ' is required.');
        if (f.validate === 'youtube' && (v || '').trim() && !BethanyRenderRef().youtubeId(v)) problems.push(where + ': that is not a YouTube video link.');
      });
    }
    check(t.fields, block, '');
    return problems;
  }

  function BethanyRenderRef() {
    return (typeof BethanyRender !== 'undefined') ? BethanyRender : require('./render.js');
  }

  return { types: types, addable: addable, create: create, validate: validate };
}));
