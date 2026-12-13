'use strict';
// Tiny template engine so pages can be written as normal .html files in /templates.
//   {{name}}  escaped value      {{{name}}}  raw HTML (only for trusted values like the CSRF input)
//   {{#if x}}..{{else}}..{{/if}}   {{#each list}}..{{else}}..{{/each}}   {{> partial-name}}
// Templates are re-read on every request, so after editing a .html file just refresh the browser.
const fs = require('fs');
const path = require('path');
const DIR = path.join(__dirname, '..', 'templates');

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => '€' + Number(n || 0).toFixed(Number.isInteger(+n) ? 0 : 2);
const STATUS = { pending: 'Awaiting approval', approved: 'Open', rejected: 'Rejected', assigned: 'Assigned', completed: 'Completed' };

function parse(src) {
  const root = { ch: [] }; root.cur = root.ch;
  const stack = [root], re = /\{\{\{\s*([^}]+?)\s*\}\}\}|\{\{\s*([^}]+?)\s*\}\}/g;
  const top = () => stack[stack.length - 1];
  let last = 0, m;
  while ((m = re.exec(src))) {
    if (m.index > last) top().cur.push({ t: 'text', s: src.slice(last, m.index) });
    last = re.lastIndex;
    if (m[1]) { top().cur.push({ t: 'raw', k: m[1] }); continue; }
    const c = m[2];
    if (c.startsWith('#if ') || c.startsWith('#each ')) {
      const n = { t: c.startsWith('#if') ? 'if' : 'each', k: c.split(/\s+/)[1], ch: [], el: null };
      n.cur = n.ch; top().cur.push(n); stack.push(n);
    } else if (c === 'else') { top().el = []; top().cur = top().el; }
    else if (c === '/if' || c === '/each') stack.pop();
    else if (c.startsWith('> ')) top().cur.push({ t: 'inc', k: c.slice(2).trim() });
    else top().cur.push({ t: 'var', k: c });
  }
  if (last < src.length) top().cur.push({ t: 'text', s: src.slice(last) });
  return root.ch;
}

function load(name) {
  if (!/^[\w\-/]+$/.test(name) || name.includes('..')) throw new Error('bad template name');
  return parse(fs.readFileSync(path.join(DIR, name + '.html'), 'utf8'));
}

function get(scope, key) {
  const parts = key.split('.');
  for (let i = scope.length - 1; i >= 0; i--) {
    const o = scope[i];
    if (o && typeof o === 'object' && Object.hasOwn(o, parts[0])) {
      let v = o[parts[0]];
      for (let j = 1; j < parts.length && v != null; j++) v = v[parts[j]];
      return v;
    }
  }
}

function run(nodes, scope, out) {
  for (const n of nodes) {
    if (n.t === 'text') out.push(n.s);
    else if (n.t === 'var') out.push(esc(get(scope, n.k)));
    else if (n.t === 'raw') out.push(get(scope, n.k) ?? '');
    else if (n.t === 'inc') run(load('partials/' + n.k), scope, out);
    else if (n.t === 'if') { const v = get(scope, n.k); run((Array.isArray(v) ? v.length : v) ? n.ch : (n.el || []), scope, out); }
    else if (n.t === 'each') {
      const list = get(scope, n.k) || [];
      for (const it of list) run(n.ch, [...scope, it], out);
      if (!list.length && n.el) run(n.el, scope, out);
    }
  }
}

function render(name, data) { const out = []; run(load(name), [data], out); return out.join(''); }

// Full page = templates/pages/<tpl>.html wrapped in templates/layout.html
const DESCRIPTIONS = {
  home: 'Work for Hire: post small one-time jobs like cleaning, moving or assembly, or find jobs to earn money.',
  jobs: 'Search open jobs by keyword, category, pay and date.',
  job: 'Job details, photos, pay, date and time.',
  login: 'Log in to Work for Hire.',
  register: 'Create a Work for Hire account to post jobs or apply to jobs.',
  'job-form': 'Post or edit a job with details, pay, date, time and photos.',
  'job-delete': 'Confirm deleting a job.',
  'my-poster': 'Your posted jobs and their status.',
  'my-worker': 'Jobs you opted in to and your earnings.',
  admin: 'Admin page to approve or reject posted jobs.',
  categories: 'Admin page to manage job categories.',
  'category-delete': 'Confirm deleting a category.',
  report: 'Printable summary of jobs, pay and accounts.',
  message: 'Information message from Work for Hire.'
};

function renderPage(ctx, tpl, title, data = {}) {
  const u = ctx.user, p = ctx.path;
  const nav = [{ href: '/', label: 'Home' }, { href: '/jobs', label: 'Find work' }];
  if (u?.role === 'poster') nav.push({ href: '/jobs/new', label: 'Post a job' }, { href: '/my', label: 'My jobs' });
  if (u?.role === 'worker') nav.push({ href: '/my', label: 'My applications' });
  if (u?.role === 'admin') nav.push({ href: '/admin', label: 'Approvals' }, { href: '/admin/categories', label: 'Categories' }, { href: '/admin/report', label: 'Report' });
  if (!u) nav.push({ href: '/login', label: 'Log in' }, { href: '/register', label: 'Register' });
  nav.forEach(l => { l.current = l.href === p; });
  const csrf = ctx.csrf();
  const content = render('pages/' + tpl, { csrf, user: u, ...data });
  const flash = ctx.flash ? { ...ctx.flash, role: ctx.flash.type === 'error' ? 'alert' : 'status' } : null;
  return render('layout', { title, description: DESCRIPTIONS[tpl] || DESCRIPTIONS.home, nav, user: u, csrf, flash, content });
}

// Only the results block, without header/footer (used by the live search request)
function renderFragment(tpl, data = {}) { return render('partials/' + tpl, data); }

module.exports = { esc, money, STATUS, render, renderPage, renderFragment };
