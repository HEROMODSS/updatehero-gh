import { guard, ghGraphQL, owner, sendError, isVersionFile, validName } from './_lib.js';

// Root file names for up to 40 repos in ONE GraphQL call (powers version counts + search).
// The browser caches the result per repo and only asks again for repos that changed.
export default async function handler(req, res) {
  if (!guard(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' });

  const names = [...new Set((Array.isArray((req.body || {}).names) ? req.body.names : []).filter(validName))].slice(0, 40);
  if (!names.length) return res.status(200).json({ trees: {} });

  const o = JSON.stringify(owner());
  const query = `query { ${names.map((n, i) =>
    `r${i}: repository(owner: ${o}, name: ${JSON.stringify(n)}) { object(expression: "HEAD:") { ... on Tree { entries { name type } } } }`).join(' ')} }`;

  try {
    const data = await ghGraphQL(query);
    const trees = {};
    names.forEach((n, i) => {
      const entries = (data[`r${i}`] && data[`r${i}`].object && data[`r${i}`].object.entries) || [];
      trees[n] = entries.filter(isVersionFile).map((e) => e.name);
    });
    res.status(200).json({ trees });
  } catch (e) {
    sendError(res, e);
  }
}
