// Dispatch center: drag-and-drop board, table and weekly schedule views, with available
// drivers and trucks. Moving a card runs the same business action as the buttons.
import { store, ACTIVE_STATUSES } from '../store.js';
import { addDays } from '../data.js';
import { html, safe, ic, fmt, badge, kpi, dataTable, attempt, toast, avatar, empty } from '../ui.js';
import { lane, docChips, nextAction, runAction, openAssignDialog } from '../workflows.js';
import { openLoadForm } from './loads.js';

const local = { view: 'board', weekOffset: 0 };
const COLS = [
  { status: 'Booked', title: 'Unassigned', tone: 'slate' },
  { status: 'Assigned', title: 'Assigned', tone: 'violet' },
  { status: 'Dispatched', title: 'Dispatched', tone: 'blue' },
  { status: 'In transit', title: 'In transit', tone: 'teal' },
  { status: 'Delivered', title: 'Delivered (7 days)', tone: 'green' },
];
// Which action a drop into a column means, depending on where the card came from.
const MOVES = { 'Booked>Assigned': 'assign', 'Assigned>Dispatched': 'dispatch', 'Dispatched>In transit': 'pickup', 'In transit>Delivered': 'deliver', 'Assigned>Booked': 'unassign', 'Dispatched>Booked': 'unassign' };

export function render(el) {
  const s = store.state;
  const t = store.today();
  const loads = s.loads.filter((l) => ['Booked', ...ACTIVE_STATUSES].includes(l.status) || (l.status === 'Delivered' && l.delivery.date >= addDays(t, -7)));
  const availDrivers = s.drivers.filter((d) => store.driverAvailable(d));
  const availTrucks = s.trucks.filter((x) => store.truckAvailable(x));
  const m = store.metrics();

  el.innerHTML = String(html`
    <header class="page-head">
      <div><h1>Dispatch center</h1><p class="muted">Assign, dispatch and track loads. Drag a card to the next column or use its button.</p></div>
      <div class="page-actions">
        <div class="btn-group" role="group" aria-label="View">
          <button data-view="board" class="${local.view === 'board' ? 'active' : ''}">${ic('board')} Board</button>
          <button data-view="table" class="${local.view === 'table' ? 'active' : ''}">${ic('list')} Table</button>
          <button data-view="schedule" class="${local.view === 'schedule' ? 'active' : ''}">${ic('calendar')} Schedule</button>
        </div>
        <button class="btn primary" data-act="new">${ic('plus')} New load</button>
      </div>
    </header>
    <section class="grid k4 mb">
      ${kpi({ label: 'Unassigned loads', value: String(m.unassigned), sub: `${s.loads.filter((l) => l.status === 'Booked' && l.pickup.date <= addDays(t, 2)).length} pick up within 2 days`, iconName: 'alert', tone: m.unassigned ? 'amber' : '' })}
      ${kpi({ label: 'On the road', value: String(m.activeLoads), sub: `${m.inTransit} in transit`, iconName: 'route', tone: 'blue' })}
      ${kpi({ label: 'Drivers available', value: String(availDrivers.length), sub: `of ${m.activeDrivers} active`, iconName: 'driver', tone: 'violet' })}
      ${kpi({ label: 'Trucks available', value: String(availTrucks.length), sub: `of ${m.totalTrucks} in the fleet`, iconName: 'truck' })}
    </section>
    <div class="grid" style="grid-template-columns:minmax(0,1fr) 290px" id="dgrid">
      <div id="main"></div>
      <aside class="stack">
        <div class="card">
          <div class="card-head"><h3>Available drivers</h3><span class="tab-count">${availDrivers.length}</span></div>
          ${availDrivers.length ? html`<ul class="list equip-list">${availDrivers.map((d) => { const tr = store.truck(d.truckId); const last = s.loads.filter((l) => l.driverId === d.id && ['Delivered', 'Invoiced', 'Paid'].includes(l.status)).sort((a, b) => b.delivery.date.localeCompare(a.delivery.date))[0];
            return html`<li>${avatar(d.name, 'sm')}<div class="grow"><a class="row-link strong small" href="#/drivers/${d.id}">${d.name}</a><div class="xsmall muted">${tr ? `Truck ${tr.unit}${tr.status !== 'Active' ? ` (${tr.status.toLowerCase()})` : ''}` : 'No truck'} · last in ${last ? last.delivery.city : d.homeBase}</div></div></li>`; })}</ul>` : empty('Every active driver is on a load.')}
        </div>
        <div class="card">
          <div class="card-head"><h3>Available trucks</h3><span class="tab-count">${availTrucks.length}</span></div>
          <ul class="list equip-list">${s.trucks.map((x) => { const busy = store.activeLoadFor('truck', x.id); return html`<li><span class="dot tone-${x.status !== 'Active' ? 'red' : busy ? 'blue' : 'green'}"></span><div class="grow small"><a class="row-link strong" href="#/fleet/truck/${x.id}">Truck ${x.unit}</a> <span class="muted">· ${x.make}</span></div><span class="xsmall muted">${x.status !== 'Active' ? x.status : busy ? busy.number : 'Available'}</span></li>`; })}</ul>
        </div>
      </aside>
    </div>`);

  const main = el.querySelector('#main');
  if (window.innerWidth < 1100) el.querySelector('#dgrid').style.gridTemplateColumns = 'minmax(0,1fr)';
  if (local.view === 'board') board(main, loads);
  else if (local.view === 'table') table(main, loads);
  else schedule(main);

  el.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => { local.view = b.dataset.view; render(el); }));
  el.querySelector('[data-act="new"]').addEventListener('click', () => openLoadForm());
}

function card(l) {
  const d = store.driver(l.driverId); const tr = store.truck(l.truckId); const n = nextAction(l);
  const late = l.status === 'Booked' && l.pickup.date <= store.today();
  return html`<article class="bcard" draggable="true" data-id="${l.id}" aria-label="${l.number}">
    <div class="bcard-top"><a href="#/loads/${l.id}" draggable="false">${l.number}</a>${late ? badge('Pickup today', 'red') : docChips(l)}</div>
    <div class="small">${lane(l, true)}</div>
    <div class="bcard-meta"><span>${ic('calendar')}${fmt.date(l.pickup.date)} ${l.pickup.time} → ${fmt.date(l.delivery.date)}</span><span>${ic('route')}${fmt.num(l.miles)} mi</span><span>${ic('money')}${fmt.money(store.loadRevenue(l))}</span></div>
    <div class="bcard-meta">${d ? html`<span>${ic('driver')}${d.name}</span><span>${ic('truck')}${tr?.unit || '—'}</span>` : html`<span>${store.broker(l.brokerId)?.name}</span>`}</div>
    ${n && l.status !== 'Delivered' ? html`<div class="bcard-actions"><button class="btn xs ${l.status === 'Booked' ? 'primary' : ''}" data-run="${n.act}" data-id="${l.id}">${n.label}</button></div>` : n ? html`<div class="bcard-actions"><button class="btn xs" data-run="${n.act}" data-id="${l.id}">${n.label}</button></div>` : ''}
  </article>`;
}

function board(main, loads) {
  main.innerHTML = String(html`<div class="board">${COLS.map((c) => { const list = loads.filter((l) => l.status === c.status).sort((a, b) => a.pickup.date.localeCompare(b.pickup.date));
    return html`<section class="board-col" data-col="${c.status}"><div class="board-col-head"><span class="dot tone-${c.tone}"></span>${c.title}<span class="count">${list.length}</span></div><div class="board-col-body">${list.length ? list.map(card) : html`<p class="muted small" style="text-align:center;padding:16px 4px">No loads</p>`}</div></section>`; })}</div>`);
  wireRun(main);
  let dragId = null;
  main.querySelectorAll('.bcard').forEach((c) => {
    c.addEventListener('dragstart', (e) => { dragId = c.dataset.id; c.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragId); });
    c.addEventListener('dragend', () => { c.classList.remove('dragging'); main.querySelectorAll('.board-col').forEach((x) => x.classList.remove('drop')); });
  });
  main.querySelectorAll('.board-col').forEach((col) => {
    col.addEventListener('dragover', (e) => { e.preventDefault(); col.classList.add('drop'); });
    col.addEventListener('dragleave', (e) => { if (!col.contains(e.relatedTarget)) col.classList.remove('drop'); });
    col.addEventListener('drop', (e) => {
      e.preventDefault(); col.classList.remove('drop');
      const l = store.load(e.dataTransfer.getData('text/plain') || dragId); if (!l) return;
      const to = col.dataset.col; if (to === l.status) return;
      const act = MOVES[`${l.status}>${to}`];
      if (!act) { toast(`A load can't move from ${l.status} to ${to === 'Booked' ? 'Unassigned' : to} directly. Use the next step on the card.`, 'error'); return; }
      if (act === 'unassign') attempt(() => store.unassignLoad(l.id), `${l.number} unassigned`);
      else runAction(l, act);
    });
  });
}

function table(main, loads) {
  dataTable(main, {
    key: 'dispatch', rows: loads, pageSize: 20, defaultSort: { key: 'pickup', dir: 1 },
    search: (l) => `${l.number} ${l.pickup.city} ${l.delivery.city} ${store.driver(l.driverId)?.name || ''} ${store.broker(l.brokerId)?.name}`,
    filters: [{ key: 'st', label: 'Status', options: ['Booked', 'Assigned', 'Dispatched', 'In transit', 'Delivered'], value: (l) => l.status }],
    rowHref: (l) => `#/loads/${l.id}`,
    columns: [
      { key: 'number', label: 'Load', sort: (l) => l.number, render: (l) => html`<span class="cell-main">${l.number}</span>` },
      { key: 'pickup', label: 'Route', sort: (l) => l.pickup.date, render: (l) => lane(l) },
      { key: 'driver', label: 'Driver / truck', sort: (l) => store.driver(l.driverId)?.name || '', render: (l) => (l.driverId ? html`${store.driver(l.driverId)?.name}<div class="cell-sub">Truck ${store.truck(l.truckId)?.unit}</div>` : html`<button class="btn xs primary" data-run="assign" data-id="${l.id}">Assign</button>`) },
      { key: 'docs', label: 'Docs', render: (l) => docChips(l) },
      { key: 'status', label: 'Status', sort: (l) => l.status, render: (l) => badge(l.status) },
      { key: 'next', label: 'Next step', render: (l) => { const n = nextAction(l); return n && l.driverId ? html`<button class="btn xs" data-run="${n.act}" data-id="${l.id}">${n.label}</button>` : ''; } },
    ],
  });
  wireRun(main);
}

function schedule(main) {
  const s = store.state;
  const start = addDays(store.weekStart(store.today()), local.weekOffset * 7);
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const drivers = s.drivers.filter((d) => d.status === 'Active');
  const loadsOn = (d, day) => s.loads.filter((l) => l.driverId === d.id && l.status !== 'Cancelled' && l.pickup.date <= day && l.delivery.date >= day);
  const tone = { Assigned: 'violet', Dispatched: 'blue', 'In transit': 'teal', Delivered: 'green', Invoiced: 'amber', Paid: 'navy' };
  main.innerHTML = String(html`<div class="card">
    <div class="card-head"><h3>Driver schedule <span class="sub">${fmt.dateLong(days[0])} – ${fmt.dateLong(days[6])}</span></h3>
      <div class="row"><button class="btn sm" data-week="-1" aria-label="Previous week">${ic('chevronLeft')}</button><button class="btn sm" data-week="0">This week</button><button class="btn sm" data-week="1" aria-label="Next week">${ic('chevronRight')}</button></div></div>
    <div class="table-wrap"><table class="table compact" style="min-width:820px"><thead><tr><th>Driver</th>${days.map((d) => html`<th style="${d === store.today() ? 'color:var(--accent-text)' : ''}">${new Date(d + 'T12:00').toLocaleDateString('en-US', { weekday: 'short' })} ${fmt.date(d)}</th>`)}</tr></thead>
    <tbody>${drivers.map((d) => html`<tr><td class="nowrap"><a class="strong" href="#/drivers/${d.id}">${d.name}</a><div class="cell-sub">Truck ${store.truck(d.truckId)?.unit || '—'}</div></td>${days.map((day) => { const ls = loadsOn(d, day);
      return html`<td style="min-width:96px">${ls.length ? ls.map((l) => html`<a class="badge plain tone-${tone[l.status] || 'slate'}" href="#/loads/${l.id}" title="${l.pickup.city} → ${l.delivery.city} (${l.status})" style="margin:1px 0">${l.number.replace(/^[A-Z]+-/, '#')} ${day === l.pickup.date ? '↑' : day === l.delivery.date ? '↓' : '→'}</a>`) : html`<span class="muted xsmall">—</span>`}</td>`; })}</tr>`)}</tbody></table></div>
    <div class="card-foot" style="justify-content:flex-start"><span class="legend-row"><span>↑ pickup</span><span>→ on the road</span><span>↓ delivery</span><span>${badge('Assigned')} ${badge('In transit')} ${badge('Delivered')}</span></span></div>
  </div>`);
  main.querySelectorAll('[data-week]').forEach((b) => b.addEventListener('click', () => { const v = Number(b.dataset.week); local.weekOffset = v === 0 ? 0 : local.weekOffset + v; schedule(main); }));
}

function wireRun(root) {
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-run]'); if (!b) return;
    e.preventDefault(); e.stopPropagation();
    const l = store.load(b.dataset.id); if (!l) return;
    if (b.dataset.run === 'assign') openAssignDialog(l.id); else runAction(l, b.dataset.run);
  });
}
export { safe };
