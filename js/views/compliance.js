// Compliance & Safety (#/compliance): expiring documents for drivers, vehicles and the company,
// a driver document matrix, and accident reports. File uploads and reminders are simulated.
// The helpers exported here (renew dialog, document list, status helpers) are also used by the
// Fleet and Drivers screens.
import { store } from '../store.js';
import { html, safe, ic, fmt, badge, dot, pageHeader, kpi, tabs, dataTable, modal, toast, attempt, on, formValues, field, options, empty } from '../ui.js';
import * as charts from '../charts.js';
import { addDays } from '../data.js';

export const DRIVER_DOCS = ['CDL', 'Medical card', 'Annual MVR review', 'Drug & alcohol clearinghouse query'];
const SHORT = { 'Annual MVR review': 'MVR review', 'Drug & alcohol clearinghouse query': 'Clearinghouse' };
const STATUSES = ['Valid', 'Due soon', 'Expired', 'Missing'];
const RANK = { Missing: 4, Expired: 3, 'Due soon': 2, Valid: 1 };
const TONE = { Valid: 'green', 'Due soon': 'amber', Expired: 'red', Missing: 'red' };

let local = { tab: 'alerts' };

// ---------- shared helpers (exported)
export function itemsFor(entityType, entityId) {
  return store.state.compliance.filter((c) => c.entityType === entityType && c.entityId === entityId);
}
/** Worst status of a set of compliance items, or null when there are none. */
export function worstStatus(items) {
  let worst = null;
  for (const c of items) { const s = store.complianceStatus(c); if (!worst || RANK[s] > RANK[worst]) worst = s; }
  return worst;
}
/** Sort key: missing files first, then by days until expiry. */
export function urgency(c) {
  return store.complianceStatus(c) === 'Missing' ? -100000 : store.daysUntil(c.expires);
}
export function daysText(c) {
  if (store.complianceStatus(c) === 'Missing') return 'File missing';
  const d = store.daysUntil(c.expires);
  if (d < 0) return `${-d} day${d === -1 ? '' : 's'} overdue`;
  if (d === 0) return 'Expires today';
  return `${d} day${d === 1 ? '' : 's'} left`;
}
export function entityHref(c) {
  if (c.entityType === 'Driver') return `#/drivers/${c.entityId}`;
  if (c.entityType === 'Truck') return `#/fleet/truck/${c.entityId}`;
  if (c.entityType === 'Trailer') return `#/fleet/trailer/${c.entityId}`;
  return '';
}
export function renewBtn(c) {
  const s = store.complianceStatus(c);
  const missing = s === 'Missing';
  return html`<button type="button" class="btn xs ${s === 'Valid' ? 'ghost' : 'outline'}" data-act="renew" data-id="${c.id}">${ic(missing ? 'upload' : 'reset')}<span>${missing ? 'Upload' : 'Renew'}</span></button>`;
}
/** Compact list of compliance documents with status and a Renew/Upload action. */
export function complianceList(items) {
  if (!items.length) return empty('No tracked documents yet.', 'document');
  const sorted = [...items].sort((a, b) => urgency(a) - urgency(b));
  return html`<ul class="list">${sorted.map((c) => {
    const s = store.complianceStatus(c);
    return html`<li><span class="doc-icon">${ic('document')}</span>
      <div class="grow"><div class="strong">${c.docType}</div><div class="muted small">${s === 'Missing' ? 'No file on record' : `Expires ${fmt.dateLong(c.expires)}`} · ${daysText(c)}</div></div>
      ${badge(s)}${renewBtn(c)}</li>`;
  })}</ul>`;
}
/** Renew or upload dialog. The file itself is simulated; only the new expiry date is stored. */
export function openRenewDialog(id) {
  const c = store.state.compliance.find((x) => x.id === id);
  if (!c) { toast('Record not found.', 'error'); return; }
  const s = store.complianceStatus(c);
  const today = store.today();
  const base = c.expires > today ? c.expires : today;
  const name = store.entityName(c.entityType, c.entityId);
  const fileName = `${c.docType.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${String(c.entityId).toLowerCase()}.pdf`;
  modal({
    title: s === 'Missing' ? `Upload ${c.docType}` : `Renew ${c.docType}`,
    subtitle: name,
    size: 'sm',
    body: html`<form class="stack" autocomplete="off">
      <div class="row between"><span class="muted small">Current status</span><span class="row">${s === 'Missing' ? '' : html`<span class="small">${fmt.dateLong(c.expires)}</span>`}${badge(s)}</span></div>
      ${field('New expiry date', html`<input class="input" type="date" name="expires" value="${addDays(base, 365)}" min="${addDays(today, 1)}" required>`)}
      ${field('Document file', html`<input class="input" type="text" name="file" value="${fileName}" readonly>`, 'File upload is simulated: no file leaves this browser.')}
    </form>`,
    actions: [
      { label: 'Cancel' },
      { label: s === 'Missing' ? 'Upload and save' : 'Save renewal', kind: 'primary', onClick: (m) => {
        const v = formValues(m.querySelector('form'));
        if (!attempt(() => store.renewCompliance(c.id, v.expires), `${c.docType} updated for ${name} (file upload simulated)`)) return false;
        return undefined;
      } },
    ],
  });
}

// ---------- accidents
function openAccidentForm() {
  const s = store.state;
  const driverOpts = s.drivers.map((d) => [d.id, d.name]);
  const truckOpts = s.trucks.map((t) => [t.id, `Truck ${t.unit}`]);
  modal({
    title: 'Report accident',
    subtitle: 'Creates an accident report for safety review',
    size: 'md',
    body: html`<form class="form-grid" autocomplete="off">
      ${field('Date', html`<input class="input" type="date" name="date" value="${store.today()}" max="${store.today()}">`)}
      ${field('Severity', html`<select class="select" name="severity">${options(['Minor', 'Major'], 'Minor')}</select>`)}
      ${field('Driver', html`<select class="select" name="driverId" required>${options(driverOpts, '', 'Choose a driver')}</select>`)}
      ${field('Truck', html`<select class="select" name="truckId">${options(truckOpts, '', "Driver's assigned truck")}</select>`)}
      ${field('Location', html`<input class="input" name="location" placeholder="e.g. I-35 near Waco, TX">`, '', 'full')}
      ${field('What happened', html`<textarea class="textarea" name="description" placeholder="Describe the incident, injuries, damage and photos taken"></textarea>`, '', 'full')}
      <div class="notice full">${ic('info')}<span>No notice is sent to the insurer or authorities in this demo (simulated).</span></div>
    </form>`,
    actions: [
      { label: 'Cancel' },
      { label: 'File report', kind: 'primary', onClick: (m) => {
        const v = formValues(m.querySelector('form'));
        if (!attempt(() => store.addAccident(v), 'Accident report filed and set to Under review')) return false;
        return undefined;
      } },
    ],
  });
}
function openAccidentDetail(id) {
  const a = store.state.accidents.find((x) => x.id === id);
  if (!a) return;
  const d = store.driver(a.driverId);
  const t = a.truckId ? store.truck(a.truckId) : null;
  const closed = a.status === 'Closed';
  modal({
    title: `Accident report ${a.id}`,
    subtitle: `${fmt.dateLong(a.date)} · ${a.location || 'Location not recorded'}`,
    size: 'md',
    body: html`<dl class="kv">
      <dt>Status</dt><dd>${badge(a.status)}</dd>
      <dt>Severity</dt><dd>${badge(a.severity)}</dd>
      <dt>Driver</dt><dd>${d ? html`<a href="#/drivers/${d.id}">${d.name}</a>` : '—'}</dd>
      <dt>Truck</dt><dd>${t ? html`<a href="#/fleet/truck/${t.id}">Truck ${t.unit}</a>` : '—'}</dd>
      <dt>Location</dt><dd>${a.location || '—'}</dd>
      <dt>Description</dt><dd>${a.description}</dd>
    </dl>`,
    actions: [
      { label: 'Notify insurer', onClick: () => { toast('Insurer notification prepared (simulated, nothing sent)', 'info'); return false; } },
      { label: closed ? 'Reopen report' : 'Close report', kind: 'primary', onClick: () => {
        if (!attempt(() => store.setAccidentStatus(a.id, closed ? 'Under review' : 'Closed'), closed ? 'Accident report reopened for review' : 'Accident report closed')) return false;
        return undefined;
      } },
    ],
  });
}

// ---------- tables
function entityCell(c) {
  const href = entityHref(c);
  const name = store.entityName(c.entityType, c.entityId);
  return html`${href ? html`<a class="cell-main" href="${href}">${name}</a>` : html`<span class="cell-main">${name}</span>`}<div class="cell-sub">${c.entityType}</div>`;
}
function itemColumns() {
  return [
    { key: 'entity', label: 'Name', sort: (c) => store.entityName(c.entityType, c.entityId), render: entityCell },
    { key: 'doc', label: 'Document', sort: (c) => c.docType, render: (c) => c.docType },
    { key: 'expires', label: 'Expires', sort: (c) => c.expires, render: (c) => fmt.dateLong(c.expires) },
    { key: 'days', label: 'Days left', align: 'right', sort: urgency, render: (c) => {
      const s = store.complianceStatus(c);
      return html`<span class="${s === 'Valid' ? 'muted' : s === 'Due soon' ? 'tone-amber' : 'tone-red'}" style="background:none;font-weight:600">${daysText(c)}</span>`;
    } },
    { key: 'status', label: 'Status', sort: (c) => RANK[store.complianceStatus(c)], render: (c) => badge(store.complianceStatus(c)) },
    { key: 'act', label: '', align: 'right', render: renewBtn },
  ];
}
const statusFilter = { key: 'status', label: 'Status', options: STATUSES, value: (c) => store.complianceStatus(c) };
const searchItem = (c) => `${store.entityName(c.entityType, c.entityId)} ${c.docType} ${c.entityType}`;

function driverMatrix() {
  const s = store.state;
  const label = (t) => SHORT[t] || t;
  return html`<div class="card-body"><div class="row between wrap"><p class="section-title" style="margin:0">Driver document matrix</p>
      <div class="legend-row">${STATUSES.map((x) => html`<span>${dot(TONE[x])}${x}</span>`)}</div></div></div>
    <div class="table-wrap"><table class="table compact cards-sm"><thead><tr><th>Driver</th>${DRIVER_DOCS.map((t) => html`<th>${label(t)}</th>`)}</tr></thead><tbody>
    ${s.drivers.map((d) => html`<tr><td data-label="Driver"><a class="cell-main" href="#/drivers/${d.id}">${d.name}</a>${d.status !== 'Active' ? html` <span class="cell-sub">(${d.status})</span>` : ''}</td>
      ${DRIVER_DOCS.map((t) => {
        const c = s.compliance.find((x) => x.entityType === 'Driver' && x.entityId === d.id && x.docType === t);
        if (!c) return html`<td data-label="${label(t)}"><span class="muted">—</span></td>`;
        const st = store.complianceStatus(c);
        return html`<td data-label="${label(t)}"><button type="button" class="btn xs ghost" data-act="renew" data-id="${c.id}" title="${t}: ${st} (${daysText(c)}). Click to renew.">${dot(TONE[st])}<span>${st === 'Missing' ? 'Missing' : fmt.date(c.expires)}</span></button></td>`;
      })}</tr>`)}
    </tbody></table></div>`;
}

function renderTab(box) {
  const s = store.state;
  const all = s.compliance;
  const nonValid = all.filter((c) => store.complianceStatus(c) !== 'Valid');
  if (local.tab === 'alerts') {
    box.innerHTML = '<div id="cmp-t"></div>';
    dataTable(box.querySelector('#cmp-t'), {
      key: 'cmp-alerts', columns: itemColumns(), rows: nonValid, search: searchItem, searchPlaceholder: 'Search alerts',
      filters: [statusFilter, { key: 'type', label: 'Type', options: ['Driver', 'Truck', 'Trailer', 'Company'], value: (c) => c.entityType }],
      defaultSort: { key: 'days', dir: 1 }, empty: 'Nothing needs attention. All documents are valid.',
    });
  } else if (local.tab === 'drivers') {
    box.innerHTML = String(html`${driverMatrix()}<div class="divider" style="margin:0"></div><div id="cmp-t"></div>`);
    dataTable(box.querySelector('#cmp-t'), {
      key: 'cmp-drivers', columns: itemColumns(), rows: all.filter((c) => c.entityType === 'Driver'), search: searchItem, searchPlaceholder: 'Search driver documents',
      filters: [statusFilter, { key: 'doc', label: 'Document', options: DRIVER_DOCS, value: (c) => c.docType }],
      defaultSort: { key: 'days', dir: 1 }, pageSize: 10,
    });
  } else if (local.tab === 'vehicles') {
    box.innerHTML = '<div id="cmp-t"></div>';
    const rows = all.filter((c) => c.entityType === 'Truck' || c.entityType === 'Trailer');
    dataTable(box.querySelector('#cmp-t'), {
      key: 'cmp-vehicles', columns: itemColumns(), rows, search: searchItem, searchPlaceholder: 'Search trucks and trailers',
      filters: [statusFilter, { key: 'type', label: 'Unit type', options: ['Truck', 'Trailer'], value: (c) => c.entityType },
        { key: 'doc', label: 'Document', options: [...new Set(rows.map((c) => c.docType))], value: (c) => c.docType }],
      defaultSort: { key: 'days', dir: 1 },
    });
  } else if (local.tab === 'company') {
    box.innerHTML = String(html`<div class="card-body"><div class="notice">${ic('info')}<span>Company-level filings for ${s.company.name}: insurance certificates, UCR and IRP. Renewal uploads are simulated.</span></div></div><div id="cmp-t"></div>`);
    dataTable(box.querySelector('#cmp-t'), {
      key: 'cmp-company', columns: itemColumns(), rows: all.filter((c) => c.entityType === 'Company'), defaultSort: { key: 'days', dir: 1 },
    });
  } else {
    box.innerHTML = '<div id="cmp-t"></div>';
    dataTable(box.querySelector('#cmp-t'), {
      key: 'cmp-accidents', rows: s.accidents,
      search: (a) => `${store.driver(a.driverId)?.name || ''} ${a.location} ${a.description}`, searchPlaceholder: 'Search accident reports',
      filters: [{ key: 'status', label: 'Status', options: ['Under review', 'Closed'], value: (a) => a.status }, { key: 'sev', label: 'Severity', options: ['Minor', 'Major'], value: (a) => a.severity }],
      toolbar: html`<button type="button" class="btn sm primary" data-act="accident">${ic('plus')}<span>Report accident</span></button>`,
      defaultSort: { key: 'date', dir: -1 }, empty: 'No accident reports on file.',
      columns: [
        { key: 'date', label: 'Date', sort: (a) => a.date, render: (a) => fmt.dateLong(a.date) },
        { key: 'driver', label: 'Driver', sort: (a) => store.driver(a.driverId)?.name || '', render: (a) => { const d = store.driver(a.driverId); return d ? html`<a class="cell-main" href="#/drivers/${d.id}">${d.name}</a>` : '—'; } },
        { key: 'truck', label: 'Truck', render: (a) => { const t = a.truckId ? store.truck(a.truckId) : null; return t ? html`<a href="#/fleet/truck/${t.id}">${t.unit}</a>` : '—'; } },
        { key: 'loc', label: 'Location', render: (a) => html`<div class="strong">${a.location || '—'}</div><div class="cell-sub ellipsis" style="max-width:280px" title="${a.description}">${a.description}</div>` },
        { key: 'sev', label: 'Severity', sort: (a) => a.severity, render: (a) => badge(a.severity) },
        { key: 'status', label: 'Status', sort: (a) => a.status, render: (a) => badge(a.status) },
        { key: 'act', label: '', align: 'right', render: (a) => html`<span class="row" style="justify-content:flex-end;gap:4px">
          <button type="button" class="btn xs ghost" data-act="acc-view" data-id="${a.id}">View</button>
          <button type="button" class="btn xs outline" data-act="acc-status" data-id="${a.id}" data-status="${a.status === 'Closed' ? 'Under review' : 'Closed'}">${a.status === 'Closed' ? 'Reopen' : 'Close'}</button></span>` },
      ],
    });
  }
}

export function render(el) {
  const s = store.state;
  const all = s.compliance;
  const statuses = all.map((c) => store.complianceStatus(c));
  const count = (k) => statuses.filter((x) => x === k).length;
  const expired = count('Expired'); const due = count('Due soon'); const missing = count('Missing'); const valid = count('Valid');
  const validPct = all.length ? valid / all.length : 1;
  const openAcc = s.accidents.filter((a) => a.status !== 'Closed');
  const nonValid = all.length - valid;
  const tabList = [['alerts', 'Alerts', nonValid], ['drivers', 'Drivers'], ['vehicles', 'Vehicles'], ['company', 'Company'], ['accidents', 'Accidents', openAcc.length]];
  if (!tabList.some((t) => t[0] === local.tab)) local.tab = 'alerts';
  const upcoming = all.filter((c) => store.complianceStatus(c) !== 'Missing' && store.daysUntil(c.expires) >= 0)
    .sort((a, b) => a.expires.localeCompare(b.expires)).slice(0, 6);

  el.innerHTML = String(html`<div class="view-root">
    ${pageHeader({
      title: 'Compliance & Safety',
      subtitle: 'Driver qualification files, vehicle filings, company insurance and accident reports',
      actions: html`<button type="button" class="btn ghost" data-act="remind">${ic('bell')}<span>Send reminders</span></button>
        <button type="button" class="btn primary" data-act="accident">${ic('plus')}<span>Report accident</span></button>`,
    })}
    <div class="grid k5">
      ${kpi({ label: 'Expired', value: fmt.num(expired), sub: 'Renew before dispatch', iconName: 'alert', tone: 'red' })}
      ${kpi({ label: 'Due in 30 days', value: fmt.num(due), sub: 'Schedule renewals', iconName: 'clock', tone: 'amber' })}
      ${kpi({ label: 'Missing files', value: fmt.num(missing), sub: 'Upload a copy', iconName: 'document', tone: missing ? 'red' : '' })}
      ${kpi({ label: 'Valid', value: fmt.pct(validPct), sub: `${valid} of ${all.length} items`, iconName: 'shield' })}
      ${kpi({ label: 'Open accident reports', value: fmt.num(openAcc.length), sub: `${s.accidents.length} on file`, iconName: 'flag', tone: 'violet' })}
    </div>
    <div class="grid c-main mt">
      <div class="card">${tabs(tabList, local.tab)}<div id="cmp-tab"></div></div>
      <div class="stack">
        <div class="card"><div class="card-head"><h3>Item status</h3><span class="sub">${all.length} tracked items</span></div><div class="card-body"><div id="cmp-donut"></div></div></div>
        <div class="card"><div class="card-head"><h3>Next expirations</h3><span class="sub">Upcoming renewals</span></div>
          ${upcoming.length ? html`<ul class="list">${upcoming.map((c) => {
            const st = store.complianceStatus(c); const href = entityHref(c);
            return html`<li>${dot(TONE[st])}<div class="grow"><div class="strong ellipsis">${href ? html`<a href="${href}">${store.entityName(c.entityType, c.entityId)}</a>` : store.entityName(c.entityType, c.entityId)}</div><div class="muted small">${c.docType} · ${fmt.dateLong(c.expires)}</div></div><span class="small nowrap ${st === 'Due soon' ? 'tone-amber' : 'muted'}" style="background:none">${daysText(c)}</span></li>`;
          })}</ul>` : empty('No upcoming expirations.', 'calendar')}
        </div>
      </div>
    </div></div>`);

  const root = el.firstElementChild;
  renderTab(root.querySelector('#cmp-tab'));
  charts.donut(root.querySelector('#cmp-donut'), {
    items: [
      { label: 'Valid', value: valid, color: 0 }, { label: 'Due soon', value: due, color: 2 },
      { label: 'Expired', value: expired, color: 5 }, { label: 'Missing file', value: missing, color: 3 },
    ],
    center: fmt.pct(validPct), centerSub: 'valid', format: (v) => fmt.num(v), height: 170,
  });

  on(root, 'click', '[data-tab]', (e, b) => { local.tab = b.dataset.tab; render(el); });
  on(root, 'click', '[data-act]', (e, b) => {
    const act = b.dataset.act;
    if (act === 'renew') openRenewDialog(b.dataset.id);
    else if (act === 'accident') openAccidentForm();
    else if (act === 'acc-view') openAccidentDetail(b.dataset.id);
    else if (act === 'acc-status') attempt(() => store.setAccidentStatus(b.dataset.id, b.dataset.status), b.dataset.status === 'Closed' ? 'Accident report closed' : 'Accident report reopened for review');
    else if (act === 'remind') {
      const ids = new Set(all.filter((c) => c.entityType === 'Driver' && store.complianceStatus(c) !== 'Valid').map((c) => c.entityId));
      toast(ids.size ? `Renewal reminders queued for ${ids.size} driver${ids.size === 1 ? '' : 's'} (simulated, nothing sent)` : 'No driver documents need reminders', 'info');
    }
  });
}
