'use strict';
// Automated check of the main workflows + negative security tests. Run: npm test
const fs = require('fs'), os = require('os'), path = require('path');
process.env.DB_FILE = path.join(os.tmpdir(), 'workhub-test-' + Date.now() + '.db');
const server = require('../server');
let pass = 0, fail = 0;
const ok = (c, name) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + name); };

class Client {
  constructor(base) { this.base = base; this.cookies = {}; }
  async req(method, url, fields = {}, raw) {
    const headers = { Cookie: Object.entries(this.cookies).map(([k, v]) => `${k}=${v}`).join('; ') };
    let body;
    if (raw) { body = raw.body; headers['Content-Type'] = raw.type; }
    else if (method === 'POST') { body = new URLSearchParams(fields).toString(); headers['Content-Type'] = 'application/x-www-form-urlencoded'; }
    const r = await fetch(this.base + url, { method, headers, body, redirect: 'manual' });
    (r.headers.getSetCookie?.() || []).forEach(c => { const [kv] = c.split(';'); const i = kv.indexOf('='); this.cookies[kv.slice(0, i)] = kv.slice(i + 1); });
    const text = await r.text();
    return { status: r.status, text, loc: r.headers.get('location') };
  }
  async csrf(url = '/login') { const r = await this.req('GET', url); return /name="_csrf" value="([a-f0-9]+)"/.exec(r.text)?.[1]; }
  async login(email, password) { const _csrf = await this.csrf(); return this.req('POST', '/login', { _csrf, email, password }); }
}

server.listen(0, '127.0.0.1', async () => {
  const base = 'http://127.0.0.1:' + server.address().port;
  try {
    const anon = new Client(base);
    ok((await anon.req('GET', '/')).status === 200, 'home page loads');
    const home = (await anon.req('GET', '/')).text;
    ok(home.includes('Work for Hire') && home.includes('<footer') && home.includes('Ultimate Duo') && home.includes('2026'), 'site is named Work for Hire and footer shows team name and year');
    ok(home.includes('No open jobs yet') && (await anon.req('GET', '/jobs')).text.includes('No jobs match'), 'fresh database has no premade jobs');
    ok((await anon.req('GET', '/admin')).status === 303, 'anonymous user redirected from /admin');
    ok((await anon.req('POST', '/login', { email: 'a@b.c', password: 'x' })).status === 403, 'POST without CSRF token rejected');

    const bad = new Client(base);
    ok((await bad.login('poster@workhub.local', 'wrong')).status === 401, 'wrong password rejected');
    ok((await bad.req('GET', '/uploads/../server.js')).status !== 200, 'path traversal blocked');

    const poster = new Client(base);
    ok((await poster.login('poster@workhub.local', 'Poster123!')).status === 303, 'poster login works');
    ok((await poster.req('GET', '/admin')).status === 403, 'poster forbidden from admin page');
    let t = await poster.csrf('/jobs/new');
    const bnd = '----x' + Date.now();
    const multi = (fields, files = []) => {
      let b = ''; for (const [k, v] of Object.entries(fields)) b += `--${bnd}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`;
      const parts = [Buffer.from(b)];
      for (const f of files) { parts.push(Buffer.from(`--${bnd}\r\nContent-Disposition: form-data; name="photos"; filename="${f.name}"\r\nContent-Type: image/png\r\n\r\n`), f.data, Buffer.from('\r\n')); }
      parts.push(Buffer.from(`--${bnd}--\r\n`));
      return { body: Buffer.concat(parts), type: 'multipart/form-data; boundary=' + bnd };
    };
    const tomorrow = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
    const good = { _csrf: t, title: 'Move a <b>piano</b>', category_id: '1', description: 'Upright piano, ground floor to van.', amount: '80', location: 'Vilnius centre', work_date: tomorrow, work_time: '12:00' };
    let r = await poster.req('POST', '/jobs', {}, multi({ ...good, amount: '-5', title: 'x' }));
    ok(r.status === 422 && r.text.includes('Pay must be') && r.text.includes('Title must'), 'invalid job rejected with field errors');
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(50)]);
    r = await poster.req('POST', '/jobs', {}, multi(good, [{ name: 'evil.png', data: Buffer.from('<?php echo 1;?>') }]));
    ok(r.status === 422 && r.text.includes('not a JPG'), 'fake image upload rejected');
    r = await poster.req('POST', '/jobs', {}, multi(good, [{ name: 'a.png', data: png }]));
    ok(r.status === 303, 'valid job with photo created (redirect after POST)');
    const id = /\/jobs\/(\d+)/.exec(r.loc)[1];
    const page = await poster.req('GET', '/jobs/' + id);
    ok(page.text.includes('&lt;b&gt;piano') && !page.text.includes('<b>piano</b>'), 'HTML in title is escaped (XSS)');
    ok(page.text.includes('/uploads/'), 'photo shown on job page');

    const admin = new Client(base);
    await admin.login('admin@workhub.local', 'Admin123!');
    ok((await admin.req('GET', '/admin')).text.includes('piano'), 'admin sees pending job');
    t = await admin.csrf('/admin');
    ok((await admin.req('POST', `/admin/jobs/${id}/decide`, { _csrf: t, decision: 'reject', note: '' })).loc === '/admin', 'reject without reason is refused');
    ok((await anon.req('GET', '/jobs/' + id)).status === 404, 'job still not public before approval');
    await admin.req('POST', `/admin/jobs/${id}/decide`, { _csrf: t, decision: 'approve' });
    ok((await anon.req('GET', '/jobs')).text.includes('piano'), 'approved job now public');
    ok((await anon.req('GET', '/jobs?q=piano&min=10&cat=1')).text.includes('Move a') && !(await anon.req('GET', '/jobs?q=piano&min=500')).text.includes('Move a'), 'search by keyword + pay + category works');
    ok((await admin.req('GET', '/admin/report')).text.includes('Jobs by category'), 'admin report renders');

    const worker = new Client(base);
    await worker.login('worker@workhub.local', 'Worker123!');
    ok((await worker.req('GET', '/jobs/new')).status === 403, 'worker cannot post jobs');
    t = await worker.csrf('/jobs/' + id);
    r = await worker.req('POST', `/jobs/${id}/apply`, { _csrf: t, message: 'I can do it' });
    ok(r.status === 303, 'worker opts in');
    r = await worker.req('POST', `/jobs/${id}/apply`, { _csrf: t });
    ok((await worker.req('GET', '/jobs/' + id)).text.includes('Your application'), 'duplicate apply handled, status shown');

    t = await poster.csrf('/jobs/' + id);
    const aid = /accept\/(\d+)/.exec((await poster.req('GET', '/jobs/' + id)).text)[1];
    ok((await worker.req('POST', `/jobs/${id}/accept/${aid}`, { _csrf: t })).status === 403, 'worker cannot accept applications');
    const other = new Client(base); await other.login('greta@workhub.local', 'Poster123!');
    t = await other.csrf('/jobs/new');
    ok((await other.req('POST', `/jobs/${id}/delete`, { _csrf: t })).status === 403, 'other poster cannot delete my job (ownership)');
    t = await poster.csrf('/jobs/' + id);
    await poster.req('POST', `/jobs/${id}/accept/${aid}`, { _csrf: t });
    ok((await poster.req('GET', '/jobs/' + id)).text.includes('Assigned'), 'worker chosen, job assigned');
    await poster.req('POST', `/jobs/${id}/complete`, { _csrf: t });
    ok((await worker.req('GET', '/my')).text.includes('€80'), 'worker earnings calculated');

    t = await admin.csrf('/admin/categories');
    ok((await poster.req('GET', '/admin/categories')).status === 403, 'poster cannot open category admin');
    ok((await admin.req('POST', '/admin/categories', { _csrf: t, name: 'Pet care' })).status === 303, 'admin adds category');
    ok((await admin.req('POST', '/admin/categories', { _csrf: t, name: 'Pet care' })).status === 422, 'duplicate category rejected');
    ok((await admin.req('POST', '/admin/categories/1/delete', { _csrf: t })).status === 409, 'category in use cannot be deleted (RESTRICT)');
    r = await poster.req('POST', '/jobs', {}, multi({ ...good, _csrf: await poster.csrf('/jobs/new'), work_date: '2099-02-30' }));
    ok(r.status === 422 && r.text.includes('valid date'), 'impossible date 30 Feb rejected');
    r = await poster.req('POST', '/jobs', {}, multi({ ...good, _csrf: await poster.csrf('/jobs/new'), title: 'A'.repeat(500), description: 'B'.repeat(5000) }));
    ok(r.status === 422, 'overlong title/description rejected');

    t = await poster.csrf('/jobs/' + id);
    r = await poster.req('GET', `/jobs/${id}/delete`);
    ok(r.text.includes('Yes, delete'), 'delete asks for confirmation');
    await poster.req('POST', `/jobs/${id}/delete`, { _csrf: t });
    ok((await anon.req('GET', '/jobs/' + id)).status === 404, 'job deleted');

    const reg = new Client(base); t = await reg.csrf('/register');
    ok((await reg.req('POST', '/register', { _csrf: t, name: 'Eve', email: 'eve@x.lt', password: 'short', role: 'admin' })).status === 422, 'weak password / admin role self-registration rejected');
    ok((await reg.req('POST', '/register', { _csrf: t, name: 'Eve', email: 'eve@x.lt', password: 'Secret123', role: 'worker' })).status === 303, 'registration works');
    ok((await reg.login('eve@x.lt', 'Secret123')).status === 303, 'new user can log in');
    const lo = await reg.csrf('/jobs'); await reg.req('POST', '/logout', { _csrf: lo });
    ok((await reg.req('GET', '/my')).status === 303, 'after logout protected page redirects');
    ok(!(await anon.req('GET', '/')).text.includes('theme'), 'no theme switch in the menu');

    // Preference cookie, table view and live search fragment
    const pv = new Client(base);
    const pt = await pv.csrf('/jobs');
    ok((await pv.req('POST', '/view', { view: 'table' })).status === 403, 'POST /view without CSRF rejected');
    const pr = await pv.req('POST', '/view', { _csrf: pt, view: 'table', back: '/jobs?q=a' });
    ok(pr.status === 303 && pr.loc === '/jobs?q=a' && pv.cookies.listview === 'table', 'view choice sets listview cookie and redirects back');
    ok((await pv.req('GET', '/jobs')).text.includes('value="table" aria-pressed="true"'), 'table view is selected when cookie is table');
    await pv.req('POST', '/view', { _csrf: pt, view: 'evil', back: 'http://evil.example/' });
    ok(pv.cookies.listview === 'cards', 'invalid view value falls back to cards');
    const frag = await anon.req('GET', "/jobs?q=%27%3B+DROP+TABLE+jobs%3B--&partial=1");
    ok(frag.status === 200 && !frag.text.includes('<html') && !frag.text.includes('<footer') && frag.text.includes('jobs found'), 'live search fragment has no page layout and survives SQL-like input');
  } catch (e) { console.error(e); fail++; }
  console.log(`\n${pass} passed, ${fail} failed`);
  server.close(); fs.rmSync(process.env.DB_FILE, { force: true });
  process.exit(fail ? 1 : 0);
});
