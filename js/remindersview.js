// Settings → Reminders: this phone's push subscription (1.13.0). The rules are
// in reminders.js; this is the browser half — permission, PushManager, and the
// synced `devices` doc the daily sender reads.
import { store } from './store.js';
import { VAPID_PUBLIC_KEY } from './config.js';
import { isIPhone, phoneState, keyBytes } from './reminders.js';

const DEVICE_KEY = 'bh.device';
let endpoint = null;   // this phone's live subscription, or null
let busy = false;

/** This install's id — made once, kept in localStorage, never reused by another phone. */
function deviceId() {
  let id = localStorage.getItem(DEVICE_KEY);
  if (!id) { id = `d-${store.uid()}`; localStorage.setItem(DEVICE_KEY, id); }
  return id;
}
const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const pushManager = async () => (await navigator.serviceWorker.getRegistration())?.pushManager;

/** Re-read the subscription: the browser can drop one without telling the app. */
export async function refreshReminders() {
  try { endpoint = (supported() && (await (await pushManager())?.getSubscription())?.endpoint) || null; } catch { endpoint = null; }
}

/** Must run straight from a tap — iPhone ignores a permission request that doesn't. */
export async function turnOnReminders() {
  if (busy) return;
  busy = true;
  try {
    if (await Notification.requestPermission() !== 'granted') return;
    window.toast?.('Turning on reminders…', { sticky: true });
    const pm = await pushManager();
    if (!pm) throw new Error('no worker');
    await (await pm.getSubscription())?.unsubscribe();   // a stale one may belong to an older key
    const sub = (await pm.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID_PUBLIC_KEY) })).toJSON();
    endpoint = sub.endpoint;
    await store.write('devices', deviceId(), { endpoint: sub.endpoint, keys: sub.keys, who: store.user, enabled: true });
    window.toast?.('Reminders are on for this phone');
  } catch (e) {
    console.warn('reminders: subscribe failed', e?.name);
    window.toast?.(navigator.onLine ? "Couldn't turn on reminders — reload the app and try again" : "You're offline — try again when you're connected");
  } finally { busy = false; }
}

export async function turnOffReminders() {
  if (busy) return;
  busy = true;
  try {
    await store.write('devices', deviceId(), { enabled: false });   // first: this alone stops the sender
    await (await (await pushManager())?.getSubscription())?.unsubscribe();
    endpoint = null;
    window.toast?.('Reminders are off for this phone');
  } catch (e) { console.warn('reminders: unsubscribe failed', e?.name); } finally { busy = false; }
}

const WHEN = 'Two weeks, one week and one day before each appointment, in the morning.';
const FIELD = {
  install: () => '<p class="hint">Add Baby Hightower to your Home Screen first</p>',
  unsupported: () => '<p class="hint">This browser can\'t receive reminders.</p>',
  blocked: () => '<p class="hint">Notifications are blocked for Baby Hightower. Allow them in this phone\'s notification settings, then come back here.</p>',
  on: () => `<div class="kv" style="margin-top:0"><div class="row"><span class="l">This phone</span><b class="status" data-state="on"><i></i>On</b></div></div>
        <div class="stack"><button type="button" class="btn" data-act="rem-off">Turn off</button></div><small>${WHEN}</small>`,
  off: () => `<div class="kv" style="margin-top:0"><div class="row"><span class="l">This phone</span><b class="status" data-state="off"><i></i>Off</b></div></div>
        <div class="stack"><button type="button" class="btn primary" data-act="rem-on">Turn on reminders on this phone</button></div><small>${WHEN}</small>`,
};

export function remindersField(standalone) {
  const state = phoneState({
    iphone: isIPhone(navigator), standalone: !!standalone, supported: supported(),
    permission: supported() ? Notification.permission : 'default',
    endpoint, device: store.get('devices', localStorage.getItem(DEVICE_KEY)),
  });
  return `<div class="field" id="reminders"><span>Reminders</span>${FIELD[state]()}</div>`;
}
