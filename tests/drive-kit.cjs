// Apoio: um Google Drive de mentira, num servidor deste PC. Serve aos testes de ROMs do Drive, com e sem interface
// (na interface, passe `base` em DRIVE_ROMS_FIXTURE, um JSON com KEY em DRIVE_ROMS_KEY e SAVE_HOME_SANDBOX=1).
const http = require('node:http'), crypto = require('node:crypto');
const FOLDER = 'application/vnd.google-apps.folder', SHORTCUT = 'application/vnd.google-apps.shortcut';
exports.KEY = { installed: { client_id: '123456789012-roms.apps.googleusercontent.com', client_secret: 'segredo-das-roms' } };
exports.drive = async () => {
  const items = new Map(), log = [];
  /** Em um item: denyMedia e denyList recusam só o conteúdo ou só a listagem dele. */
  /** fail: respostas de erro na ordem [status, motivo]; cut: bytes até derrubar o próximo download; page: itens por página. */
  const state = { fail: [], failMedia: [], cut: [], page: 1000, refresh: true, tokens: 0, valid: 0, slow: 0, orphan: false, noRange: false, onMedia: null, ranges: [], media: 0 };
  let n = 0;
  const add = (parent, name, more) => { const id = 'item' + ++n; items.set(id, { id, name, parents: [parent], modifiedTime: '2026-01-01T00:00:00Z', capabilities: { canDownload: true }, ...more }); return id; };
  const fake = {
    items, log, state,
    folder: (name, parent = 'root', more) => add(parent, name, { mimeType: FOLDER, ...more }),
    file(parent, name, body, more) { const data = Buffer.from(body); return add(parent, name, { mimeType: 'application/octet-stream', data, size: String(data.length), md5Checksum: crypto.createHash('md5').update(data).digest('hex'), ...more }); },
    link: (parent, name, target) => add(parent, name, { mimeType: SHORTCUT, shortcutDetails: { targetId: target, targetMimeType: items.get(target)?.mimeType ?? FOLDER } }),
    change(id, body) { const data = Buffer.from(body); Object.assign(items.get(id), { data, size: String(data.length), md5Checksum: crypto.createHash('md5').update(data).digest('hex'), modifiedTime: '2026-02-02T00:00:00Z' }); },
    /** Tudo que não é GET e foi para a API do Drive. */
    writes: () => log.filter(l => l.path.startsWith('/api') && l.method !== 'GET'),
  };
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', c => chunks.push(c)); req.on('end', () => {
      const url = new URL(req.url, 'http://x'), q = url.searchParams, json = (code, v) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(v)); };
      log.push({ method: req.method, path: url.pathname, q: q.get('q'), scope: q.get('scope'), hint: q.get('login_hint'), client: q.get('client_id') });
      const refuse = ([status, reason]) => json(status, { error: { code: status, errors: [{ reason }] } });
      if (url.pathname === '/login' && state.deny) { res.writeHead(302, { location: `${q.get('redirect_uri')}/?state=${q.get('state')}&error=access_denied` }); return res.end(); }
      if (url.pathname === '/login') { res.writeHead(302, { location: `${q.get('redirect_uri')}/?state=${q.get('state')}&code=certo&scope=${encodeURIComponent(state.scope ?? q.get('scope'))}` }); return res.end(); }
      if (url.pathname === '/token') {
        const f = new URLSearchParams(Buffer.concat(chunks).toString());
        if (state.badKey) return json(401, { error: 'invalid_client' });
        if (f.get('grant_type') === 'refresh_token' && !state.refresh) return json(400, { error: 'invalid_grant' });
        state.valid = ++state.tokens;
        return json(200, { access_token: 'a' + state.tokens, expires_in: 3600, ...(f.get('code') && { refresh_token: 'token-longo-das-roms' }) });
      }
      if (req.headers.authorization !== 'Bearer a' + state.valid) return json(401, { error: { errors: [{ reason: 'authError' }] } });
      const media = q.get('alt') === 'media', bad = (media ? state.failMedia : state.fail).shift();
      if (bad) return refuse(bad);
      if (url.pathname === '/api/about') return json(200, { user: { emailAddress: 'teste@exemplo' } });
      const plain = i => { const { data, ...rest } = i; return state.orphan ? { ...rest, parents: undefined } : rest; }, id = url.pathname.split('/')[3];
      if (id) {
        const i = items.get(id);
        if (!i) return refuse([404, 'notFound']);
        if (!media) return json(200, plain(i));
        if (i.denyMedia) return refuse(i.denyMedia);
        state.onMedia?.(i);
        state.media++;
        const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
        state.ranges.push(req.headers.range ?? '');
        if (range && Number(range[1]) >= i.data.length) { res.writeHead(416, { 'content-range': `bytes */${i.data.length}` }); return res.end(); }
        const from = range && !state.noRange ? Number(range[1]) : 0, to = range?.[2] && !state.noRange ? Math.min(Number(range[2]) + 1, i.data.length) : i.data.length, part = (i.sent ?? i.data).subarray(from, to);
        res.writeHead(range && !state.noRange ? 206 : 200, { 'content-length': part.length, ...(range && !state.noRange && { 'content-range': `bytes ${from}-${to - 1}/${i.data.length}` }) });
        const cut = range?.[2] ? undefined : state.cut.shift();
        if (cut !== undefined) return res.write(part.subarray(0, cut), () => setTimeout(() => res.destroy(), 30));
        if (!state.slow) return res.end(part);
        let at = 0;
        const step = () => { if (res.destroyed) return; if (at >= part.length) return res.end(); res.write(part.subarray(at, at += 64 * 1024)); setTimeout(step, state.slow); };
        return step();
      }
      const text = q.get('q'), parents = [...text.matchAll(/'([^']+)' in parents/g)].map(m => m[1]), folders = text.includes('mimeType =');
      const bad2 = parents.map(p => items.get(p)?.denyList).find(Boolean); if (bad2) return refuse(bad2);
      const all = [...items.values()].filter(i => !i.trashed && (text.startsWith('sharedWithMe') ? i.shared : parents.includes(i.parents[0])) && (!folders || i.mimeType === FOLDER || i.mimeType === SHORTCUT && i.shortcutDetails.targetMimeType === FOLDER));
      const at = Number(q.get('pageToken') ?? 0), next = at + state.page;
      json(200, { files: all.slice(at, next).map(plain), ...(next < all.length && { nextPageToken: String(next) }) });
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  fake.base = `http://127.0.0.1:${server.address().port}`;
  fake.hosts = { login: fake.base + '/login', token: fake.base + '/token', api: fake.base + '/api', upload: '' };
  fake.end = () => { server.closeAllConnections(); server.close(); };
  return fake;
};
