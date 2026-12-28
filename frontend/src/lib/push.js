import api from './api';
import { isAuthenticated } from './auth';

const save = (sub) => api.post(
  isAuthenticated() ? '/push/subscribe' : '/push/subscribe-public', sub.toJSON());

const KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;

export const pushSupported = () =>
  typeof window !== 'undefined' && Boolean(KEY) &&
  'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

function toBytes(base64) {
  const pad = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

const current = async () =>
  (await navigator.serviceWorker.ready).pushManager.getSubscription();

export async function syncPush() {
  const sub = await current();
  if (!sub || Notification.permission !== 'granted') return false;
  await save(sub);
  return true;
}

export async function enablePush() {
  // Ask first: iPhones only allow this directly after a tap.
  if (await Notification.requestPermission() !== 'granted') return false;
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription()
    || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toBytes(KEY) });
  await save(sub);
  return true;
}

export async function disablePush() {
  if (!pushSupported()) return;
  const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
  if (!sub) return;
  try { await api.post('/push/unsubscribe', { endpoint: sub.endpoint }); }
  finally { await sub.unsubscribe(); }
}
