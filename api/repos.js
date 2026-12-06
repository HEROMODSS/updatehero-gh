import { guard, gh, owner, sendError } from './_lib.js';

// Fast app list: plain REST, 100 repos per call, extra pages fetched in parallel.
// No file trees here (those are slow and cached by the browser, see /api/trees).
const PER = 100;
const url = (page) => (process.env.GITHUB_OWNER_IS_ORG
  ? `/orgs/${owner()}/repos?type=sources&sort=pushed&per_page=${PER}&page=${page}`
  : `/user/repos?affiliation=owner&sort=pushed&per_page=${PER}&page=${page}`);
const slim = (r) => ({ name: r.name, full_name: r.full_name, default_branch: r.default_branch || 'main', updated_at: r.pushed_at || r.updated_at });

export default async function handler(req, res) {
  if (!guard(req, res)) return;
  if (req.method !== 'GET') return res.status(405).json({ error: 'method_not_allowed' });

  try {
    let batch = await gh(url(1));
    const all = [...batch];
    for (let p = 2; batch.length === PER && p < 40; p += 3) { // waves of 3 pages in parallel
      const wave = await Promise.all([p, p + 1, p + 2].map((n) => gh(url(n))));
      for (const b of wave) all.push(...b);
      batch = wave[wave.length - 1];
      if (wave.some((b) => b.length < PER)) break;
    }
    res.status(200).json({ repos: all.filter((r) => !r.fork).map(slim) });
  } catch (e) {
    sendError(res, e);
  }
}
