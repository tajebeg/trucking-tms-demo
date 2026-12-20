// Shared UI helpers used by every view: escaping, formatting, badges, modals, toasts,
// form reading and a reusable data table (search, filters, sorting, paging).
import { icon } from './icons.js';
import { config } from './config.js';

// ---------- escaping and templating
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
export const safe = (s) => new Safe(String(s));
const part = (v) => (v instanceof Safe ? v.s : Array.isArray(v) ? v.map(part).join('') : v === false || v == null ? '' : esc(v));
/** Tagged template: interpolations are escaped unless wrapped in safe() or produced by html``. */
export function html(strings, ...vals) {
  let out = strings[0];
  vals.forEach((v, i) => { out += part(v) + strings[i + 1]; });
  return new Safe(out);
}

// ---------- formatting
const nf0 = new Intl.NumberFormat(config.locale, { maximumFractionDigits: 0 });
const cur0 = new Intl.NumberFormat(config.locale, { style: 'currency', currency: config.currency, maximumFractionDigits: 0 });
const cur2 = new Intl.NumberFormat(config.locale, { style: 'currency', currency: config.currency, minimumFractionDigits: 2 });
export const fmt = {
  money: (n, cents = false) => (cents ? cur2 : cur0).format(Number(n) || 0),
  moneyShort: (n) => { const v = Number(n) || 0; return Math.abs(v) >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : Math.abs(v) >= 1e3 ? `$${(v / 1e3).toFixed(v >= 1e5 ? 0 : 1)}k` : cur0.format(v); },
  num: (n) => nf0.format(Number(n) || 0),
  miles: (n) => `${nf0.format(Number(n) || 0)} mi`,
  pct: (n, d = 0) => `${(Number(n) * 100).toFixed(d)}%`,
  date: (iso) => (iso ? new Date(iso.slice(0, 10) + 'T12:00:00').toLocaleDateString(config.locale, { month: 'short', day: 'numeric' }) : '—'),
  dateLong: (iso) => (iso ? new Date(iso.slice(0, 10) + 'T12:00:00').toLocaleDateString(config.locale, { month: 'short', day: 'numeric', year: 'numeric' }) : '—'),
  dateTime: (s) => (s ? new Date(s).toLocaleString(config.locale, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—'),
  initials: (name) => String(name || '?').split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase(),
};

// ---------- small components
const TONES = {
  Booked: 'slate', Assigned: 'violet', Dispatched: 'blue', 'In transit': 'teal', Delivered: 'green', Invoiced: 'amber', Paid: 'navy', Cancelled: 'muted',
  Open: 'amber', 'Partially paid': 'blue', Overdue: 'red',
  Approved: 'green', 'Pending review': 'amber', Rejected: 'red', Missing: 'red',
  'Not submitted': 'slate', Submitted: 'blue', Funded: 'teal', Disputed: 'red', Closed: 'navy',
  Draft: 'slate', Active: 'green', 'In shop': 'amber', 'Out of service': 'red', Inactive: 'muted', 'On leave': 'amber',
  Valid: 'green', 'Due soon': 'amber', Expired: 'red', Watch: 'amber', 'Under review': 'amber',
  Available: 'green', 'On load': 'blue', Minor: 'amber', Major: 'red', Broker: 'blue', Shipper: 'violet',
  Owner: 'navy', Dispatcher: 'teal', Billing: 'amber', Safety: 'violet', Driver: 'slate',
};
export const badge = (label, tone) => html`<span class="badge tone-${tone || TONES[label] || 'slate'}">${label}</span>`;
export const dot = (tone) => html`<span class="dot tone-${tone}"></span>`;
export const avatar = (name, size = '') => html`<span class="avatar ${size}" aria-hidden="true">${fmt.initials(name)}</span>`;
export const ic = (name, cls) => safe(icon(name, cls));
export const empty = (text, iconName = 'info') => html`<div class="empty">${ic(iconName)}<p>${text}</p></div>`;
export const options = (list, selected, placeholder) =>
  html`${placeholder ? html`<option value="">${placeholder}</option>` : ''}${list.map((o) => {
    const [v, l] = Array.isArray(o) ? o : typeof o === 'object' ? [o.value, o.label] : [o, o];
    return html`<option value="${v}" ${String(v) === String(selected ?? '') ? safe('selected') : ''}>${l}</option>`;
  })}`;
export function pageHeader({ title, subtitle = '', actions = '' }) {
  return html`<header class="page-head"><div><h1>${title}</h1>${subtitle ? html`<p class="muted">${subtitle}</p>` : ''}</div><div class="page-actions">${actions}</div></header>`;
}
export function kpi({ label, value, sub = '', trend = null, iconName = '', href = '', tone = '' }) {
  const t = trend == null ? '' : html`<span class="trend ${trend >= 0 ? 'up' : 'down'}">${ic(trend >= 0 ? 'arrowUp' : 'arrowDown')}${Math.abs(trend).toFixed(0)}%</span>`;
  const inner = html`<div class="kpi-top"><span class="kpi-label">${label}</span>${iconName ? html`<span class="kpi-icon ${tone}">${ic(iconName)}</span>` : ''}</div>
    <div class="kpi-value">${value}</div><div class="kpi-sub">${t}<span>${sub}</span></div>`;
  return href ? html`<a class="card kpi" href="${href}">${inner}</a>` : html`<div class="card kpi">${inner}</div>`;
}
export function tabs(items, active, attr = 'data-tab') {
  return html`<div class="tabs" role="tablist">${items.map(([k, label, count]) => html`<button type="button" role="tab" class="tab ${k === active ? 'active' : ''}" aria-selected="${k === active}" ${safe(attr)}="${k}">${label}${count != null ? html`<span class="tab-count">${count}</span>` : ''}</button>`)}</div>`;
}
export function field(label, control, hint = '', cls = '') {
  return html`<label class="field ${cls}"><span class="field-label">${label}</span>${control}${hint ? html`<span class="field-hint">${hint}</span>` : ''}</label>`;
}
export function progress(value, max, tone = 'teal') {
  const p = max ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return html`<div class="progress"><span class="tone-bg-${tone}" style="width:${p}%"></span></div>`;
}

/** Delegated event: on(root, 'click', '[data-act]', (e, el) => ...) */
export function on(root, type, selector, handler) {
  root.addEventListener(type, (e) => {
    const el = e.target.closest(selector);
    if (el && root.contains(el)) handler(e, el);
  });
}
/** Reads a form into an object; names like "pickup.city" become nested objects. */
export function formValues(form) {
  const out = {};
  for (const el of form.elements) {
    if (!el.name || el.disabled) continue;
    if ((el.type === 'checkbox')) { setPath(out, el.name, el.checked); continue; }
    if (el.type === 'radio' && !el.checked) continue;
    setPath(out, el.name, el.value.trim());
  }
  return out;
}
function setPath(obj, path, v) {
  const keys = path.split('.');
  let o = obj;
  keys.slice(0, -1).forEach((k) => { o[k] = o[k] || {}; o = o[k]; });
  o[keys[keys.length - 1]] = v;
}

// ---------- toasts
export function toast(message, kind = 'success') {
  const host = document.getElementById('toasts');
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  el.innerHTML = `${icon(kind === 'error' ? 'alert' : kind === 'info' ? 'info' : 'check')}<span>${esc(message)}</span>`;
  host.appendChild(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 300); }, kind === 'error' ? 5000 : 3200);
}
/** Runs a store action; shows its error as a toast. Returns true on success. */
export function attempt(fn, successMsg) {
  try { const r = fn(); if (successMsg) toast(successMsg); return r === undefined ? true : r; } catch (e) { toast(e.message, 'error'); return false; }
}

// ---------- modal
let openModals = 0;
/**
 * modal({ title, body, size: 'sm'|'md'|'lg'|'xl', actions: [{ label, kind, onClick(modalEl) => false to keep open }], onMount(el, close) })
 */
export function modal({ title, subtitle = '', body, size = 'md', actions = [], onMount, onClose }) {
  const host = document.getElementById('modals');
  const wrap = document.createElement('div');
  wrap.className = 'modal-wrap';
  wrap.innerHTML = String(html`<div class="modal ${size}" role="dialog" aria-modal="true" aria-label="${title}">
    <div class="modal-head"><div><h2>${title}</h2>${subtitle ? html`<p class="muted">${subtitle}</p>` : ''}</div>
    <button class="icon-btn" data-close aria-label="Close">${ic('close')}</button></div>
    <div class="modal-body">${body}</div>
    ${actions.length ? html`<div class="modal-foot">${actions.map((a, i) => html`<button type="button" class="btn ${a.kind || 'ghost'}" data-mi="${i}">${a.label}</button>`)}</div>` : ''}
  </div>`);
  const prevFocus = document.activeElement;
  const close = () => { wrap.classList.add('out'); setTimeout(() => wrap.remove(), 160); openModals--; document.body.classList.toggle('modal-open', openModals > 0); onClose && onClose(); prevFocus && prevFocus.focus && prevFocus.focus(); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape' && host.lastElementChild === wrap) close(); };
  document.addEventListener('keydown', onKey);
  wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) close(); });
  wrap.querySelector('[data-close]').addEventListener('click', close);
  wrap.querySelectorAll('[data-mi]').forEach((b) => b.addEventListener('click', () => {
    const a = actions[Number(b.dataset.mi)];
    if (!a.onClick) return close();
    try { if (a.onClick(wrap.querySelector('.modal'), close) !== false) close(); } catch (e) { toast(e.message, 'error'); }
  }));
  // Enter in a form inside the modal triggers the primary action.
  wrap.querySelectorAll('form').forEach((f) => f.addEventListener('submit', (e) => { e.preventDefault(); const p = wrap.querySelector('.btn.primary[data-mi]'); p && p.click(); }));
  host.appendChild(wrap);
  openModals++; document.body.classList.add('modal-open');
  onMount && onMount(wrap.querySelector('.modal'), close);
  const first = wrap.querySelector('input:not([type=hidden]):not([disabled]), select, textarea, .btn.primary');
  setTimeout(() => (first || wrap.querySelector('[data-close]')).focus(), 30);
  return { el: wrap.querySelector('.modal'), close };
}
export function confirmDialog({ title, message, confirmLabel = 'Confirm', danger = false }) {
  return new Promise((resolve) => {
    let done = false;
    modal({ title, size: 'sm', body: html`<p>${message}</p>`, onClose: () => { if (!done) resolve(false); },
      actions: [{ label: 'Cancel' }, { label: confirmLabel, kind: danger ? 'danger' : 'primary', onClick: () => { done = true; resolve(true); } }] });
  });
}

// ---------- data table
const tableState = new Map();
/**
 * dataTable(container, { key, columns: [{ key, label, render(row), sort(row), align, cls }], rows,
 *   search(row) => text, filters: [{ key, label, options, value(row) }], pageSize, rowHref(row),
 *   defaultSort: { key, dir }, empty, toolbar: html })
 * Table state (search, filters, sort, page) is kept per key while the app is open.
 */
export function dataTable(container, opts) {
  const st = tableState.get(opts.key) || { q: '', f: {}, sort: opts.defaultSort || null, page: 0 };
  tableState.set(opts.key, st);
  const pageSize = opts.pageSize || 12;
  container.innerHTML = String(html`<div class="table-tools">
      ${opts.search ? html`<label class="search-input">${ic('search')}<input type="search" placeholder="${opts.searchPlaceholder || 'Search'}" value="${st.q}" data-dt-q aria-label="Search table"></label>` : ''}
      ${(opts.filters || []).map((f) => html`<select class="select sm" data-dt-f="${f.key}" aria-label="${f.label}">${options(f.options, st.f[f.key], `${f.label}: all`)}</select>`)}
      <span class="spacer"></span>${opts.toolbar || ''}<span class="muted small" data-dt-count></span></div>
    <div class="table-wrap"><table class="table cards-sm"><thead><tr>${opts.columns.map((c) => html`<th class="${c.align === 'right' ? 'num' : ''} ${c.cls || ''}" ${c.sort ? safe(`data-dt-sort="${c.key}" tabindex="0" aria-sort="${st.sort?.key === c.key ? (st.sort.dir === 1 ? 'ascending' : 'descending') : 'none'}"`) : ''}>${c.label}${c.sort ? html`<span class="sort-ind">${st.sort?.key === c.key ? (st.sort.dir === 1 ? '▲' : '▼') : ''}</span>` : ''}</th>`)}</tr></thead><tbody data-dt-body></tbody></table></div>
    <div class="table-foot" data-dt-foot></div>`);
  const body = container.querySelector('[data-dt-body]');
  const foot = container.querySelector('[data-dt-foot]');
  const count = container.querySelector('[data-dt-count]');
  function compute() {
    let rows = opts.rows;
    if (st.q && opts.search) { const q = st.q.toLowerCase(); rows = rows.filter((r) => opts.search(r).toLowerCase().includes(q)); }
    for (const f of opts.filters || []) { const v = st.f[f.key]; if (v) rows = rows.filter((r) => String(f.value(r)) === v); }
    if (st.sort) {
      const col = opts.columns.find((c) => c.key === st.sort.key);
      if (col && col.sort) rows = [...rows].sort((a, b) => { const x = col.sort(a); const y = col.sort(b); return (x > y ? 1 : x < y ? -1 : 0) * st.sort.dir; });
    }
    return rows;
  }
  function draw() {
    const rows = compute();
    const pages = Math.max(1, Math.ceil(rows.length / pageSize));
    st.page = Math.min(st.page, pages - 1);
    const slice = rows.slice(st.page * pageSize, st.page * pageSize + pageSize);
    body.innerHTML = slice.length ? String(html`${slice.map((r) => html`<tr ${opts.rowHref ? safe(`data-href="${esc(opts.rowHref(r))}" class="clickable" tabindex="0"`) : ''}>${opts.columns.map((c) => html`<td class="${c.align === 'right' ? 'num' : ''} ${c.cls || ''}" data-label="${c.label}">${c.render ? c.render(r) : r[c.key]}</td>`)}</tr>`)}`)
      : `<tr><td colspan="${opts.columns.length}">${empty(opts.empty || 'No records match these filters.')}</td></tr>`;
    count.textContent = `${rows.length} of ${opts.rows.length}`;
    foot.innerHTML = pages > 1 ? String(html`<button class="btn ghost sm" data-dt-page="-1" ${st.page === 0 ? safe('disabled') : ''}>${ic('chevronLeft')} Previous</button><span class="muted small">Page ${st.page + 1} of ${pages}</span><button class="btn ghost sm" data-dt-page="1" ${st.page >= pages - 1 ? safe('disabled') : ''}>Next ${ic('chevronRight')}</button>`) : '';
  }
  const q = container.querySelector('[data-dt-q]');
  q && q.addEventListener('input', () => { st.q = q.value; st.page = 0; draw(); });
  container.querySelectorAll('[data-dt-f]').forEach((s) => s.addEventListener('change', () => { st.f[s.dataset.dtF] = s.value; st.page = 0; draw(); }));
  const sortBy = (th) => { const k = th.dataset.dtSort; st.sort = st.sort?.key === k ? { key: k, dir: -st.sort.dir } : { key: k, dir: 1 }; dataTable(container, opts); };
  container.querySelectorAll('[data-dt-sort]').forEach((th) => { th.addEventListener('click', () => sortBy(th)); th.addEventListener('keydown', (e) => { if (e.key === 'Enter') sortBy(th); }); });
  foot.addEventListener('click', (e) => { const b = e.target.closest('[data-dt-page]'); if (b) { st.page += Number(b.dataset.dtPage); draw(); } });
  body.addEventListener('click', (e) => { if (e.target.closest('a,button,input,select,label')) return; const tr = e.target.closest('tr[data-href]'); if (tr) location.hash = tr.dataset.href; });
  body.addEventListener('keydown', (e) => { const tr = e.target.closest('tr[data-href]'); if (tr && e.key === 'Enter') location.hash = tr.dataset.href; });
  draw();
}
