// Billing & Invoicing: invoices, ready-to-invoice loads, payments and receivables aging.
// Routes: #/billing and #/billing/<invoiceId>
import { store } from '../store.js';
import { html, safe, ic, fmt, badge, pageHeader, kpi, tabs, dataTable, toast, attempt, on, empty, confirmDialog } from '../ui.js';
import * as charts from '../charts.js';
import { openInvoicePreview, openPaymentDialog, openUploadDialog, openDocPreview, invoicePaper, docChips, lane } from '../workflows.js';
import { addDays } from '../data.js';

let local = { tab: 'invoices', filter: 'all' };

const BUCKETS = ['Current', '1–30', '31–60', '61–90', '90+'];
const BUCKET_COLORS = [0, 2, 3, 5, 1];
const sum = (arr, fn) => arr.reduce((s, x) => s + (Number(fn(x)) || 0), 0);
const daysBetween = (a, b) => Math.round((new Date(String(b).slice(0, 10)) - new Date(String(a).slice(0, 10))) / 86400000);
const lastPayDate = (inv) => inv.payments.reduce((m, p) => (p.date > m ? p.date : m), '');
const statusOf = (inv) => (store.isOverdue(inv) ? 'Overdue' : inv.status);
const bucketOf = (inv) => { const dpd = -store.daysUntil(inv.due); return dpd <= 0 ? 0 : dpd <= 30 ? 1 : dpd <= 60 ? 2 : dpd <= 90 ? 3 : 4; };
const factBadge = (inv) => (inv.factoring.status === 'Not submitted' ? html`<span class="muted small">Not factored</span>` : badge(inv.factoring.status));

export function render(el, { params }) {
  const id = params && params[0];
  if (id) return renderDetail(el, id);
  return renderList(el);
}

// ---------------------------------------------------------------- list
function renderList(el) {
  const s = store.state;
  const t = store.today();
  const m = store.metrics();
  const from30 = addDays(t, -30);
  const payments = s.invoices.flatMap((inv) => inv.payments.map((p) => ({ p, inv })));
  const paid30 = sum(payments.filter((x) => x.p.date >= from30), (x) => x.p.amount);
  const paidInv = s.invoices.filter((i) => i.status === 'Paid' && i.payments.length);
  const avgDays = paidInv.length ? Math.round(sum(paidInv, (i) => daysBetween(i.issued, lastPayDate(i))) / paidInv.length) : 0;
  const delivered = s.loads.filter((l) => l.status === 'Delivered');
  const ready = delivered.filter((l) => !l.invoiceId && store.docState(l).POD === 'Approved');
  const counts = {
    all: s.invoices.length,
    open: s.invoices.filter((i) => i.status !== 'Paid').length,
    overdue: s.invoices.filter((i) => store.isOverdue(i)).length,
    paid: s.invoices.filter((i) => i.status === 'Paid').length,
  };

  el.innerHTML = String(html`<div class="view-root">
    ${pageHeader({
      title: 'Billing & Invoicing',
      subtitle: 'Invoice delivered loads, record payments and follow up on what is owed.',
      actions: html`<button class="btn ghost" data-act="tab" data-to="aging">${ic('reports')}<span>Aging report</span></button>
        <button class="btn primary" data-act="tab" data-to="ready">${ic('invoice')}<span>Ready to invoice${ready.length ? ` (${ready.length})` : ''}</span></button>`,
    })}
    <div class="grid k5">
      ${kpi({ label: 'Outstanding', value: fmt.money(m.outstanding), sub: `${m.outstandingCount} open invoices`, iconName: 'invoice' })}
      ${kpi({ label: 'Overdue', value: fmt.money(m.overdue), sub: m.overdueCount ? `${m.overdueCount} past due date` : 'Nothing overdue', iconName: 'alert', tone: m.overdueCount ? 'red' : '' })}
      ${kpi({ label: 'Paid, last 30 days', value: fmt.money(paid30), sub: `${payments.filter((x) => x.p.date >= from30).length} payments`, iconName: 'money', tone: 'navy' })}
      ${kpi({ label: 'Avg days to pay', value: avgDays ? `${avgDays} days` : '—', sub: `Across ${paidInv.length} paid invoices`, iconName: 'clock', tone: 'blue' })}
      ${kpi({ label: 'Ready to invoice', value: fmt.num(ready.length), sub: ready.length ? fmt.money(sum(ready, (l) => store.loadRevenue(l))) : 'Nothing waiting', iconName: 'check', tone: ready.length ? 'amber' : '' })}
    </div>
    <div class="card mt">
      ${tabs([
        ['invoices', 'Invoices', s.invoices.length],
        ['ready', 'Ready to invoice', delivered.length],
        ['payments', 'Payments', payments.length],
        ['aging', 'Aging', null],
      ], local.tab)}
      <div id="bill-pane"></div>
    </div>
  </div>`);
  const root = el.firstElementChild;
  const pane = root.querySelector('#bill-pane');

  if (local.tab === 'invoices') renderInvoices(pane, counts);
  else if (local.tab === 'ready') renderReady(pane, delivered);
  else if (local.tab === 'payments') renderPayments(pane, payments, from30);
  else renderAging(pane);

  const go = (tab) => { local.tab = tab; render(el, { params: [] }); };
  on(root, 'click', '[data-tab]', (e, b) => go(b.dataset.tab));
  on(root, 'click', '[data-act]', (e, b) => {
    const act = b.dataset.act; const id = b.dataset.id;
    if (act === 'tab') go(b.dataset.to);
    if (act === 'filter') { local.filter = b.dataset.f; render(el, { params: [] }); }
    if (act === 'preview') openInvoicePreview(id);
    if (act === 'pay') openPaymentDialog(id);
    if (act === 'generate') {
      const l = store.load(id);
      const inv = attempt(() => store.generateInvoice(id));
      if (inv) { toast(`Invoice ${inv.number} created for ${l?.number || 'the load'}`); openInvoicePreview(inv.id); }
    }
    if (act === 'upload-pod') openUploadDialog({ loadId: id, type: 'POD' });
    if (act === 'review-pod') openDocPreview(id);
  });
}

function renderInvoices(pane, counts) {
  const s = store.state;
  const f = local.filter;
  const rows = s.invoices.filter((i) => (f === 'open' ? i.status !== 'Paid' : f === 'overdue' ? store.isOverdue(i) : f === 'paid' ? i.status === 'Paid' : true));
  const brokers = [...new Set(s.invoices.map((i) => i.brokerId))].map((id) => store.broker(id)).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
  const filterBtns = html`<div class="btn-group" role="group" aria-label="Invoice status">
    ${[['all', 'All'], ['open', 'Open'], ['overdue', 'Overdue'], ['paid', 'Paid']].map(([k, label]) => html`<button type="button" class="${f === k ? 'active' : ''}" data-act="filter" data-f="${k}" aria-pressed="${f === k}">${label} <span class="muted">${counts[k]}</span></button>`)}
  </div>`;
  dataTable(pane, {
    key: 'billing-invoices',
    rows,
    search: (i) => `${i.number} ${store.broker(i.brokerId)?.name || ''} ${store.load(i.loadId)?.number || ''} ${store.load(i.loadId)?.brokerRef || ''}`,
    searchPlaceholder: 'Search invoice, broker or load',
    filters: [
      { key: 'broker', label: 'Broker', options: brokers.map((b) => [b.id, b.name]), value: (i) => i.brokerId },
      { key: 'fact', label: 'Factoring', options: ['Not submitted', 'Submitted', 'Funded', 'Disputed', 'Closed'], value: (i) => i.factoring.status },
    ],
    toolbar: filterBtns,
    defaultSort: { key: 'issued', dir: -1 },
    rowHref: (i) => `#/billing/${i.id}`,
    columns: [
      { key: 'number', label: 'Invoice', sort: (i) => i.number, render: (i) => html`<a class="cell-main" href="#/billing/${i.id}">${i.number}</a>` },
      { key: 'broker', label: 'Broker', sort: (i) => store.broker(i.brokerId)?.name || '', render: (i) => { const b = store.broker(i.brokerId); return b ? html`<a href="#/brokers/${b.id}">${b.name}</a>` : '—'; } },
      { key: 'load', label: 'Load', sort: (i) => store.load(i.loadId)?.number || '', render: (i) => { const l = store.load(i.loadId); return l ? html`<a href="#/loads/${l.id}">${l.number}</a>` : '—'; } },
      { key: 'issued', label: 'Issued', sort: (i) => i.issued, render: (i) => fmt.date(i.issued) },
      { key: 'due', label: 'Due', sort: (i) => i.due, render: (i) => html`${fmt.date(i.due)}${store.isOverdue(i) ? html`<div class="cell-sub" style="color:var(--t-red)">${-store.daysUntil(i.due)} days late</div>` : ''}` },
      { key: 'amount', label: 'Amount', align: 'right', sort: (i) => i.amount, render: (i) => fmt.money(i.amount, true) },
      { key: 'balance', label: 'Balance', align: 'right', sort: (i) => store.invoiceBalance(i), render: (i) => fmt.money(store.invoiceBalance(i), true) },
      { key: 'status', label: 'Status', sort: (i) => statusOf(i), render: (i) => badge(statusOf(i)) },
      { key: 'fact', label: 'Factoring', sort: (i) => i.factoring.status, render: (i) => factBadge(i) },
      { key: 'act', label: '', render: (i) => html`<div class="row" style="gap:4px;justify-content:flex-end"><button class="btn ghost xs" data-act="preview" data-id="${i.id}">View</button>${i.status !== 'Paid' ? html`<button class="btn ghost xs" data-act="pay" data-id="${i.id}">${ic('money')}<span>Pay</span></button>` : ''}</div>` },
    ],
    empty: 'No invoices match these filters.',
  });
}

function renderReady(pane, delivered) {
  if (!delivered.length) { pane.innerHTML = String(html`<div class="card-body">${empty('No delivered loads are waiting to be invoiced.', 'check')}</div>`); return; }
  const rows = [...delivered].sort((a, b) => a.delivery.date.localeCompare(b.delivery.date));
  pane.innerHTML = String(html`<div class="card-body" style="padding-bottom:0"><div class="notice">${ic('info')}<span>An invoice needs an approved proof of delivery. Generating an invoice marks the load invoiced and opens the invoice for printing or e-mail (simulated).</span></div></div><div id="ready-tbl"></div>`);
  dataTable(pane.querySelector('#ready-tbl'), {
    key: 'billing-ready',
    rows,
    search: (l) => `${l.number} ${store.broker(l.brokerId)?.name || ''} ${l.pickup.city} ${l.delivery.city}`,
    searchPlaceholder: 'Search delivered loads',
    columns: [
      { key: 'number', label: 'Load', sort: (l) => l.number, render: (l) => html`<a class="cell-main" href="#/loads/${l.id}">${l.number}</a><div class="cell-sub">Ref ${l.brokerRef || '—'}</div>` },
      { key: 'broker', label: 'Broker', sort: (l) => store.broker(l.brokerId)?.name || '', render: (l) => store.broker(l.brokerId)?.name || '—' },
      { key: 'lane', label: 'Lane', render: (l) => lane(l) },
      { key: 'delivered', label: 'Delivered', sort: (l) => l.delivery.date, render: (l) => html`${fmt.date(l.delivery.date)}<div class="cell-sub">${Math.max(0, -store.daysUntil(l.delivery.date))} days ago</div>` },
      { key: 'docs', label: 'Documents', render: (l) => docChips(l) },
      { key: 'amount', label: 'Amount', align: 'right', sort: (l) => store.loadRevenue(l), render: (l) => fmt.money(store.loadRevenue(l), true) },
      { key: 'act', label: '', render: (l) => {
        const pod = store.docState(l).POD;
        const pending = pod === 'Pending review' ? store.docsFor(l.id).find((d) => d.type === 'POD' && d.status === 'Pending review') : null;
        return html`<div class="row" style="gap:4px;justify-content:flex-end">
          ${pod === 'Missing' || pod === 'Rejected' ? html`<button class="btn ghost xs" data-act="upload-pod" data-id="${l.id}">${ic('upload')}<span>Upload POD</span></button>` : ''}
          ${pending ? html`<button class="btn ghost xs" data-act="review-pod" data-id="${pending.id}">Review POD</button>` : ''}
          <button class="btn ${pod === 'Approved' ? 'primary' : 'ghost'} xs" data-act="generate" data-id="${l.id}">${ic('invoice')}<span>Generate invoice</span></button>
        </div>`;
      } },
    ],
    empty: 'No loads match.',
  });
}

function renderPayments(pane, payments, from30) {
  const methods = [...new Set(payments.map((x) => x.p.method))].sort();
  const total = sum(payments, (x) => x.p.amount);
  const last30 = payments.filter((x) => x.p.date >= from30);
  const byMethod = methods.map((mth) => [mth, sum(payments.filter((x) => x.p.method === mth), (x) => x.p.amount)]);
  pane.innerHTML = String(html`<div class="card-body"><div class="stat-row">
      <div class="stat-mini"><span>All payments</span><strong>${fmt.money(total)}</strong></div>
      <div class="stat-mini"><span>Last 30 days</span><strong>${fmt.money(sum(last30, (x) => x.p.amount))}</strong></div>
      ${byMethod.map(([mth, v]) => html`<div class="stat-mini"><span>${mth}</span><strong>${fmt.money(v)}</strong></div>`)}
    </div></div><div id="pay-tbl"></div>`);
  dataTable(pane.querySelector('#pay-tbl'), {
    key: 'billing-payments',
    rows: payments,
    search: ({ p, inv }) => `${inv.number} ${p.reference} ${p.method} ${store.broker(inv.brokerId)?.name || ''}`,
    searchPlaceholder: 'Search invoice, reference or broker',
    filters: [{ key: 'method', label: 'Method', options: methods, value: ({ p }) => p.method }],
    defaultSort: { key: 'date', dir: -1 },
    rowHref: ({ inv }) => `#/billing/${inv.id}`,
    columns: [
      { key: 'date', label: 'Date', sort: ({ p }) => p.date, render: ({ p }) => fmt.dateLong(p.date) },
      { key: 'invoice', label: 'Invoice', sort: ({ inv }) => inv.number, render: ({ inv }) => html`<a href="#/billing/${inv.id}">${inv.number}</a>` },
      { key: 'broker', label: 'From', sort: ({ inv }) => store.broker(inv.brokerId)?.name || '', render: ({ inv }) => store.broker(inv.brokerId)?.name || '—' },
      { key: 'load', label: 'Load', render: ({ inv }) => { const l = store.load(inv.loadId); return l ? html`<a href="#/loads/${l.id}">${l.number}</a>` : '—'; } },
      { key: 'method', label: 'Method', sort: ({ p }) => p.method, render: ({ p }) => badge(p.method, p.method === 'Factoring' ? 'teal' : p.method === 'Check' ? 'slate' : 'blue') },
      { key: 'ref', label: 'Reference', render: ({ p }) => html`<span class="mono">${p.reference || '—'}</span>` },
      { key: 'amount', label: 'Amount', align: 'right', sort: ({ p }) => p.amount, render: ({ p }) => fmt.money(p.amount, true) },
    ],
    empty: 'No payments recorded yet.',
  });
}

function renderAging(pane) {
  const s = store.state;
  const open = s.invoices.filter((i) => i.status !== 'Paid' && store.invoiceBalance(i) > 0);
  const byBroker = new Map();
  for (const inv of open) {
    const row = byBroker.get(inv.brokerId) || { b: store.broker(inv.brokerId), v: [0, 0, 0, 0, 0], n: 0 };
    row.v[bucketOf(inv)] += store.invoiceBalance(inv); row.n++;
    byBroker.set(inv.brokerId, row);
  }
  const rows = [...byBroker.values()].map((r) => ({ ...r, total: sum(r.v, (x) => x) })).sort((a, b) => b.total - a.total);
  const totals = BUCKETS.map((_, k) => sum(rows, (r) => r.v[k]));
  const grand = sum(totals, (x) => x);
  if (!rows.length) { pane.innerHTML = String(html`<div class="card-body">${empty('No open receivables. Everything is paid.', 'check')}</div>`); return; }
  const shortName = (b) => (b ? b.name.split(' ').slice(0, 2).join(' ') : '—');
  pane.innerHTML = String(html`<div class="card-body">
      <div class="stat-row">${BUCKETS.map((label, k) => html`<div class="stat-mini"><span>${k === 0 ? 'Current (not due)' : `${label} days past due`}</span><strong>${fmt.money(totals[k])}</strong></div>`)}</div>
      <div class="mt" id="aging-chart"></div>
    </div>
    <div class="table-wrap"><table class="table">
      <thead><tr><th>Broker</th><th class="num">Invoices</th>${BUCKETS.map((b) => html`<th class="num">${b}</th>`)}<th class="num">Total</th></tr></thead>
      <tbody>
        ${rows.map((r) => html`<tr>
          <td data-label="Broker">${r.b ? html`<a class="cell-main" href="#/brokers/${r.b.id}">${r.b.name}</a>` : '—'}</td>
          <td class="num" data-label="Invoices">${r.n}</td>
          ${r.v.map((v, k) => html`<td class="num" data-label="${BUCKETS[k]}" ${k >= 3 && v ? safe('style="color:var(--t-red);font-weight:620"') : ''}>${v ? fmt.money(v) : html`<span class="muted">—</span>`}</td>`)}
          <td class="num strong" data-label="Total">${fmt.money(r.total)}</td>
        </tr>`)}
        <tr><td class="strong" data-label="">Total</td><td class="num strong" data-label="Invoices">${open.length}</td>${totals.map((v, k) => html`<td class="num strong" data-label="${BUCKETS[k]}">${fmt.money(v)}</td>`)}<td class="num strong" data-label="Total">${fmt.money(grand)}</td></tr>
      </tbody>
    </table></div>`);
  charts.bars(pane.querySelector('#aging-chart'), {
    labels: rows.slice(0, 10).map((r) => shortName(r.b)),
    series: BUCKETS.map((label, k) => ({ name: label === 'Current' ? 'Current' : `${label} days`, values: rows.slice(0, 10).map((r) => r.v[k]), color: BUCKET_COLORS[k] })),
    stacked: true,
    height: 240,
  });
}

// ---------------------------------------------------------------- detail
function renderDetail(el, id) {
  const inv = store.invoice(id);
  if (!inv) {
    el.innerHTML = String(html`<div class="view-root"><div class="crumbs"><a href="#/billing">Billing & Invoicing</a></div>
      <div class="card">${empty('This invoice was not found. It may have been removed when the demo was reset.', 'invoice')}<div class="card-foot"><a class="btn primary" href="#/billing">Back to invoices</a></div></div></div>`);
    return;
  }
  const l = store.load(inv.loadId); const b = store.broker(inv.brokerId); const f = inv.factoring;
  const paid = store.invoicePaid(inv); const bal = store.invoiceBalance(inv);
  const st = statusOf(inv);
  const dueIn = store.daysUntil(inv.due);
  const pays = [...inv.payments].sort((a, c) => c.date.localeCompare(a.date));

  el.innerHTML = String(html`<div class="view-root">
    <div class="crumbs"><a href="#/billing">Billing & Invoicing</a>${ic('chevronRight')}<span>${inv.number}</span></div>
    ${pageHeader({
      title: html`Invoice ${inv.number}`,
      subtitle: html`${badge(st)} ${f.status !== 'Not submitted' ? badge(`Factoring: ${f.status}`, 'teal') : ''} <span class="muted">${b?.name || ''}${l ? ` · ${l.number}` : ''}</span>`,
      actions: html`<button class="btn ghost" data-act="print">${ic('print')}<span>Print / PDF</span></button>
        <button class="btn ghost" data-act="email">${ic('external')}<span>Email to broker</span></button>
        ${f.status === 'Not submitted' && inv.status !== 'Paid' ? html`<button class="btn" data-act="factor">${ic('factoring')}<span>Submit to factoring</span></button>` : ''}
        ${inv.status !== 'Paid' ? html`<button class="btn primary" data-act="pay">${ic('money')}<span>Record payment</span></button>` : ''}`,
    })}
    <div class="grid c-main">
      <div class="card pad">${invoicePaper(inv)}</div>
      <div class="stack">
        <div class="card">
          <div class="card-head"><h3>Summary</h3>${badge(st)}</div>
          <div class="card-body">
            <div class="stat-row">
              <div class="stat-mini"><span>Amount</span><strong>${fmt.money(inv.amount, true)}</strong></div>
              <div class="stat-mini"><span>Balance</span><strong>${fmt.money(bal, true)}</strong></div>
            </div>
            <dl class="kv mt">
              <dt>Bill to</dt><dd>${b ? html`<a href="#/brokers/${b.id}">${b.name}</a>` : '—'}</dd>
              <dt>Load</dt><dd>${l ? html`<a href="#/loads/${l.id}">${l.number}</a> ${badge(l.status)}` : '—'}</dd>
              ${l ? html`<dt>Lane</dt><dd>${lane(l, true)}</dd>` : ''}
              <dt>Issued</dt><dd>${fmt.dateLong(inv.issued)} <span class="muted small">(${store.invoiceAge(inv)} days ago)</span></dd>
              <dt>Due</dt><dd>${fmt.dateLong(inv.due)} ${inv.status === 'Paid' ? '' : dueIn < 0 ? html`<span class="small" style="color:var(--t-red)">${-dueIn} days overdue</span>` : html`<span class="muted small">in ${dueIn} days</span>`}</dd>
              <dt>Terms</dt><dd>Net ${b?.terms ?? store.state.company.invoiceTerms} days</dd>
              <dt>Paid to date</dt><dd>${fmt.money(paid, true)}</dd>
              ${l ? html`<dt>Documents</dt><dd>${docChips(l)}</dd>` : ''}
            </dl>
          </div>
        </div>
        <div class="card">
          <div class="card-head"><h3>Payment history</h3><span class="sub">${pays.length} payment${pays.length === 1 ? '' : 's'}</span></div>
          ${pays.length ? html`<ul class="list">${pays.map((p) => html`<li><span class="doc-icon">${ic('money')}</span><div class="grow"><b>${fmt.money(p.amount, true)}</b> <span class="muted small">· ${p.method}</span><div class="muted small">${fmt.dateLong(p.date)}${p.reference ? html` · <span class="mono">${p.reference}</span>` : ''}</div></div></li>`)}</ul>`
            : html`<div class="card-body">${empty('No payments yet.', 'clock')}</div>`}
          ${inv.status !== 'Paid' ? html`<div class="card-foot"><button class="btn primary sm" data-act="pay">${ic('plus')}<span>Record payment</span></button></div>` : ''}
        </div>
        <div class="card">
          <div class="card-head"><h3>Factoring</h3>${f.status === 'Not submitted' ? badge('Not submitted') : badge(f.status)}</div>
          <div class="card-body">
            ${f.status === 'Not submitted'
              ? html`<p class="muted small">Not submitted. ${inv.status === 'Paid' ? 'Paid invoices cannot be factored.' : `Submitting advances about ${fmt.money(inv.amount * f.advancePct, true)} (${fmt.pct(f.advancePct)}) less a ${fmt.pct(f.feePct, 1)} fee (simulated).`}</p>`
              : html`<dl class="kv">
                <dt>Submitted</dt><dd>${fmt.dateLong(f.submittedAt)}</dd>
                <dt>Funded</dt><dd>${fmt.dateLong(f.fundedAt)}</dd>
                <dt>Advance</dt><dd>${fmt.money(f.advance, true)} <span class="muted small">(${fmt.pct(f.advancePct)})</span></dd>
                <dt>Fee</dt><dd>${fmt.money(f.fee, true)} <span class="muted small">(${fmt.pct(f.feePct, 1)})</span></dd>
                <dt>Reserve</dt><dd>${fmt.money(f.reserve, true)}</dd>
                ${f.disputeReason ? html`<dt>Dispute</dt><dd style="color:var(--t-red)">${f.disputeReason}</dd>` : ''}
              </dl>`}
          </div>
          <div class="card-foot">
            <a class="btn ghost sm" href="#/factoring">Open factoring</a>
            ${f.status === 'Not submitted' && inv.status !== 'Paid' ? html`<button class="btn sm" data-act="factor">${ic('factoring')}<span>Submit to factoring</span></button>` : ''}
          </div>
        </div>
      </div>
    </div>
  </div>`);
  const root = el.firstElementChild;

  on(root, 'click', '[data-act]', async (e, btn) => {
    const act = btn.dataset.act;
    if (act === 'print') window.print();
    if (act === 'email') toast(`Invoice ${inv.number} e-mail to ${b?.email || 'the broker'} simulated. Nothing was sent.`, 'info');
    if (act === 'pay') openPaymentDialog(inv.id);
    if (act === 'factor') {
      const ok = await confirmDialog({ title: 'Submit to factoring?', message: `${inv.number} (${fmt.money(inv.amount, true)}) will be submitted to the factoring company on file. Expected advance ${fmt.money(inv.amount * f.advancePct, true)}. Simulated: nothing is sent.`, confirmLabel: 'Submit' });
      if (ok) attempt(() => store.submitToFactoring(inv.id), `${inv.number} submitted to factoring (simulated)`);
    }
  });
}
