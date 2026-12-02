import { guard, ghGraphQL, owner, sendError, validName } from './_lib.js';

// Creation dates for up to 10 files per call (oldest commit touching the file). Loaded in the background and cached by the browser.
export default async function handler(req, res) {
  if (!guard(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' });

  const { repo, names } = req.body || {};
  if (!validName(repo)) return res.status(400).json({ error: 'invalid_repo' });
  const list = [...new Set((Array.isArray(names) ? names : []).filter(validName))].slice(0, 10);
  if (!list.length) return res.status(200).json({ dates: {} });

  const hist = list.map((n, i) => `f${i}: history(path: ${JSON.stringify(n)}, first: 50) { nodes { committedDate } }`).join(' ');
  const query = `query($owner: String!, $name: String!) {
    repository(owner: $owner, name: $name) { defaultBranchRef { target { ... on Commit { ${hist} } } } }
  }`;

  try {
    const { repository: r } = await ghGraphQL(query, { owner: owner(), name: repo });
    const target = (r && r.defaultBranchRef && r.defaultBranchRef.target) || {};
    const dates = {};
    list.forEach((n, i) => {
      const nodes = (target[`f${i}`] && target[`f${i}`].nodes) || [];
      if (nodes.length) dates[n] = nodes[nodes.length - 1].committedDate;
    });
    res.status(200).json({ dates });
  } catch (e) {
    sendError(res, e);
  }
}
