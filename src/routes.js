'use strict';
// Request handling + data access. HTML lives in /templates; this file only prepares data for it.
// Every SQL statement is parameterized.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { hashPassword, verifyPassword, newSession, destroySession, imageExt } = require('./lib');
const { esc, money, STATUS } = require('./render');

const UPLOADS = path.join(__dirname, '..', 'uploads');
const today = () => new Date().toISOString().slice(0, 10);
const dj = j => ({ ...j, statusLabel: STATUS[j.status], amountText: money(j.amount) });   // decorate a job row for templates

module.exports = function routes(db) {
  const R = [];
  const add = (method, pattern, guard, handler) => R.push({ method, re: new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), guard, handler });

  // ---- guards ----
  const anyone = () => null;
  const msg = (c, status, heading, text) => c.view(status, 'message', heading, { heading, text });
  const forbidden = c => msg(c, 403, '403 – Not allowed', 'Your account does not have permission to do this.');
  const notFound = c => msg(c, 404, '404 – Not found', 'That page or record does not exist.');
  const loggedIn = c => c.user ? null : (c.redirect('/login', { type: 'error', text: 'Please log in first.' }), true);
  const role = (...roles) => c => {
    if (loggedIn(c)) return true;
    if (!roles.includes(c.user.role)) return (forbidden(c), true);
  };

  // ---- data helpers ----
  const categories = sel => db.prepare('SELECT id,name FROM categories ORDER BY name').all().map(k => ({ ...k, selected: String(k.id) === String(sel) }));
  const jobById = id => db.prepare(`SELECT j.*, c.name AS category, u.name AS poster, u.email AS poster_email, u.phone AS poster_phone
    FROM jobs j JOIN categories c ON c.id=j.category_id JOIN users u ON u.id=j.poster_id WHERE j.id=?`).get(Number(id) || 0);
  const photosOf = id => db.prepare('SELECT id,filename FROM job_photos WHERE job_id=?').all(id);
  const CARD_SQL = `SELECT j.*, c.name AS category, (SELECT COUNT(*) FROM applications a WHERE a.job_id=j.id) AS applicants
    FROM jobs j JOIN categories c ON c.id=j.category_id`;

  // ---- validation ----
  function validateJob(b) {
    const e = {}, v = {
      title: (b.title || '').trim(), description: (b.description || '').trim(), location: (b.location || '').trim(),
      category_id: b.category_id, amount: b.amount, work_date: b.work_date, work_time: b.work_time };
    if (v.title.length < 3 || v.title.length > 100) e.title = 'Title must be 3–100 characters.';
    if (v.description.length < 10 || v.description.length > 2000) e.description = 'Details must be 10–2000 characters.';
    if (v.location.length < 3 || v.location.length > 120) e.location = 'Location must be 3–120 characters.';
    if (!categories().some(k => String(k.id) === String(v.category_id))) e.category_id = 'Choose a category from the list.';
    if (!/^\d{1,4}$/.test(String(v.amount)) || +v.amount < 5 || +v.amount > 5000) e.amount = 'Pay must be a whole number from 5 to 5000.';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v.work_date || '') || isNaN(Date.parse(v.work_date)) || new Date(v.work_date + 'T00:00:00Z').toISOString().slice(0, 10) !== v.work_date) e.work_date = 'Enter a valid date.';
    else if (v.work_date < today()) e.work_date = 'The date cannot be in the past.';
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(v.work_time || '')) e.work_time = 'Enter a valid time (HH:MM).';
    return { e, v };
  }

  function checkPhotos(files, existing) {
    const imgs = files.filter(f => f.field === 'photos');
    if (imgs.length + existing > 3) return { error: 'A job can have at most 3 photos.' };
    for (const f of imgs) {
      if (f.data.length > 2 * 1024 * 1024) return { error: `"${f.filename.slice(0, 40)}" is larger than 2 MB.` };
      if (!imageExt(f.data)) return { error: `"${f.filename.slice(0, 40)}" is not a JPG, PNG or WEBP image.` };
    }
    return { imgs };
  }
  function savePhotos(jobId, imgs) {
    for (const f of imgs) {
      const name = crypto.randomBytes(16).toString('hex') + '.' + imageExt(f.data);
      fs.writeFileSync(path.join(UPLOADS, name), f.data);
      db.prepare('INSERT INTO job_photos (job_id, filename) VALUES (?,?)').run(jobId, name);
    }
  }
  function removePhotoFile(name) { fs.rm(path.join(UPLOADS, path.basename(name)), { force: true }, () => {}); }

  // ======================= PUBLIC =======================
  add('GET', '/', anyone, c => {
    const s = db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(amount),0) AS total, COALESCE(AVG(amount),0) AS avg FROM jobs WHERE status='approved'`).get();
    const latest = db.prepare(CARD_SQL + ` WHERE j.status='approved' ORDER BY j.id DESC LIMIT 6`).all().map(dj);
    c.view(200, 'home', 'Home', { guest: !c.user, stats: { n: s.n, totalText: money(s.total), avgText: money(Math.round(s.avg)) }, latest });
  });

  // Search / filter: category (joined table) + keyword + pay range + date range
  add('GET', '/jobs', anyone, c => {
    const q = c.query, f = { q: (q.get('q') || '').trim().slice(0, 60), cat: q.get('cat') || '', min: q.get('min') || '', max: q.get('max') || '', from: q.get('from') || '', to: q.get('to') || '' };
    const where = [`j.status='approved'`], args = [];
    if (f.q) { where.push('(j.title LIKE ? OR j.description LIKE ? OR j.location LIKE ?)'); const l = `%${f.q.replace(/[%_]/g, '')}%`; args.push(l, l, l); }
    if (/^\d+$/.test(f.cat)) { where.push('j.category_id=?'); args.push(+f.cat); }
    if (/^\d+$/.test(f.min)) { where.push('j.amount>=?'); args.push(+f.min); }
    if (/^\d+$/.test(f.max)) { where.push('j.amount<=?'); args.push(+f.max); }
    if (/^\d{4}-\d{2}-\d{2}$/.test(f.from)) { where.push('j.work_date>=?'); args.push(f.from); }
    if (/^\d{4}-\d{2}-\d{2}$/.test(f.to)) { where.push('j.work_date<=?'); args.push(f.to); }
    const W = ' WHERE ' + where.join(' AND ');
    const rows = db.prepare(CARD_SQL + W + ' ORDER BY j.work_date, j.id').all(...args).map(dj);
    const a = db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(amount),0) AS total, COALESCE(AVG(amount),0) AS avg FROM jobs j' + W).get(...args);
    const data = { f, categories: categories(f.cat), rows, agg: { n: a.n, totalText: money(a.total), avgText: money(Math.round(a.avg * 100) / 100) },
      tableView: c.listView === 'table', cardView: c.listView !== 'table', back: /^\/jobs(\?[\w=&%+.:-]*)?$/.test(c.req.url) ? c.req.url : '/jobs' };
    if (q.get('partial') === '1') return c.fragment('job-results', data);     // live search: only the results block
    c.view(200, 'jobs', 'Find work', data);
  });
  // Saves the list-view preference in a cookie (POST + CSRF, then redirect back to the list)
  add('POST', '/view', anyone, c => {
    c.setListView(c.body.view === 'table' ? 'table' : 'cards');
    const back = c.body.back || '';
    c.redirect(/^\/jobs(\?[\w=&%+.:-]*)?$/.test(back) ? back : '/jobs');
  });

  // ======================= AUTH =======================
  const loginPage = (c, status, v = {}, errors = {}) => c.view(status, 'login', 'Log in', { v, errors });
  const registerPage = (c, status, v = {}, errors = {}) => c.view(status, 'register', 'Register', { v, errors, rolePoster: v.role !== 'worker', roleWorker: v.role === 'worker' });

  add('GET', '/login', anyone, c => c.user ? c.redirect('/') : loginPage(c, 200));
  add('POST', '/login', anyone, c => {
    const email = (c.body.email || '').trim().toLowerCase(), pw = c.body.password || '';
    const u = db.prepare('SELECT * FROM users WHERE email=?').get(email);
    // Same message for unknown email and wrong password (no account enumeration).
    if (!u || !verifyPassword(pw, u.password_hash)) return loginPage(c, 401, { email }, { password: 'Wrong email or password.' });
    destroySession(c.session.sid);                 // new session id on login (fixation protection)
    const s = newSession(); s.userId = u.id; s.flash = { type: 'ok', text: `Welcome back, ${u.name}!` };
    c.setSession(s); c.redirect(u.role === 'admin' ? '/admin' : '/jobs');
  });
  add('GET', '/register', anyone, c => c.user ? c.redirect('/') : registerPage(c, 200));
  add('POST', '/register', anyone, c => {
    const b = c.body, v = { name: (b.name || '').trim(), email: (b.email || '').trim().toLowerCase(), phone: (b.phone || '').trim(), role: b.role }, e = {};
    if (v.name.length < 2 || v.name.length > 60) e.name = 'Name must be 2–60 characters.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email) || v.email.length > 120) e.email = 'Enter a valid email address.';
    else if (db.prepare('SELECT 1 FROM users WHERE email=?').get(v.email)) e.email = 'This email is already registered.';
    if (v.phone && !/^[0-9+() -]{5,25}$/.test(v.phone)) e.phone = 'Use digits, spaces, + ( ) - only.';
    const pw = b.password || '';
    if (pw.length < 8 || pw.length > 100 || !/[A-Za-z]/.test(pw) || !/\d/.test(pw)) e.password = 'Password needs 8+ characters with a letter and a number.';
    if (!['poster', 'worker'].includes(v.role)) e.role = 'Choose one of the two options.';   // admin can never be self-selected
    if (Object.keys(e).length) return registerPage(c, 422, v, e);
    db.prepare('INSERT INTO users (name,email,password_hash,role,phone) VALUES (?,?,?,?,?)').run(v.name, v.email, hashPassword(pw), v.role, v.phone || null);
    c.redirect('/login', { type: 'ok', text: 'Account created. You can log in now.' });
  });
  add('POST', '/logout', loggedIn, c => { destroySession(c.session.sid); const s = newSession(); s.flash = { type: 'ok', text: 'You are logged out.' }; c.setSession(s); c.redirect('/'); });

  // ======================= JOBS (CRUD) =======================
  const emptyJob = () => ({ title: '', description: '', location: '', category_id: '', amount: '', work_date: '', work_time: '' });
  const formPage = (c, status, o) => c.view(status, 'job-form', o.heading, { intro: o.intro, errors: o.errors || {}, v: o.v, categories: categories(o.v.category_id), photos: o.photos || [], jobId: o.jobId, action: o.action, heading: o.heading });
  const newForm = (c, status, v, errors) => formPage(c, status, { heading: 'Post a job', intro: 'An admin reviews every post before workers can see it.', v, errors, action: '/jobs' });

  add('GET', '/jobs/new', role('poster'), c => newForm(c, 200, emptyJob()));
  add('POST', '/jobs', role('poster'), c => {
    const { e, v } = validateJob(c.body), ph = checkPhotos(c.files, 0);
    if (ph.error) e.photos = ph.error;
    if (Object.keys(e).length) return newForm(c, 422, v, e);
    const r = db.prepare(`INSERT INTO jobs (poster_id,category_id,title,description,amount,location,work_date,work_time) VALUES (?,?,?,?,?,?,?,?)`)
      .run(c.user.id, +v.category_id, v.title, v.description, +v.amount, v.location, v.work_date, v.work_time);
    savePhotos(r.lastInsertRowid, ph.imgs);
    c.redirect(`/jobs/${r.lastInsertRowid}`, { type: 'ok', text: 'Job submitted. It will appear publicly after an admin approves it.' });
  });

  add('GET', '/jobs/:id', anyone, c => {
    const j = jobById(c.params.id); if (!j) return notFound(c);
    const isOwner = c.user?.id === j.poster_id, isAdmin = c.user?.role === 'admin', isWorker = c.user?.role === 'worker';
    if (!['approved', 'assigned', 'completed'].includes(j.status) && !isOwner && !isAdmin) return notFound(c);   // pending/rejected stay private
    const rawApps = db.prepare(`SELECT a.*, u.name, u.email, u.phone FROM applications a JOIN users u ON u.id=a.worker_id WHERE a.job_id=? ORDER BY a.id`).all(j.id);
    const mine = isWorker ? rawApps.find(a => a.worker_id === c.user.id) || null : null;
    const apps = isOwner ? rawApps.map(a => ({ ...a, msg: a.message || '—', showContact: a.status === 'accepted', canChoose: j.status === 'approved' && a.status === 'pending' })) : [];
    c.view(200, 'job', j.title, {
      j: dj(j), descriptionHtml: esc(j.description).replace(/\n/g, '<br>'),
      showNote: j.status === 'rejected' && !!j.admin_note,
      photos: photosOf(j.id).map((p, i) => ({ ...p, n: i + 1 })),
      isOwner, apps, mine,
      minePending: mine?.status === 'pending', mineAccepted: mine?.status === 'accepted',
      canApply: isWorker && !mine && j.status === 'approved',
      moderation: isAdmin && j.status === 'pending' ? [j] : [],
      canEdit: isOwner && ['pending', 'rejected', 'approved'].includes(j.status),
      canComplete: isOwner && j.status === 'assigned'
    });
  });

  const ownJob = (c, editable) => {
    const j = jobById(c.params.id);
    if (!j) { notFound(c); return null; }
    if (j.poster_id !== c.user.id) { forbidden(c); return null; }            // ownership rule
    if (editable && !['pending', 'rejected', 'approved'].includes(j.status)) { c.redirect(`/jobs/${j.id}`, { type: 'error', text: 'An assigned or completed job can no longer be edited.' }); return null; }
    return j;
  };
  const editForm = (c, status, j, v, errors) => formPage(c, status, { heading: 'Edit job', intro: 'Saving sends the job back for admin approval.', v, errors, photos: photosOf(j.id), jobId: j.id, action: `/jobs/${j.id}/edit` });

  add('GET', '/jobs/:id/edit', role('poster'), c => { const j = ownJob(c, true); if (j) editForm(c, 200, j, j, {}); });
  add('POST', '/jobs/:id/edit', role('poster'), c => {
    const j = ownJob(c, true); if (!j) return;
    const { e, v } = validateJob(c.body), ph = checkPhotos(c.files, photosOf(j.id).length);
    if (ph.error) e.photos = ph.error;
    if (Object.keys(e).length) return editForm(c, 422, j, v, e);
    db.prepare(`UPDATE jobs SET category_id=?,title=?,description=?,amount=?,location=?,work_date=?,work_time=?,status='pending',admin_note=NULL WHERE id=?`)
      .run(+v.category_id, v.title, v.description, +v.amount, v.location, v.work_date, v.work_time, j.id);
    db.prepare(`UPDATE applications SET status='pending' WHERE job_id=?`).run(j.id);
    savePhotos(j.id, ph.imgs);
    c.redirect(`/jobs/${j.id}`, { type: 'ok', text: 'Changes saved. The job is waiting for approval again.' });
  });
  add('POST', '/jobs/:id/photos/:pid/delete', role('poster'), c => {
    const j = ownJob(c, true); if (!j) return;
    const p = db.prepare('SELECT * FROM job_photos WHERE id=? AND job_id=?').get(+c.params.pid, j.id);
    if (p) { db.prepare('DELETE FROM job_photos WHERE id=?').run(p.id); removePhotoFile(p.filename); }
    c.redirect(`/jobs/${j.id}/edit`, { type: 'ok', text: 'Photo removed.' });
  });

  // Delete needs an explicit confirmation page; the actual delete is POST-only.
  add('GET', '/jobs/:id/delete', role('poster', 'admin'), c => {
    const j = jobById(c.params.id); if (!j) return notFound(c);
    if (j.poster_id !== c.user.id && c.user.role !== 'admin') return forbidden(c);
    c.view(200, 'job-delete', 'Delete job', { j });
  });
  add('POST', '/jobs/:id/delete', role('poster', 'admin'), c => {
    const j = jobById(c.params.id); if (!j) return notFound(c);
    if (j.poster_id !== c.user.id && c.user.role !== 'admin') return forbidden(c);
    photosOf(j.id).forEach(p => removePhotoFile(p.filename));
    db.prepare('DELETE FROM jobs WHERE id=?').run(j.id);        // photos + applications removed by ON DELETE CASCADE
    c.redirect(c.user.role === 'admin' ? '/admin' : '/my', { type: 'ok', text: 'Job deleted.' });
  });

  // ======================= WORKFLOW =======================
  add('POST', '/jobs/:id/apply', role('worker'), c => {
    const j = jobById(c.params.id);
    if (!j || j.status !== 'approved') return c.redirect('/jobs', { type: 'error', text: 'This job is not open for applications.' });
    const m = (c.body.message || '').trim().slice(0, 500);
    try { db.prepare('INSERT INTO applications (job_id,worker_id,message) VALUES (?,?,?)').run(j.id, c.user.id, m || null); }
    catch { return c.redirect(`/jobs/${j.id}`, { type: 'error', text: 'You already applied to this job.' }); }
    c.redirect(`/jobs/${j.id}`, { type: 'ok', text: 'You opted in! The poster will review your application.' });
  });
  add('POST', '/jobs/:id/withdraw', role('worker'), c => {
    db.prepare(`DELETE FROM applications WHERE job_id=? AND worker_id=? AND status='pending'`).run(+c.params.id || 0, c.user.id);
    c.redirect(`/jobs/${+c.params.id || 0}`, { type: 'ok', text: 'Application withdrawn.' });
  });
  add('POST', '/jobs/:id/accept/:aid', role('poster'), c => {
    const j = ownJob(c, false); if (!j) return;
    const a = db.prepare('SELECT * FROM applications WHERE id=? AND job_id=?').get(+c.params.aid || 0, j.id);
    if (!a || j.status !== 'approved') return c.redirect(`/jobs/${j.id}`, { type: 'error', text: 'That worker cannot be chosen now.' });
    db.exec('BEGIN');
    try {
      db.prepare(`UPDATE applications SET status=CASE WHEN id=? THEN 'accepted' ELSE 'declined' END WHERE job_id=?`).run(a.id, j.id);
      db.prepare(`UPDATE jobs SET status='assigned', worker_id=? WHERE id=?`).run(a.worker_id, j.id);
      db.exec('COMMIT');
    } catch (err) { db.exec('ROLLBACK'); throw err; }
    c.redirect(`/jobs/${j.id}`, { type: 'ok', text: 'Worker chosen. Their contact details are now visible to you.' });
  });
  add('POST', '/jobs/:id/complete', role('poster'), c => {
    const j = ownJob(c, false); if (!j) return;
    if (j.status === 'assigned') db.prepare(`UPDATE jobs SET status='completed' WHERE id=?`).run(j.id);
    c.redirect(`/jobs/${j.id}`, { type: 'ok', text: 'Job marked as completed.' });
  });

  add('GET', '/my', role('poster', 'worker'), c => {
    const sum = (col, st) => db.prepare(`SELECT COALESCE(SUM(amount),0) AS t FROM jobs WHERE ${col}=? AND status=?`).get(c.user.id, st).t;
    if (c.user.role === 'poster') {
      const rows = db.prepare(CARD_SQL + ' WHERE j.poster_id=? ORDER BY j.id DESC').all(c.user.id).map(dj);
      return c.view(200, 'my-poster', 'My jobs', { rows, spentText: money(sum('poster_id', 'completed')) });
    }
    const rows = db.prepare(`SELECT a.status AS app_status, j.id, j.title, j.amount, j.work_date, j.status, k.name AS category FROM applications a JOIN jobs j ON j.id=a.job_id JOIN categories k ON k.id=j.category_id WHERE a.worker_id=? ORDER BY a.id DESC`).all(c.user.id).map(dj);
    c.view(200, 'my-worker', 'My applications', { rows, earnedText: money(sum('worker_id', 'completed')), upcomingText: money(sum('worker_id', 'assigned')) });
  });

  // ======================= ADMIN =======================
  add('GET', '/admin', role('admin'), c => {
    const rows = db.prepare(`SELECT j.*, k.name AS category, u.name AS poster FROM jobs j JOIN categories k ON k.id=j.category_id JOIN users u ON u.id=j.poster_id WHERE j.status='pending' ORDER BY j.id`).all()
      .map(j => ({ ...dj(j), excerpt: j.description.slice(0, 200) }));
    c.view(200, 'admin', 'Approvals', { rows });
  });
  add('POST', '/admin/jobs/:id/decide', role('admin'), c => {
    const j = jobById(c.params.id); if (!j) return notFound(c);
    const note = (c.body.note || '').trim().slice(0, 200);
    if (j.status !== 'pending') return c.redirect('/admin', { type: 'error', text: 'That job was already reviewed.' });
    if (c.body.decision === 'approve') db.prepare(`UPDATE jobs SET status='approved', admin_note=NULL WHERE id=?`).run(j.id);
    else if (c.body.decision === 'reject') {
      if (!note) return c.redirect('/admin', { type: 'error', text: 'Please give a short reason when rejecting.' });
      db.prepare(`UPDATE jobs SET status='rejected', admin_note=? WHERE id=?`).run(note, j.id);
    } else return c.redirect('/admin', { type: 'error', text: 'Unknown decision.' });
    c.redirect('/admin', { type: 'ok', text: `Job “${j.title}” ${c.body.decision === 'approve' ? 'approved' : 'rejected'}.` });
  });

  // ---- categories (admin CRUD) ----
  const catPage = (c, status, err) => {
    const rows = db.prepare('SELECT k.id, k.name, COUNT(j.id) AS n FROM categories k LEFT JOIN jobs j ON j.category_id=k.id GROUP BY k.id ORDER BY k.name').all().map(r => ({ ...r, inUse: r.n > 0 }));
    c.view(status, 'categories', 'Categories', { rows, err });
  };
  const catName = b => { const n = (b.name || '').trim(); return n.length >= 2 && n.length <= 40 ? n : null; };
  add('GET', '/admin/categories', role('admin'), c => catPage(c, 200));
  add('POST', '/admin/categories', role('admin'), c => {
    const n = catName(c.body); if (!n) return catPage(c, 422, 'Name must be 2–40 characters.');
    try { db.prepare('INSERT INTO categories (name) VALUES (?)').run(n); } catch { return catPage(c, 422, 'That category already exists.'); }
    c.redirect('/admin/categories', { type: 'ok', text: 'Category added.' });
  });
  add('POST', '/admin/categories/:id/edit', role('admin'), c => {
    const n = catName(c.body); if (!n) return catPage(c, 422, 'Name must be 2–40 characters.');
    try { db.prepare('UPDATE categories SET name=? WHERE id=?').run(n, +c.params.id || 0); } catch { return catPage(c, 422, 'That category already exists.'); }
    c.redirect('/admin/categories', { type: 'ok', text: 'Category renamed.' });
  });
  add('GET', '/admin/categories/:id/delete', role('admin'), c => {
    const k = db.prepare('SELECT * FROM categories WHERE id=?').get(+c.params.id || 0); if (!k) return notFound(c);
    c.view(200, 'category-delete', 'Delete category', { k });
  });
  add('POST', '/admin/categories/:id/delete', role('admin'), c => {
    try { db.prepare('DELETE FROM categories WHERE id=?').run(+c.params.id || 0); }   // ON DELETE RESTRICT blocks categories that still have jobs
    catch { return catPage(c, 409, 'This category still has jobs and cannot be deleted.'); }
    c.redirect('/admin/categories', { type: 'ok', text: 'Category deleted.' });
  });

  // Print-friendly report built from live data (aggregates over joined tables)
  add('GET', '/admin/report', role('admin'), c => {
    const byCat = db.prepare(`SELECT k.name, COUNT(j.id) AS n, COALESCE(SUM(j.amount),0) AS total, COALESCE(ROUND(AVG(j.amount),2),0) AS avg
      FROM categories k LEFT JOIN jobs j ON j.category_id=k.id GROUP BY k.id ORDER BY total DESC`).all();
    const byStatus = db.prepare('SELECT status, COUNT(*) AS n, SUM(amount) AS total FROM jobs GROUP BY status').all().map(r => ({ ...r, label: STATUS[r.status] }));
    const users = db.prepare('SELECT role, COUNT(*) AS n FROM users GROUP BY role').all();
    const done = db.prepare(`SELECT COALESCE(SUM(amount),0) AS t FROM jobs WHERE status='completed'`).get().t;
    c.view(200, 'report', 'Report', { byCat, byStatus, users, doneText: money(done), generated: new Date().toISOString().slice(0, 16).replace('T', ' ') });
  });

  return { R };
};
