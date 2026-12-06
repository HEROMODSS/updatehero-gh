import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import VersionRow from './VersionRow.jsx';
import Icon from './Icon.jsx';
import { api } from '../api.js';
import { getDates, saveDates, newVersionJson, withEnabled, withVersion, validVersionName, memo, toast } from '../store.js';

const PAGE = 10;
const byNewest = (a, b) =>
  new Date(b.added_at || 0) - new Date(a.added_at || 0) ||
  b.name.localeCompare(a.name, undefined, { numeric: true });

export default function AppView({ repo, onBack, onNames }) {
  const [versions, setVersions] = useState(() => (memo.get(repo.name) || {}).versions || null);
  const [err, setErr] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [name, setName] = useState('');
  const [alsoOn, setAlsoOn] = useState(true); // switch older versions on when adding a new one
  const [adding, setAdding] = useState(false);
  const [bulk, setBulk] = useState(false);
  const report = useRef(onNames);
  report.current = onNames;

  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  // Creation dates load quietly in the background (10 files per call) and are remembered in this browser.
  const fetchDates = async (list) => {
    const stored = getDates(repo.name);
    const missing = list.map((v) => v.name).filter((n) => !stored[n]);
    for (let i = 0; i < missing.length && alive.current; i += 10) {
      try {
        const { dates } = await api.dates(repo.name, missing.slice(i, i + 10));
        saveDates(repo.name, dates);
        if (alive.current) setVersions((vs) => vs && vs.map((v) => (dates[v.name] && !v.added_at ? { ...v, added_at: dates[v.name] } : v)));
      } catch { return; } // dates are cosmetic; try again next visit
    }
  };

  // ONE GitHub call: every version file with its content.
  const load = async () => {
    setErr('');
    try {
      const stored = getDates(repo.name);
      const { versions: fresh } = await api.versions(repo.name);
      const list = fresh.map((v) => ({ ...v, added_at: stored[v.name] || null }));
      setVersions(list);
      fetchDates(list);
    } catch (e) {
      setErr(e.message);
    }
  };

  useEffect(() => {
    const cached = memo.get(repo.name);
    if (cached) fetchDates(cached.versions); else load();
    /* eslint-disable-next-line */
  }, [repo.name]);
  useEffect(() => {
    if (!versions) return;
    memo.set(repo.name, { versions: versions.map(({ busy, ...v }) => v) });
    report.current(repo.name, versions.map((v) => v.name));
  }, [versions, repo.name]);

  const sorted = useMemo(() => [...(versions || [])].sort(byNewest), [versions]);
  const live = sorted.filter((v) => v.enabled).length;
  // Older versions that are still off: they need the update prompt switched on.
  const pending = useMemo(() => sorted.filter((v, i) => i > 0 && v.valid_json && !v.enabled), [sorted]);

  const patch = (name2, p) => setVersions((vs) => vs.map((v) => (v.name === name2 ? { ...v, ...p } : v)));

  const write = useCallback(async (v, content) => {
    const { sha } = await api.saveFile(repo.name, v.name, content, v.sha);
    let enabled = v.enabled;
    try { enabled = !!JSON.parse(content).enabled; } catch { /* keep */ }
    patch(v.name, { raw: content, sha, enabled, valid_json: true });
  }, [repo.name]); // eslint-disable-line

  const toggle = useCallback(async (v, on) => {
    patch(v.name, { enabled: on, busy: true });
    try {
      await write(v, withEnabled(v.raw, on));
      toast(on ? `${v.name} is on` : `${v.name} is off`);
    } catch (e) {
      setErr(e.message);
      patch(v.name, { enabled: !on });
    }
    patch(v.name, { busy: false });
  }, [write]);

  const save = useCallback(async (x, c) => { await write(x, c); toast('Saved'); }, [write]);

  const remove = useCallback(async (v) => {
    try {
      await api.deleteFile(repo.name, v.name, v.sha);
      setVersions((vs) => vs.filter((x) => x.name !== v.name));
      toast('Deleted');
    } catch (e) { setErr(e.message); }
  }, [repo.name]);

  // Switch on every older version that is off: ONE commit, whatever the count.
  const enableOlder = async () => {
    if (!pending.length) return;
    setBulk(true); setErr('');
    try {
      const files = pending.map((v) => ({ path: v.name, content: withEnabled(v.raw, true) }));
      const { shas } = await api.commit(repo.name, files, 'Enable older versions');
      setVersions((vs) => vs.map((v) => {
        const f = files.find((x) => x.path === v.name);
        return f ? { ...v, raw: f.content, sha: shas[v.name], enabled: true } : v;
      }));
      toast(`Update on for ${files.length} older version${files.length > 1 ? 's' : ''}`);
    } catch (e) { setErr(e.message); }
    setBulk(false);
  };

  // Adding version X:
  //  1. X is created from the default JSON (switched off, so no one gets a prompt yet).
  //  2. The previous newest file gets "version": X, so its app is told to update to X.
  //  3. Older files are switched on when the box is ticked (same as before).
  // All of it is ONE commit.
  const add = async (e) => {
    e.preventDefault();
    const n = name.trim();
    if (!validVersionName(n)) return setErr('Invalid name. Use letters, numbers, dot, dash or underscore (no .md, .txt, .js …).');
    if (versions.some((v) => v.name === n)) return setErr('That version already exists.');
    setErr(''); setAdding(true);
    try {
      const raw = newVersionJson();
      const added_at = new Date().toISOString();
      const changed = new Map(); // name -> new content for existing files
      const prev = sorted[0] && sorted[0].valid_json ? sorted[0] : null;
      if (prev) changed.set(prev.name, withVersion(prev.raw, n));
      const turnedOn = new Set();
      if (alsoOn) {
        sorted.forEach((v, i) => {
          if (i > 0 && v.valid_json && !v.enabled) { changed.set(v.name, withEnabled(changed.get(v.name) || v.raw, true)); turnedOn.add(v.name); }
        });
      }
      const files = [{ path: n, content: raw }, ...[...changed].map(([path, content]) => ({ path, content }))];
      let shas = {};
      if (files.length > 1) {
        ({ shas } = await api.commit(repo.name, files, `Add ${n}`));
      } else {
        ({ sha: shas[n] } = await api.saveFile(repo.name, n, raw, null));
      }
      setVersions((vs) => [
        ...vs.map((v) => (changed.has(v.name)
          ? { ...v, raw: changed.get(v.name), sha: shas[v.name], enabled: turnedOn.has(v.name) ? true : v.enabled, valid_json: true }
          : v)),
        { name: n, sha: shas[n], enabled: false, raw, valid_json: true, added_at },
      ]);
      saveDates(repo.name, { [n]: added_at });
      setName('');
      toast(`${n} added`);
    } catch (e2) { setErr(e2.message); }
    setAdding(false);
  };

  const rawBase = `https://raw.githubusercontent.com/${repo.full_name}/${repo.default_branch}/`;
  const historyBase = `https://github.com/${repo.full_name}/commits/${repo.default_branch}/`;

  return (
    <>
      <div className="apphead">
        <button className="icon-btn" onClick={onBack} aria-label="Back"><Icon n="back" /></button>
        <div className="title">
          <h2 className="ellipsis">{repo.name}</h2>
          {versions && (
            <div className="chips">
              <span className="chip">{versions.length} version{versions.length !== 1 ? 's' : ''}</span>
              <span className="chip live">{live} on</span>
            </div>
          )}
        </div>
      </div>

      {err && <div className="err">{err}</div>}
      {versions === null && (err
        ? <button className="btn ghost wide" onClick={load}>Try again</button>
        : <div className="list"><i className="sk" /><i className="sk" /></div>)}

      {versions && (
        <>
          {pending.length > 0 && (
            <button className="btn tonal wide" onClick={enableOlder} disabled={bulk}>
              <Icon n="power" s={16} /> {bulk ? 'Enabling…' : `Enable update on ${pending.length} older version${pending.length > 1 ? 's' : ''}`}
            </button>
          )}
          <div className="list">
            {sorted.slice(0, limit).map((v, i) => (
              <VersionRow key={v.name} v={v} i={i} rawBase={rawBase} historyBase={historyBase} onToggle={toggle} onSave={save} onDelete={remove} />
            ))}
            {!versions.length && <p className="muted center">No versions yet. Add one below.</p>}
          </div>
          {sorted.length > limit && (
            <button className="btn ghost wide" onClick={() => setLimit(limit + PAGE)}>Show more ({sorted.length - limit})</button>
          )}

          <form className="addbox" onSubmit={add}>
            <span className="lbl">New version</span>
            <div className="row">
              <input className="input mono" placeholder="e.g. 1.2.3.json" value={name} onChange={(e) => setName(e.target.value)} autoCapitalize="none" autoCorrect="off" />
              <button className="btn" disabled={adding}>{adding ? '…' : 'Add'}</button>
            </div>
            <label className="check">
              <input type="checkbox" checked={alsoOn} onChange={(e) => setAlsoOn(e.target.checked)} />
              <span>Switch on update for older versions</span>
            </label>
          </form>
        </>
      )}

      <div className="repo-zone">
        {versions && versions.length === 0 && <p className="muted">This repo has no files, so it is probably unused.</p>}
        <a className="item danger" href={`https://github.com/${repo.full_name}/settings#danger-zone`} target="_blank" rel="noopener noreferrer">
          <Icon n="trash" />Delete repo on GitHub<Icon n="chev" />
        </a>
      </div>
    </>
  );
}
