// Fleet (#/fleet, #/fleet/truck/<id>, #/fleet/trailer/<id>): trucks, trailers, maintenance and
// renewal reminders, plus a detail page per unit. Changes go through store actions only.
import { store } from '../store.js';
import { html, safe, ic, fmt, badge, pageHeader, kpi, tabs, dataTable, modal, toast, attempt, on, formValues, field, options, empty, progress } from '../ui.js';
import * as charts from '../charts.js';
import { addDays } from '../data.js';
import { lane } from '../workflows.js';
import { openRenewDialog, complianceList, renewBtn, daysText, urgency, itemsFor } from './compliance.js';

const UNIT_STATUSES = ['Active', 'In shop', 'Out of service'];
const STATUS_HELP = { Active: 'Available for dispatch', 'In shop': 'Temporarily unavailable for repairs', 'Out of service': 'Not allowed on the road until cleared' };
const MAKES = ['Freightliner', 'Kenworth', 'Peterbilt', 'Volvo', 'International', 'Mack', 'Western Star'];
const TRAILER_TYPES = ['Dry van', 'Reefer', 'Flatbed', 'Step deck'];
const MAINT_TYPES = ['Preventive maintenance (PM-A)', 'Preventive maintenance (PM-B)', 'Tires (steer)', 'Tires (drive)', 'Brake job', 'DPF cleaning',
  'Coolant service', 'Electrical repair', 'Reefer unit service', 'Trailer lights and wiring', 'Annual DOT inspection', 'Other repair'];
const DONE = ['Delivered', 'Invoiced', 'Paid'];

let local = { tab: 'trucks' };

// ---------- helpers
const sum = (arr, f) => arr.reduce((s, x) => s + (Number(f(x)) || 0), 0);
const unitLabel = (kind, u) => `${kind === 'truck' ? 'Truck' : 'Trailer'} ${u.unit}`;
function driverOfTruck(t) { return store.state.drivers.find((d) => d.truckId === t.id) || null; }
function availability(kind, u) {
  if (u.status !== 'Active') return { key: 'Unavailable', cell: badge(u.status) };
  const l = store.activeLoadFor(kind, u.id);
  if (l) return { key: 'On load', load: l, cell: html`<span class="row" style="gap:6px">${badge('On load')}<a class="strong" href="#/loads/${l.id}">${l.number}</a></span>` };
  return { key: 'Available', cell: badge('Available') };
}
function service(t) {
  const since = Math.max(0, t.odometer - t.lastServiceMiles);
  const remain = t.serviceIntervalMiles - since;
  const tone = remain < 0 ? 'red' : store.serviceDue(t) ? 'amber' : 'teal';
  return { since, remain, tone, text: remain < 0 ? `${fmt.num(-remain)} mi overdue` : `${fmt.num(remain)} mi to PM` };
}
function serviceCell(t) {
  const s = service(t);
  return html`<div style="min-width:120px">${progress(s.since, t.serviceIntervalMiles, s.tone)}<div class="cell-sub" style="margin-top:4px">${s.text}</div></div>`;
}
function unitLink(unitType, unitId) {
  const name = store.entityName(unitType, unitId);
  return html`<a class="strong" href="#/fleet/${unitType.toLowerCase()}/${unitId}">${name}</a>`;
}
function counts(kind, list) {
  const c = { available: 0, onLoad: 0, inShop: 0, oos: 0 };
  list.forEach((u) => {
    if (u.status === 'In shop') c.inShop++;
    else if (u.status === 'Out of service') c.oos++;
    else if (store.activeLoadFor(kind, u.id)) c.onLoad++;
    else c.available++;
  });
  return c;
}
function actionButtons(kind, u) {
  return html`<span class="row" style="justify-content:flex-end;gap:2px">
    <button type="button" class="btn xs ghost" data-act="edit-${kind}" data-id="${u.id}" aria-label="Edit ${unitLabel(kind, u)}" title="Edit">${ic('edit')}</button>
    <button type="button" class="btn xs ghost" data-act="status" data-kind="${kind}" data-id="${u.id}" title="Set status">Status</button>
    <button type="button" class="btn xs ghost" data-act="maint" data-type="${kind === 'truck' ? 'Truck' : 'Trailer'}" data-id="${u.id}" aria-label="Record maintenance for ${unitLabel(kind, u)}" title="Record maintenance">${ic('wrench')}</button></span>`;
}
function crumbs(label) {
  return html`<nav class="crumbs" aria-label="Breadcrumb"><a href="#/fleet">Fleet</a>${ic('chevronRight')}<span>${label}</span></nav>`;
}
function notFound(el, what) {
  el.innerHTML = String(html`<div class="view-root">${crumbs('Not found')}<div class="card">${empty(`This ${what} was not found. It may have been removed when the demo was reset.`, 'truck')}<div class="card-foot"><a class="btn" href="#/fleet">Back to fleet</a></div></div></div>`);
}

// ---------- dialogs
function openTruckForm(id) {
  const t = id ? store.truck(id) : null;
  const makes = t && !MAKES.includes(t.make) ? [...MAKES, t.make] : MAKES;
  modal({
    title: t ? `Edit truck ${t.unit}` : 'Add truck',
    subtitle: t ? `${t.year} ${t.make} ${t.model}` : 'New power unit for the fleet',
    size: 'md',
    body: html`<form class="form-grid" autocomplete="off">
      ${field('Unit number', html`<input class="input" name="unit" value="${t?.unit || ''}" placeholder="e.g. 116" required>`)}
      ${field('Year', html`<input class="input" type="number" name="year" min="1995" max="2030" value="${t?.year || new Date().getFullYear()}">`)}
      ${field('Make', html`<select class="select" name="make">${options(makes, t?.make || 'Freightliner')}</select>`)}
      ${field('Model', html`<input class="input" name="model" value="${t?.model || ''}" placeholder="e.g. Cascadia">`)}
      ${field('Odometer (mi)', html`<input class="input" type="number" name="odometer" min="0" value="${t ? t.odometer : ''}" placeholder="0">`)}
      ${field('Average MPG', html`<input class="input" type="number" name="mpg" min="3" max="15" step="0.1" value="${t ? t.mpg : 6.8}">`)}
      ${field('PM interval (mi)', html`<input class="input" type="number" name="serviceIntervalMiles" min="5000" step="1000" value="${t ? t.serviceIntervalMiles : 25000}">`, 'Preventive maintenance reminder interval')}
    </form>`,
    actions: [
      { label: 'Cancel' },
      { label: t ? 'Save changes' : 'Add truck', kind: 'primary', onClick: (m) => {
        const v = formValues(m.querySelector('form'));
        const data = { unit: v.unit, year: Number(v.year) || new Date().getFullYear(), make: v.make, model: v.model, odometer: Number(v.odometer) || 0, mpg: Number(v.mpg) || 6.8, serviceIntervalMiles: Number(v.serviceIntervalMiles) || 25000 };
        if (t) {
          if (data.odometer < t.odometer) { toast('The odometer cannot be lower than the current reading.', 'error'); return false; }
          data.id = t.id;
        }
        if (!attempt(() => store.upsertTruck(data), t ? `Truck ${data.unit} updated` : `Truck ${data.unit} added to the fleet`)) return false;
        return undefined;
      } },
    ],
  });
}
function openTrailerForm(id) {
  const r = id ? store.trailer(id) : null;
  const types = r && !TRAILER_TYPES.includes(r.type) ? [...TRAILER_TYPES, r.type] : TRAILER_TYPES;
  modal({
    title: r ? `Edit trailer ${r.unit}` : 'Add trailer',
    size: 'md',
    body: html`<form class="form-grid" autocomplete="off">
      ${field('Unit number', html`<input class="input" name="unit" value="${r?.unit || ''}" placeholder="e.g. T-213" required>`)}
      ${field('Type', html`<select class="select" name="type">${options(types, r?.type || 'Dry van')}</select>`)}
      ${field('Length (ft)', html`<input class="input" type="number" name="length" min="20" max="60" value="${r ? r.length : 53}">`)}
      ${field('Year', html`<input class="input" type="number" name="year" min="1990" max="2030" value="${r?.year || new Date().getFullYear()}">`)}
    </form>`,
    actions: [
      { label: 'Cancel' },
      { label: r ? 'Save changes' : 'Add trailer', kind: 'primary', onClick: (m) => {
        const v = formValues(m.querySelector('form'));
        const data = { unit: v.unit, type: v.type, length: Number(v.length) || 53, year: Number(v.year) || new Date().getFullYear() };
        if (r) data.id = r.id;
        if (!attempt(() => store.upsertTrailer(data), r ? `Trailer ${data.unit} updated` : `Trailer ${data.unit} added to the fleet`)) return false;
        return undefined;
      } },
    ],
  });
}
function openStatusDialog(kind, id) {
  const u = kind === 'truck' ? store.truck(id) : store.trailer(id);
  if (!u) { toast('Unit not found.', 'error'); return; }
  const load = store.activeLoadFor(kind, id);
  modal({
    title: `Set status: ${unitLabel(kind, u)}`,
    size: 'sm',
    body: html`<form class="stack-sm">
      ${UNIT_STATUSES.map((s) => html`<label class="check" style="padding:8px 0"><input type="radio" name="status" value="${s}" ${s === u.status ? safe('checked') : ''}>${badge(s)}<span class="muted small">${STATUS_HELP[s]}</span></label>`)}
      ${load ? html`<div class="notice warn">${ic('alert')}<span>This unit is on active load ${load.number}. It must stay Active until the load is delivered or reassigned.</span></div>` : ''}
    </form>`,
    actions: [
      { label: 'Cancel' },
      { label: 'Save status', kind: 'primary', onClick: (m) => {
        const v = formValues(m.querySelector('form'));
        if (!v.status || v.status === u.status) return undefined;
        if (!attempt(() => store.setUnitStatus(kind, id, v.status), `${unitLabel(kind, u)} set to ${v.status}`)) return false;
        return undefined;
      } },
    ],
  });
}
function openMaintenanceDialog(unitType = '', unitId = '') {
  const s = store.state;
  const unitOpts = [...s.trucks.map((t) => [`Truck:${t.id}`, `Truck ${t.unit}`]), ...s.trailers.map((r) => [`Trailer:${r.id}`, `Trailer ${r.unit}`])];
  const sel = unitType && unitId ? `${unitType}:${unitId}` : '';
  const odo = (key) => { const [ty, id] = String(key).split(':'); return ty === 'Truck' ? (store.truck(id)?.odometer ?? '') : ''; };
  modal({
    title: 'Record maintenance',
    subtitle: 'Service history, PM reset and repair cost',
    size: 'md',
    body: html`<form class="form-grid" autocomplete="off">
      ${field('Unit', html`<select class="select" name="unit" required>${options(unitOpts, sel, 'Choose a unit')}</select>`)}
      ${field('Date', html`<input class="input" type="date" name="date" value="${store.today()}" max="${store.today()}">`)}
      ${field('Service type', html`<select class="select" name="type">${options(MAINT_TYPES, MAINT_TYPES[0])}</select>`, 'Preventive maintenance resets the PM counter')}
      ${field('Odometer (mi)', html`<input class="input" type="number" min="0" name="odometer" value="${sel ? odo(sel) : ''}">`, 'Trucks only')}
      ${field('Cost ($)', html`<input class="input" type="number" min="0" step="0.01" name="cost" placeholder="0.00">`, 'Also added to expenses as Repairs')}
      ${field('Vendor', html`<input class="input" name="vendor" placeholder="Shop or vendor name">`)}
      ${field('Notes', html`<textarea class="textarea" name="notes" placeholder="Work performed, parts, warranty"></textarea>`, '', 'full')}
    </form>`,
    onMount: (m) => {
      const u = m.querySelector('[name="unit"]'); const o = m.querySelector('[name="odometer"]');
      u.addEventListener('change', () => { o.value = odo(u.value); });
    },
    actions: [
      { label: 'Cancel' },
      { label: 'Save record', kind: 'primary', onClick: (m) => {
        const v = formValues(m.querySelector('form'));
        if (!v.unit) { toast('Choose a unit.', 'error'); return false; }
        const [ut, uid] = v.unit.split(':');
        if (Number(v.cost) < 0) { toast('Cost cannot be negative.', 'error'); return false; }
        if (!attempt(() => store.addMaintenance({ unitType: ut, unitId: uid, date: v.date, type: v.type, odometer: v.odometer, cost: v.cost, vendor: v.vendor, notes: v.notes }),
          `${v.type} recorded for ${store.entityName(ut, uid)}`)) return false;
        return undefined;
      } },
    ],
  });
}

function bindActions(root, el) {
  on(root, 'click', '[data-tab]', (e, b) => { local.tab = b.dataset.tab; render(el, { params: [] }); });
  on(root, 'click', '[data-act]', (e, b) => {
    const { act, id } = b.dataset;
    if (act === 'add-truck') openTruckForm();
    else if (act === 'add-trailer') openTrailerForm();
    else if (act === 'edit-truck') openTruckForm(id);
    else if (act === 'edit-trailer') openTrailerForm(id);
    else if (act === 'status') openStatusDialog(b.dataset.kind, id);
    else if (act === 'maint') openMaintenanceDialog(b.dataset.type || '', id || '');
    else if (act === 'renew') openRenewDialog(id);
  });
}

// ---------- list tabs
function trucksTab(box) {
  box.innerHTML = '<div id="fl-t"></div>';
  dataTable(box.querySelector('#fl-t'), {
    key: 'fleet-trucks', rows: store.state.trucks, rowHref: (t) => `#/fleet/truck/${t.id}`,
    search: (t) => `truck ${t.unit} ${t.make} ${t.model} ${t.year} ${driverOfTruck(t)?.name || ''}`, searchPlaceholder: 'Search unit, make, driver',
    filters: [
      { key: 'status', label: 'Status', options: UNIT_STATUSES, value: (t) => t.status },
      { key: 'avail', label: 'Availability', options: ['Available', 'On load', 'Unavailable'], value: (t) => availability('truck', t).key },
    ],
    defaultSort: { key: 'unit', dir: 1 },
    columns: [
      { key: 'unit', label: 'Unit', sort: (t) => String(t.unit).padStart(8, '0'), render: (t) => html`<a class="cell-main" href="#/fleet/truck/${t.id}">Truck ${t.unit}</a><div class="cell-sub">${t.year}</div>` },
      { key: 'model', label: 'Make / model', sort: (t) => `${t.make} ${t.model}`, render: (t) => `${t.make} ${t.model}` },
      { key: 'status', label: 'Status', sort: (t) => t.status, render: (t) => badge(t.status) },
      { key: 'avail', label: 'Availability', sort: (t) => availability('truck', t).key, render: (t) => availability('truck', t).cell },
      { key: 'odo', label: 'Odometer', align: 'right', sort: (t) => t.odometer, render: (t) => fmt.miles(t.odometer) },
      { key: 'svc', label: 'Service due', sort: (t) => service(t).remain, render: serviceCell },
      { key: 'driver', label: 'Driver', sort: (t) => driverOfTruck(t)?.name || '~', render: (t) => { const d = driverOfTruck(t); return d ? html`<a href="#/drivers/${d.id}">${d.name}</a>` : html`<span class="muted">Unassigned</span>`; } },
      { key: 'act', label: '', align: 'right', render: (t) => actionButtons('truck', t) },
    ],
  });
}
function trailersTab(box) {
  box.innerHTML = '<div id="fl-t"></div>';
  const driverOn = (r) => { const l = store.activeLoadFor('trailer', r.id); return l && l.driverId ? store.driver(l.driverId) : null; };
  dataTable(box.querySelector('#fl-t'), {
    key: 'fleet-trailers', rows: store.state.trailers, rowHref: (r) => `#/fleet/trailer/${r.id}`,
    search: (r) => `trailer ${r.unit} ${r.type} ${r.year}`, searchPlaceholder: 'Search unit or type',
    filters: [
      { key: 'status', label: 'Status', options: UNIT_STATUSES, value: (r) => r.status },
      { key: 'type', label: 'Type', options: [...new Set(store.state.trailers.map((r) => r.type))], value: (r) => r.type },
      { key: 'avail', label: 'Availability', options: ['Available', 'On load', 'Unavailable'], value: (r) => availability('trailer', r).key },
    ],
    defaultSort: { key: 'unit', dir: 1 },
    columns: [
      { key: 'unit', label: 'Unit', sort: (r) => r.unit, render: (r) => html`<a class="cell-main" href="#/fleet/trailer/${r.id}">${r.unit}</a><div class="cell-sub">${r.year}</div>` },
      { key: 'type', label: 'Type', sort: (r) => r.type, render: (r) => `${r.type} · ${r.length} ft` },
      { key: 'status', label: 'Status', sort: (r) => r.status, render: (r) => badge(r.status) },
      { key: 'avail', label: 'Availability', sort: (r) => availability('trailer', r).key, render: (r) => availability('trailer', r).cell },
      { key: 'driver', label: 'Current driver', render: (r) => { const d = driverOn(r); return d ? html`<a href="#/drivers/${d.id}">${d.name}</a>` : html`<span class="muted">—</span>`; } },
      { key: 'docs', label: 'Filings', render: (r) => { const items = itemsFor('Trailer', r.id); const bad = items.filter((c) => store.complianceStatus(c) !== 'Valid'); return bad.length ? badge(store.complianceStatus(bad.sort((a, b) => urgency(a) - urgency(b))[0])) : badge('Valid'); } },
      { key: 'act', label: '', align: 'right', render: (r) => actionButtons('trailer', r) },
    ],
  });
}
function maintenanceTab(box) {
  const s = store.state;
  const recs = s.maintenance;
  const t = store.today();
  const last30 = recs.filter((m) => m.date >= addDays(t, -30));
  const last90 = recs.filter((m) => m.date >= addDays(t, -90));
  const inProgress = recs.filter((m) => /in progress/i.test(m.type));
  const byUnit = new Map();
  recs.forEach((m) => { const k = `${m.unitType}:${m.unitId}`; byUnit.set(k, (byUnit.get(k) || 0) + (m.cost || 0)); });
  const top = [...byUnit.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  const max = top.length ? top[0][1] : 1;
  box.innerHTML = String(html`<div class="card-body"><div class="stat-row">
      <div class="stat-mini"><span>Total recorded cost</span><strong>${fmt.money(sum(recs, (m) => m.cost))}</strong></div>
      <div class="stat-mini"><span>Last 30 days</span><strong>${fmt.money(sum(last30, (m) => m.cost))}</strong></div>
      <div class="stat-mini"><span>Last 90 days</span><strong>${fmt.money(sum(last90, (m) => m.cost))}</strong></div>
      <div class="stat-mini"><span>Records · in progress</span><strong>${recs.length} · ${inProgress.length}</strong></div>
    </div></div>
    <div id="fl-t"></div>
    <div class="card-body" style="border-top:1px solid var(--border)"><p class="section-title">Highest maintenance cost by unit</p>
      ${top.length ? top.map(([k, v]) => { const [ut, uid] = k.split(':'); return html`<div class="hbar">${unitLink(ut, uid)}${progress(v, max, 'navy')}<b class="tnum">${fmt.money(v)}</b></div>`; }) : empty('No maintenance recorded yet.', 'wrench')}
    </div>`);
  dataTable(box.querySelector('#fl-t'), {
    key: 'fleet-maint', rows: recs, pageSize: 10,
    search: (m) => `${store.entityName(m.unitType, m.unitId)} ${m.type} ${m.vendor} ${m.notes}`, searchPlaceholder: 'Search unit, service, vendor',
    filters: [{ key: 'ut', label: 'Unit type', options: ['Truck', 'Trailer'], value: (m) => m.unitType }],
    toolbar: html`<button type="button" class="btn sm primary" data-act="maint">${ic('plus')}<span>Record maintenance</span></button>`,
    defaultSort: { key: 'date', dir: -1 }, empty: 'No maintenance records match.',
    columns: [
      { key: 'date', label: 'Date', sort: (m) => m.date, render: (m) => fmt.dateLong(m.date) },
      { key: 'unit', label: 'Unit', sort: (m) => store.entityName(m.unitType, m.unitId), render: (m) => unitLink(m.unitType, m.unitId) },
      { key: 'type', label: 'Service', sort: (m) => m.type, render: (m) => html`<div>${m.type}</div>${m.notes ? html`<div class="cell-sub">${m.notes}</div>` : ''}` },
      { key: 'odo', label: 'Odometer', align: 'right', sort: (m) => m.odometer, render: (m) => (m.odometer ? fmt.miles(m.odometer) : '—') },
      { key: 'vendor', label: 'Vendor', sort: (m) => m.vendor, render: (m) => m.vendor || '—' },
      { key: 'cost', label: 'Cost', align: 'right', sort: (m) => m.cost, render: (m) => (m.cost ? fmt.money(m.cost, true) : /in progress/i.test(m.type) ? badge('In shop') : '—') },
    ],
  });
}
function remindersTab(box) {
  const s = store.state;
  const items = s.compliance.filter((c) => c.entityType === 'Truck' || c.entityType === 'Trailer');
  const pmDue = s.trucks.filter((t) => store.serviceDue(t)).sort((a, b) => service(a).remain - service(b).remain);
  box.innerHTML = String(html`<div class="card-body"><p class="section-title">Preventive maintenance due</p>
      ${pmDue.length ? html`<ul class="list" style="border:1px solid var(--border);border-radius:var(--radius)">${pmDue.map((t) => {
        const sv = service(t);
        return html`<li>${ic('wrench')}<div class="grow"><a class="strong" href="#/fleet/truck/${t.id}">Truck ${t.unit}</a><div class="muted small">${fmt.miles(sv.since)} since last PM · ${sv.text}</div></div>${badge(sv.remain < 0 ? 'Overdue' : 'Due soon')}<button type="button" class="btn xs outline" data-act="maint" data-type="Truck" data-id="${t.id}">Record service</button></li>`;
      })}</ul>` : html`<p class="muted small">No trucks are due for preventive maintenance.</p>`}
    </div>
    <div style="border-top:1px solid var(--border)"><div class="card-body" style="padding-bottom:0"><p class="section-title">Registration, insurance and inspection</p></div><div id="fl-t"></div></div>`);
  dataTable(box.querySelector('#fl-t'), {
    key: 'fleet-reminders', rows: items,
    search: (c) => `${store.entityName(c.entityType, c.entityId)} ${c.docType}`, searchPlaceholder: 'Search unit or document',
    filters: [
      { key: 'st', label: 'Status', options: ['Valid', 'Due soon', 'Expired', 'Missing'], value: (c) => store.complianceStatus(c) },
      { key: 'doc', label: 'Document', options: [...new Set(items.map((c) => c.docType))], value: (c) => c.docType },
      { key: 'ut', label: 'Unit type', options: ['Truck', 'Trailer'], value: (c) => c.entityType },
    ],
    defaultSort: { key: 'days', dir: 1 },
    columns: [
      { key: 'unit', label: 'Unit', sort: (c) => store.entityName(c.entityType, c.entityId), render: (c) => unitLink(c.entityType, c.entityId) },
      { key: 'doc', label: 'Document', sort: (c) => c.docType, render: (c) => c.docType },
      { key: 'exp', label: 'Expires', sort: (c) => c.expires, render: (c) => fmt.dateLong(c.expires) },
      { key: 'days', label: 'Days left', align: 'right', sort: urgency, render: (c) => daysText(c) },
      { key: 'status', label: 'Status', sort: (c) => store.complianceStatus(c), render: (c) => badge(store.complianceStatus(c)) },
      { key: 'act', label: '', align: 'right', render: renewBtn },
    ],
  });
}

function renderList(el) {
  const s = store.state;
  const tc = counts('truck', s.trucks); const rc = counts('trailer', s.trailers);
  const reminders = s.compliance.filter((c) => (c.entityType === 'Truck' || c.entityType === 'Trailer') && store.complianceStatus(c) !== 'Valid').length
    + s.trucks.filter((t) => store.serviceDue(t)).length;
  const tabList = [['trucks', 'Trucks', s.trucks.length], ['trailers', 'Trailers', s.trailers.length], ['maintenance', 'Maintenance', s.maintenance.length], ['reminders', 'Reminders', reminders]];
  if (!tabList.some((t) => t[0] === local.tab)) local.tab = 'trucks';
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  el.innerHTML = String(html`<div class="view-root">
    ${pageHeader({
      title: 'Fleet',
      subtitle: `${plural(s.trucks.length, 'truck')} and ${plural(s.trailers.length, 'trailer')} · availability, maintenance and renewals`,
      actions: html`<button type="button" class="btn ghost" data-act="maint">${ic('wrench')}<span>Record maintenance</span></button>
        <button type="button" class="btn" data-act="add-trailer">${ic('plus')}<span>Add trailer</span></button>
        <button type="button" class="btn primary" data-act="add-truck">${ic('plus')}<span>Add truck</span></button>`,
    })}
    <div class="grid k4">
      ${kpi({ label: 'Available', value: `${tc.available} trucks`, sub: `${plural(rc.available, 'trailer')} available`, iconName: 'check' })}
      ${kpi({ label: 'On load', value: `${tc.onLoad} trucks`, sub: `${plural(rc.onLoad, 'trailer')} on loads`, iconName: 'route', tone: 'blue' })}
      ${kpi({ label: 'In shop', value: `${tc.inShop} trucks`, sub: `${plural(rc.inShop, 'trailer')} in shop`, iconName: 'wrench', tone: 'amber' })}
      ${kpi({ label: 'Out of service', value: `${tc.oos} trucks`, sub: `${plural(rc.oos, 'trailer')} out of service`, iconName: 'alert', tone: 'red' })}
    </div>
    <div class="card mt">${tabs(tabList, local.tab)}<div id="fl-tab"></div></div>
  </div>`);
  const root = el.firstElementChild;
  const box = root.querySelector('#fl-tab');
  if (local.tab === 'trucks') trucksTab(box);
  else if (local.tab === 'trailers') trailersTab(box);
  else if (local.tab === 'maintenance') maintenanceTab(box);
  else remindersTab(box);
  bindActions(root, el);
}

// ---------- detail pages
function currentLoadCard(kind, u) {
  const l = store.activeLoadFor(kind, u.id);
  if (!l) {
    const msg = u.status === 'Active' ? `No active load. This ${kind} is available for dispatch.` : `This ${kind} is ${u.status.toLowerCase()} and cannot be dispatched.`;
    return html`<div class="card"><div class="card-head"><h3>Current load</h3>${availability(kind, u).cell}</div>${empty(msg, kind === 'truck' ? 'truck' : 'loads')}
      ${u.status === 'Active' ? html`<div class="card-foot"><a class="btn sm" href="#/dispatch">${ic('dispatch')}<span>Open Dispatch Center</span></a></div>` : ''}</div>`;
  }
  const d = l.driverId ? store.driver(l.driverId) : null;
  const b = store.broker(l.brokerId);
  const tr = l.trailerId ? store.trailer(l.trailerId) : null;
  const tk = l.truckId ? store.truck(l.truckId) : null;
  return html`<div class="card"><div class="card-head"><h3>Current load</h3><span class="row" style="gap:8px"><a class="strong" href="#/loads/${l.id}">${l.number}</a>${badge(l.status)}</span></div>
    <div class="card-body">${lane(l)}
      <dl class="kv mt">
        <dt>Customer</dt><dd>${b ? b.name : '—'}</dd>
        <dt>Driver</dt><dd>${d ? html`<a href="#/drivers/${d.id}">${d.name}</a>` : '—'}</dd>
        ${kind === 'truck' ? html`<dt>Trailer</dt><dd>${tr ? html`<a href="#/fleet/trailer/${tr.id}">${tr.unit}</a>` : '—'}</dd>` : html`<dt>Truck</dt><dd>${tk ? html`<a href="#/fleet/truck/${tk.id}">Truck ${tk.unit}</a>` : '—'}</dd>`}
        <dt>Pickup</dt><dd>${fmt.date(l.pickup.date)} ${l.pickup.time} · ${l.pickup.facility}</dd>
        <dt>Delivery</dt><dd>${fmt.date(l.delivery.date)} ${l.delivery.time} · ${l.delivery.facility}</dd>
      </dl></div>
    <div class="card-foot"><a class="btn sm" href="#/loads/${l.id}">Open load</a></div></div>`;
}
function loadsTable(container, key, loads) {
  dataTable(container, {
    key, rows: loads, pageSize: 6, rowHref: (l) => `#/loads/${l.id}`, defaultSort: { key: 'date', dir: -1 }, empty: 'No loads hauled yet.',
    columns: [
      { key: 'num', label: 'Load', sort: (l) => l.number, render: (l) => html`<a class="cell-main" href="#/loads/${l.id}">${l.number}</a>` },
      { key: 'lane', label: 'Lane', render: (l) => lane(l, true) },
      { key: 'date', label: 'Pickup', sort: (l) => l.pickup.date, render: (l) => fmt.date(l.pickup.date) },
      { key: 'driver', label: 'Driver', render: (l) => (l.driverId ? store.driver(l.driverId)?.name || '—' : '—') },
      { key: 'status', label: 'Status', sort: (l) => l.status, render: (l) => badge(l.status) },
      { key: 'miles', label: 'Miles', align: 'right', sort: (l) => l.miles, render: (l) => fmt.num(l.miles) },
      { key: 'rev', label: 'Revenue', align: 'right', sort: (l) => store.loadRevenue(l), render: (l) => fmt.money(store.loadRevenue(l)) },
    ],
  });
}
function maintTable(container, key, recs) {
  dataTable(container, {
    key, rows: recs, pageSize: 6, defaultSort: { key: 'date', dir: -1 }, empty: 'No maintenance recorded.',
    columns: [
      { key: 'date', label: 'Date', sort: (m) => m.date, render: (m) => fmt.dateLong(m.date) },
      { key: 'type', label: 'Service', sort: (m) => m.type, render: (m) => html`<div>${m.type}</div>${m.notes ? html`<div class="cell-sub">${m.notes}</div>` : ''}` },
      { key: 'odo', label: 'Odometer', align: 'right', sort: (m) => m.odometer, render: (m) => (m.odometer ? fmt.miles(m.odometer) : '—') },
      { key: 'vendor', label: 'Vendor', render: (m) => m.vendor || '—' },
      { key: 'cost', label: 'Cost', align: 'right', sort: (m) => m.cost, render: (m) => (m.cost ? fmt.money(m.cost, true) : '—') },
    ],
  });
}

function renderTruck(el, id) {
  const t = store.truck(id);
  if (!t) { notFound(el, 'truck'); return; }
  const s = store.state;
  const today = store.today();
  const from90 = addDays(today, -90);
  const drv = driverOfTruck(t);
  const loads = s.loads.filter((l) => l.truckId === t.id);
  const maint = s.maintenance.filter((m) => m.unitType === 'Truck' && m.unitId === t.id);
  const maintCost = sum(maint, (m) => m.cost);
  const comp = itemsFor('Truck', t.id);
  const sv = service(t);
  const fuel = s.expenses.filter((e) => e.category === 'Fuel' && e.truckId === t.id && e.date >= from90);
  const gallons = sum(fuel, (e) => e.gallons);
  const fuelSpend = sum(fuel, (e) => e.amount);
  const ppg = gallons ? fuelSpend / gallons : 0;
  const miles90 = sum(loads.filter((l) => [...DONE, 'In transit'].includes(l.status) && l.pickup.date >= from90), (l) => l.miles + (l.deadhead || 0));
  const rev90 = sum(loads.filter((l) => DONE.includes(l.status) && l.delivery.date >= from90), (l) => store.loadRevenue(l));
  const ws = store.weekStart(today);
  const weeks = Array.from({ length: 8 }, (_, i) => {
    const from = addDays(ws, -7 * (7 - i)); const to = addDays(from, 6);
    return { label: fmt.date(from), value: sum(fuel.filter((e) => e.date >= from && e.date <= to), (e) => e.amount) };
  });

  el.innerHTML = String(html`<div class="view-root">
    ${crumbs(`Truck ${t.unit}`)}
    ${pageHeader({
      title: `Truck ${t.unit}`,
      subtitle: `${t.year} ${t.make} ${t.model}${drv ? ` · driven by ${drv.name}` : ' · no assigned driver'}`,
      actions: html`${badge(t.status)}
        <button type="button" class="btn ghost" data-act="status" data-kind="truck" data-id="${t.id}">Set status</button>
        <button type="button" class="btn" data-act="maint" data-type="Truck" data-id="${t.id}">${ic('wrench')}<span>Record maintenance</span></button>
        <button type="button" class="btn primary" data-act="edit-truck" data-id="${t.id}">${ic('edit')}<span>Edit truck</span></button>`,
    })}
    <div class="grid k4">
      ${kpi({ label: 'Odometer', value: fmt.miles(t.odometer), sub: `PM every ${fmt.miles(t.serviceIntervalMiles)}`, iconName: 'route' })}
      ${kpi({ label: 'Next preventive maintenance', value: sv.remain < 0 ? 'Overdue' : fmt.miles(sv.remain), sub: sv.text, iconName: 'wrench', tone: sv.tone === 'teal' ? '' : sv.tone })}
      ${kpi({ label: 'Revenue (90 days)', value: fmt.money(rev90), sub: `${fmt.miles(miles90)} driven`, iconName: 'money', tone: 'navy' })}
      ${kpi({ label: 'Maintenance cost', value: fmt.money(maintCost), sub: `${maint.length} record${maint.length === 1 ? '' : 's'} on file`, iconName: 'invoice', tone: 'violet' })}
    </div>
    <div class="grid c-main mt">
      <div class="stack">
        ${currentLoadCard('truck', t)}
        <div class="card"><div class="card-head"><h3>Recent loads</h3><span class="sub">${loads.length} total</span></div><div id="tk-loads"></div></div>
        <div class="card"><div class="card-head"><h3>Maintenance history</h3><span class="sub">Total ${fmt.money(maintCost, true)}</span></div><div id="tk-maint"></div></div>
      </div>
      <div class="stack">
        <div class="card"><div class="card-head"><h3>Profile</h3></div><div class="card-body"><dl class="kv">
          <dt>Unit</dt><dd>${t.unit}</dd>
          <dt>Year / make</dt><dd>${t.year} ${t.make}</dd>
          <dt>Model</dt><dd>${t.model}</dd>
          <dt>Status</dt><dd>${badge(t.status)}</dd>
          <dt>Availability</dt><dd>${availability('truck', t).cell}</dd>
          <dt>Driver</dt><dd>${drv ? html`<a href="#/drivers/${drv.id}">${drv.name}</a>` : 'Unassigned'}</dd>
          <dt>Last PM at</dt><dd>${fmt.miles(t.lastServiceMiles)}</dd>
          <dt>Service progress</dt><dd>${serviceCell(t)}</dd>
        </dl></div></div>
        <div class="card"><div class="card-head"><h3>Registration, insurance and inspection</h3></div>${complianceList(comp)}</div>
        <div class="card"><div class="card-head"><h3>${ic('fuel')} Fuel</h3><span class="sub">Last 90 days</span></div><div class="card-body">
          <div class="stat-row">
            <div class="stat-mini"><span>Average MPG</span><strong>${Number(t.mpg).toFixed(1)}</strong></div>
            <div class="stat-mini"><span>Fuel cost / mile</span><strong>${t.mpg && ppg ? fmt.money(ppg / t.mpg, true) : '—'}</strong></div>
            <div class="stat-mini"><span>Gallons</span><strong>${fmt.num(gallons)}</strong></div>
            <div class="stat-mini"><span>Fuel spend</span><strong>${fmt.money(fuelSpend)}</strong></div>
          </div>
          <p class="muted small mt-sm">Average price ${ppg ? `${fmt.money(ppg, true)}/gal` : 'not available'} from ${fuel.length} fuel purchase${fuel.length === 1 ? '' : 's'}. MPG is the engine average (simulated telematics).</p>
          <div id="tk-fuel" class="mt-sm"></div>
        </div></div>
      </div>
    </div></div>`);
  const root = el.firstElementChild;
  loadsTable(root.querySelector('#tk-loads'), `truck-loads-${t.id}`, loads);
  maintTable(root.querySelector('#tk-maint'), `truck-maint-${t.id}`, maint);
  charts.bars(root.querySelector('#tk-fuel'), { labels: weeks.map((w) => w.label), series: [{ name: 'Fuel spend', values: weeks.map((w) => w.value) }], height: 180 });
  bindActions(root, el);
}

function renderTrailer(el, id) {
  const r = store.trailer(id);
  if (!r) { notFound(el, 'trailer'); return; }
  const s = store.state;
  const from90 = addDays(store.today(), -90);
  const loads = s.loads.filter((l) => l.trailerId === r.id);
  const maint = s.maintenance.filter((m) => m.unitType === 'Trailer' && m.unitId === r.id);
  const maintCost = sum(maint, (m) => m.cost);
  const comp = itemsFor('Trailer', r.id);
  const issues = comp.filter((c) => store.complianceStatus(c) !== 'Valid').length;
  const recent = loads.filter((l) => DONE.includes(l.status) && l.delivery.date >= from90);
  el.innerHTML = String(html`<div class="view-root">
    ${crumbs(`Trailer ${r.unit}`)}
    ${pageHeader({
      title: `Trailer ${r.unit}`,
      subtitle: `${r.year} ${r.type} · ${r.length} ft`,
      actions: html`${badge(r.status)}
        <button type="button" class="btn ghost" data-act="status" data-kind="trailer" data-id="${r.id}">Set status</button>
        <button type="button" class="btn" data-act="maint" data-type="Trailer" data-id="${r.id}">${ic('wrench')}<span>Record maintenance</span></button>
        <button type="button" class="btn primary" data-act="edit-trailer" data-id="${r.id}">${ic('edit')}<span>Edit trailer</span></button>`,
    })}
    <div class="grid k4">
      ${kpi({ label: 'Loads (90 days)', value: fmt.num(recent.length), sub: `${loads.length} loads all time`, iconName: 'loads' })}
      ${kpi({ label: 'Revenue (90 days)', value: fmt.money(sum(recent, (l) => store.loadRevenue(l))), sub: `${fmt.miles(sum(recent, (l) => l.miles))} loaded`, iconName: 'money', tone: 'navy' })}
      ${kpi({ label: 'Maintenance cost', value: fmt.money(maintCost), sub: `${maint.length} record${maint.length === 1 ? '' : 's'}`, iconName: 'wrench', tone: 'violet' })}
      ${kpi({ label: 'Filings needing attention', value: fmt.num(issues), sub: `${comp.length} tracked`, iconName: 'shield', tone: issues ? 'red' : '' })}
    </div>
    <div class="grid c-main mt">
      <div class="stack">
        ${currentLoadCard('trailer', r)}
        <div class="card"><div class="card-head"><h3>Recent loads</h3><span class="sub">${loads.length} total</span></div><div id="tr-loads"></div></div>
        <div class="card"><div class="card-head"><h3>Maintenance history</h3><span class="sub">Total ${fmt.money(maintCost, true)}</span></div><div id="tr-maint"></div></div>
      </div>
      <div class="stack">
        <div class="card"><div class="card-head"><h3>Profile</h3></div><div class="card-body"><dl class="kv">
          <dt>Unit</dt><dd>${r.unit}</dd><dt>Type</dt><dd>${r.type}</dd><dt>Length</dt><dd>${r.length} ft</dd><dt>Year</dt><dd>${r.year}</dd>
          <dt>Status</dt><dd>${badge(r.status)}</dd><dt>Availability</dt><dd>${availability('trailer', r).cell}</dd>
        </dl></div></div>
        <div class="card"><div class="card-head"><h3>Registration and inspection</h3></div>${complianceList(comp)}</div>
      </div>
    </div></div>`);
  const root = el.firstElementChild;
  loadsTable(root.querySelector('#tr-loads'), `trailer-loads-${r.id}`, loads);
  maintTable(root.querySelector('#tr-maint'), `trailer-maint-${r.id}`, maint);
  bindActions(root, el);
}

export function render(el, { params = [] } = {}) {
  const [kind, id] = params;
  if (kind === 'truck' && id) renderTruck(el, id);
  else if (kind === 'trailer' && id) renderTrailer(el, id);
  else renderList(el);
}
