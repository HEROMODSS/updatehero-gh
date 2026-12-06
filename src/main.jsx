import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import { getTheme, applyTheme } from './store.js';
import './styles/theme.css';

const sync = () => { const t = getTheme(); applyTheme(t.mode, t.color, t.style); };
sync(); // also sets the browser theme-color
matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => getTheme().mode === 'auto' && sync());

// Pause the background smoke while scrolling so scrolling and taps stay smooth (class goes on the smoke layer only).
const smoke = document.getElementById('smoke');
let timer = 0;
addEventListener('scroll', () => {
  if (!smoke.classList.contains('paused')) smoke.classList.add('paused');
  clearTimeout(timer);
  timer = setTimeout(() => smoke.classList.remove('paused'), 150);
}, { passive: true });

ReactDOM.createRoot(document.getElementById('root')).render(<App />);
