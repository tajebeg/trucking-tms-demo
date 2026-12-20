// Application shell: hash router, navigation, top bar (search, alerts, theme, reset) and
// view loading. Each view module exports render(el, ctx) and may return a cleanup function.
import { config } from './config.js';
import { store } from './store.js';
import { icon } from './icons.js';
import { esc, html, safe, ic, fmt, badge, confirmDialog, toast, on } from './ui.js';
import { getPrefs, setPrefs, applyPrefs, alertEnabled, onPrefs } from './prefs.js';

export const NAV = [
  { section: 'Overview', items: [['dashboard', 'Dashboard', 'dashboard']] },
  { section: 'Operations', items: [['loads', 'Loads', 'loads'], ['dispatch', 'Dispatch Center', 'dispatch'], ['fleet', 'Fleet', 'truck'], ['drivers', 'Drivers', 'driver'], ['brokers', 'Customers & Brokers', 'broker'], ['documents', 'Documents', 'document']] },
  { section: 'Finance', items: [['billing', 'Billing & Invoicing', 'invoice'], ['factoring', 'Factoring', 'factoring'], ['payroll', 'Payroll & Settlements', 'payroll'], ['fuel', 'Fuel & Expenses', 'fuel']] },
  { section: 'Safety & insight', items: [['compliance', 'Compliance & Safety', 'shield'], ['reports', 'Reports', 'reports']] },
  { section: 'Settings', items: [['admin', 'Administration', 'settings']] },
];
const TITLES = Object.fromEntries(NAV.flatMap((s) => s.items.map(([k, label]) => [k, label])));

let cleanup = null;
let current = { route: '', params: [], key: '' };
const main = () => document.getElementById('view');

function parseHash() {
  const [path, qs = ''] = (location.hash.replace(/^#\/?/, '') || 'dashboard').split('?');
  const parts = path.split('/').filter(Boolean).map(decodeURIComponent);
  return { route: parts[0] || 'dashboard', params: parts.slice(1), query: Object.fromEntries(new URLSearchParams(qs)) };
}
export const navigate = (path) => { location.hash = path.startsWith('#') ? path : `#/${path}`; };

async function renderRoute(keepScroll = false) {
  const { route, params, query } = parseHash();
  const el = main();
  const scroll = keepScroll ? document.scrollingElement.scrollTop : 0;
  if (!TITLES[route]) { navigate('dashboard'); return; }
  const key = location.hash;
  const changed = key !== current.key;
  current = { route, params, key };
  let mod;
  try { mod = await import(`./views/${route}.js`); } catch (e) {
    console.error(e);
    el.innerHTML = String(html`<div class="card pad"><h2>This screen could not be loaded</h2><p class="muted">${e.message}</p></div>`);
    return;
  }
  if (cleanup) { try { cleanup(); } catch { /* ignore */ } cleanup = null; }
  // A fresh root element per render, so listeners attached by the previous render are discarded.
  el.innerHTML = '';
  const root = document.createElement('div');
  root.className = 'view-root';
  el.appendChild(root);
  try { cleanup = mod.render(root, { params, query, store, navigate, fresh: changed }) || null; } catch (e) {
    console.error(e);
    root.innerHTML = String(html`<div class="card pad"><h2>Something went wrong on this screen</h2><p class="muted">${e.message}</p></div>`);
  }
  document.title = `${TITLES[route]} · ${config.appName}`;
  document.querySelectorAll('.nav-link').forEach((a) => { const on = a.dataset.route === route; a.classList.toggle('active', on); a.toggleAttribute('aria-current', on); });
  if (changed) { document.scrollingElement.scrollTop = 0; el.focus({ preventScroll: true }); document.body.classList.remove('nav-open'); } else document.scrollingElement.scrollTop = scroll;
  updateBell();
}

function shell() {
  const app = document.getElementById('app');
  app.innerHTML = String(html`
  <a class="skip" href="#view">Skip to content</a>
  <aside class="sidebar" aria-label="Main navigation">
    <div class="brand">
      <span class="brand-mark">${ic('logo')}</span>
      <span class="brand-text"><strong>${config.appName}</strong><small>${config.tagline}</small></span>
    </div>
    <nav class="nav">
      ${NAV.map((s) => html`<div class="nav-section"><span class="nav-heading">${s.section}</span>
        ${s.items.map(([k, label, ico]) => html`<a class="nav-link" href="#/${k}" data-route="${k}" title="${label}">${ic(ico)}<span>${label}</span>${k === 'dispatch' ? html`<em class="nav-count" data-count="unassigned"></em>` : ''}${k === 'compliance' ? html`<em class="nav-count warn" data-count="compliance"></em>` : ''}</a>`)}
      </div>`)}
    </nav>
    <div class="sidebar-foot">
      <button class="nav-link as-btn" data-act="collapse" title="Collapse navigation">${ic('collapse')}<span>Collapse</span></button>
    </div>
  </aside>
  <div class="scrim" data-act="close-nav"></div>
  <div class="main-col">
    ${config.demo ? html`<div class="demo-bar" role="note">${ic('info')}<span>${config.demoNotice}</span><button class="link-btn" data-act="reset">Reset demo</button></div>` : ''}
    <header class="topbar">
      <button class="icon-btn only-mobile" data-act="open-nav" aria-label="Open navigation">${ic('menu')}</button>
      <div class="global-search">
        ${ic('search')}<input id="gsearch" type="search" placeholder="Search loads, drivers, trucks, brokers…" autocomplete="off" aria-label="Search everything">
        <kbd>/</kbd>
        <div class="search-results" id="gresults" role="listbox" hidden></div>
      </div>
      <div class="top-actions">
        <button class="btn primary sm hide-sm" data-act="new-load">${ic('plus')}<span>New load</span></button>
        <button class="icon-btn" data-act="theme" aria-label="Toggle dark mode" title="Light / dark">${ic('moon')}</button>
        <div class="bell-wrap">
          <button class="icon-btn" data-act="bell" aria-label="Notifications" aria-haspopup="true">${ic('bell')}<span class="bell-dot" hidden></span></button>
          <div class="popover" id="bellpop" hidden></div>
        </div>
        <div class="user-chip" title="Demo user"><span class="avatar sm">DO</span><span class="hide-sm"><strong>Demo Owner</strong><small>${config.companyName}</small></span></div>
      </div>
    </header>
    <main id="view" tabindex="-1"></main>
    <footer class="app-foot"><span>${config.appName} · prototype v1.0 · fictional demo data</span><span class="muted">Prepared for ${config.companyName}</span></footer>
  </div>
  <div id="modals"></div><div id="toasts" aria-live="polite"></div>`);
  updateThemeIcon();

  on(app, 'click', '[data-act]', async (e, b) => {
    const act = b.dataset.act;
    if (act === 'collapse') { setPrefs({ navCollapsed: !getPrefs().navCollapsed }); updateCollapse(); }
    if (act === 'open-nav') document.body.classList.add('nav-open');
    if (act === 'close-nav') document.body.classList.remove('nav-open');
    if (act === 'theme') { setPrefs({ theme: document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark' }); updateThemeIcon(); rerender(); }
    if (act === 'reset') resetDemo();
    if (act === 'new-load') { const m = await import('./views/loads.js'); m.openLoadForm(); }
    if (act === 'bell') { e.stopPropagation(); toggleBell(); }
  });
  document.addEventListener('click', (e) => { if (!e.target.closest('.bell-wrap')) document.getElementById('bellpop').hidden = true; if (!e.target.closest('.global-search')) document.getElementById('gresults').hidden = true; });
  setupSearch();
  updateCollapse();
}
function updateCollapse() {
  const c = getPrefs().navCollapsed;
  document.body.classList.toggle('nav-collapsed', c);
  const b = document.querySelector('[data-act="collapse"]');
  if (b) { b.innerHTML = `${icon(c ? 'expand' : 'collapse')}<span>${c ? 'Expand' : 'Collapse'}</span>`; b.title = c ? 'Expand navigation' : 'Collapse navigation'; }
}
function updateThemeIcon() { const b = document.querySelector('[data-act="theme"]'); if (b) b.innerHTML = icon(document.documentElement.dataset.theme === 'dark' ? 'sun' : 'moon'); }

export async function resetDemo() {
  if (await confirmDialog({ title: 'Reset demo data?', message: 'All changes made in this browser (new loads, invoices, payments, edits) will be replaced by the original sample data. Appearance settings are kept.', confirmLabel: 'Reset demo', danger: true })) {
    store.resetDemo(); toast('Demo data reset');
  }
}

function visibleAlerts() { return store.alerts().filter((a) => alertEnabled(a.group)); }
function updateBell() {
  const n = visibleAlerts().filter((a) => a.level !== 'info').length;
  const dot = document.querySelector('.bell-dot'); if (dot) { dot.hidden = n === 0; dot.textContent = n > 99 ? '99+' : String(n); }
  const m = store.metrics();
  const set = (k, v) => { const el = document.querySelector(`[data-count="${k}"]`); if (el) el.textContent = v ? String(v) : ''; };
  set('unassigned', m.unassigned); set('compliance', m.complianceExpired);
}
function toggleBell() {
  const pop = document.getElementById('bellpop');
  if (!pop.hidden) { pop.hidden = true; return; }
  const alerts = visibleAlerts();
  pop.innerHTML = String(html`<div class="pop-head"><strong>Notifications</strong><span class="muted small">${alerts.length} open</span></div>
    <div class="pop-list">${alerts.slice(0, 12).map((a) => html`<a class="pop-item" href="${a.link}"><span class="dot tone-${a.level === 'danger' ? 'red' : a.level === 'warn' ? 'amber' : 'blue'}"></span><span><small>${a.group}</small>${a.text}</span></a>`)}
    ${alerts.length ? '' : html`<p class="muted pad">You're all caught up.</p>`}</div>
    <a class="pop-foot" href="#/dashboard">See all on the dashboard</a>`);
  pop.hidden = false;
  pop.querySelectorAll('a').forEach((a) => a.addEventListener('click', () => { pop.hidden = true; }));
}

function setupSearch() {
  const input = document.getElementById('gsearch');
  const box = document.getElementById('gresults');
  let sel = -1;
  const run = () => {
    const q = input.value.trim().toLowerCase();
    if (q.length < 2) { box.hidden = true; return; }
    const s = store.state;
    const res = [
      ...s.loads.filter((l) => `${l.number} ${l.pickup.city} ${l.delivery.city} ${l.brokerRef} ${store.broker(l.brokerId)?.name}`.toLowerCase().includes(q)).slice(0, 5)
        .map((l) => ({ href: `#/loads/${l.id}`, icon: 'loads', title: `${l.number} · ${l.pickup.city} → ${l.delivery.city}`, sub: `${l.status} · ${store.broker(l.brokerId)?.name}` })),
      ...s.drivers.filter((d) => d.name.toLowerCase().includes(q)).slice(0, 4).map((d) => ({ href: `#/drivers/${d.id}`, icon: 'driver', title: d.name, sub: `${d.type} · ${d.status}` })),
      ...s.trucks.filter((t) => `truck ${t.unit} ${t.make} ${t.model}`.toLowerCase().includes(q)).slice(0, 3).map((t) => ({ href: `#/fleet/truck/${t.id}`, icon: 'truck', title: `Truck ${t.unit}`, sub: `${t.year} ${t.make} ${t.model} · ${t.status}` })),
      ...s.brokers.filter((b) => b.name.toLowerCase().includes(q)).slice(0, 4).map((b) => ({ href: `#/brokers/${b.id}`, icon: 'broker', title: b.name, sub: `${b.type} · ${b.city}, ${b.state}` })),
      ...s.invoices.filter((i) => i.number.toLowerCase().includes(q)).slice(0, 3).map((i) => ({ href: `#/billing/${i.id}`, icon: 'invoice', title: i.number, sub: `${fmt.money(i.amount)} · ${i.status}` })),
    ];
    sel = -1;
    box.innerHTML = res.length ? res.map((r, i) => `<a class="sr-item" role="option" data-i="${i}" href="${esc(r.href)}">${icon(r.icon)}<span><strong>${esc(r.title)}</strong><small>${esc(r.sub)}</small></span></a>`).join('') : `<p class="muted pad small">No matches for “${esc(input.value)}”.</p>`;
    box.hidden = false;
  };
  input.addEventListener('input', run);
  input.addEventListener('focus', run);
  input.addEventListener('keydown', (e) => {
    const items = [...box.querySelectorAll('.sr-item')];
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % Math.max(1, items.length); items.forEach((x, i) => x.classList.toggle('sel', i === sel)); }
    if (e.key === 'Enter' && items.length) { e.preventDefault(); (items[sel] || items[0]).click(); }
    if (e.key === 'Escape') { box.hidden = true; input.blur(); }
  });
  box.addEventListener('click', (e) => { if (e.target.closest('a')) { box.hidden = true; input.value = ''; } });
  document.addEventListener('keydown', (e) => { if (e.key === '/' && !e.target.closest('input,textarea,select,[contenteditable]') && !document.body.classList.contains('modal-open')) { e.preventDefault(); input.focus(); } });
}

let pending = false;
function rerender() { if (pending) return; pending = true; requestAnimationFrame(() => { pending = false; renderRoute(true); }); }

function start() {
  applyPrefs();
  store.init();
  shell();
  store.subscribe(rerender);
  onPrefs(() => { updateThemeIcon(); updateCollapse(); updateBell(); });
  window.addEventListener('hashchange', () => renderRoute(false));
  window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { applyPrefs(); updateThemeIcon(); rerender(); });
  // Redraw charts only when the width really changes (mobile keyboards and address bars change the height).
  let rt; let lastW = window.innerWidth;
  window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if (Math.abs(window.innerWidth - lastW) < 40 || document.body.classList.contains('modal-open') || document.activeElement?.matches('input,textarea,select')) return; lastW = window.innerWidth; renderRoute(true); }, 250); });
  renderRoute(false);
}
if (typeof document !== 'undefined' && document.getElementById('app')) start();
export { badge, safe };
