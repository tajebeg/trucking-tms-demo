// Load management: list with search/filter/sort, load details with lifecycle, documents,
// charges and history, and the create/edit load form (exported for other screens).
import { store, LOAD_STATUSES, ACTIVE_STATUSES, DOC_TYPES } from '../store.js';
import { addDays } from '../data.js';
import { html, safe, ic, fmt, badge, pageHeader, tabs, dataTable, modal, toast, attempt, formValues, field, options, empty, avatar, confirmDialog, progress } from '../ui.js';
import { lane, lifecycle, docChips, nextAction, runAction, openAssignDialog, openUploadDialog, openDocPreview, openInvoicePreview, openPaymentDialog } from '../workflows.js';

const local = { status: 'all' };
const STATES = ['AL', 'AR', 'AZ', 'CA', 'CO', 'FL', 'GA', 'IA', 'IL', 'IN', 'KS', 'KY', 'LA', 'MO', 'MS', 'NC', 'NE', 'NM', 'NV', 'OH', 'OK', 'SC', 'TN', 'TX', 'UT', 'VA'];

export function render(el, { params, query, fresh }) {
  if (params[0]) return renderDetail(el, params[0]);
  if (fresh && query.status) local.status = query.status === 'active' ? 'active' : query.status;
  renderList(el);
}

function renderList(el) {
  const s = store.state;
  const counts = { all: s.loads.length, active: s.loads.filter((l) => ACTIVE_STATUSES.includes(l.status)).length };
  LOAD_STATUSES.forEach((st) => { counts[st] = s.loads.filter((l) => l.status === st).length; });
  const rows = s.loads.filter((l) => local.status === 'all' || (local.status === 'active' ? ACTIVE_STATUSES.includes(l.status) : l.status === local.status));
  const total = rows.filter((l) => l.status !== 'Cancelled').reduce((a, l) => a + store.loadRevenue(l), 0);
  const miles = rows.filter((l) => l.status !== 'Cancelled').reduce((a, l) => a + l.miles, 0);

  el.innerHTML = String(html`
    ${pageHeader({ title: 'Loads', subtitle: 'Every load from rate confirmation to payment.', actions: html`<button class="btn" data-act="export">${ic('download')} Export CSV</button><button class="btn primary" data-act="new">${ic('plus')} New load</button>` })}
    ${tabs([['all', 'All', counts.all], ['active', 'Active', counts.active], ...LOAD_STATUSES.map((st) => [st, st, counts[st]])], local.status, 'data-status')}
    <div class="stat-row mb">
      <div class="stat-mini"><span>Loads shown</span><strong>${rows.length}</strong></div>
      <div class="stat-mini"><span>Revenue</span><strong>${fmt.money(total)}</strong></div>
      <div class="stat-mini"><span>Loaded miles</span><strong>${fmt.num(miles)}</strong></div>
      <div class="stat-mini"><span>Avg. rate / mile</span><strong>${miles ? fmt.money(total / miles, true) : '—'}</strong></div>
    </div>
    <div class="card" id="tbl"></div>`);

  dataTable(el.querySelector('#tbl'), {
    key: 'loads', rows, pageSize: 15, defaultSort: { key: 'pickup', dir: -1 },
    search: (l) => `${l.number} ${l.brokerRef} ${store.broker(l.brokerId)?.name} ${l.pickup.city} ${l.delivery.city} ${store.driver(l.driverId)?.name || ''} ${l.commodity}`,
    searchPlaceholder: 'Search load #, broker, city, driver…',
    filters: [
      { key: 'broker', label: 'Customer', options: s.brokers.map((b) => [b.id, b.name]), value: (l) => l.brokerId },
      { key: 'driver', label: 'Driver', options: s.drivers.map((d) => [d.id, d.name]), value: (l) => l.driverId || '' },
      { key: 'equip', label: 'Equipment', options: ['Dry van', 'Reefer', 'Flatbed'], value: (l) => l.equipment },
    ],
    rowHref: (l) => `#/loads/${l.id}`,
    columns: [
      { key: 'number', label: 'Load', sort: (l) => l.number, render: (l) => html`<div class="cell-main">${l.number}</div><div class="cell-sub">${l.brokerRef || '—'}</div>` },
      { key: 'broker', label: 'Customer', sort: (l) => store.broker(l.brokerId)?.name, render: (l) => html`<div class="ellipsis" style="max-width:190px">${store.broker(l.brokerId)?.name}</div><div class="cell-sub">${l.equipment} · ${l.commodity}</div>` },
      { key: 'pickup', label: 'Route', sort: (l) => l.pickup.date, render: (l) => lane(l) },
      { key: 'driver', label: 'Driver / truck', sort: (l) => store.driver(l.driverId)?.name || 'zz', render: (l) => (l.driverId ? html`<div>${store.driver(l.driverId)?.name}</div><div class="cell-sub">Truck ${store.truck(l.truckId)?.unit || '—'}${l.trailerId ? ` · ${store.trailer(l.trailerId)?.unit}` : ''}</div>` : html`<span class="muted">Unassigned</span>`) },
      { key: 'rate', label: 'Rate', align: 'right', sort: (l) => store.loadRevenue(l), render: (l) => html`<div class="strong">${fmt.money(store.loadRevenue(l))}</div><div class="cell-sub">${fmt.money(store.ratePerMile(l), true)}/mi</div>` },
      { key: 'docs', label: 'Docs', render: (l) => docChips(l) },
      { key: 'status', label: 'Status', sort: (l) => LOAD_STATUSES.indexOf(l.status), render: (l) => badge(l.status) },
    ],
  });

  el.querySelectorAll('[data-status]').forEach((b) => b.addEventListener('click', () => { local.status = b.dataset.status; if (location.hash.includes('?')) history.replaceState(null, '', '#/loads'); renderList(el); }));
  el.querySelector('[data-act="new"]').addEventListener('click', () => openLoadForm());
  el.querySelector('[data-act="export"]').addEventListener('click', () => exportCsv(rows));
}

function exportCsv(rows) {
  const head = ['Load', 'Broker ref', 'Customer', 'Status', 'Pickup city', 'Pickup state', 'Pickup date', 'Delivery city', 'Delivery state', 'Delivery date', 'Miles', 'Rate', 'Total', 'Driver', 'Truck'];
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = rows.map((l) => [l.number, l.brokerRef, store.broker(l.brokerId)?.name, l.status, l.pickup.city, l.pickup.state, l.pickup.date, l.delivery.city, l.delivery.state, l.delivery.date, l.miles, l.rate, store.loadRevenue(l), store.driver(l.driverId)?.name, store.truck(l.truckId)?.unit].map(q).join(','));
  const blob = new Blob([[head.map(q).join(','), ...lines].join('\n')], { type: 'text/csv' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `loads-demo-${store.today()}.csv`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast(`Exported ${rows.length} loads (demo data)`);
}

function renderDetail(el, id) {
  const l = store.load(id);
  if (!l) { el.innerHTML = String(html`<div class="card pad">${empty('This load does not exist (it may have been removed by a demo reset).')}<p class="right"><a class="btn" href="#/loads">Back to loads</a></p></div>`); return; }
  const b = store.broker(l.brokerId); const d = store.driver(l.driverId); const t = store.truck(l.truckId); const tr = store.trailer(l.trailerId);
  const inv = l.invoiceId && store.invoice(l.invoiceId);
  const next = nextAction(l);
  const docs = store.docsFor(l.id);
  const req = store.docsRequired(l);
  const revenue = store.loadRevenue(l);
  const pay = d ? store.driverPay(d, l) : 0;
  // Owner-operators buy their own fuel, so the carrier's estimate only counts fuel for company drivers.
  const fuelEst = d?.type === 'Owner-operator' ? 0 : ((l.miles + (l.deadhead || 0)) / (t?.mpg || 6.6)) * 3.75;
  const margin = revenue - pay - fuelEst;
  const editable = !['Invoiced', 'Paid', 'Cancelled'].includes(l.status);

  el.innerHTML = String(html`
    <div class="crumbs"><a href="#/loads">Loads</a>${ic('chevronRight')}<span>${l.number}</span></div>
    <header class="page-head">
      <div><h1 class="row">${l.number} ${badge(l.status)}</h1><p class="muted">${b?.name} · ref ${l.brokerRef || '—'} · created ${fmt.dateTime(l.createdAt)}</p></div>
      <div class="page-actions">
        ${editable ? html`<button class="btn" data-act="edit">${ic('edit')} Edit</button>` : ''}
        <button class="btn" data-act="duplicate">${ic('plus')} Duplicate</button>
        ${['Booked', 'Assigned', 'Dispatched'].includes(l.status) ? html`<button class="btn danger-ghost" data-act="cancel">Cancel load</button>` : ''}
      </div>
    </header>
    <div class="card pad mb">${lifecycle(l)}
      ${next ? html`<div class="next-action mt"><span class="kpi-icon">${ic('arrowRight')}</span><div class="grow"><strong>Next step: ${next.label}</strong><span class="muted small">${next.hint}</span></div><button class="btn primary" data-next="${next.act}">${next.label}</button></div>` : ''}
    </div>

    <div class="grid c-main">
      <div class="stack">
        <div class="card">
          <div class="card-head"><h3>${ic('route')} Route</h3><span class="muted small">${fmt.miles(l.miles)} loaded · ${fmt.miles(l.deadhead)} empty</span></div>
          <div class="card-body"><ul class="timeline">
            <li><span class="tl-dot"></span><div class="tl-meta">PICKUP · ${fmt.dateLong(l.pickup.date)} ${l.pickup.time}</div><div class="tl-title">${l.pickup.facility}</div><div class="small">${l.pickup.city}, ${l.pickup.state}</div></li>
            <li><span class="tl-dot ${['Delivered', 'Invoiced', 'Paid'].includes(l.status) ? '' : 'muted'}"></span><div class="tl-meta">DELIVERY · ${fmt.dateLong(l.delivery.date)} ${l.delivery.time}</div><div class="tl-title">${l.delivery.facility}</div><div class="small">${l.delivery.city}, ${l.delivery.state}</div></li>
          </ul>
          <dl class="kv mt"><dt>Equipment</dt><dd>${l.equipment}</dd><dt>Commodity</dt><dd>${l.commodity || '—'}</dd><dt>Weight</dt><dd>${fmt.num(l.weight)} lb</dd>${l.notes ? html`<dt>Notes</dt><dd>${l.notes}</dd>` : ''}</dl></div>
        </div>

        <div class="card">
          <div class="card-head"><h3>${ic('document')} Documents</h3><button class="btn sm" data-act="upload">${ic('upload')} Upload</button></div>
          <div class="card-body">
            ${Object.keys(DOC_TYPES).map((type) => {
              const list = docs.filter((x) => x.type === type);
              if (!list.length) return html`<div class="doc-row missing"><span class="doc-icon">${ic('document')}</span><div class="grow" style="flex:1"><b>${DOC_TYPES[type]}</b><div class="small muted">${req.includes(type) && l.status !== 'Cancelled' ? 'Required now and missing' : 'Not needed yet'}</div></div>${req.includes(type) && l.status !== 'Cancelled' ? badge('Missing') : badge('Not yet', 'muted')}<button class="btn sm" data-upload="${type}">Attach</button></div>`;
              return list.map((x) => html`<div class="doc-row"><span class="doc-icon">${ic('document')}</span><div style="flex:1;min-width:0"><b>${DOC_TYPES[type]}</b><div class="small muted ellipsis">${x.fileName} · ${fmt.dateTime(x.uploadedAt)} · ${x.uploadedBy}</div></div>${badge(x.status)}<button class="btn sm ghost" data-view="${x.id}">View</button></div>`);
            })}
          </div>
        </div>

        <div class="card">
          <div class="card-head"><h3>${ic('clock')} Status history</h3><span class="muted small">${l.history.length} events</span></div>
          <div class="card-body"><ul class="timeline">${[...l.history].reverse().map((h) => html`<li><span class="tl-dot"></span><div class="tl-title">${h.status} <span class="muted small" style="font-weight:400">· ${h.note}</span></div><div class="tl-meta">${fmt.dateTime(h.at)} · ${h.by}</div></li>`)}</ul></div>
        </div>
      </div>

      <div class="stack">
        <div class="card">
          <div class="card-head"><h3>${ic('money')} Rate</h3>${editable ? html`<button class="btn sm" data-act="charge">${ic('plus')} Add charge</button>` : ''}</div>
          <div class="card-body">
            <dl class="kv"><dt>Linehaul</dt><dd class="num">${fmt.money(l.rate, true)}</dd>
              ${l.accessorials.map((a) => html`<dt>${a.type}</dt><dd class="num">${fmt.money(a.amount, true)}</dd>`)}
              <dt><b>Total revenue</b></dt><dd class="num"><b>${fmt.money(revenue, true)}</b></dd>
              <dt>Rate per mile</dt><dd class="num">${fmt.money(store.ratePerMile(l), true)} <span class="muted small">incl. deadhead</span></dd></dl>
            <hr class="divider">
            <p class="section-title">Estimated load margin</p>
            <dl class="kv"><dt>Driver pay</dt><dd class="num">${d ? html`${fmt.money(pay, true)} <span class="muted small">${store.payLabel(d)}</span>` : '—'}</dd>
              <dt>Fuel (est.)</dt><dd class="num">${d?.type === 'Owner-operator' ? html`<span class="muted small">paid by owner-operator</span>` : fmt.money(fuelEst, true)}</dd>
              <dt>Margin</dt><dd class="num"><b style="color:${margin >= 0 ? 'var(--t-green)' : 'var(--t-red)'}">${fmt.money(margin, true)}</b> <span class="muted small">${revenue ? fmt.pct(margin / revenue) : ''}</span></dd></dl>
          </div>
        </div>

        <div class="card">
          <div class="card-head"><h3>${ic('driver')} Assignment</h3>${['Booked', 'Assigned', 'Dispatched'].includes(l.status) ? html`<button class="btn sm" data-act="assign">${l.driverId ? 'Reassign' : 'Assign'}</button>` : ''}</div>
          <div class="card-body">${d ? html`<div class="row">${avatar(d.name)}<div class="grow"><a class="strong" href="#/drivers/${d.id}">${d.name}</a><div class="small muted">${d.type} · ${d.phone}</div></div></div>
            <dl class="kv mt"><dt>Truck</dt><dd>${t ? html`<a href="#/fleet/truck/${t.id}">${t.unit}</a> · ${t.year} ${t.make} ${t.model}` : '—'}</dd><dt>Trailer</dt><dd>${tr ? html`<a href="#/fleet/trailer/${tr.id}">${tr.unit}</a> · ${tr.type}` : '—'}</dd></dl>
            ${['Assigned', 'Dispatched'].includes(l.status) ? html`<button class="btn ghost sm mt" data-act="unassign">Remove assignment</button>` : ''}`
            : empty('No driver or truck assigned yet.', 'driver')}</div>
        </div>

        <div class="card">
          <div class="card-head"><h3>${ic('broker')} Customer</h3><a class="btn ghost sm" href="#/brokers/${b?.id}">Profile</a></div>
          <div class="card-body"><dl class="kv"><dt>Name</dt><dd>${b?.name}</dd><dt>Contact</dt><dd>${b?.contact}</dd><dt>Phone</dt><dd>${b?.phone}</dd><dt>Reference</dt><dd>${l.brokerRef || '—'}</dd><dt>Terms</dt><dd>Net ${b?.terms} · pays in ~${b?.avgDaysToPay} days</dd><dt>Credit</dt><dd>${badge(b?.status)} <span class="muted small">score ${b?.creditScore}</span></dd></dl></div>
        </div>

        <div class="card">
          <div class="card-head"><h3>${ic('invoice')} Invoice</h3></div>
          <div class="card-body">${inv ? html`<dl class="kv"><dt>Invoice</dt><dd><a href="#/billing/${inv.id}">${inv.number}</a> ${badge(store.isOverdue(inv) ? 'Overdue' : inv.status)}</dd><dt>Amount</dt><dd class="num">${fmt.money(inv.amount, true)}</dd><dt>Balance</dt><dd class="num">${fmt.money(store.invoiceBalance(inv), true)}</dd><dt>Due</dt><dd>${fmt.dateLong(inv.due)}</dd><dt>Factoring</dt><dd>${badge(inv.factoring.status)}</dd></dl>
            ${progress(store.invoicePaid(inv), inv.amount, 'teal')}
            <div class="row mt"><button class="btn sm" data-act="view-invoice">${ic('invoice')} View invoice</button>${inv.status !== 'Paid' ? html`<button class="btn sm primary" data-act="pay">Record payment</button>` : ''}</div>`
            : html`<p class="muted small">${l.status === 'Delivered' ? 'Ready to invoice once the proof of delivery is approved.' : 'An invoice is created after delivery.'}</p>`}</div>
        </div>
      </div>
    </div>`);

  const act = (sel, fn) => { const x = el.querySelector(sel); if (x) x.addEventListener('click', fn); };
  act('[data-next]', (e) => runAction(l, e.currentTarget.dataset.next));
  act('[data-act="edit"]', () => openLoadForm(l));
  act('[data-act="duplicate"]', () => openLoadForm(null, l));
  act('[data-act="assign"]', () => openAssignDialog(l.id));
  act('[data-act="unassign"]', async () => { if (await confirmDialog({ title: 'Remove assignment?', message: `${l.number} goes back to Booked and the driver and truck become available.`, confirmLabel: 'Remove' })) attempt(() => store.unassignLoad(l.id), 'Assignment removed'); });
  act('[data-act="cancel"]', () => cancelDialog(l));
  act('[data-act="upload"]', () => openUploadDialog({ loadId: l.id, type: req.find((x) => store.docState(l)[x] === 'Missing') || 'POD' }));
  act('[data-act="charge"]', () => chargeDialog(l));
  act('[data-act="view-invoice"]', () => openInvoicePreview(inv.id));
  act('[data-act="pay"]', () => openPaymentDialog(inv.id));
  el.querySelectorAll('[data-upload]').forEach((x) => x.addEventListener('click', () => openUploadDialog({ loadId: l.id, type: x.dataset.upload })));
  el.querySelectorAll('[data-view]').forEach((x) => x.addEventListener('click', () => openDocPreview(x.dataset.view)));
}

function chargeDialog(l) {
  modal({ title: `Add charge · ${l.number}`, size: 'sm', body: html`<form class="form-grid">${field('Type', html`<select class="select" name="type">${options(['Detention', 'Lumper', 'Layover', 'Truck order not used (TONU)', 'Extra stop', 'Fuel surcharge'])}</select>`, '', 'full')}${field('Amount', html`<input class="input" name="amount" type="number" min="1" step="0.01" placeholder="150.00" required>`, '', 'full')}</form>`,
    actions: [{ label: 'Cancel' }, { label: 'Add charge', kind: 'primary', onClick: (m) => { const v = formValues(m.querySelector('form')); return attempt(() => store.addAccessorial(l.id, v.type, v.amount), 'Charge added') ? undefined : false; } }] });
}
function cancelDialog(l) {
  modal({ title: `Cancel ${l.number}?`, size: 'sm', body: html`<form class="form-grid">${field('Reason', html`<select class="select" name="reason">${options(['Broker cancelled', 'Shipper not ready', 'Rate dispute', 'Equipment issue', 'Other'])}</select>`, '', 'full')}<p class="full muted small">The driver and truck become available again. The load stays in the list for the record.</p></form>`,
    actions: [{ label: 'Keep load' }, { label: 'Cancel load', kind: 'danger', onClick: (m) => attempt(() => store.cancelLoad(l.id, formValues(m.querySelector('form')).reason), 'Load cancelled') ? undefined : false }] });
}

/** Create (load = null), edit (load given) or duplicate (copyFrom given) a load. */
export function openLoadForm(load = null, copyFrom = null) {
  const s = store.state;
  const src = load || copyFrom;
  const t = store.today();
  const v = src ? {
    ...src, pickup: { ...src.pickup, date: load ? src.pickup.date : addDays(t, 1) }, delivery: { ...src.delivery, date: load ? src.delivery.date : addDays(t, 1 + Math.max(1, Math.ceil(src.miles / 520))) },
  } : { brokerId: '', brokerRef: '', equipment: 'Dry van', commodity: '', weight: '', miles: '', deadhead: '', rate: '', notes: '', pickup: { facility: '', city: 'Dallas', state: 'TX', date: addDays(t, 1), time: '08:00' }, delivery: { facility: '', city: '', state: 'TX', date: addDays(t, 2), time: '14:00' } };
  const body = html`<form class="form-grid three" id="loadform" novalidate>
    <div class="form-section">${ic('broker')} Customer</div>
    ${field('Broker or customer', html`<select class="select" name="brokerId" required>${options(s.brokers.map((b) => [b.id, `${b.name} (${b.type})`]), v.brokerId, 'Choose…')}</select>`, '', 'span-2')}
    ${field('Broker reference', html`<input class="input" name="brokerRef" value="${v.brokerRef}" placeholder="e.g. NOR-482913">`)}
    <div class="form-section">${ic('upload')} Pickup</div>
    ${field('Facility', html`<input class="input" name="pickup.facility" value="${v.pickup.facility}" placeholder="Shipper name / warehouse">`, '', 'full')}
    ${field('City', html`<input class="input" name="pickup.city" value="${v.pickup.city}" required>`)}
    ${field('State', html`<select class="select" name="pickup.state">${options(STATES, v.pickup.state)}</select>`)}
    <div class="row" style="gap:10px">${field('Date', html`<input class="input" type="date" name="pickup.date" value="${v.pickup.date}" required>`)}${field('Time', html`<input class="input" type="time" name="pickup.time" value="${v.pickup.time}">`)}</div>
    <div class="form-section">${ic('flag')} Delivery</div>
    ${field('Facility', html`<input class="input" name="delivery.facility" value="${v.delivery.facility}" placeholder="Receiver name / warehouse">`, '', 'full')}
    ${field('City', html`<input class="input" name="delivery.city" value="${v.delivery.city}" required>`)}
    ${field('State', html`<select class="select" name="delivery.state">${options(STATES, v.delivery.state)}</select>`)}
    <div class="row" style="gap:10px">${field('Date', html`<input class="input" type="date" name="delivery.date" value="${v.delivery.date}" required>`)}${field('Time', html`<input class="input" type="time" name="delivery.time" value="${v.delivery.time}">`)}</div>
    <div class="form-section">${ic('money')} Freight and rate</div>
    ${field('Equipment', html`<select class="select" name="equipment">${options(['Dry van', 'Reefer', 'Flatbed'], v.equipment)}</select>`)}
    ${field('Commodity', html`<input class="input" name="commodity" value="${v.commodity}" placeholder="e.g. Packaged foods">`)}
    ${field('Weight (lb)', html`<input class="input" name="weight" type="number" min="0" step="100" value="${v.weight}">`)}
    ${field('Loaded miles', html`<input class="input" name="miles" type="number" min="1" value="${v.miles}" required>`)}
    ${field('Empty miles', html`<input class="input" name="deadhead" type="number" min="0" value="${v.deadhead}">`)}
    ${field('Linehaul rate ($)', html`<input class="input" name="rate" type="number" min="1" step="25" value="${v.rate}" required ${load && ['Invoiced', 'Paid'].includes(load.status) ? safe('readonly') : ''}>`, html`<span id="rpm"></span>`)}
    ${field('Notes', html`<textarea class="textarea" name="notes" rows="2" placeholder="Appointment numbers, special instructions…">${v.notes}</textarea>`, '', 'full')}
    ${load ? '' : html`<label class="check full"><input type="checkbox" name="attachRc" checked> Attach the broker's rate confirmation now (sample file)</label>`}
  </form>`;
  modal({
    title: load ? `Edit ${load.number}` : copyFrom ? `Duplicate ${copyFrom.number}` : 'New load', subtitle: load ? '' : 'Enter the details from the rate confirmation.', size: 'xl', body,
    actions: [{ label: 'Cancel' }, {
      label: load ? 'Save changes' : 'Create load', kind: 'primary', onClick: (m) => {
        const f = m.querySelector('form'); const data = formValues(f);
        if (load) return attempt(() => store.updateLoad(load.id, data), 'Load updated') ? undefined : false;
        const created = attempt(() => store.createLoad(data));
        if (!created) return false;
        toast(`Load ${created.number} created`);
        setTimeout(() => { location.hash = `#/loads/${created.id}`; }, 50);
        return undefined;
      },
    }],
    onMount: (m) => {
      const f = m.querySelector('form'); const out = m.querySelector('#rpm');
      const upd = () => { const r = Number(f.rate.value); const mi = Number(f.miles.value) + Number(f.deadhead.value || 0); out.textContent = r && mi ? `${fmt.money(r / mi, true)} per mile incl. empty miles` : 'Rate per mile is calculated automatically'; };
      ['rate', 'miles', 'deadhead'].forEach((n) => f[n].addEventListener('input', upd)); upd();
    },
  });
}
export { safe };
