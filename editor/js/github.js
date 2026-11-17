/**
 * Bethany Editor — github.js
 *
 * Thin wrapper over the GitHub REST API. Everything the editor does to the
 * repository goes through here:
 *   - read files and folders from the main branch
 *   - make one atomic commit containing several files (Git Data API)
 *   - look at recent commits and undo the last editor commit
 *
 * Authentication is a fine-grained personal access token created by the
 * developer, limited to this one repository with "Contents: read and write".
 * It lives in localStorage on the client's computer and nowhere else.
 */
(function (root) {
  'use strict';

  const API = 'https://api.github.com';
  const TOKEN_KEY = 'bethany-editor-token';

  function GitHub(cfg) {
    this.owner = cfg.owner;
    this.repo = cfg.repo;
    this.branch = cfg.branch || 'main';
    this.author = cfg.author || { name: 'Bethany Editor', email: 'editor@users.noreply.github.com' };
  }

  GitHub.prototype.getToken = function () { try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; } };
  GitHub.prototype.setToken = function (t) { try { t ? localStorage.setItem(TOKEN_KEY, t.trim()) : localStorage.removeItem(TOKEN_KEY); } catch (e) {} };

  GitHub.prototype.api = async function (path, opts) {
    opts = opts || {};
    const headers = {
      'Accept': 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28'
    };
    const token = this.getToken();
    if (token) headers['Authorization'] = 'Bearer ' + token;
    if (opts.body) headers['Content-Type'] = 'application/json';
    const res = await fetch(API + path, {
      method: opts.method || 'GET',
      headers: headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      cache: 'no-store'
    });
    if (res.status === 404 && opts.allow404) return null;
    if (!res.ok) {
      let msg = 'GitHub replied ' + res.status;
      try { const j = await res.json(); if (j.message) msg += ': ' + j.message; } catch (e) {}
      const err = new Error(msg);
      err.status = res.status;
      throw err;
    }
    if (res.status === 204) return null;
    return res.json();
  };

  GitHub.prototype.repoPath = function (p) { return '/repos/' + this.owner + '/' + this.repo + p; };

  /** Confirms the token works and can write to this repository. */
  GitHub.prototype.verify = async function () {
    const r = await this.api(this.repoPath(''));
    if (!r.permissions || !r.permissions.push) throw new Error('This key can read the site but is not allowed to publish. Ask the developer for a new key.');
    return r;
  };

  /* ── Reading ──────────────────────────────────────────── */

  function b64ToUtf8(b64) {
    const bin = atob(b64.replace(/\n/g, ''));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder('utf-8').decode(bytes);
  }

  function utf8ToB64(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }

  /** Returns { text, sha } or null when the file does not exist. */
  GitHub.prototype.getFile = async function (path, ref) {
    const r = await this.api(this.repoPath('/contents/' + path + '?ref=' + encodeURIComponent(ref || this.branch)), { allow404: true });
    if (!r) return null;
    if (r.encoding === 'base64') return { text: b64ToUtf8(r.content), base64: r.content.replace(/\n/g, ''), sha: r.sha };
    // Files over 1 MB come back without content; fetch the blob instead.
    const blob = await this.api(this.repoPath('/git/blobs/' + r.sha));
    return { text: b64ToUtf8(blob.content), base64: blob.content.replace(/\n/g, ''), sha: r.sha };
  };

  GitHub.prototype.getJson = async function (path) {
    const f = await this.getFile(path);
    return f ? { data: JSON.parse(f.text), sha: f.sha } : null;
  };

  /** Lists a folder: [{ name, path, sha, type }] */
  GitHub.prototype.listDir = async function (path) {
    const r = await this.api(this.repoPath('/contents/' + path + '?ref=' + encodeURIComponent(this.branch)), { allow404: true });
    return Array.isArray(r) ? r : [];
  };

  /* ── Writing ──────────────────────────────────────────── */

  /**
   * One commit with any number of files.
   *   files:   [{ path, text }] or [{ path, base64 }]
   *   deletes: ['path', ...]
   * Returns the new commit sha.
   */
  GitHub.prototype.commit = async function (message, files, deletes) {
    files = files || []; deletes = deletes || [];
    const ref = await this.api(this.repoPath('/git/ref/heads/' + this.branch));
    const headSha = ref.object.sha;
    const head = await this.api(this.repoPath('/git/commits/' + headSha));

    const tree = [];
    for (const f of files) {
      const blob = await this.api(this.repoPath('/git/blobs'), {
        method: 'POST',
        body: f.base64 != null ? { content: f.base64, encoding: 'base64' } : { content: f.text, encoding: 'utf-8' }
      });
      tree.push({ path: f.path, mode: '100644', type: 'blob', sha: blob.sha });
    }
    for (const p of deletes) tree.push({ path: p, mode: '100644', type: 'blob', sha: null });

    const newTree = await this.api(this.repoPath('/git/trees'), { method: 'POST', body: { base_tree: head.tree.sha, tree: tree } });
    const commit = await this.api(this.repoPath('/git/commits'), {
      method: 'POST',
      body: { message: message, tree: newTree.sha, parents: [headSha], author: this.author, committer: this.author }
    });
    await this.api(this.repoPath('/git/refs/heads/' + this.branch), { method: 'PATCH', body: { sha: commit.sha, force: false } });
    return commit.sha;
  };

  /* ── History / undo ───────────────────────────────────── */

  GitHub.prototype.recentCommits = async function (n) {
    return this.api(this.repoPath('/commits?sha=' + encodeURIComponent(this.branch) + '&per_page=' + (n || 10)));
  };

  GitHub.prototype.getCommit = async function (sha) {
    return this.api(this.repoPath('/commits/' + sha));
  };

  /**
   * Reverts the most recent commit on the branch by restoring every file it
   * touched to its parent's version. Only allowed when that commit was made by
   * the editor, so the client can never undo the developer's work by accident.
   */
  GitHub.prototype.undoLast = async function (isEditorCommit) {
    const list = await this.recentCommits(1);
    const last = list[0];
    if (!last || !isEditorCommit(last)) throw new Error('The most recent change was not made with this editor, so there is nothing to undo here.');
    const full = await this.getCommit(last.sha);
    const parent = full.parents[0] && full.parents[0].sha;
    if (!parent) throw new Error('Cannot undo the very first change.');
    const files = [], deletes = [];
    for (const f of full.files || []) {
      if (f.status === 'added') { deletes.push(f.filename); continue; }
      if (f.status === 'renamed') { deletes.push(f.filename); }
      const src = f.status === 'renamed' ? f.previous_filename : f.filename;
      const old = await this.getFile(src, parent);
      if (old) files.push({ path: src, base64: old.base64 });
    }
    const firstLine = (last.commit.message || '').split('\n')[0];
    return this.commit('editor: undo "' + firstLine + '"', files, deletes);
  };

  GitHub.utf8ToB64 = utf8ToB64;
  GitHub.b64ToUtf8 = b64ToUtf8;
  root.BethanyGitHub = GitHub;
}(window));

/**
 * Local test mode (open editor/?local while serving the repo folder).
 * Same interface as BethanyGitHub, but reads files from the local server
 * and keeps "commits" in memory so the editor can be tried without a key.
 */
(function (root) {
  'use strict';
  function LocalRepo() { this.files = {}; this.log = []; this.snapshots = []; }
  LocalRepo.prototype.getToken = function () { return 'local'; };
  LocalRepo.prototype.setToken = function () {};
  LocalRepo.prototype.verify = async function () { return { permissions: { push: true } }; };
  LocalRepo.prototype.getFile = async function (path) {
    if (path in this.files) return this.files[path] === null ? null : { text: this.files[path], sha: 'mem-' + this.files[path].length };
    const r = await fetch('../' + path, { cache: 'no-store' });
    if (!r.ok) return null;
    const text = await r.text();
    return { text: text, sha: 'disk-' + text.length };
  };
  LocalRepo.prototype.getJson = async function (path) { const f = await this.getFile(path); return f ? { data: JSON.parse(f.text), sha: f.sha } : null; };
  LocalRepo.prototype.listDir = async function (path) {
    const names = { 'content/pages/home.json': 1 };
    Object.keys(this.files).forEach(function (k) { if (k.indexOf(path + '/') === 0) names[k] = this.files[k] === null ? 0 : 1; }, this);
    return Object.keys(names).filter(function (k) { return names[k]; }).map(function (k) { return { name: k.split('/').pop(), path: k, sha: 'mem', type: 'file' }; });
  };
  LocalRepo.prototype.commit = async function (message, files, deletes) {
    this.snapshots.push(JSON.stringify(this.files));
    files.forEach(function (f) { this.files[f.path] = f.text != null ? f.text : '(binary ' + f.base64.length + ' b64 chars)'; }, this);
    deletes.forEach(function (p) { this.files[p] = null; }, this);
    this.log.unshift({ sha: 'local-' + this.log.length, commit: { message: message } });
    console.info('[local mode] commit:', message, files.map(function (f) { return f.path; }), deletes);
    return this.log[0].sha;
  };
  LocalRepo.prototype.recentCommits = async function () { return this.log.slice(); };
  LocalRepo.prototype.undoLast = async function () {
    if (!this.snapshots.length) throw new Error('nothing to undo');
    this.files = JSON.parse(this.snapshots.pop());
    const last = this.log.shift();
    this.log.unshift({ sha: 'local-undo', commit: { message: 'editor: undo "' + last.commit.message + '"' } });
  };
  root.BethanyLocalRepo = LocalRepo;
}(window));
