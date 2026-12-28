'use client';
import { useEffect, useState } from 'react';
import { pushSupported, syncPush, enablePush, disablePush } from '../lib/push';

export default function PushToggle({ lang = 'sw' }) {
  const [state, setState] = useState('hidden'); // hidden | off | on | busy
  const [message, setMessage] = useState('');
  const sw = lang === 'sw';

  useEffect(() => {
    if (!pushSupported()) return;
    setState('off');
    syncPush().then((on) => setState(on ? 'on' : 'off')).catch(() => {});
  }, []);

  if (state === 'hidden') return null;

  const toggle = async () => {
    const was = state;
    setState('busy'); setMessage('');
    try {
      if (was === 'on') { await disablePush(); setState('off'); return; }
      const ok = await enablePush();
      setState(ok ? 'on' : 'off');
      if (!ok) setMessage(sw ? 'Ruhusu arifa kwenye mipangilio ya kivinjari.'
                             : 'Allow notifications in your browser settings.');
    } catch {
      setState(was);
      setMessage(sw ? 'Imeshindikana. Jaribu tena.' : 'That did not work. Try again.');
    }
  };

  return (
    <div>
      <button type="button" className="btn btn-primary" onClick={toggle} disabled={state === 'busy'}>
        {state === 'on' ? (sw ? 'Zima arifa' : 'Turn off notifications')
                        : (sw ? 'Washa arifa' : 'Turn on notifications')}
      </button>
      {message && <p role="status" style={{ fontSize: 13, marginTop: 8 }}>{message}</p>}
    </div>
  );
}
