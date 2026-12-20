// Customers & Brokers: directory, profile, payment history and a simulated credit assessment.
// Routes: #/brokers and #/brokers/<id>
import { store } from '../store.js';
import { html, safe, ic, fmt, badge, pageHeader, kpi, dataTable, modal, toast, attempt, on, formValues, field, options, empty, progress, avatar } from '../ui.js';
import * as charts from '../charts.js';
import { openInvoicePreview, lane } from '../workflows.js';
import { isoDate, addDays } from '../data.js';

const sum = (arr, fn) => arr.reduce((s, x) => s + (Number(fn(x)) || 0), 0);
const daysBetween = (a, b) => Math.round((new Date(String(b).slice(0, 10)) - new Date(String(a).slice(0, 10))) / 86400000);
const lastPayDate = (inv) => inv.payments.reduce((m, p) => (p.date > m ? p.date : m), '');

/** Everything the directory and the profile need about one broker or shipper. */
function stats(b) {
  const s = store.state;
  const t = store.today();
  const loads = s.loads.filter((l) => l.brokerId === b.id);
  const live = loads.filter((l) => l.status !== 'Cancelled');
  const revenue = sum(live, (l) => store.loadRevenue(l));
  const loadedMiles = sum(live, (l) => l.miles);
  const lineHaul = sum(live, (l) => l.rate);
  const from90 = addDays(t, -90);
  const revenue90 = sum(live.filter((l) => l.pickup.date >= from90), (l) => store.loadRevenue(l));
  const invoices = s.invoices.filter((i) => i.brokerId === b.id);
  const open = invoices.filter((i) => i.status !== 'Paid');
  const openBal = sum(open, (i) => store.invoiceBalance(i));
  const overdueList = open.filter((i) => store.isOverdue(i));
  const overdue = sum(overdueList, (i) => store.invoiceBalance(i));
  const paid = invoices.filter((i) => i.status === 'Paid' && i.payments.length);
  const daysToPay = paid.length ? Math.round(sum(paid, (i) => daysBetween(i.issued, lastPayDate(i))) / paid.length) : Number(b.avgDaysToPay) || Number(b.terms) || 30;
  const onTime = paid.length ? paid.filter((i) => lastPayDate(i) <= i.due).length / paid.length : null;
  const largestOpen = open.reduce((m, i) => Math.max(m, store.invoiceBalance(i)), 0);
  return {
    loads, live, revenue, revenue90, loadedMiles, rpm: loadedMiles ? lineHaul / loadedMiles : 0,
    invoices, open, openBal, overdueList, overdue, paid, daysToPay, onTime, largestOpen,
  };
}

/** Simulated credit model computed only from data in this demo (no external lookup). */
function credit(b, st) {
  const score = Math.max(0, Math.min(100, Number(b.creditScore) || 0));
  const terms = Number(b.terms) || 30;
  const late = st.daysToPay - terms;
  const overdueShare = st.openBal ? st.overdue / st.openBal : 0;
  let points = 0;
  if (score < 65) points += 2; else if (score < 80) points += 1;
  if (late > 15) points += 2; else if (late > 5) points += 1;
  if (st.overdue > 0 && overdueShare > 0.5) points += 1;
  if (b.status === 'Watch') points += 1;
  const risk = points >= 3 ? 'High' : points >= 1 ? 'Medium' : 'Low';
  const tone = risk === 'High' ? 'red' : risk === 'Medium' ? 'amber' : 'green';
  const monthly = st.revenue90 / 3;
  const limit = Math.max(2500, Math.round(((score / 100) * Math.max(monthly * 1.5, 6000) * (risk === 'High' ? 0.5 : risk === 'Medium' ? 0.8 : 1)) / 500) * 500);
  const text = risk === 'Low'
    ? `Keep standard terms (net ${terms}). Accept new loads up to an open balance of about ${fmt.money(limit)}. Suitable for factoring without extra review.`
    : risk === 'Medium'
      ? `Accept loads, but keep the open balance under ${fmt.money(limit)} and follow up on every invoice at day ${terms}. Check factoring approval before booking large loads.`
      : `Book only with quick pay or confirmed factoring approval. Keep the open balance under ${fmt.money(limit)} and collect overdue invoices before taking new freight.`;
  return { score, terms, late, risk, tone, limit, text, gaugeTone: score >= 80 ? 'teal' : score >= 65 ? 'amber' : 'red' };
}

export function render(el, { params }) {
  const id = params && params[0];
  if (id) return renderProfile(el, id);
  return renderDirectory(el);
}

// ---------------------------------------------------------------- directory
function renderDirectory(el) {
  const s = store.state;
  const rows = s.brokers.map((b) => ({ b, st: stats(b) }));
  const brokers = s.brokers.filter((b) => b.type === 'Broker').length;
  const shippers = s.brokers.filter((b) => b.type === 'Shipper').length;
  const openAr = sum(rows, (r) => r.st.openBal);
  const overdueAr = sum(rows, (r) => r.st.overdue);
  const watch = s.brokers.filter((b) => b.status === 'Watch');
  const rev90 = sum(rows, (r) => r.st.revenue90);
  const top = [...rows].sort((a, b) => b.st.revenue - a.st.revenue).slice(0, 6);
  const topMax = top.length ? top[0].st.revenue : 0;
  const totalRev = sum(rows, (r) => r.st.revenue) || 1;
  const risky = rows.map((r) => ({ ...r, c: credit(r.b, r.st) })).filter((r) => r.c.risk !== 'Low').sort((a, b) => a.c.score - b.c.score).slice(0, 6);

  el.innerHTML = String(html`<div class="view-root">
    ${pageHeader({
      title: 'Customers & Brokers',
      subtitle: 'Who you haul for, how much they pay and how fast.',
      actions: html`<button class="btn primary" data-act="add">${ic('plus')}<span>Add customer</span></button>`,
    })}
    <div class="grid k4">
      ${kpi({ label: 'Customers', value: fmt.num(s.brokers.length), sub: `${brokers} brokers · ${shippers} direct shippers`, iconName: 'broker' })}
      ${kpi({ label: 'Revenue, last 90 days', value: fmt.money(rev90), sub: 'Booked loads, excluding cancelled', iconName: 'money', tone: 'navy' })}
      ${kpi({ label: 'Open receivables', value: fmt.money(openAr), sub: overdueAr ? `${fmt.money(overdueAr)} overdue` : 'Nothing overdue', iconName: 'invoice', tone: overdueAr ? 'amber' : '', href: '#/billing' })}
      ${kpi({ label: 'On credit watch', value: fmt.num(watch.length), sub: watch.length ? watch.map((b) => b.name).slice(0, 2).join(', ') : 'All customers approved', iconName: 'shield', tone: watch.length ? 'red' : '' })}
    </div>
    <div class="card mt"><div id="br-table"></div></div>
    <div class="grid c2 mt">
      <div class="card">
        <div class="card-head"><h3>Revenue concentration</h3><span class="sub">Top customers, all loads</span></div>
        <div class="card-body">${top.length ? top.map((r) => html`<div class="hbar"><a href="#/brokers/${r.b.id}" class="ellipsis">${r.b.name}</a>${progress(r.st.revenue, topMax, 'navy')}<b class="tnum">${fmt.moneyShort(r.st.revenue)} <span class="muted small">${fmt.pct(r.st.revenue / totalRev)}</span></b></div>`) : empty('No revenue yet.')}</div>
      </div>
      <div class="card">
        <div class="card-head"><h3>Credit attention</h3><span class="sub">Simulated risk rating from payment history</span></div>
        ${risky.length ? html`<ul class="list">${risky.map((r) => html`<li>${avatar(r.b.name, 'sm')}<div class="grow"><a class="row-link strong" href="#/brokers/${r.b.id}">${r.b.name}</a><div class="muted small">Score ${r.c.score} · pays in ${r.st.daysToPay} days on net ${r.c.terms}${r.st.overdue ? ` · ${fmt.money(r.st.overdue)} overdue` : ''}</div></div>${badge(`${r.c.risk} risk`, r.c.tone)}</li>`)}</ul>` : html`<div class="card-body">${empty('Every customer is rated low risk.', 'check')}</div>`}
      </div>
    </div>
  </div>`);
  const root = el.firstElementChild;

  dataTable(root.querySelector('#br-table'), {
    key: 'brokers-directory',
    rows,
    search: (r) => `${r.b.name} ${r.b.contact} ${r.b.city} ${r.b.state} ${r.b.email}`,
    searchPlaceholder: 'Search name, contact or city',
    filters: [
      { key: 'type', label: 'Type', options: ['Broker', 'Shipper'], value: (r) => r.b.type },
      { key: 'status', label: 'Credit', options: ['Approved', 'Watch'], value: (r) => r.b.status },
    ],
    defaultSort: { key: 'revenue', dir: -1 },
    rowHref: (r) => `#/brokers/${r.b.id}`,
    columns: [
      { key: 'name', label: 'Name', sort: (r) => r.b.name.toLowerCase(), render: (r) => html`<div class="cell-main">${r.b.name}</div><div class="cell-sub">${r.b.contact || '—'}${r.b.phone ? ` · ${r.b.phone}` : ''}</div>` },
      { key: 'type', label: 'Type', sort: (r) => r.b.type, render: (r) => badge(r.b.type) },
      { key: 'city', label: 'Location', sort: (r) => `${r.b.state} ${r.b.city}`, render: (r) => (r.b.city ? `${r.b.city}, ${r.b.state}` : '—') },
      { key: 'loads', label: 'Loads', align: 'right', sort: (r) => r.st.live.length, render: (r) => fmt.num(r.st.live.length) },
      { key: 'revenue', label: 'Revenue', align: 'right', sort: (r) => r.st.revenue, render: (r) => fmt.money(r.st.revenue) },
      { key: 'open', label: 'Open balance', align: 'right', sort: (r) => r.st.openBal, render: (r) => html`${fmt.money(r.st.openBal)}${r.st.overdue ? html`<div class="cell-sub" style="color:var(--t-red)">${fmt.money(r.st.overdue)} overdue</div>` : ''}` },
      { key: 'dtp', label: 'Avg days to pay', align: 'right', sort: (r) => r.st.daysToPay, render: (r) => html`${r.st.daysToPay} <span class="muted small">/ net ${r.b.terms}</span>` },
      { key: 'credit', label: 'Credit', sort: (r) => r.b.status, render: (r) => badge(r.b.status || 'Approved') },
      { key: 'act', label: '', render: (r) => html`<button class="btn ghost xs" data-act="edit" data-id="${r.b.id}" aria-label="Edit ${r.b.name}">${ic('edit')}<span>Edit</span></button>` },
    ],
    empty: 'No customers match these filters.',
  });

  on(root, 'click', '[data-act]', (e, b) => {
    const act = b.dataset.act;
    if (act === 'add') openBrokerForm();
    if (act === 'edit') openBrokerForm(store.broker(b.dataset.id));
  });
}

// ---------------------------------------------------------------- profile
function renderProfile(el, id) {
  const b = store.broker(id);
  if (!b) {
    el.innerHTML = String(html`<div class="view-root"><div class="crumbs"><a href="#/brokers">Customers & Brokers</a></div>
      <div class="card">${empty('This customer was not found. It may have been removed when the demo was reset.', 'broker')}<div class="card-foot"><a class="btn primary" href="#/brokers">Back to the directory</a></div></div></div>`);
    return;
  }
  const st = stats(b);
  const c = credit(b, st);
  const t = new Date(store.today() + 'T12:00:00');
  const months = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(t.getFullYear(), t.getMonth() - (5 - i), 1);
    const from = isoDate(d); const to = isoDate(new Date(d.getFullYear(), d.getMonth() + 1, 0));
    const ls = st.live.filter((l) => l.pickup.date >= from && l.pickup.date <= to);
    return { label: d.toLocaleString('en-US', { month: 'short' }), revenue: sum(ls, (l) => store.loadRevenue(l)), loads: ls.length };
  });

  el.innerHTML = String(html`<div class="view-root">
    <div class="crumbs"><a href="#/brokers">Customers & Brokers</a>${ic('chevronRight')}<span>${b.name}</span></div>
    <div class="card pad mb">
      <div class="profile-head">
        ${avatar(b.name, 'lg')}
        <div class="grow">
          <h1>${b.name}</h1>
          <div class="row wrap mt-sm">${badge(b.type)} ${badge(b.status || 'Approved')} ${badge(`${c.risk} risk`, c.tone)}<span class="muted small">${b.city ? `${b.city}, ${b.state}` : ''} · net ${b.terms} days</span></div>
        </div>
        <div class="page-actions">
          <button class="btn ghost" data-act="edit">${ic('edit')}<span>Edit</span></button>
          <button class="btn" data-act="credit-check">${ic('shield')}<span>Run credit check (simulated)</span></button>
          <button class="btn primary" data-act="new-load">${ic('plus')}<span>New load</span></button>
        </div>
      </div>
    </div>

    <div class="grid k5">
      ${kpi({ label: 'Loads', value: fmt.num(st.live.length), sub: `${st.loads.length - st.live.length} cancelled`, iconName: 'loads' })}
      ${kpi({ label: 'Revenue', value: fmt.money(st.revenue), sub: `${fmt.money(st.revenue90)} last 90 days`, iconName: 'money', tone: 'navy' })}
      ${kpi({ label: 'Avg rate per mile', value: st.rpm ? `$${st.rpm.toFixed(2)}` : '—', sub: `${fmt.miles(st.loadedMiles)} loaded`, iconName: 'route', tone: 'blue' })}
      ${kpi({ label: 'Open balance', value: fmt.money(st.openBal), sub: `${st.open.length} open invoice${st.open.length === 1 ? '' : 's'}`, iconName: 'invoice', tone: 'amber' })}
      ${kpi({ label: 'Overdue', value: fmt.money(st.overdue), sub: st.overdueList.length ? `${st.overdueList.length} past due date` : 'Nothing overdue', iconName: 'alert', tone: st.overdue ? 'red' : '' })}
    </div>

    <div class="grid c-main mt">
      <div class="stack">
        <div class="card">
          <div class="card-head"><h3>Revenue by month</h3><span class="sub">Last 6 months, by pickup date</span></div>
          <div class="card-body"><div id="br-rev"></div></div>
        </div>
        <div class="card">
          <div class="card-head"><h3>Load history</h3><span class="sub">${st.loads.length} loads</span></div>
          <div id="br-loads"></div>
        </div>
        <div class="card">
          <div class="card-head"><h3>Invoices</h3><span class="sub">${st.invoices.length} invoices · ${fmt.money(st.openBal)} open</span></div>
          <div id="br-inv"></div>
        </div>
      </div>
      <div class="stack">
        <div class="card">
          <div class="card-head"><h3>Contact</h3><button class="btn ghost xs" data-act="edit">${ic('edit')}<span>Edit</span></button></div>
          <div class="card-body"><dl class="kv">
            <dt>Contact</dt><dd>${b.contact || '—'}</dd>
            <dt>Phone</dt><dd>${b.phone || '—'}</dd>
            <dt>E-mail</dt><dd>${b.email || '—'}</dd>
            <dt>Location</dt><dd>${b.city ? `${b.city}, ${b.state}` : '—'}</dd>
            <dt>Type</dt><dd>${b.type}</dd>
            <dt>Payment terms</dt><dd>Net ${b.terms} days</dd>
            ${b.notes ? html`<dt>Notes</dt><dd>${b.notes}</dd>` : ''}
          </dl></div>
        </div>
        <div class="card">
          <div class="card-head"><h3>Credit assessment</h3>${badge('Simulated', 'slate')}</div>
          <div class="card-body stack">
            <div>
              <div class="row between"><span class="muted small">Credit score</span><b class="tnum">${c.score} / 100</b></div>
              <div class="mt-sm">${progress(c.score, 100, c.gaugeTone)}</div>
              <div class="row between mt-sm xsmall muted"><span>High risk</span><span>Medium</span><span>Low risk</span></div>
            </div>
            <div class="stat-row">
              <div class="stat-mini"><span>Days to pay</span><strong>${st.daysToPay}</strong></div>
              <div class="stat-mini"><span>Terms</span><strong>Net ${c.terms}</strong></div>
              <div class="stat-mini"><span>On-time</span><strong>${st.onTime == null ? '—' : fmt.pct(st.onTime)}</strong></div>
            </div>
            <div class="row between"><span class="muted small">Risk rating</span>${badge(`${c.risk} risk`, c.tone)}</div>
            <div class="row between"><span class="muted small">Suggested credit limit</span><b class="tnum">${fmt.money(c.limit)}</b></div>
            <div class="notice ${c.risk === 'Low' ? '' : 'warn'}">${ic(c.risk === 'Low' ? 'check' : 'alert')}<span>${c.text}</span></div>
            <p class="muted xsmall">Computed from this demo's payment history and the stored score. No external credit service is contacted.</p>
          </div>
          <div class="card-foot"><button class="btn primary sm" data-act="credit-check">${ic('shield')}<span>Run credit check (simulated)</span></button></div>
        </div>
      </div>
    </div>
  </div>`);
  const root = el.firstElementChild;

  charts.bars(root.querySelector('#br-rev'), {
    labels: months.map((m) => m.label),
    series: [{ name: 'Revenue', values: months.map((m) => m.revenue) }],
    height: 220,
  });

  dataTable(root.querySelector('#br-loads'), {
    key: `broker-loads-${b.id}`,
    rows: st.loads,
    pageSize: 8,
    search: (l) => `${l.number} ${l.brokerRef} ${l.pickup.city} ${l.delivery.city} ${l.status}`,
    searchPlaceholder: 'Search loads',
    filters: [{ key: 'status', label: 'Status', options: ['Booked', 'Assigned', 'Dispatched', 'In transit', 'Delivered', 'Invoiced', 'Paid', 'Cancelled'], value: (l) => l.status }],
    defaultSort: { key: 'pickup', dir: -1 },
    rowHref: (l) => `#/loads/${l.id}`,
    columns: [
      { key: 'number', label: 'Load', sort: (l) => l.number, render: (l) => html`<a class="cell-main" href="#/loads/${l.id}">${l.number}</a><div class="cell-sub">Ref ${l.brokerRef || '—'}</div>` },
      { key: 'lane', label: 'Lane', render: (l) => lane(l) },
      { key: 'pickup', label: 'Pickup', sort: (l) => l.pickup.date, render: (l) => fmt.date(l.pickup.date) },
      { key: 'status', label: 'Status', sort: (l) => l.status, render: (l) => badge(l.status) },
      { key: 'rate', label: 'Revenue', align: 'right', sort: (l) => store.loadRevenue(l), render: (l) => fmt.money(store.loadRevenue(l)) },
      { key: 'rpm', label: 'Rate/mi', align: 'right', sort: (l) => (l.miles ? l.rate / l.miles : 0), render: (l) => (l.miles ? `$${(l.rate / l.miles).toFixed(2)}` : '—') },
    ],
    empty: 'No loads for this customer yet.',
  });

  dataTable(root.querySelector('#br-inv'), {
    key: `broker-inv-${b.id}`,
    rows: st.invoices,
    pageSize: 8,
    defaultSort: { key: 'issued', dir: -1 },
    columns: [
      { key: 'number', label: 'Invoice', sort: (i) => i.number, render: (i) => html`<button class="btn ghost xs" data-act="inv" data-id="${i.id}">${ic('invoice')}<span>${i.number}</span></button>` },
      { key: 'load', label: 'Load', render: (i) => { const l = store.load(i.loadId); return l ? html`<a href="#/loads/${l.id}">${l.number}</a>` : '—'; } },
      { key: 'issued', label: 'Issued', sort: (i) => i.issued, render: (i) => fmt.date(i.issued) },
      { key: 'due', label: 'Due', sort: (i) => i.due, render: (i) => fmt.date(i.due) },
      { key: 'amount', label: 'Amount', align: 'right', sort: (i) => i.amount, render: (i) => fmt.money(i.amount, true) },
      { key: 'balance', label: 'Balance', align: 'right', sort: (i) => store.invoiceBalance(i), render: (i) => fmt.money(store.invoiceBalance(i), true) },
      { key: 'status', label: 'Status', sort: (i) => (store.isOverdue(i) ? 'Overdue' : i.status), render: (i) => badge(store.isOverdue(i) ? 'Overdue' : i.status) },
      { key: 'open', label: '', render: (i) => html`<a class="btn ghost xs" href="#/billing/${i.id}">Open</a>` },
    ],
    empty: 'No invoices yet.',
  });

  on(root, 'click', '[data-act]', async (e, btn) => {
    const act = btn.dataset.act;
    if (act === 'edit') openBrokerForm(b);
    if (act === 'inv') openInvoicePreview(btn.dataset.id);
    if (act === 'credit-check') openCreditCheck(b.id);
    if (act === 'new-load') {
      try {
        const m = await import('./loads.js');
        if (typeof m.openLoadForm === 'function') {
          m.openLoadForm();
          const sel = document.querySelector('#modals .modal-wrap:last-child select[name="brokerId"]');
          if (sel) sel.value = b.id;
          return;
        }
      } catch (err) { /* loads screen not available */ }
      location.hash = '#/loads';
    }
  });
}

// ---------------------------------------------------------------- dialogs
function openBrokerForm(b = null) {
  const v = b || { type: 'Broker', terms: store.state.company.invoiceTerms || 30, status: 'Approved' };
  const body = html`<form class="form-grid">
    ${b ? html`<input type="hidden" name="id" value="${b.id}">` : ''}
    ${field('Company name', html`<input class="input" name="name" required value="${v.name || ''}" placeholder="e.g. Example Freight Partners">`, '', 'full')}
    ${field('Type', html`<select class="select" name="type">${options(['Broker', 'Shipper'], v.type)}</select>`)}
    ${field('Payment terms (days)', html`<input class="input" type="number" min="0" max="120" step="1" name="terms" value="${v.terms ?? 30}">`)}
    ${field('Contact person', html`<input class="input" name="contact" value="${v.contact || ''}">`)}
    ${field('Phone', html`<input class="input" type="tel" name="phone" value="${v.phone || ''}" placeholder="(214) 555-0100">`)}
    ${field('E-mail', html`<input class="input" type="email" name="email" value="${v.email || ''}" placeholder="loads@example.com">`, '', 'full')}
    ${field('City', html`<input class="input" name="city" value="${v.city || ''}">`)}
    ${field('State', html`<input class="input" name="state" maxlength="2" value="${v.state || ''}" placeholder="TX">`)}
    ${field('Credit status', html`<select class="select" name="status">${options(['Approved', 'Watch'], v.status || 'Approved')}</select>`, 'Watch flags the customer on dashboards and in booking.')}
    ${field('Notes', html`<textarea class="textarea" name="notes" rows="2">${v.notes || ''}</textarea>`, '', 'full')}
    <p class="full muted small">Demo: use invented contact details only.</p>
  </form>`;
  modal({
    title: b ? `Edit ${b.name}` : 'Add customer or broker',
    body,
    actions: [{ label: 'Cancel' }, {
      label: b ? 'Save changes' : 'Add customer', kind: 'primary',
      onClick: (m) => {
        const d = formValues(m.querySelector('form'));
        if (!d.id) delete d.id;
        d.state = (d.state || '').toUpperCase();
        if (d.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email)) { toast('Enter a valid e-mail address.', 'error'); return false; }
        return attempt(() => store.upsertBroker(d), b ? `${d.name} saved` : `${d.type} ${d.name} added`) ? undefined : false;
      },
    }],
  });
}

function openCreditCheck(brokerId) {
  const b = store.broker(brokerId);
  if (!b) return;
  const st = stats(b);
  const c = credit(b, st);
  const stamp = new Date().toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  const ref = `SIM-${b.id}-${store.today().replace(/-/g, '')}`;
  const newStatus = c.risk === 'High' ? 'Watch' : 'Approved';
  const body = html`<div class="stack">
    <div class="notice">${ic('info')}<span><b>Simulated report.</b> Built only from the invoices, payments and loads in this demo. No credit bureau, broker-credit service or other outside source was contacted.</span></div>
    <div class="paper printable">
      <div class="paper-head">
        <div><h2>CREDIT REVIEW</h2><div class="muted small">Reference ${ref} · ${stamp}</div></div>
        <div class="right"><b>${b.name}</b><div class="muted small">${b.type} · ${b.city ? `${b.city}, ${b.state}` : ''}</div></div>
      </div>
      <table><tbody>
        <tr><td>Credit score (demo model)</td><td class="num"><b>${c.score} / 100</b></td></tr>
        <tr><td>Risk rating</td><td class="num"><b>${c.risk}</b></td></tr>
        <tr><td>Payment terms</td><td class="num">Net ${c.terms} days</td></tr>
        <tr><td>Average days to pay</td><td class="num">${st.daysToPay} days (${c.late > 0 ? `${c.late} days slower than terms` : c.late < 0 ? `${-c.late} days faster than terms` : 'on terms'})</td></tr>
        <tr><td>Invoices paid on time</td><td class="num">${st.onTime == null ? 'No paid invoices yet' : `${fmt.pct(st.onTime)} of ${st.paid.length}`}</td></tr>
        <tr><td>Open balance</td><td class="num">${fmt.money(st.openBal, true)} across ${st.open.length} invoice${st.open.length === 1 ? '' : 's'}</td></tr>
        <tr><td>Overdue</td><td class="num">${fmt.money(st.overdue, true)}</td></tr>
        <tr><td>Largest open invoice</td><td class="num">${fmt.money(st.largestOpen, true)}</td></tr>
        <tr><td>Revenue, last 90 days</td><td class="num">${fmt.money(st.revenue90, true)}</td></tr>
        <tr class="total"><td>Suggested credit limit</td><td class="num">${fmt.money(c.limit)}</td></tr>
      </tbody></table>
      <p class="small mt"><b>Recommendation:</b> ${c.text}</p>
      <p class="demo-mark">Simulated credit review for demonstration · fictional data · not a credit report.</p>
    </div>
  </div>`;
  const actions = [
    { label: 'Close' },
    { label: safe(`${ic('print')} Print`), onClick: () => { window.print(); return false; } },
  ];
  if ((b.status || 'Approved') !== newStatus) {
    actions.push({
      label: newStatus === 'Watch' ? 'Put on credit watch' : 'Mark as approved', kind: 'primary',
      onClick: () => (attempt(() => store.upsertBroker({ ...b, status: newStatus }), `${b.name} set to ${newStatus}`) ? undefined : false),
    });
  }
  modal({ title: 'Credit check (simulated)', subtitle: b.name, size: 'lg', body, actions });
}
