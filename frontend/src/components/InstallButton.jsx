'use client';
import { useEffect, useState, useSyncExternalStore } from 'react';

// The browser may fire `beforeinstallprompt` before the button is on screen,
// so it is caught here, once, and shared by every <InstallButton/>.
let deferred = null;
const listeners = new Set();
const setDeferred = (e) => { deferred = e; listeners.forEach((l) => l()); };

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    setDeferred(e);
  });
  window.addEventListener('appinstalled', () => setDeferred(null));
}

const subscribe = (l) => { listeners.add(l); return () => listeners.delete(l); };

export default function InstallButton({ lang = 'sw', className = 'btn btn-ghost-inverse btn-lg', style }) {
  const prompt = useSyncExternalStore(subscribe, () => deferred, () => null);
  const [ios, setIos] = useState(false);
  const [help, setHelp] = useState(false);
  const sw = lang === 'sw';

  useEffect(() => {
    const installed = window.matchMedia('(display-mode: standalone)').matches
      || window.navigator.standalone === true;
    const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent)
      || (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1); // iPad
    setIos(isIos && !installed);
  }, []);

  // Already installed, or this browser can't install: show nothing.
  if (!prompt && !ios) return null;

  const install = async () => {
    if (!prompt) { setHelp((h) => !h); return; }
    prompt.prompt();
    await prompt.userChoice;
    setDeferred(null); // a prompt can only be used once
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, ...style }}>
      <button type="button" onClick={install} className={className} style={{ width: '100%', borderRadius: 99 }}
        aria-expanded={ios ? help : undefined}>
        {sw ? 'Sakinisha App' : 'Install App'}
      </button>
      {help && (
        <p style={{ fontSize: 13, lineHeight: 1.6, color: 'rgba(255,255,255,0.75)', textAlign: 'center', maxWidth: 320 }}>
          {sw
            ? 'Bonyeza kitufe cha Share, kisha chagua "Add to Home Screen".'
            : 'Tap the Share button, then choose "Add to Home Screen".'}
        </p>
      )}
    </div>
  );
}