import React, { useEffect, useState } from 'react';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import { api, setUnauthorizedHandler } from './api.js';
import { getHint, setHint } from './store.js';

export default function App() {
  // With a "signed in here" hint we open the dashboard straight away (a 401 sends us back to login).
  const [loggedIn, setLoggedIn] = useState(() => (getHint() ? true : null)); // null = still checking

  useEffect(() => {
    setUnauthorizedHandler(() => { setHint(false); setLoggedIn(false); });
    if (loggedIn === null) {
      api.me().then((d) => { setHint(!!d.loggedIn); setLoggedIn(!!d.loggedIn); }).catch(() => setLoggedIn(false));
    }
  }, []); // eslint-disable-line

  if (loggedIn === null) return null;
  return loggedIn ? (
    <Dashboard onLogout={() => { setHint(false); setLoggedIn(false); }} />
  ) : (
    <Login onSuccess={() => { setHint(true); setLoggedIn(true); }} />
  );
}
