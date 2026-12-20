// Drivers (#/drivers, #/drivers/<id>): directory, add/edit, and a driver profile with
// performance, documents, advances and a simulated driver-app chat (nothing is ever sent).
import { store } from '../store.js';
import { html, ic, fmt, badge, pageHeader, kpi, dataTable, modal, toast, attempt, on, formValues, field, options, empty, avatar } from '../ui.js';
import * as charts from '../charts.js';
import { addDays } from '../data.js';
import { lane } from '../workflows.js';
import { openRenewDialog, complianceList, worstStatus, itemsFor } from './compliance.js';

const DONE = ['Delivered', 'Invoiced', 'Paid'];
const DRIVER_STATUSES = ['Active', 'On leave', 'Inactive'];
const DRIVER_TYPES = ['Company driver', 'Owner-operator'];
const QUICK = ['What is your ETA?', 'Please upload the signed POD.', 'Call dispatch when you can.'];
const RATE_TEXT = {
  percent: ['Pay rate (%)', 'Percent of load revenue, e.g. 28'],
  mile: ['Pay rate ($ per mile)', 'Loaded miles rate, e.g. 0.62'],
};

let local = { drafts: {}, focusChat: false };

// ---------- helpers
const sum = (arr, f) => arr.reduce((s, x) => s + (Number(f(x)) || 0), 0);
const firstName = (d) => String(d.name).split(' ')[0];
function unreadFor(id) { return store.state.messages.filter((m) => m.driverId === id && m.from === 'driver' && !m.read).length; }
function current(d) {
  if (d.status !== 'Active') return { key: 'Unavailable', cell: badge(d.status) };
  const l = store.activeLoadFor('driver', d.id);
  if (l) return { key: 'On load', load: l, cell: html`<span class="row" style="gap:6px">${badge('On load')}<a class="strong" href="#/loads/${l.id}">${l.number}</a></span>` };
  return { key: 'Available', cell: badge('Available') };
}
function docStatus(d) { return worstStatus(itemsFor('Driver', d.id)); }

// ---------- dialogs
export function openDriverForm(id) {
  const s = store.state;
  const d = id ? store.driver(id) : null;
  const payType = d?.payType || 'percent';
  const shownRate = d ? (d.payType === 'percent' ? +(d.payRate * 100).toFixed(1) : Number(d.payRate).toFixed(2)) : 28;
  const truckOpts = s.trucks
    .filter((t) => { const owner = s.drivers.find((x) => x.truckId === t.id); return !owner || (d && owner.id === d.id); })
    .map((t) => [t.id, `Truck ${t.unit} · ${t.make} ${t.model}${t.status !== 'Active' ? ` (${t.status})` : ''}`]);
  modal({
    title: d ? `Edit ${d.name}` : 'Add driver',
    subtitle: d ? `${d.type} · hired ${fmt.dateLong(d.hireDate)}` : 'New driver profile (fictional data only)',
    size: 'md',
    body: html`<form class="form-grid" autocomplete="off">
      <div class="form-section">${ic('driver')} Driver</div>
      ${field('Full name', html`<input class="input" name="name" value="${d?.name || ''}" placeholder="First and last name" required>`, '', 'full')}
      ${field('Driver type', html`<select class="select" name="type">${options(DRIVER_TYPES, d?.type || 'Company driver')}</select>`)}
      ${field('Status', html`<select class="select" name="status">${options(DRIVER_STATUSES, d?.status || 'Active')}</select>`)}
      ${field('Phone', html`<input class="input" type="tel" name="phone" value="${d?.phone || ''}" placeholder="(214) 555-0100">`)}
      ${field('E-mail', html`<input class="input" type="email" name="email" value="${d?.email || ''}" placeholder="name@example.com">`)}
      ${field('Home base', html`<input class="input" name="homeBase" value="${d?.homeBase || 'Dallas, TX'}">`)}
      ${field('Assigned truck', html`<select class="select" name="truckId">${options(truckOpts, d?.truckId || '', 'No truck assigned')}</select>`, 'Only trucks without another driver are listed')}
      <div class="form-section">${ic('money')} Pay</div>
      ${field('Pay type', html`<select class="select" name="payType">${options([['percent', 'Percent of load revenue'], ['mile', 'Per loaded mile']], payType)}</select>`)}
      ${field(RATE_TEXT[payType][0], html`<input class="input" type="number" name="payRate" min="0" step="0.01" value="${shownRate}" required>`, RATE_TEXT[payType][1])}
    </form>`,
    onMount: (m) => {
      const pt = m.querySelector('[name="payType"]'); const pr = m.querySelector('[name="payRate"]');
      const box = pr.closest('.field');
      pt.addEventListener('change', () => {
        const t = RATE_TEXT[pt.value] || RATE_TEXT.percent;
        box.querySelector('.field-label').textContent = t[0];
        const hint = box.querySelector('.field-hint'); if (hint) hint.textContent = t[1];
        pr.value = pt.value === 'mile' ? '0.60' : '28';
      });
    },
    actions: [
      { label: 'Cancel' },
      { label: d ? 'Save changes' : 'Add driver', kind: 'primary', onClick: (m) => {
        const v = formValues(m.querySelector('form'));
        const rate = Number(v.payRate);
        if (v.payType === 'percent' && !(rate > 0 && rate <= 100)) { toast('Enter a percentage between 1 and 100, e.g. 28.', 'error'); return false; }
        if (v.payType === 'mile' && !(rate > 0 && rate < 5)) { toast('Enter a per-mile rate such as 0.62.', 'error'); return false; }
        if (v.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.email)) { toast('Enter a valid e-mail address.', 'error'); return false; }
        const data = {
          name: v.name, type: v.type, status: v.status, phone: v.phone, email: v.email, homeBase: v.homeBase || 'Dallas, TX',
          truckId: v.truckId || null, payType: v.payType === 'mile' ? 'mile' : 'percent',
          payRate: v.payType === 'mile' ? Math.round(rate * 100) / 100 : Math.round(rate * 10) / 1000,
        };
        if (d) data.id = d.id;
        if (!attempt(() => store.upsertDriver(data), d ? `${data.name} updated` : `${data.name} added to drivers`)) return false;
        return undefined;
      } },
    ],
  });
}
function openAdvanceDialog(d) {
  modal({
    title: 'Record advance',
    subtitle: `${d.name} · deducted on the next settlement`,
    size: 'sm',
    body: html`<form class="stack" autocomplete="off">
      ${field('Amount ($)', html`<input class="input" type="number" name="amount" min="1" step="0.01" placeholder="200.00" required>`)}
      ${field('Reason', html`<select class="select" name="note">${options(['Fuel advance', 'Cash advance', 'Lumper advance', 'Repair advance'], 'Fuel advance')}</select>`)}
      <div class="notice">${ic('info')}<span>Recorded in this demo only. No money is transferred (simulated).</span></div>
    </form>`,
    actions: [
      { label: 'Cancel' },
      { label: 'Record advance', kind: 'primary', onClick: (m) => {
        const v = formValues(m.querySelector('form'));
        if (!attempt(() => store.addAdvance(d.id, v.amount, v.note), `Advance of ${fmt.money(v.amount, true)} recorded for ${d.name} (simulated, no money moved)`)) return false;
        return undefined;
      } },
    ],
  });
}

// ---------- directory
function renderList(el, navigate) {
  const s = store.state;
  const active = s.drivers.filter((d) => d.status === 'Active');
  const onLoad = active.filter((d) => store.activeLoadFor('driver', d.id)).length;
  const docIssues = s.drivers.filter((d) => { const w = docStatus(d); return w && w !== 'Valid'; }).length;
  const unreadTotal = s.messages.filter((m) => m.from === 'driver' && !m.read).length;
  el.innerHTML = String(html`<div class="view-root">
    ${pageHeader({
      title: 'Drivers',
      subtitle: `${s.drivers.length} drivers · pay, assignments, documents and messages`,
      actions: html`<button type="button" class="btn primary" data-act="add">${ic('plus')}<span>Add driver</span></button>`,
    })}
    <div class="grid k4">
      ${kpi({ label: 'Active drivers', value: fmt.num(active.length), sub: `${s.drivers.length - active.length} on leave or inactive`, iconName: 'driver' })}
      ${kpi({ label: 'On a load', value: fmt.num(onLoad), sub: 'Assigned, dispatched or in transit', iconName: 'route', tone: 'blue' })}
      ${kpi({ label: 'Available now', value: fmt.num(active.length - onLoad), sub: 'Ready for dispatch', iconName: 'check', tone: 'navy' })}
      ${kpi({ label: 'Document alerts', value: fmt.num(docIssues), sub: `${unreadTotal} unread message${unreadTotal === 1 ? '' : 's'}`, iconName: 'shield', tone: docIssues ? 'amber' : '', href: '#/compliance' })}
    </div>
    <div class="card mt"><div id="drv-t"></div></div>
  </div>`);
  const root = el.firstElementChild;
  dataTable(root.querySelector('#drv-t'), {
    key: 'drivers', rows: s.drivers, rowHref: (d) => `#/drivers/${d.id}`,
    search: (d) => `${d.name} ${d.phone} ${d.email} ${d.homeBase} ${d.truckId ? `truck ${store.truck(d.truckId)?.unit || ''}` : ''}`, searchPlaceholder: 'Search name, phone, truck',
    filters: [
      { key: 'status', label: 'Status', options: DRIVER_STATUSES, value: (d) => d.status },
      { key: 'type', label: 'Type', options: DRIVER_TYPES, value: (d) => d.type },
      { key: 'avail', label: 'Availability', options: ['Available', 'On load', 'Unavailable'], value: (d) => current(d).key },
      { key: 'docs', label: 'Documents', options: ['Valid', 'Due soon', 'Expired', 'Missing'], value: (d) => docStatus(d) || '' },
    ],
    defaultSort: { key: 'name', dir: 1 },
    columns: [
      { key: 'name', label: 'Driver', sort: (d) => d.name, render: (d) => html`<div class="row" style="gap:10px">${avatar(d.name, 'sm')}<div><a class="cell-main" href="#/drivers/${d.id}">${d.name}</a><div class="cell-sub">${d.phone}</div></div></div>` },
      { key: 'type', label: 'Type', sort: (d) => d.type, render: (d) => d.type },
      { key: 'pay', label: 'Pay', sort: (d) => `${d.payType}${d.payRate}`, render: (d) => store.payLabel(d) },
      { key: 'truck', label: 'Truck', sort: (d) => (d.truckId ? String(store.truck(d.truckId)?.unit || '').padStart(8, '0') : '~'), render: (d) => { const t = d.truckId ? store.truck(d.truckId) : null; return t ? html`<a href="#/fleet/truck/${t.id}">Truck ${t.unit}</a>` : html`<span class="muted">—</span>`; } },
      { key: 'cur', label: 'Current load', sort: (d) => current(d).key, render: (d) => current(d).cell },
      { key: 'docs', label: 'Documents', sort: (d) => docStatus(d) || '', render: (d) => { const w = docStatus(d); return w ? badge(w) : html`<span class="muted">None on file</span>`; } },
      { key: 'msg', label: 'Messages', align: 'right', sort: (d) => unreadFor(d.id), render: (d) => { const n = unreadFor(d.id); return n ? html`<span class="badge tone-blue">${n} unread</span>` : html`<span class="muted">—</span>`; } },
      { key: 'act', label: '', align: 'right', render: (d) => html`<span class="row" style="justify-content:flex-end;gap:2px">
        <button type="button" class="btn xs ghost" data-act="message" data-id="${d.id}" aria-label="Message ${d.name}" title="Message">${ic('message')}</button>
        <button type="button" class="btn xs ghost" data-act="edit" data-id="${d.id}" aria-label="Edit ${d.name}" title="Edit">${ic('edit')}</button></span>` },
    ],
  });
  on(root, 'click', '[data-act]', (e, b) => {
    const { act, id } = b.dataset;
    if (act === 'add') openDriverForm();
    else if (act === 'edit') openDriverForm(id);
    else if (act === 'message') { local.focusChat = true; navigate(`#/drivers/${id}`); }
  });
}

// ---------- profile
function renderProfile(el, id) {
  const d = store.driver(id);
  if (!d) {
    el.innerHTML = String(html`<div class="view-root"><nav class="crumbs"><a href="#/drivers">Drivers</a>${ic('chevronRight')}<span>Not found</span></nav>
      <div class="card">${empty('This driver was not found. It may have been removed when the demo was reset.', 'driver')}<div class="card-foot"><a class="btn" href="#/drivers">Back to drivers</a></div></div></div>`);
    return null;
  }
  const s = store.state;
  const today = store.today();
  const from30 = addDays(today, -30);
  const loads = s.loads.filter((l) => l.driverId === d.id);
  const done = loads.filter((l) => DONE.includes(l.status));
  const done30 = done.filter((l) => l.delivery.date >= from30 && l.delivery.date <= today);
  const rev30 = sum(done30, (l) => store.loadRevenue(l));
  const miles30 = sum(done30, (l) => l.miles);
  const pay30 = sum(done30, (l) => store.driverPay(d, l));
  const onTime = done.filter((l) => { const h = l.history.find((x) => x.status === 'Delivered'); return !h || String(h.at).slice(0, 10) <= l.delivery.date; }).length;
  const onTimePct = done.length ? onTime / done.length : null;
  const active = store.activeLoadFor('driver', d.id);
  const truck = d.truckId ? store.truck(d.truckId) : null;
  const comp = itemsFor('Driver', d.id);
  const worst = worstStatus(comp);
  const msgs = s.messages.filter((m) => m.driverId === d.id).sort((a, b) => String(a.at).localeCompare(String(b.at)));
  const unread = msgs.filter((m) => m.from === 'driver' && !m.read).length;
  const adv = s.advances.filter((a) => a.driverId === d.id).sort((a, b) => b.date.localeCompare(a.date));
  const openAdv = sum(adv.filter((a) => !a.recovered), (a) => a.amount);
  const ws = store.weekStart(today);
  const weeks = Array.from({ length: 8 }, (_, i) => {
    const from = addDays(ws, -7 * (7 - i)); const to = addDays(from, 6);
    return { label: fmt.date(from), value: sum(done.filter((l) => l.delivery.date >= from && l.delivery.date <= to), (l) => store.loadRevenue(l)) };
  });
  const ded = d.recurringDeductions || [];

  el.innerHTML = String(html`<div class="view-root">
    <nav class="crumbs" aria-label="Breadcrumb"><a href="#/drivers">Drivers</a>${ic('chevronRight')}<span>${d.name}</span></nav>
    <div class="card pad"><div class="profile-head">
      ${avatar(d.name, 'lg')}
      <div class="grow">
        <div class="row wrap" style="gap:8px"><h1>${d.name}</h1>${badge(d.status)}${badge(d.type === 'Owner-operator' ? 'Owner-operator' : 'Company driver', d.type === 'Owner-operator' ? 'violet' : 'slate')}${worst && worst !== 'Valid' ? badge(`Documents: ${worst}`, worst === 'Due soon' ? 'amber' : 'red') : ''}</div>
        <p class="muted small" style="margin:4px 0 0">${d.phone || 'No phone'} · ${d.email || 'No e-mail'} · ${d.homeBase || '—'} · ${store.payLabel(d)}</p>
      </div>
      <div class="page-actions">
        <button type="button" class="btn ghost" data-act="focus-chat">${ic('message')}<span>Message${unread ? ` (${unread})` : ''}</span></button>
        <button type="button" class="btn" data-act="advance">${ic('money')}<span>Record advance</span></button>
        <button type="button" class="btn primary" data-act="edit">${ic('edit')}<span>Edit driver</span></button>
      </div>
    </div></div>
    <div class="grid k5 mt">
      ${kpi({ label: 'Loads (30 days)', value: fmt.num(done30.length), sub: `${done.length} completed all time`, iconName: 'loads' })}
      ${kpi({ label: 'Revenue (30 days)', value: fmt.money(rev30), sub: miles30 ? `${fmt.money(rev30 / miles30, true)} per mile` : 'No delivered miles', iconName: 'money', tone: 'navy' })}
      ${kpi({ label: 'Miles (30 days)', value: fmt.num(miles30), sub: 'Loaded miles', iconName: 'route', tone: 'blue' })}
      ${kpi({ label: 'Driver pay earned', value: fmt.money(pay30), sub: `${store.payLabel(d)} · 30 days`, iconName: 'payroll', tone: 'violet' })}
      ${kpi({ label: 'On-time delivery', value: onTimePct == null ? '—' : fmt.pct(onTimePct), sub: `Rating ${Number(d.rating || 0).toFixed(1)} / 5`, iconName: 'clock', tone: 'amber' })}
    </div>
    <div class="grid c-main mt">
      <div class="stack">
        <div class="card"><div class="card-head"><h3>Current assignment</h3>${current(d).cell}</div>
          ${active ? html`<div class="card-body">
              <div class="row between wrap"><a class="strong" href="#/loads/${active.id}">${active.number}</a><span class="muted small">${store.broker(active.brokerId)?.name || ''}</span></div>
              <div class="mt-sm">${lane(active)}</div>
              <dl class="kv mt">
                <dt>Truck</dt><dd>${active.truckId ? html`<a href="#/fleet/truck/${active.truckId}">Truck ${store.truck(active.truckId)?.unit || ''}</a>` : '—'}</dd>
                <dt>Trailer</dt><dd>${active.trailerId ? html`<a href="#/fleet/trailer/${active.trailerId}">${store.trailer(active.trailerId)?.unit || ''}</a>` : '—'}</dd>
                <dt>Pickup</dt><dd>${fmt.date(active.pickup.date)} ${active.pickup.time} · ${active.pickup.facility}</dd>
                <dt>Delivery</dt><dd>${fmt.date(active.delivery.date)} ${active.delivery.time} · ${active.delivery.facility}</dd>
                <dt>Driver pay</dt><dd>${fmt.money(store.driverPay(d, active), true)}</dd>
              </dl></div>
              <div class="card-foot"><a class="btn sm" href="#/loads/${active.id}">Open load</a></div>`
            : html`${empty(d.status === 'Active' ? `${firstName(d)} is available${truck ? ` with truck ${truck.unit}` : ', but has no truck assigned'}.` : `${firstName(d)} is ${d.status.toLowerCase()}.`, 'driver')}
              ${d.status === 'Active' ? html`<div class="card-foot"><a class="btn sm" href="#/dispatch">${ic('dispatch')}<span>Open Dispatch Center</span></a></div>` : ''}`}
        </div>
        <div class="card"><div class="card-head"><h3>Weekly revenue</h3><span class="sub">Delivered loads, last 8 weeks</span></div><div class="card-body"><div id="drv-chart"></div></div></div>
        <div class="card"><div class="card-head"><h3>Assignment history</h3><span class="sub">${loads.length} load${loads.length === 1 ? '' : 's'}</span></div><div id="drv-loads"></div></div>
      </div>
      <div class="stack">
        <div class="card"><div class="card-head"><h3>Profile</h3></div><div class="card-body"><dl class="kv">
          <dt>Type</dt><dd>${d.type}</dd>
          <dt>Pay</dt><dd>${store.payLabel(d)}</dd>
          <dt>Truck</dt><dd>${truck ? html`<a href="#/fleet/truck/${truck.id}">Truck ${truck.unit}</a> <span class="muted small">${truck.make} ${truck.model}</span>` : 'None assigned'}</dd>
          <dt>Home base</dt><dd>${d.homeBase || '—'}</dd>
          <dt>Hire date</dt><dd>${fmt.dateLong(d.hireDate)}</dd>
          <dt>Phone</dt><dd>${d.phone || '—'}</dd>
          <dt>E-mail</dt><dd>${d.email || '—'}</dd>
          <dt>Recurring deductions</dt><dd>${ded.length ? ded.map((x, i) => html`${i ? ', ' : ''}${x.type} ${fmt.money(x.amount)}`) : 'None'}</dd>
        </dl></div></div>
        <div class="card"><div class="card-head"><h3>Documents and expirations</h3>${worst ? badge(worst) : ''}</div>${complianceList(comp)}</div>
        <div class="card" id="chat-card"><div class="card-head"><h3>${ic('message')} Messages</h3><span class="badge tone-slate plain">Simulated</span></div>
          <div class="notice" style="border-radius:0">${ic('info')}<span>Simulated driver-app chat. Messages are not sent to any phone; the driver's reply is simulated.</span></div>
          <div class="chat" id="chat" aria-live="polite">${msgs.length
            ? msgs.map((m) => html`<div class="bubble ${m.from === 'dispatch' ? 'me' : ''}">${m.text}<small>${m.from === 'dispatch' ? 'Dispatch' : firstName(d)} · ${fmt.dateTime(m.at)}</small></div>`)
            : html`<p class="muted small" style="margin:auto">No messages yet. Say hello to ${firstName(d)}.</p>`}</div>
          <div class="row wrap" style="gap:6px;padding:10px 12px 0">${QUICK.map((q) => html`<button type="button" class="chip" style="border:0;cursor:pointer;font:inherit;font-size:12px" data-act="quick" data-text="${q}">${q}</button>`)}</div>
          <form class="chat-form" id="chat-form" autocomplete="off"><input class="input" name="text" placeholder="Message ${firstName(d)}…" value="${local.drafts[d.id] || ''}" aria-label="Message text"><button class="btn primary" type="submit">Send</button></form>
        </div>
        <div class="card"><div class="card-head"><h3>Advances</h3><span class="sub">${openAdv ? `${fmt.money(openAdv, true)} open` : 'None open'}</span>
            <button type="button" class="btn sm" data-act="advance">${ic('plus')}<span>Record advance</span></button></div>
          ${adv.length ? html`<ul class="list">${adv.map((a) => html`<li><div class="grow"><div class="strong">${a.note || 'Advance'}</div><div class="muted small">${fmt.dateLong(a.date)}</div></div>
              <span class="strong tnum">${fmt.money(a.amount, true)}</span>${a.recovered ? badge('Recovered', 'green') : badge('Open')}</li>`)}</ul>`
            : empty('No advances recorded.', 'money')}
          <div class="card-foot" style="justify-content:flex-start"><span class="muted small">Open advances are deducted on the next settlement.</span></div>
        </div>
      </div>
    </div></div>`);

  const root = el.firstElementChild;
  charts.bars(root.querySelector('#drv-chart'), { labels: weeks.map((w) => w.label), series: [{ name: 'Revenue', values: weeks.map((w) => w.value) }], height: 220 });
  dataTable(root.querySelector('#drv-loads'), {
    key: `driver-loads-${d.id}`, rows: loads, pageSize: 8, rowHref: (l) => `#/loads/${l.id}`, defaultSort: { key: 'date', dir: -1 },
    search: (l) => `${l.number} ${l.pickup.city} ${l.delivery.city}`, searchPlaceholder: 'Search loads',
    filters: [{ key: 'status', label: 'Status', options: [...new Set(loads.map((l) => l.status))], value: (l) => l.status }],
    empty: 'No loads assigned yet.',
    columns: [
      { key: 'num', label: 'Load', sort: (l) => l.number, render: (l) => html`<a class="cell-main" href="#/loads/${l.id}">${l.number}</a>` },
      { key: 'lane', label: 'Lane', render: (l) => lane(l, true) },
      { key: 'date', label: 'Pickup', sort: (l) => l.pickup.date, render: (l) => fmt.date(l.pickup.date) },
      { key: 'truck', label: 'Truck', render: (l) => (l.truckId ? store.truck(l.truckId)?.unit || '—' : '—') },
      { key: 'status', label: 'Status', sort: (l) => l.status, render: (l) => badge(l.status) },
      { key: 'miles', label: 'Miles', align: 'right', sort: (l) => l.miles, render: (l) => fmt.num(l.miles) },
      { key: 'rev', label: 'Revenue', align: 'right', sort: (l) => store.loadRevenue(l), render: (l) => fmt.money(store.loadRevenue(l)) },
      { key: 'pay', label: 'Driver pay', align: 'right', sort: (l) => store.driverPay(d, l), render: (l) => fmt.money(store.driverPay(d, l), true) },
    ],
  });

  const chat = root.querySelector('#chat');
  chat.scrollTop = chat.scrollHeight;
  const form = root.querySelector('#chat-form');
  const input = form.querySelector('input[name="text"]');
  input.addEventListener('input', () => { local.drafts[d.id] = input.value; });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = input.value;
    if (attempt(() => store.sendMessage(d.id, text), 'Message saved (simulated, not sent to a device)')) {
      local.drafts[d.id] = ''; local.focusChat = true;
    }
  });
  if (local.focusChat) {
    local.focusChat = false;
    setTimeout(() => { input.focus({ preventScroll: true }); root.querySelector('#chat-card').scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, 60);
  }

  on(root, 'click', '[data-act]', (e, b) => {
    const act = b.dataset.act;
    if (act === 'edit') openDriverForm(d.id);
    else if (act === 'advance') openAdvanceDialog(d);
    else if (act === 'renew') openRenewDialog(b.dataset.id);
    else if (act === 'quick') { input.value = b.dataset.text; local.drafts[d.id] = input.value; input.focus(); }
    else if (act === 'focus-chat') { root.querySelector('#chat-card').scrollIntoView({ block: 'center', behavior: 'smooth' }); input.focus({ preventScroll: true }); }
  });

  // Reading the conversation marks the driver's messages as read (only when needed, so no render loop).
  if (unread) {
    const timer = setTimeout(() => store.markMessagesRead(d.id), 900);
    return () => clearTimeout(timer);
  }
  return null;
}

export function render(el, { params = [], navigate } = {}) {
  const go = navigate || ((p) => { location.hash = p; });
  if (params[0]) return renderProfile(el, params[0]);
  renderList(el, go);
  return null;
}
