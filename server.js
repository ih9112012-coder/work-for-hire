'use strict';
// Entry point: HTTP server, sessions, CSRF check, static files, router dispatch.
const http = require('http');
const fs = require('fs');
const path = require('path');
const lib = require('./src/lib');
const { open } = require('./src/db');
const buildRoutes = require('./src/routes');
const { esc, renderPage, renderFragment } = require('./src/render');

const PORT = Number(process.env.PORT) || 3000;
const db = open(process.env.DB_FILE || undefined);
const { R } = buildRoutes(db);

const MIME = { '.css': 'text/css', '.js': 'text/javascript', '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
const HEADERS = {
  'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin',
  'Content-Security-Policy': "default-src 'self'; img-src 'self'; style-src 'self'; script-src 'self'; form-action 'self'; frame-ancestors 'none'"
};

function serveFile(res, file) {
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, HEADERS); return res.end('Not found'); }
    res.writeHead(200, { ...HEADERS, 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'public, max-age=300' });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  try {
    // static assets (whitelisted names only => no path traversal)
    if (req.method === 'GET') {
      if (/^\/(css\/styles\.css|js\/app\.js)$/.test(p)) return serveFile(res, path.join(__dirname, 'public', p));
      if (/^\/uploads\/[a-f0-9]{32}\.(jpg|png|webp)$/.test(p)) return serveFile(res, path.join(__dirname, 'uploads', path.basename(p)));
    }

    // session
    const cookies = lib.parseCookies(req.headers.cookie);
    let session = lib.getSession(cookies.sid), extraCookies = [];
    const secure = (req.socket.encrypted || req.headers['x-forwarded-proto'] === 'https') ? '; Secure' : '';   // Secure flag only where HTTPS is used
    const setSession = s => { session = s; extraCookies = extraCookies.filter(x => !x.startsWith('sid=')); extraCookies.push(`sid=${s.sid}; HttpOnly; SameSite=Lax; Path=/; Max-Age=7200${secure}`); };
    if (!session) setSession(lib.newSession());
    const ctx = {
      req, res, db, path: p, query: url.searchParams, body: {}, files: [], params: {},
      get session() { return session; },
      user: session.userId ? db.prepare('SELECT id,name,email,role FROM users WHERE id=?').get(session.userId) : null,
      flash: session.flash, setSession,
      listView: cookies.listview === 'table' ? 'table' : 'cards',   // preference cookie: how job lists are shown
      setListView: v => extraCookies.push(`listview=${v === 'table' ? 'table' : 'cards'}; SameSite=Lax; Path=/; Max-Age=31536000${secure}`),   // non-sensitive, 1 year
      fragment(tpl, data) { this.send(200, renderFragment(tpl, data)); },
      view(status, tpl, title, data) { this.send(status, renderPage(this, tpl, title, data)); },
      csrf: () => `<input type="hidden" name="_csrf" value="${esc(session.csrf)}">`,
      send(status, html) { session.flash = null; res.writeHead(status, { ...HEADERS, 'Content-Type': 'text/html; charset=utf-8', 'Set-Cookie': extraCookies, 'Cache-Control': 'no-store' }); res.end(html); },
      redirect(to, flash) { if (flash) session.flash = flash; res.writeHead(303, { ...HEADERS, Location: to, 'Set-Cookie': extraCookies }); res.end(); }   // Post/Redirect/Get
    };
    if (ctx.user === undefined) ctx.user = null;

    if (req.method === 'POST') {
      const parsed = await lib.parseRequest(req);
      ctx.body = parsed.fields; ctx.files = parsed.files;
      if (!lib.safeEqual(ctx.body._csrf || '', session.csrf)) {          // CSRF protection for every POST
        return ctx.view(403, 'message', 'Rejected', { heading: 'Request rejected', text: 'Your form session expired or was invalid. Go back, reload the page and try again.' });
      }
    } else if (req.method !== 'GET') {
      res.writeHead(405, HEADERS); return res.end('Method not allowed');
    }

    for (const r of R) {
      if (r.method !== req.method) continue;
      const m = r.re.exec(p);
      if (!m) continue;
      ctx.params = m.groups || {};
      if (r.guard(ctx)) return;      // guard already responded
      return r.handler(ctx);
    }
    ctx.view(404, 'message', 'Not found', { heading: '404 – Page not found', text: 'There is nothing at this address.' });
  } catch (err) {
    console.error(new Date().toISOString(), req.method, p, err.message);   // details only in server log
    if (res.headersSent) return res.end();
    const tooBig = err.status === 413;
    res.writeHead(tooBig ? 413 : 500, { ...HEADERS, 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!DOCTYPE html><html lang="en"><meta charset="utf-8"><title>Error</title><body><h1>${tooBig ? 'Upload too large' : 'Something went wrong'}</h1><p><a href="/">Back to home</a></p></body></html>`);
  }
});

if (require.main === module) {
  server.listen(PORT, '127.0.0.1', () => console.log(`Work for Hire running at http://localhost:${PORT}`));
}
module.exports = server;
