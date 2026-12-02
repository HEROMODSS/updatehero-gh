// Shared helpers for all /api functions.
// Env: ADMIN_PASSWORD, GITHUB_TOKEN, GITHUB_OWNER, SESSION_SECRET (optional but recommended).

import crypto from 'crypto';

const GITHUB_API = 'https://api.github.com';
export const COOKIE = '__Host-uh'; // __Host- prefix: Secure, Path=/, no Domain — can't be set by subdomains
export const SESSION_SECONDS = 7 * 24 * 60 * 60;
export const cookieAttrs = 'HttpOnly; Secure; SameSite=Strict; Path=/';

// ---------- Session (signed cookie) ----------

// SESSION_SECRET if set, otherwise derived from the admin password + GitHub token (same as before).
const secret = () =>
  process.env.SESSION_SECRET ||
  (process.env.ADMIN_PASSWORD && process.env.GITHUB_TOKEN
    ? crypto.createHash('sha256').update(`${process.env.ADMIN_PASSWORD}::${process.env.GITHUB_TOKEN}`).digest('hex')
    : null);

const sha = (s) => crypto.createHash('sha256').update(String(s)).digest();
const hmac = (data) => crypto.createHmac('sha256', secret()).update(data).digest('hex');
export const safeEqual = (a, b) => crypto.timingSafeEqual(sha(a), sha(b));

export function signSession(payload) {
  const data = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${data}.${hmac(data)}`;
}

function verifySession(token) {
  if (!token || !secret()) return null; // fail closed when no secret is configured
  const [data, sig] = token.split('.');
  if (!data || !sig || !safeEqual(hmac(data), sig)) return null;
  try {
    const p = JSON.parse(Buffer.from(data, 'base64url').toString('utf-8'));
    return p.exp && Date.now() < p.exp ? p : null;
  } catch {
    return null;
  }
}

function cookie(req, name) {
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return '';
}

// Real client IP. Vercel sets x-vercel-forwarded-for itself (clients can't spoof it);
// otherwise use the LAST x-forwarded-for entry (the one our proxy appended), never the first.
export const clientIp = (req) => {
  const h = req.headers;
  const xff = (h['x-forwarded-for'] || '').split(',').map((x) => x.trim()).filter(Boolean);
  return h['x-vercel-forwarded-for'] || h['x-real-ip'] || xff[xff.length - 1] || (req.socket && req.socket.remoteAddress) || 'x';
};

// Cheap per-instance request limiter for the API (login has its own, stricter one).
const hits = new Map();
const LIMIT = 90; // requests / minute / IP
function throttled(req) {
  const now = Date.now(), ip = clientIp(req);
  if (hits.size > 300) for (const [k, v] of hits) if (now - v.t > 60000) hits.delete(k);
  const r = hits.get(ip);
  if (!r || now - r.t > 60000) { hits.set(ip, { n: 1, t: now }); return false; }
  return ++r.n > LIMIT;
}

// Cookie check + CSRF guard (state-changing requests must come from our own origin) + rate limit.
// Sends the error response itself and returns false when the request must stop.
export function guard(req, res) {
  let ok = true;
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    const origin = req.headers.origin;
    try { ok = !!origin && new URL(origin).host === req.headers.host; } catch { ok = false; }
  }
  ok = ok && !!verifySession(cookie(req, COOKIE));
  if (!ok) { res.status(401).json({ error: 'unauthorized' }); return false; }
  if (throttled(req)) { res.status(429).json({ error: 'Too many requests. Slow down.' }); return false; }
  return true;
}
export const isAuthed = (req) => !!verifySession(cookie(req, COOKIE));

export function sendError(res, e) {
  const status = e.status || 500;
  res.status(status).json({ error: status >= 500 && !e.expose ? 'Server error. Try again.' : e.message, retryAfter: e.retryAfter });
}

// Names that are safe to put in a GitHub URL path (no "." / "..", no slashes).
export const validName = (n) => typeof n === 'string' && n.length <= 100 && /^[A-Za-z0-9_][A-Za-z0-9._-]*$/.test(n);

// ---------- GitHub API ----------

function rateLimited(res, json) {
  const remaining = res.headers.get('x-ratelimit-remaining');
  const reset = res.headers.get('x-ratelimit-reset');
  const retry = res.headers.get('retry-after');
  const limited = (res.status === 403 || res.status === 429) && (remaining === '0' || /rate limit/i.test((json && json.message) || ''));
  if (!limited) return null;
  const wait = retry ? Number(retry) || 300 : reset ? Math.max(30, Number(reset) - Math.floor(Date.now() / 1000)) : 300;
  const err = new Error(`GitHub rate limit reached. Try again in about ${Math.ceil(wait / 60)} min.`);
  err.status = 429;
  err.retryAfter = wait;
  return err;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BUDGET_MS = 6500; // Vercel kills functions at ~10 s; stop retrying well before that

function transient(msg, status = 503) {
  const err = new Error(msg);
  err.status = status;
  err.expose = true;
  err.transient = true;
  return err;
}

async function once(path, options, isGraphQL) {
  let res;
  try {
    res = await fetch(`${GITHUB_API}${path}`, {
      ...options,
      signal: AbortSignal.timeout(7000),
      headers: {
        Authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'updatehero-gh-panel',
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      },
    });
  } catch (e) {
    throw transient(e && e.name === 'TimeoutError' ? 'GitHub is slow right now. Tap Try again.' : 'Could not reach GitHub. Tap Try again.', 504);
  }
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* non-JSON */ }
  const rl = rateLimited(res, json);
  if (rl) throw rl;
  if (!res.ok) {
    if (res.status === 502 || res.status === 503 || res.status === 504) throw transient('GitHub is slow right now. Tap Try again.', res.status);
    const err = new Error((json && json.message) || `GitHub API error (${res.status})`);
    err.status = res.status;
    err.errors = json && json.errors;
    throw err;
  }
  if (isGraphQL && json.errors && json.errors.length) {
    if (json.errors.some((e) => e.type === 'RATE_LIMITED')) {
      const err = new Error('GitHub rate limit reached. Try again in about 5 min.');
      err.status = 429;
      err.retryAfter = 300;
      throw err;
    }
    // Partial data is fine (e.g. one repo of a batch is empty); fail only when nothing came back.
    if (!json.data || Object.values(json.data).every((v) => v == null)) {
      const first = json.errors[0];
      if (/something went wrong|timeout|timed out/i.test(first.message || '')) throw transient('GitHub is slow right now. Tap Try again.', 502);
      const err = new Error(first.message);
      err.status = first.type === 'NOT_FOUND' ? 404 : 502;
      throw err;
    }
  }
  return isGraphQL ? json.data : json;
}

// Reads are retried (twice, short back-off) on timeouts / 5xx; writes never are.
async function call(path, options, isGraphQL, retry) {
  const t0 = Date.now();
  for (let attempt = 0; ; attempt++) {
    try {
      return await once(path, options, isGraphQL);
    } catch (e) {
      if (!retry || !e.transient || attempt >= 2 || Date.now() - t0 > BUDGET_MS - 2500) throw e;
      await sleep(300 * (attempt + 1));
    }
  }
}

export const gh = (path, options = {}) => call(path, options, false, !options.method || options.method === 'GET');
export const ghGraphQL = (query, variables = {}) =>
  call('/graphql', { method: 'POST', body: JSON.stringify({ query, variables }) }, true, !/^\s*mutation/.test(query));

export const owner = () => process.env.GITHUB_OWNER;
export const b64encode = (str) => Buffer.from(str, 'utf-8').toString('base64');
// Git blob id of a file's content (lets us know the new sha after a batch commit without another call).
export const blobSha = (str) => {
  const buf = Buffer.from(str, 'utf-8');
  return crypto.createHash('sha1').update(`blob ${buf.length}\0`).update(buf).digest('hex');
};

// Only root JSON-ish files are versions. Docs / config / code files are never touched or listed.
const NOT_VERSION = /^(readme|license|licence|changelog|notice|contributing|vercel|package(-lock)?|tsconfig|index)(\.|$)|\.(md|txt|html?|js|mjs|ts|yml|yaml|toml|lock|xml|gradle|png|jpe?g|svg)$/i;
export const okFile = (n) => validName(n) && !NOT_VERSION.test(n);
export const isVersionFile = (e) => e.type === 'blob' && okFile(e.name);

// Content must be a JSON object, at most 100 KB.
export const MAX_BYTES = 100_000;
export function validJson(c) {
  if (typeof c !== 'string' || c.length > MAX_BYTES) return false;
  try { const p = JSON.parse(c); return !!p && typeof p === 'object' && !Array.isArray(p); } catch { return false; }
}
