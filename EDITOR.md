# Bethany Editor — developer notes

The editor at `/editor/` lets the church office update the home page and add
new pages without touching HTML or GitHub. Client-facing instructions are in
`editor/help.html`. This file is for whoever maintains the site.

## How it works

```
content/site.json          fixed site facts: address, links, nav, footer nav
content/pages/home.json    the home page as a list of typed blocks
content/pages/<slug>.json  pages the client has created
editor/js/render.js        page JSON + site.json  →  complete HTML (head, nav, footer, scripts)
editor/js/blocks.js        block catalogue: fields, defaults, validation
editor/js/github.js        GitHub REST API: read files, atomic multi-file commit, undo
editor/js/app.js           the UI: forms, preview iframe, drafts, publish
editor/tools/build.js      bun script: regenerate HTML from JSON on the command line
editor/tools/serve.js      bun script: local server for trying the editor (?local mode)
editor/tools/smoke.html    scripted end-to-end test of the editor in local mode
```

Publish = one git commit to `main` containing the page's JSON, its rendered
HTML, and any new photos (`images/uploads/`). GitHub Pages deploys as usual.
The HTML files are build artefacts: **edit the JSON, not the HTML**, then run
`bun editor/tools/build.js` (or publish from the editor).

`index.html` is now generated from `content/pages/home.json`. Hand edits to
`index.html` will be overwritten the next time the client publishes the home
page. To change the home page's markup, change `render.js`.

Pages listed in `site.json → protectedFiles` (about, contact, history, …) stay
hand-authored and the editor will not create a page with one of those names.
The main nav and footer nav come from `site.json` and are not exposed in the UI.

## The publishing key (one-time, yearly renewal)

The client never gets a GitHub account. They publish with a fine-grained
personal access token from **your** account that can only touch this repo.

1. GitHub → Settings → Developer settings → Personal access tokens →
   **Fine-grained tokens** → Generate new token.
2. Token name: `bethany-editor`. Expiration: **1 year** (the maximum).
3. Repository access: **Only select repositories** → `ilioscio/bethanyWeb`.
4. Repository permissions: **Contents → Read and write**. Nothing else.
   (Metadata: read-only is added automatically.)
5. Generate, copy the `github_pat_…` string. It is shown once.
6. On the client's computer open `https://www.bethanypresbyterianontario.com/editor/`,
   paste it, Connect. Done. The key lives only in that browser's localStorage.

What the key can do: read and write files in this one repository. What it
cannot do: touch any other repo, change settings, manage collaborators, delete
the repo, or act on your account beyond this repo's contents.

Lost or leaked key: Settings → Developer settings → Fine-grained tokens →
revoke `bethany-editor`, generate a new one, paste it on the client's machine.

Commits made through the editor are authored as "Bethany Office" and prefixed
`editor:` so they are easy to spot in history. **Undo** in the editor only
reverts the most recent commit and only when it carries that prefix, so the
client cannot revert your work.

## Local testing

```
bun editor/tools/serve.js         # then open http://localhost:8787/editor/?local
```

`?local` swaps the GitHub layer for an in-memory one that reads from the
folder, so you can try everything without a token. Nothing is written to disk.

Scripted test (runs the whole flow and prints PASS/FAIL):
`http://localhost:8787/editor/tools/smoke.html`

Regenerate pages after editing JSON by hand:

```
bun editor/tools/build.js          # all pages
bun editor/tools/build.js home     # one page
bun editor/tools/build.js --check  # exit 1 if any HTML is out of date
```

## Adding a block type

1. Add the schema to `blocks.js` (`types.<name>`), and to `addable` if clients
   may insert it.
2. Add the renderer to `render.js` (`blocks.<name>`). Escape everything with
   `esc()`/`inline()`; links go through `safeUrl()`.
3. Add any new CSS to section 24 of `css/style.css`.
4. Run the smoke test.

## Known limits (v1)

- Drafts live in the browser's localStorage, so a draft started on one
  computer is not visible on another.
- Photos are embedded in the draft as data URLs until published; the editor
  warns above ~4 MB of draft.
- No image library: each upload is a new file in `images/uploads/`. Undo of a
  publish removes the files that commit added.
- Nav/footer changes and the protected pages still go through you.
