#!/usr/bin/env bun
/**
 * Developer tool: regenerate HTML pages from content/pages/*.json.
 *
 *   bun editor/tools/build.js            # rebuild every editor-managed page
 *   bun editor/tools/build.js home       # rebuild one page
 *   bun editor/tools/build.js --check    # exit 1 if any page is out of date
 *
 * The editor does exactly this in the browser when the client hits Publish;
 * this script exists so the developer can do the same from the shell after
 * editing a JSON file by hand, and so CI/you can verify the committed HTML
 * matches its JSON.
 */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..', '..');
const render = require(path.join(root, 'editor/js/render.js'));
const site = JSON.parse(fs.readFileSync(path.join(root, 'content/site.json'), 'utf8'));
const dir = path.join(root, 'content/pages');

const args = process.argv.slice(2);
const check = args.includes('--check');
const only = args.filter(a => !a.startsWith('--'));

let stale = 0;
for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort()) {
  const name = f.replace(/\.json$/, '');
  if (only.length && !only.includes(name)) continue;
  const page = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  const out = path.join(root, page.kind === 'home' ? 'index.html' : page.slug + '.html');
  const html = render.renderPage(page, site, {});
  const current = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : null;
  if (current === html) { console.log('up to date  ' + path.relative(root, out)); continue; }
  if (check) { console.log('STALE       ' + path.relative(root, out)); stale++; continue; }
  fs.writeFileSync(out, html);
  console.log('wrote       ' + path.relative(root, out));
}
if (stale) process.exit(1);
