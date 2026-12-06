import React, { useMemo, useState } from 'react';
import AppCard from './AppCard.jsx';
import Icon from './Icon.jsx';

// Every repo, newest update first. Filter by name, or show only repos with no version files.
export default function AllApps({ repos, loading, onOpen }) {
  const [q, setQ] = useState('');
  const [only, setOnly] = useState('all'); // 'all' | 'empty'
  const empty = useMemo(() => (repos || []).filter((r) => Array.isArray(r.version_names) && r.version_names.length === 0).length, [repos]);

  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (repos || [])
      .filter((r) => !t || r.name.toLowerCase().includes(t))
      .filter((r) => only === 'all' || (Array.isArray(r.version_names) && r.version_names.length === 0))
      .sort((a, b) => (new Date(b.updated_at || 0) - new Date(a.updated_at || 0)) || a.name.localeCompare(b.name, undefined, { numeric: true }));
  }, [repos, q, only]);

  return (
    <>
      <div className="hero">
        <h1>All apps</h1>
        <small>{repos ? `${list.length} of ${repos.length}` : ' '}</small>
      </div>
      <div className="search">
        <Icon n="search" s={16} />
        <input className="input" placeholder="Filter apps…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="seg" style={{ marginBottom: 12 }}>
        <button className={only === 'all' ? 'on' : ''} onClick={() => setOnly('all')}>All</button>
        <button className={only === 'empty' ? 'on' : ''} onClick={() => setOnly('empty')}>No files{repos ? ` (${empty})` : ''}</button>
      </div>
      {loading ? (
        <div className="list"><i className="sk" /><i className="sk" /><i className="sk" /></div>
      ) : (
        <div className="list">
          {list.map((r, i) => <AppCard key={r.name} repo={r} i={i} onOpen={onOpen} />)}
          {!list.length && <p className="muted center">{only === 'empty' ? 'No empty repos. Every app has files.' : 'No apps found.'}</p>}
        </div>
      )}
    </>
  );
}
