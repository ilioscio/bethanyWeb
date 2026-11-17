#!/usr/bin/env bun
// Developer tool: serve the repo root so the editor can be tried locally.
//   bun editor/tools/serve.js        → http://localhost:8787/editor/?local
// /__slow?ms=N answers after N ms; editor/tools/smoke.html uses it to hold the
// page's load event open so a headless screenshot captures the finished test.
const root = process.argv[2] || new URL('../../', import.meta.url).pathname;
Bun.serve({ port: 8787, async fetch(req) {
  const u = new URL(req.url);
  if (u.pathname === '/__slow') { await new Promise(r => setTimeout(r, +(u.searchParams.get('ms') || 0))); return new Response('ok'); }
  let p = decodeURIComponent(u.pathname);
  if (p.endsWith('/')) p += 'index.html';
  const f = Bun.file(root + p);
  return (await f.exists()) ? new Response(f) : new Response('not found', { status: 404 });
}});
console.log('serving', root, 'on http://localhost:8787/editor/?local');
