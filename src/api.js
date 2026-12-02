let onUnauthorized = null;
export const setUnauthorizedHandler = (fn) => { onUnauthorized = fn; };

const JSON_HEADERS = { 'Content-Type': 'application/json' };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// `retry`: read-only calls try once more after a short pause (covers cold starts and flaky mobile data).
async function request(path, method = 'GET', payload, retry = false) {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(path, { method, headers: JSON_HEADERS, body: payload && JSON.stringify(payload) });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        if (onUnauthorized) onUnauthorized();
        throw Object.assign(new Error('Session expired. Please sign in again.'), { final: true });
      }
      if (!res.ok) throw Object.assign(new Error(data.error || 'Request failed.'), { final: res.status < 500 });
      return data;
    } catch (e) {
      if (!retry || attempt >= 1 || e.final) throw e.final ? e : new Error('No connection. Check your network and try again.');
      await wait(700);
    }
  }
}

export const api = {
  me: () => fetch('/api/auth/me').then((r) => r.json()),
  login: (password) =>
    fetch('/api/auth/password', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ password }) }).then((r) => r.json()),
  logout: () => fetch('/api/auth/logout', { method: 'POST' }),
  repos: () => request('/api/repos', 'GET', undefined, true),
  trees: (names) => request('/api/trees', 'POST', { names }, true),
  versions: (repo) => request('/api/versions', 'POST', { repo }, true),
  dates: (repo, names) => request('/api/dates', 'POST', { repo, names }, true),
  createRepo: (name, version, content) => request('/api/create-repo', 'POST', { name, version, content }),
  saveFile: (repo, path, content, sha) => request('/api/file', 'PUT', { repo, path, content, sha }),
  deleteFile: (repo, path, sha) => request('/api/file', 'DELETE', { repo, path, sha }),
  commit: (repo, files, message) => request('/api/commit', 'POST', { repo, files, message }),
};
