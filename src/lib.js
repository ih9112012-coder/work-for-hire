'use strict';
// Security/HTTP helpers: password hashing, sessions, CSRF, body + multipart parsing.
const crypto = require('crypto');

// scrypt is an adaptive, memory-hard password hash (built into Node).
function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  return salt.toString('hex') + ':' + crypto.scryptSync(pw, salt, 64).toString('hex');
}
function verifyPassword(pw, stored) {
  const [salt, hash] = String(stored).split(':');
  if (!salt || !hash) return false;
  const test = crypto.scryptSync(pw, Buffer.from(salt, 'hex'), 64);
  return crypto.timingSafeEqual(test, Buffer.from(hash, 'hex'));
}

// ---- sessions (in memory; restart = everyone logged out) ----
const sessions = new Map();
const IDLE_MS = 2 * 60 * 60 * 1000;
function newSession() {
  const sid = crypto.randomBytes(32).toString('hex');
  const s = { sid, userId: null, csrf: crypto.randomBytes(24).toString('hex'), flash: null, seen: Date.now() };
  sessions.set(sid, s);
  return s;
}
function getSession(sid) {
  const s = sessions.get(sid);
  if (s && Date.now() - s.seen < IDLE_MS) { s.seen = Date.now(); return s; }
  sessions.delete(sid);
  return null;
}
function destroySession(sid) { sessions.delete(sid); }

function parseCookies(header) {
  const out = {};
  String(header || '').split(';').forEach(p => {
    const i = p.indexOf('=');
    if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// ---- request body ----
function readBody(req, limit = 7 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', c => {
      size += c.length;
      if (size > limit) { reject(Object.assign(new Error('too large'), { status: 413 })); req.destroy(); }
      else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function parseMultipart(buf, boundary) {
  const fields = {}, files = [];
  const b = Buffer.from('--' + boundary);
  let pos = buf.indexOf(b);
  while (pos !== -1) {
    let start = pos + b.length;
    if (buf.subarray(start, start + 2).toString() === '--') break;
    start += 2;
    const next = buf.indexOf(b, start);
    if (next === -1) break;
    const part = buf.subarray(start, next - 2);
    const he = part.indexOf('\r\n\r\n');
    if (he !== -1) {
      const head = part.subarray(0, he).toString('utf8');
      const body = part.subarray(he + 4);
      const name = (/name="([^"]*)"/.exec(head) || [])[1];
      const fn = /filename="([^"]*)"/.exec(head);
      if (fn) { if (fn[1] && body.length) files.push({ field: name, filename: fn[1], data: body }); }
      else if (name) fields[name] = body.toString('utf8');
    }
    pos = next;
  }
  return { fields, files };
}

async function parseRequest(req) {
  const ct = req.headers['content-type'] || '';
  const raw = await readBody(req);
  if (ct.startsWith('multipart/form-data')) {
    const m = /boundary=(?:"([^"]+)"|([^;]+))/.exec(ct);
    return m ? parseMultipart(raw, m[1] || m[2]) : { fields: {}, files: [] };
  }
  return { fields: Object.fromEntries(new URLSearchParams(raw.toString('utf8'))), files: [] };
}

// Identify image type from magic bytes (never trust the filename/mime sent by browser).
function imageExt(buf) {
  if (buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.length > 12 && buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP') return 'webp';
  return null;
}

module.exports = { hashPassword, verifyPassword, newSession, getSession, destroySession,
  parseCookies, safeEqual, parseRequest, imageExt };
