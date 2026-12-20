// Payroll & Settlements: run driver settlements for a pay period, approve and mark them paid
// (simulated, no money moves), track advances and deductions, and explain the pay rules.
import { store } from '../store.js';
import { config } from '../config.js';
import { addDays } from '../data.js';
import { html, safe, ic, fmt, badge, pageHeader, kpi, tabs, dataTable, modal, toast, attempt, on, formValues, field, options, empty, avatar, confirmDialog } from '../ui.js';

// A deduction shown as negative money; zero is shown plainly, not as "−$0.00".
const neg = (v) => (Number(v) > 0.004 ? `−${fmt.money(v, true)}` : fmt.money(0, true));

const local = { tab: 'run', period: 'last', from: '', to: '' };
const DONE = ['Delivered', 'Invoiced', 'Paid'];

function periodRange() {
  const t = store.today();
  const wk = store.weekStart(t);
  if (local.period === 'this') return { from: wk, to: addDays(wk, 6) };
  if (local.period === 'last') return { from: addDays(wk, -7), to: addDays(wk, -1) };
  let from = local.from || addDays(wk, -14);
  let to = local.to || t;
  if (from > to) [from, to] = [to, from];
  return { from, to };
}

const sumDed = (s) => (s.deductions || []).reduce((a, x) => a + Number(x.amount || 0), 0);

/** Printable pay statement for a settlement or a preview (same shape). */
function statementPaper(s, { preview = false } = {}) {
  const c = store.state.company;
  const d = store.driver(s.driverId);
  const lines = s.lines || [];
  const deds = s.deductions || [];
  const miles = lines.reduce((a, x) => a + Number(x.miles || 0), 0);
  return html`<div class="paper printable">
    <div class="paper-head">
      <div class="paper-brand"><span class="brand-mark">${ic('logo')}</span><div><b>${c.name}</b><div class="muted small">${c.address}<br>${c.city}, ${c.state} ${c.zip} · ${c.phone}</div></div></div>
      <div class="right"><h2>PAY STATEMENT</h2><div><b>${preview ? 'Preview (not saved)' : s.number}</b></div>
        <div class="muted small">Pay period ${fmt.dateLong(s.from)} – ${fmt.dateLong(s.to)}</div>
        ${s.status === 'Paid' ? html`<div class="mt-sm"><span class="stamp">PAID</span></div>` : ''}</div>
    </div>
    <div class="paper-head mt">
      <div><div class="muted small">PAY TO</div><b>${d?.name || 'Unknown driver'}</b>
        <div class="small">${d?.type || ''}${d ? html` · ${store.payLabel(d)}` : ''}<br>Home base ${d?.homeBase || '—'}</div></div>
      <div class="right small"><div class="muted">STATUS</div><b>${preview ? 'Preview' : s.status}</b>
        ${s.paidAt ? html`<div>Paid ${fmt.dateLong(s.paidAt)} (simulated)</div>` : ''}
        ${s.createdAt ? html`<div class="muted">Created ${fmt.dateLong(s.createdAt)}</div>` : ''}</div>
    </div>
    <table><thead><tr><th>Load</th><th>Lane</th><th class="num">Miles</th><th class="num">Load revenue</th><th class="num">Driver pay</th></tr></thead><tbody>
      ${lines.length ? lines.map((x) => html`<tr><td><b>${x.number}</b></td><td>${x.lane}</td><td class="num">${fmt.num(x.miles)}</td><td class="num">${fmt.money(x.revenue, true)}</td><td class="num">${fmt.money(x.pay, true)}</td></tr>`)
        : html`<tr><td colspan="5" class="muted">No delivered loads in this period.</td></tr>`}
      <tr><td colspan="2"><b>Gross pay</b> <span class="muted small">(${lines.length} load${lines.length === 1 ? '' : 's'})</span></td><td class="num"><b>${fmt.num(miles)}</b></td><td></td><td class="num"><b>${fmt.money(s.gross, true)}</b></td></tr>
    </tbody></table>
    <table><thead><tr><th>Deductions</th><th class="num">Amount</th></tr></thead><tbody>
      ${deds.length ? deds.map((x) => html`<tr><td>${x.type}</td><td class="num">${neg(x.amount)}</td></tr>`) : html`<tr><td class="muted">No deductions</td><td class="num">${fmt.money(0, true)}</td></tr>`}
      <tr><td>Total deductions</td><td class="num">${neg(sumDed(s))}</td></tr>
      <tr class="total"><td>Net pay</td><td class="num">${fmt.money(s.net, true)}</td></tr>
    </tbody></table>
    <p class="demo-mark">${config.appName} demo document · fictional data · not a real pay statement. No money is moved by this app.</p>
  </div>`;
}

function openPreview(driverId, range) {
  let p;
  try { p = store.previewSettlement(driverId, range.from, range.to); } catch (e) { toast(e.message, 'error'); return; }
  const d = store.driver(driverId);
  modal({
    title: `Settlement preview · ${d?.name || ''}`, subtitle: `${fmt.dateLong(range.from)} – ${fmt.dateLong(range.to)}`, size: 'lg',
    body: statementPaper({ ...p, status: 'Preview' }, { preview: true }),
    actions: [
      { label: 'Close' },
      { label: safe(`${ic('print')} Print`), onClick: () => { window.print(); return false; } },
      ...(p.lines.length ? [{ label: 'Create settlement', kind: 'primary', onClick: () => (attempt(() => store.createSettlement(driverId, range.from, range.to), `Settlement drafted for ${d?.name}`) ? undefined : false) }] : []),
    ],
  });
}

function openAdvanceDialog(driverId = '') {
  const drivers = store.state.drivers.filter((d) => d.status !== 'Inactive');
  const body = html`<form class="form-grid">
    ${field('Driver', html`<select class="select" name="driverId" required>${options(drivers.map((d) => [d.id, `${d.name} · ${d.type}`]), driverId, 'Choose a driver')}</select>`, '', 'full')}
    ${field('Amount', html`<input class="input" name="amount" type="number" min="1" step="0.01" placeholder="200.00" required>`)}
    ${field('Reason', html`<select class="select" name="note">${options(['Fuel advance', 'Cash advance', 'Lumper advance', 'Repair advance', 'Other'], 'Fuel advance')}</select>`)}
    <p class="full muted small">The advance is deducted automatically on the driver's next settlement. Demo only: no money moves.</p>
  </form>`;
  modal({
    title: 'Record advance', body,
    actions: [{ label: 'Cancel' }, { label: 'Record advance', kind: 'primary', onClick: (m) => { const v = formValues(m.querySelector('form')); return attempt(() => store.addAdvance(v.driverId, v.amount, v.note), 'Advance recorded') ? undefined : false; } }],
  });
}

async function settlementAction(act, id, navigate) {
  const s = store.settlement(id);
  if (!s) return;
  const name = store.driver(s.driverId)?.name || '';
  if (act === 'approve') attempt(() => store.setSettlementStatus(id, 'Approved'), `Settlement ${s.number} approved`);
  if (act === 'to-draft') attempt(() => store.setSettlementStatus(id, 'Draft'), `Settlement ${s.number} returned to draft`);
  if (act === 'pay') {
    if (await confirmDialog({ title: 'Mark settlement paid?', message: `Records ${fmt.money(s.net, true)} as paid to ${name}. This is simulated: no money moves and no bank or payroll provider is contacted.`, confirmLabel: 'Mark paid (simulated)' })) {
      attempt(() => store.setSettlementStatus(id, 'Paid'), `Settlement ${s.number} marked paid (simulated, no money moved)`);
    }
  }
  if (act === 'delete') {
    if (await confirmDialog({ title: 'Delete draft settlement?', message: `${s.number} for ${name} will be removed. Its loads become unsettled again and any advances it recovered are reopened.`, confirmLabel: 'Delete draft', danger: true })) {
      if (attempt(() => store.deleteSettlement(id), `Settlement ${s.number} deleted`) && navigate) { local.tab = 'settlements'; navigate('payroll'); }
    }
  }
}

function statusActions(s, size = 'sm') {
  if (s.status === 'Draft') return html`<button type="button" class="btn primary ${size}" data-act="approve" data-id="${s.id}">${ic('check')} Approve</button><button type="button" class="btn danger-ghost ${size}" data-act="delete" data-id="${s.id}">${ic('trash')} Delete draft</button>`;
  if (s.status === 'Approved') return html`<button type="button" class="btn primary ${size}" data-act="pay" data-id="${s.id}">${ic('money')} Mark paid (simulated)</button><button type="button" class="btn ghost ${size}" data-act="to-draft" data-id="${s.id}">Back to draft</button>`;
  return html`<span class="muted small">Paid ${fmt.date(s.paidAt)}</span>`;
}

// ---------------------------------------------------------------- detail page
function renderDetail(el, ctx, id) {
  const s = store.settlement(id);
  if (!s) {
    el.innerHTML = String(html`<div><div class="crumbs"><a href="#/payroll">Payroll &amp; Settlements</a></div>
      <div class="card">${empty('This settlement was not found. It may have been deleted, or the demo data was reset.', 'payroll')}<div class="card-foot"><a class="btn primary sm" href="#/payroll">Back to payroll</a></div></div></div>`);
    return;
  }
  const d = store.driver(s.driverId);
  el.innerHTML = String(html`<div>
    <div class="crumbs"><a href="#/payroll">Payroll &amp; Settlements</a>${ic('chevronRight')}<span>${s.number}</span></div>
    ${pageHeader({
      title: html`Settlement ${s.number} ${badge(s.status)}`,
      subtitle: `${d?.name || 'Unknown driver'} · ${fmt.dateLong(s.from)} – ${fmt.dateLong(s.to)}`,
      actions: html`${statusActions(s, '')}<button type="button" class="btn" data-act="print">${ic('print')} Print / PDF</button>`,
    })}
    <div class="grid c-main">
      <div>${statementPaper(s)}</div>
      <div class="stack">
        <div class="card"><div class="card-head"><h3>${ic('payroll')} Summary</h3></div><div class="card-body">
          <dl class="kv">
            <dt>Driver</dt><dd>${d ? html`<a href="#/drivers/${d.id}">${d.name}</a>` : '—'}</dd>
            <dt>Pay rule</dt><dd>${d ? store.payLabel(d) : '—'}</dd>
            <dt>Loads</dt><dd>${(s.lines || []).length}</dd>
            <dt>Gross pay</dt><dd>${fmt.money(s.gross, true)}</dd>
            <dt>Deductions</dt><dd>${neg(sumDed(s))}</dd>
            <dt>Net pay</dt><dd><b>${fmt.money(s.net, true)}</b></dd>
            <dt>Status</dt><dd>${badge(s.status)}</dd>
            <dt>Created</dt><dd>${fmt.dateTime(s.createdAt)}</dd>
            <dt>Paid</dt><dd>${s.paidAt ? fmt.dateLong(s.paidAt) : '—'}</dd>
          </dl>
        </div></div>
        <div class="card"><div class="card-head"><h3>${ic('loads')} Loads on this statement</h3></div>
          <ul class="list">${(s.lines || []).map((x) => html`<li><div class="grow"><a class="row-link" href="#/loads/${x.loadId}"><b>${x.number}</b></a><div class="muted small">${x.lane} · ${fmt.miles(x.miles)}</div></div><b class="num">${fmt.money(x.pay, true)}</b></li>`)}</ul>
        </div>
        <div class="notice">${ic('info')}<span>Workflow: <b>Draft</b> → <b>Approved</b> → <b>Paid</b>. Marking a settlement paid only records it in the demo; no money moves and no payroll provider or bank is connected.</span></div>
      </div>
    </div>
  </div>`);
  const root = el.firstElementChild;
  on(root, 'click', '[data-act]', (e, b) => {
    const act = b.dataset.act;
    if (act === 'print') { window.print(); return; }
    settlementAction(act, b.dataset.id, ctx.navigate);
  });
}

// ---------------------------------------------------------------- main page
export function render(el, ctx) {
  const { params = [] } = ctx || {};
  if (params[0]) return renderDetail(el, ctx, params[0]);
  const rerender = () => render(el, ctx);
  const s = store.state;
  const t = store.today();
  const since = addDays(t, -30);
  const monthFrom = t.slice(0, 8) + '01';

  // KPIs
  let unsettledDrivers = 0; let unsettledGross = 0;
  for (const d of s.drivers) {
    const loads = store.unsettledLoads(d.id, since, t);
    if (loads.length) { unsettledDrivers++; unsettledGross += loads.reduce((a, l) => a + store.driverPay(d, l), 0); }
  }
  const monthSt = s.settlements.filter((x) => (x.createdAt || '').slice(0, 10) >= monthFrom);
  const cnt = (st) => monthSt.filter((x) => x.status === st).length;
  const openAdv = s.advances.filter((a) => !a.recovered);

  const range = periodRange();
  const runRows = s.drivers.map((d) => ({ d, p: store.previewSettlement(d.id, range.from, range.to) }))
    .filter(({ d, p }) => d.status === 'Active' || p.lines.length);
  const ready = runRows.filter((r) => r.p.lines.length);

  el.innerHTML = String(html`<div>
    ${pageHeader({
      title: 'Payroll & Settlements',
      subtitle: 'Driver pay from delivered loads, deductions and advances. Payments are simulated; no money moves.',
      actions: html`<button type="button" class="btn" data-act="advance">${ic('plus')} Record advance</button><button type="button" class="btn primary" data-act="goto-run">${ic('payroll')} Run settlements</button>`,
    })}
    <div class="grid k4 mb">
      ${kpi({ label: 'Drivers with unsettled loads', value: fmt.num(unsettledDrivers), sub: 'delivered in the last 30 days', iconName: 'driver' })}
      ${kpi({ label: 'Unsettled gross pay', value: fmt.money(unsettledGross), sub: 'last 30 days, before deductions', iconName: 'money', tone: 'amber' })}
      ${kpi({ label: 'Settlements this month', value: fmt.num(monthSt.length), sub: `${cnt('Draft')} draft · ${cnt('Approved')} approved · ${cnt('Paid')} paid`, iconName: 'payroll', tone: 'navy' })}
      ${kpi({ label: 'Open advances', value: fmt.money(openAdv.reduce((a, x) => a + x.amount, 0)), sub: `${openAdv.length} to recover on next settlement`, iconName: 'clock', tone: 'violet' })}
    </div>
    ${tabs([['run', 'Run settlements', ready.length], ['settlements', 'Settlements', s.settlements.length], ['advances', 'Advances & deductions', openAdv.length], ['rules', 'Pay rules']], local.tab)}
    <div id="tab-body"></div>
  </div>`);
  const root = el.firstElementChild;
  const body = root.querySelector('#tab-body');

  if (local.tab === 'run') {
    const totals = ready.reduce((a, r) => ({ gross: a.gross + r.p.gross, ded: a.ded + r.p.totalDeductions, net: a.net + r.p.net, loads: a.loads + r.p.lines.length }), { gross: 0, ded: 0, net: 0, loads: 0 });
    body.innerHTML = String(html`<div class="card">
      <div class="card-head"><h3>${ic('calendar')} Pay period</h3>
        <div class="row wrap">
          <div class="btn-group" role="group" aria-label="Pay period">${[['this', 'This week'], ['last', 'Last week'], ['custom', 'Custom']].map(([k, l]) => html`<button type="button" class="${local.period === k ? 'active' : ''}" data-period="${k}">${l}</button>`)}</div>
          ${local.period === 'custom'
            ? html`<input type="date" class="input sm" style="width:auto" data-range="from" value="${range.from}" aria-label="From date"><span class="muted small">to</span><input type="date" class="input sm" style="width:auto" data-range="to" value="${range.to}" aria-label="To date">`
            : html`<span class="muted small">${fmt.dateLong(range.from)} – ${fmt.dateLong(range.to)}</span>`}
          <button type="button" class="btn primary sm" data-act="create-all" ${ready.length ? '' : safe('disabled')}>${ic('check')} Create all (${ready.length})</button>
        </div>
      </div>
      <div class="card-body"><div class="stat-row">
        <div class="stat-mini"><span>Drivers ready</span><strong>${ready.length}</strong></div>
        <div class="stat-mini"><span>Loads</span><strong>${totals.loads}</strong></div>
        <div class="stat-mini"><span>Gross pay</span><strong>${fmt.money(totals.gross, true)}</strong></div>
        <div class="stat-mini"><span>Deductions</span><strong>${neg(totals.ded)}</strong></div>
        <div class="stat-mini"><span>Net pay</span><strong>${fmt.money(totals.net, true)}</strong></div>
      </div>
      <p class="muted small mt-sm">Only delivered, invoiced or paid loads with a delivery date in the period and not yet on a settlement are included. Recurring deductions, owner-operator fuel and open advances are applied automatically.</p></div>
      <div id="run-tbl"></div>
    </div>`);
    dataTable(body.querySelector('#run-tbl'), {
      key: 'payroll-run', rows: runRows, pageSize: 20,
      search: (r) => `${r.d.name} ${r.d.type}`, searchPlaceholder: 'Search drivers',
      filters: [{ key: 'type', label: 'Driver type', options: ['Company driver', 'Owner-operator'], value: (r) => r.d.type }],
      defaultSort: { key: 'gross', dir: -1 },
      empty: 'No active drivers.',
      columns: [
        { key: 'driver', label: 'Driver', sort: (r) => r.d.name, render: (r) => html`<div class="row">${avatar(r.d.name, 'sm')}<div><div class="cell-main"><a href="#/drivers/${r.d.id}">${r.d.name}</a></div><div class="cell-sub">${r.d.type} · ${store.payLabel(r.d)}</div></div></div>` },
        { key: 'loads', label: 'Loads', align: 'right', sort: (r) => r.p.lines.length, render: (r) => fmt.num(r.p.lines.length) },
        { key: 'miles', label: 'Miles', align: 'right', sort: (r) => r.p.lines.reduce((a, x) => a + x.miles, 0), render: (r) => fmt.num(r.p.lines.reduce((a, x) => a + x.miles, 0)) },
        { key: 'gross', label: 'Gross', align: 'right', sort: (r) => r.p.gross, render: (r) => fmt.money(r.p.gross, true) },
        { key: 'ded', label: 'Deductions', align: 'right', sort: (r) => r.p.totalDeductions, render: (r) => (r.p.lines.length ? html`${neg(r.p.totalDeductions)}` : html`<span class="muted">—</span>`) },
        { key: 'net', label: 'Net pay', align: 'right', sort: (r) => r.p.net, render: (r) => (r.p.lines.length ? html`<b>${fmt.money(r.p.net, true)}</b>` : html`<span class="muted">No loads</span>`) },
        { key: 'act', label: '', cls: 'nowrap', render: (r) => html`<div class="row" style="justify-content:flex-end"><button type="button" class="btn ghost sm" data-act="preview" data-driver="${r.d.id}">Preview</button><button type="button" class="btn primary sm" data-act="create" data-driver="${r.d.id}" ${r.p.lines.length ? '' : safe('disabled')}>Create settlement</button></div>` },
      ],
    });
  }

  if (local.tab === 'settlements') {
    body.innerHTML = String(html`<div class="card"><div class="card-head"><h3>${ic('list')} All settlements</h3><span class="sub">Draft → Approved → Paid (simulated)</span></div><div id="st-tbl"></div></div>`);
    dataTable(body.querySelector('#st-tbl'), {
      key: 'payroll-settlements', rows: s.settlements,
      search: (x) => `${x.number} ${store.driver(x.driverId)?.name || ''}`, searchPlaceholder: 'Search number or driver',
      filters: [
        { key: 'status', label: 'Status', options: ['Draft', 'Approved', 'Paid'], value: (x) => x.status },
        { key: 'driver', label: 'Driver', options: s.drivers.map((d) => [d.id, d.name]), value: (x) => x.driverId },
      ],
      defaultSort: { key: 'created', dir: -1 },
      rowHref: (x) => `#/payroll/${x.id}`,
      empty: 'No settlements yet. Create them on the Run settlements tab.',
      columns: [
        { key: 'number', label: 'Settlement', sort: (x) => x.number, render: (x) => html`<a class="cell-main" href="#/payroll/${x.id}">${x.number}</a>` },
        { key: 'driver', label: 'Driver', sort: (x) => store.driver(x.driverId)?.name || '', render: (x) => store.driver(x.driverId)?.name || '—' },
        { key: 'period', label: 'Period', sort: (x) => x.from, render: (x) => `${fmt.date(x.from)} – ${fmt.date(x.to)}` },
        { key: 'loads', label: 'Loads', align: 'right', sort: (x) => (x.lines || []).length, render: (x) => (x.lines || []).length },
        { key: 'gross', label: 'Gross', align: 'right', sort: (x) => x.gross, render: (x) => fmt.money(x.gross, true) },
        { key: 'ded', label: 'Deductions', align: 'right', sort: (x) => sumDed(x), render: (x) => html`${neg(sumDed(x))}` },
        { key: 'net', label: 'Net', align: 'right', sort: (x) => x.net, render: (x) => html`<b>${fmt.money(x.net, true)}</b>` },
        { key: 'status', label: 'Status', sort: (x) => x.status, render: (x) => badge(x.status) },
        { key: 'created', label: 'Created', sort: (x) => x.createdAt || '', render: (x) => fmt.date(x.createdAt) },
        { key: 'act', label: '', cls: 'nowrap', render: (x) => html`<div class="row" style="justify-content:flex-end">${statusActions(x)}</div>` },
      ],
    });
  }

  if (local.tab === 'advances') {
    const withDed = s.drivers.filter((d) => (d.recurringDeductions || []).length);
    body.innerHTML = String(html`<div class="grid c-main">
      <div class="card"><div class="card-head"><h3>${ic('money')} Advances</h3><button type="button" class="btn primary sm" data-act="advance">${ic('plus')} Record advance</button></div><div id="adv-tbl"></div></div>
      <div class="stack">
        <div class="card"><div class="card-head"><h3>${ic('reset')} Recurring deductions</h3><span class="sub">Applied on every settlement</span></div>
          ${withDed.length ? html`<ul class="list">${withDed.map((d) => html`<li>${avatar(d.name, 'sm')}<div class="grow"><a class="row-link" href="#/drivers/${d.id}"><b>${d.name}</b></a><div class="muted small">${d.recurringDeductions.map((x) => `${x.type} ${fmt.money(x.amount, true)}`).join(' · ')}</div></div><b class="num">${fmt.money(d.recurringDeductions.reduce((a, x) => a + x.amount, 0), true)}</b></li>`)}</ul>`
            : empty('No recurring deductions set up.')}
        </div>
        <div class="notice">${ic('info')}<span>Owner-operators also have fuel-card purchases in the pay period deducted automatically. Advances are recovered in full on the driver's next settlement; deleting a draft settlement reopens them.</span></div>
      </div>
    </div>`);
    dataTable(body.querySelector('#adv-tbl'), {
      key: 'payroll-advances', rows: s.advances,
      search: (a) => `${store.driver(a.driverId)?.name || ''} ${a.note}`, searchPlaceholder: 'Search driver or reason',
      filters: [{ key: 'st', label: 'Status', options: ['Open', 'Recovered'], value: (a) => (a.recovered ? 'Recovered' : 'Open') }],
      defaultSort: { key: 'date', dir: -1 },
      empty: 'No advances recorded.',
      columns: [
        { key: 'driver', label: 'Driver', sort: (a) => store.driver(a.driverId)?.name || '', render: (a) => html`<span class="cell-main">${store.driver(a.driverId)?.name || '—'}</span>` },
        { key: 'date', label: 'Date', sort: (a) => a.date, render: (a) => fmt.dateLong(a.date) },
        { key: 'note', label: 'Reason', render: (a) => a.note },
        { key: 'amount', label: 'Amount', align: 'right', sort: (a) => a.amount, render: (a) => fmt.money(a.amount, true) },
        { key: 'st', label: 'Status', sort: (a) => (a.recovered ? 1 : 0), render: (a) => (a.recovered ? badge('Recovered', 'green') : badge('Open', 'amber')) },
      ],
    });
  }

  if (local.tab === 'rules') {
    const sample = { miles: 600, deadhead: 0, rate: 1500, accessorials: [] };
    body.innerHTML = String(html`<div class="grid c-main">
      <div class="card"><div class="card-head"><h3>${ic('driver')} Driver pay rules</h3><span class="sub">Example: a 600-mile load paying $1,500</span></div><div id="rules-tbl"></div></div>
      <div class="stack">
        <div class="card"><div class="card-head"><h3>${ic('info')} Two pay methods</h3></div><div class="card-body">
          <h4>Percentage of load</h4>
          <p class="muted small">The driver earns a share of the load revenue (rate plus accessorial charges such as detention or lumper). Company drivers typically earn 25–30%; owner-operators keep most of the revenue (for example 88%) but pay their own fuel and some costs through deductions.</p>
          <h4 class="mt">Per mile</h4>
          <p class="muted small">The driver earns a fixed amount for every loaded mile on the load, regardless of the rate. Deadhead (empty) miles are not paid in this prototype.</p>
          <hr class="divider">
          <p class="muted small">Change a driver's pay rule on their profile in Drivers. Changes apply to settlements created afterwards; existing settlements keep their amounts.</p>
        </div></div>
      </div>
    </div>`);
    dataTable(body.querySelector('#rules-tbl'), {
      key: 'payroll-rules', rows: s.drivers, pageSize: 20,
      search: (d) => `${d.name} ${d.type}`, searchPlaceholder: 'Search drivers',
      filters: [
        { key: 'type', label: 'Driver type', options: ['Company driver', 'Owner-operator'], value: (d) => d.type },
        { key: 'pay', label: 'Pay method', options: [['percent', 'Percentage'], ['mile', 'Per mile']], value: (d) => d.payType },
      ],
      rowHref: (d) => `#/drivers/${d.id}`,
      columns: [
        { key: 'name', label: 'Driver', sort: (d) => d.name, render: (d) => html`<div class="row">${avatar(d.name, 'sm')}<span class="cell-main">${d.name}</span></div>` },
        { key: 'type', label: 'Type', sort: (d) => d.type, render: (d) => d.type },
        { key: 'method', label: 'Method', sort: (d) => d.payType, render: (d) => badge(d.payType === 'mile' ? 'Per mile' : 'Percentage', d.payType === 'mile' ? 'blue' : 'teal') },
        { key: 'rate', label: 'Rate', sort: (d) => d.payRate, render: (d) => html`<b>${store.payLabel(d)}</b>` },
        { key: 'ex', label: 'Example pay', align: 'right', sort: (d) => store.driverPay(d, sample), render: (d) => fmt.money(store.driverPay(d, sample), true) },
        { key: 'ded', label: 'Recurring deductions', align: 'right', render: (d) => ((d.recurringDeductions || []).length ? fmt.money(d.recurringDeductions.reduce((a, x) => a + x.amount, 0), true) : '—') },
        { key: 'status', label: 'Status', sort: (d) => d.status, render: (d) => badge(d.status) },
      ],
    });
  }

  // ---- events
  on(root, 'click', '[data-tab]', (e, b) => { local.tab = b.dataset.tab; rerender(); });
  on(root, 'click', '[data-period]', (e, b) => {
    if (b.dataset.period === 'custom' && local.period !== 'custom') { const r = periodRange(); local.from = r.from; local.to = r.to; }
    local.period = b.dataset.period; rerender();
  });
  on(root, 'change', '[data-range]', (e, inp) => { if (!inp.value) return; local[inp.dataset.range] = inp.value; rerender(); });
  on(root, 'click', '[data-act]', async (e, b) => {
    const act = b.dataset.act;
    if (act === 'goto-run') { local.tab = 'run'; rerender(); return; }
    if (act === 'advance') { openAdvanceDialog(); return; }
    if (act === 'preview') { openPreview(b.dataset.driver, range); return; }
    if (act === 'create') {
      const d = store.driver(b.dataset.driver);
      const st = attempt(() => store.createSettlement(b.dataset.driver, range.from, range.to));
      if (st) toast(`Settlement ${st.number} drafted for ${d?.name}`);
      return;
    }
    if (act === 'create-all') {
      if (!ready.length) return;
      const ok = await confirmDialog({ title: 'Create all settlements?', message: `Drafts ${ready.length} settlement${ready.length === 1 ? '' : 's'} for ${fmt.dateLong(range.from)} – ${fmt.dateLong(range.to)}, totaling ${fmt.money(ready.reduce((a, r) => a + r.p.net, 0), true)} net pay. You can review and approve each one afterwards.`, confirmLabel: 'Create all' });
      if (!ok) return;
      const n = attempt(() => { let c = 0; for (const r of ready) { store.createSettlement(r.d.id, range.from, range.to); c++; } return c; });
      if (n) { toast(`${n} settlement${n === 1 ? '' : 's'} drafted`); local.tab = 'settlements'; }
      return;
    }
    if (['approve', 'to-draft', 'pay', 'delete'].includes(act)) settlementAction(act, b.dataset.id, null);
  });
}
