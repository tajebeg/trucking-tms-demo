// Browser-local appearance and notification preferences. Kept apart from the demo data,
// so "Reset demo" does not change how the app looks.
import { config } from './config.js';

const defaults = {
  theme: 'system', navCollapsed: false, density: 'comfortable',
  notify: { dispatch: true, documents: true, billing: true, factoring: true, compliance: true, fleet: true, drivers: true, digest: 'daily' },
};
let prefs = { ...defaults };
const listeners = new Set();
try { prefs = { ...defaults, ...JSON.parse(localStorage.getItem(config.prefsKey) || '{}') }; prefs.notify = { ...defaults.notify, ...prefs.notify }; } catch { /* use defaults */ }

export const getPrefs = () => prefs;
export function setPrefs(patch) {
  prefs = { ...prefs, ...patch, notify: { ...prefs.notify, ...(patch.notify || {}) } };
  try { localStorage.setItem(config.prefsKey, JSON.stringify(prefs)); } catch { /* ignore */ }
  applyPrefs();
  listeners.forEach((fn) => fn(prefs));
}
export const onPrefs = (fn) => listeners.add(fn);
export function effectiveTheme() {
  if (prefs.theme !== 'system') return prefs.theme;
  return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}
export function applyPrefs() {
  const root = document.documentElement;
  root.dataset.theme = effectiveTheme();
  root.dataset.density = prefs.density;
  document.body && document.body.classList.toggle('nav-collapsed', !!prefs.navCollapsed);
}
// Alert groups the user switched off in Administration › Notifications.
export const alertEnabled = (group) => {
  const map = { Dispatch: 'dispatch', Documents: 'documents', Billing: 'billing', Factoring: 'factoring', Compliance: 'compliance', Fleet: 'fleet', Drivers: 'drivers' };
  return prefs.notify[map[group]] !== false;
};
