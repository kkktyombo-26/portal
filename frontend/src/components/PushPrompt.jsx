'use client';
import { useEffect, useState } from 'react';
import { pushSupported, enablePush, syncPush } from '../lib/push';

const KEY = 'push_prompt_later';
const WAIT = 14 * 24 * 60 * 60 * 1000; // ask again after two weeks

export default function PushPrompt({ lang = 'sw', floating = false }) {
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const sw = lang === 'sw';

  useEffect(() => {
    // Only people who have neither allowed nor blocked notifications.
    if (!pushSupported()) return undefined;
    // Already allowed: link this browser to whoever is signed in now.
    if (Notification.permission === 'granted') { syncPush().catch(() => {}); return undefined; }
    if (Notification.permission !== 'default') return undefined;
    let later = 0;
    try { later = Number(localStorage.getItem(KEY)) || 0; } catch {}
    if (Date.now() - later <= WAIT) return undefined;
    // On the homepage, let a new visitor look around first.
    const t = setTimeout(() => setShow(true), floating ? 4000 : 0);
    return () => clearTimeout(t);
  }, [floating]);

  if (!show) return null;

  const dismiss = () => {
    try { localStorage.setItem(KEY, String(Date.now())); } catch {}
    setShow(false);
  };

  const allow = async () => {
    setBusy(true); setFailed(false);
    try {
      await enablePush();
      // Closed the browser dialog without choosing: ask again later.
      if (Notification.permission === 'default') dismiss();
      else setShow(false);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div role="region" aria-label={sw ? 'Arifa' : 'Notifications'} style={{
      display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12,
      padding: '14px 16px', marginBottom: 16, borderRadius: 8,
      border: '1px solid var(--gold)', background: 'var(--navy)', color: '#fff',
      ...(floating ? {
        position: 'fixed', left: 16, right: 16, marginLeft: 'auto', marginRight: 'auto',
        bottom: 'calc(16px + env(safe-area-inset-bottom, 0px))', maxWidth: 560,
        marginBottom: 0, zIndex: 30, boxShadow: '0 12px 32px rgba(0,0,0,0.45)',
      } : {}),
    }}>
      <p style={{ flex: '1 1 220px', margin: 0, fontSize: 14, lineHeight: 1.6 }}>
        {failed
          ? (sw ? 'Imeshindikana. Jaribu tena.' : 'That did not work. Try again.')
          : floating
            ? (sw ? 'Karibu KKKT Yombo! Washa arifa upate matangazo na taarifa za kanisa.'
                  : 'Welcome to KKKT Yombo! Turn on notifications for church news and announcements.')
            : (sw ? 'Washa arifa ili upate taarifa muhimu kutoka kanisani.'
                  : 'Turn on notifications to get important updates from the church.')}
      </p>
      <button type="button" className="btn btn-primary btn-sm" onClick={allow} disabled={busy}>
        {sw ? 'Washa arifa' : 'Turn on'}
      </button>
      <button type="button" className="btn btn-ghost-inverse btn-sm" onClick={dismiss}>
        {sw ? 'Baadaye' : 'Not now'}
      </button>
    </div>
  );
}
