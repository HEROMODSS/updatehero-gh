// localStorage helpers: recents (this browser only), file dates, default JSON, theme, toast.
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* full/blocked */ } };

// Recently visited (names, newest first)
export const getRecents = () => read('uh-recent', []);
export function pushRecent(name) {
  const next = [name, ...getRecents().filter((n) => n !== name)].slice(0, 50);
  write('uh-recent', next);
  return next;
}
export const clearRecents = () => write('uh-recent', []);

// File creation dates (repo -> path -> ISO). A file's creation date never changes.
export const getDates = (repo) => (read('uh-dates', {})[repo] || {});
export function saveDates(repo, map) {
  if (!Object.keys(map).length) return;
  const all = read('uh-dates', {});
  all[repo] = { ...(all[repo] || {}), ...map };
  write('uh-dates', all);
}

// App list cache: the home screen paints from this instantly, then refreshes in the background.
export const getRepoCache = () => { const c = read('uh-repos', []); return Array.isArray(c) ? c : []; };
export const saveRepoCache = (repos) => write('uh-repos', repos);
export const clearRepoCache = () => write('uh-repos', []);

// "Signed in here" hint: lets the app skip the /api/auth/me round trip on open.
export const getHint = () => { try { return localStorage.getItem('uh-in') === '1'; } catch { return false; } };
export const setHint = (on) => { try { on ? localStorage.setItem('uh-in', '1') : localStorage.removeItem('uh-in'); } catch { /* ignore */ } };

// Per-app version lists, kept in memory for the current page session only
export const memo = new Map();

// Default JSON for new app files (key v2: older saved templates are ignored)
const FALLBACK = { enabled: true, version: 'HERO', update_link: 'https://t.me/HEROMODSS/' };
export const getTemplate = () => read('uh-template-v2', null) || JSON.stringify(FALLBACK, null, 2);
export const setTemplate = (json) => write('uh-template-v2', json);

// Content for a brand-new version: the default JSON, switched OFF (people already on the newest version need no update prompt).
export function newVersionJson() {
  let o;
  try { o = JSON.parse(getTemplate()); } catch { o = { ...FALLBACK }; }
  return JSON.stringify({ ...o, enabled: false }, null, 2);
}
export function withEnabled(raw, on) {
  return JSON.stringify({ ...JSON.parse(raw), enabled: on }, null, 2);
}
// Points a version file at the version that replaces it: {"version": "<new>"}.
export function withVersion(raw, version) {
  return JSON.stringify({ ...JSON.parse(raw), version }, null, 2);
}
// The "version" field of a version file (what the app is told to update to).
export function pointsTo(raw) {
  try { const v = JSON.parse(raw).version; return v == null ? '' : String(v); } catch { return ''; }
}

// Theme accents. Each app icon takes one of these, picked from its name.
export const ACCENTS = {
  lime: '#B6FF2E', cyan: '#22D3EE', magenta: '#F0449A', orange: '#FF8A1F',
  violet: '#9B6BFF', red: '#FF4D5E', gold: '#FFC93C', teal: '#1DE9B6',
};
export const toneOf = (name) => {
  let h = 5381;
  for (let i = 0; i < name.length; i++) h = ((h << 5) + h + name.charCodeAt(i)) | 0;
  return Math.abs(h) % Object.keys(ACCENTS).length;
};

// Theme: one look (6.2) + mode + accent colour.
const STYLE_OK = ['neon'];
export const getTheme = () => {
  try {
    const st = localStorage.getItem('hm-style');
    return {
      style: 'neon',
      mode: localStorage.getItem('hm-mode') || 'auto',
      color: localStorage.getItem('hm-color') || 'lime',
    };
  } catch { return { style: 'neon', mode: 'auto', color: 'lime' }; }
};
export function applyTheme(mode, color, style = getTheme().style) {
  const d = document.documentElement;
  d.dataset.mode = mode === 'auto' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : mode;
  d.dataset.color = color;
  d.dataset.style = style;
  try {
    localStorage.setItem('hm-mode', mode);
    localStorage.setItem('hm-color', color);
    localStorage.setItem('hm-style', style);
    if (mode === 'dark' || mode === 'amoled') localStorage.setItem('hm-dark', mode);
  } catch { /* ignore */ }
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = getComputedStyle(d).getPropertyValue('--bg').trim();
  window.dispatchEvent(new Event('hm-theme'));
}
// Quick light <-> dark switch (returns to your last dark variant).
export function flipTheme() {
  const cur = document.documentElement.dataset.mode;
  let dark = 'dark';
  try { dark = localStorage.getItem('hm-dark') || 'dark'; } catch { /* ignore */ }
  const t = getTheme();
  applyTheme(cur === 'light' ? dark : 'light', t.color, t.style);
}

// Toast (shown by <Toast/>)
export const toast = (msg, bad = false) => window.dispatchEvent(new CustomEvent('hm-toast', { detail: { msg, bad } }));

// Helpers
export function ago(iso) {
  if (!iso) return '';
  const s = Math.max(0, (Date.now() - new Date(iso)) / 1000);
  if (s < 60) return 'now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 2592000) return `${Math.floor(s / 86400)}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

// Search: every word must match the app name or one of its version files.
export function matchRepo(repo, tokens) {
  const name = repo.name.toLowerCase();
  const hits = [];
  let score = 0;
  for (const t of tokens) {
    if (name.startsWith(t)) score += 3;
    else if (name.includes(t)) score += 2;
    else {
      const v = (repo.version_names || []).filter((n) => n.toLowerCase().includes(t));
      if (!v.length) return null;
      score += 1;
      hits.push(...v);
    }
  }
  return { score, hits: [...new Set(hits)] };
}

// Shown in the UI so you can confirm which build is deployed (date = when Vercel built it).
export const BUILD = `v6.8 · ${typeof __BUILD__ !== 'undefined' ? __BUILD__ : 'dev'}`;

// Same rule as the server (api/_lib.js okFile): version files are JSON-ish, never docs/config/code.
const NOT_VERSION = /^(readme|license|licence|changelog|notice|contributing|vercel|package(-lock)?|tsconfig|index)(\.|$)|\.(md|txt|html?|js|mjs|ts|yml|yaml|toml|lock|xml|gradle|png|jpe?g|svg)$/i;
export const validVersionName = (n) => /^[A-Za-z0-9_][A-Za-z0-9._-]*$/.test(n) && n.length <= 100 && !NOT_VERSION.test(n);
