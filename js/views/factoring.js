// Factoring: submit invoices to the (fictional) factoring company, track advances, fees,
// reserves and disputes. Route: #/factoring. Everything here is simulated; no money moves.
import { store } from '../store.js';
import { html, ic, fmt, badge, pageHeader, kpi, tabs, dataTable, modal, toast, attempt, on, formValues, field, options, empty, progress, confirmDialog } from '../ui.js';
import * as charts from '../charts.js';
import { openInvoicePreview } from '../workflows.js';
import { addDays } from '../data.js';

let local = { tab: 'ready' };

// Display-only settings for the fictional factoring company. Editing them changes this screen's
// estimates only; invoices keep the rates stored when they were submitted.
const factor = {
  name: 'Keystone Capital Factoring (demo)',
  advancePct: 0.9,
  feePct: 0.025,
  recourse: 'Recourse',
  contact: 'Client services desk',
  phone: '(469) 555-0188',
  email: 'funding@example.com',
  cutoff: '11:00',
};

const sum = (arr, fn) => arr.reduce((s, x) => s + (Number(fn(x)) || 0), 0);
const TABS = [['ready', 'Ready to submit'], ['Submitted', 'Submitted'], ['Funded', 'Funded'], ['Disputed', 'Disputed'], ['Closed', 'Closed']];
const DISPUTE_REASONS = ['Broker reports POD signature missing', 'Rate does not match rate confirmation', 'Duplicate invoice', 'Broker disputes detention charge', 'Broker not approved by factor', 'Other'];

export function render(el) {
  const s = store.state;
  const t = store.today();
  const monthFrom = t.slice(0, 8) + '01';
  const inv = s.invoices;
  const ready = inv.filter((i) => i.status === 'Open' && i.factoring.status === 'Not submitted');
  const by = (st) => inv.filter((i) => i.factoring.status === st);
  const submitted = by('Submitted'); const funded = by('Funded'); const disputed = by('Disputed'); const closed = by('Closed');
  const fundedThisMonth = inv.filter((i) => ['Funded', 'Closed', 'Disputed'].includes(i.factoring.status) && i.factoring.fundedAt && i.factoring.fundedAt >= monthFrom);
  const advMonth = sum(fundedThisMonth, (i) => i.factoring.advance);
  const feesMonth = sum(fundedThisMonth, (i) => i.factoring.fee);
  const reserveHeld = sum(funded, (i) => i.factoring.reserve);
  const readyAmt = sum(ready, (i) => i.amount);
  const counts = { ready: ready.length, Submitted: submitted.length, Funded: funded.length, Disputed: disputed.length, Closed: closed.length };

  // Advances by funding week, last 12 weeks.
  const wk0 = store.weekStart(t);
  const weeks = Array.from({ length: 12 }, (_, i) => addDays(wk0, -7 * (11 - i)));
  const advByWeek = weeks.map((w) => sum(inv.filter((i) => i.factoring.fundedAt && store.weekStart(i.factoring.fundedAt) === w), (i) => i.factoring.advance));
  const feeByWeek = weeks.map((w) => sum(inv.filter((i) => i.factoring.fundedAt && store.weekStart(i.factoring.fundedAt) === w), (i) => i.factoring.fee));

  // Outstanding with the factor: what brokers still owe on invoices the factor has advanced.
  const owedToFactor = sum([...funded, ...disputed.filter((i) => i.factoring.fundedAt)], (i) => store.invoiceBalance(i));
  const awaiting = sum(submitted, (i) => i.amount);
  const awaitingAdv = sum(submitted, (i) => i.factoring.advance);
  const disputedAmt = sum(disputed, (i) => i.amount);
  const disputedAdv = sum(disputed.filter((i) => i.factoring.fundedAt), (i) => i.factoring.advance);
  const totalFees = sum(inv.filter((i) => i.factoring.fundedAt), (i) => i.factoring.fee);
  const totalAdv = sum(inv.filter((i) => i.factoring.fundedAt), (i) => i.factoring.advance);

  el.innerHTML = String(html`<div class="view-root">
    ${pageHeader({
      title: 'Factoring',
      subtitle: 'Turn invoices into cash: submit, track funding, reserves and disputes. Simulated, no money moves.',
      actions: html`<button class="btn ghost" data-act="settings">${ic('settings')}<span>Factoring settings</span></button>
        <button class="btn ghost" data-act="schedule">${ic('download')}<span>Schedule of accounts</span></button>
        <button class="btn primary" data-act="submit-all" ${ready.length ? '' : 'disabled'}>${ic('factoring')}<span>Submit all ready${ready.length ? ` (${ready.length})` : ''}</span></button>`,
    })}

    <div class="card pad mb">
      <div class="profile-head">
        <span class="kpi-icon" style="width:44px;height:44px">${ic('factoring')}</span>
        <div class="grow">
          <div class="row wrap"><h2>${factor.name}</h2>${badge('Active', 'green')}${badge(`${factor.recourse} factoring`, 'slate')}</div>
          <div class="muted small mt-sm">${factor.contact} · ${factor.phone} · ${factor.email} · same-day funding for submissions before ${factor.cutoff} CT (simulated)</div>
        </div>
        <div class="stat-row" style="min-width:min(100%,420px)">
          <div class="stat-mini"><span>Advance rate</span><strong>${fmt.pct(factor.advancePct)}</strong></div>
          <div class="stat-mini"><span>Factoring fee</span><strong>${fmt.pct(factor.feePct, 1)}</strong></div>
          <div class="stat-mini"><span>Reserve</span><strong>${fmt.pct(Math.max(0, 1 - factor.advancePct - factor.feePct), 1)}</strong></div>
        </div>
      </div>
    </div>

    <div class="grid k5">
      ${kpi({ label: 'Awaiting funding', value: fmt.money(awaiting), sub: `${submitted.length} submitted · ${fmt.money(awaitingAdv)} advance`, iconName: 'clock', tone: 'blue' })}
      ${kpi({ label: 'Advanced this month', value: fmt.money(advMonth), sub: `${fundedThisMonth.length} invoices funded`, iconName: 'money' })}
      ${kpi({ label: 'Reserve held', value: fmt.money(reserveHeld), sub: `${funded.length} funded invoices`, iconName: 'shield', tone: 'navy' })}
      ${kpi({ label: 'Disputed', value: fmt.num(disputed.length), sub: disputed.length ? `${fmt.money(disputedAmt)} on hold` : 'No disputes', iconName: 'alert', tone: disputed.length ? 'red' : '' })}
      ${kpi({ label: 'Fees this month', value: fmt.money(feesMonth, true), sub: fundedThisMonth.length ? `${fmt.pct(feesMonth / (sum(fundedThisMonth, (i) => i.amount) || 1), 1)} of invoice value` : 'No funding yet', iconName: 'invoice', tone: 'amber' })}
    </div>

    <div class="grid c-main mt">
      <div class="card">
        <div class="card-head"><h3>Advances by week</h3><span class="sub">Funded amount and fees, last 12 weeks</span></div>
        <div class="card-body"><div id="fact-chart"></div></div>
      </div>
      <div class="card">
        <div class="card-head"><h3>Outstanding balance</h3><span class="sub">Position with the factor</span></div>
        <div class="card-body">
          <dl class="kv">
            <dt>Ready to submit</dt><dd class="tnum">${fmt.money(readyAmt)} <span class="muted small">(${ready.length})</span></dd>
            <dt>Submitted, not funded</dt><dd class="tnum">${fmt.money(awaiting)}</dd>
            <dt>Owed by brokers to factor</dt><dd class="tnum">${fmt.money(owedToFactor)}</dd>
            <dt>Reserve to be released</dt><dd class="tnum">${fmt.money(reserveHeld)}</dd>
            <dt>Disputed (advanced)</dt><dd class="tnum">${fmt.money(disputedAdv)}</dd>
            <dt>All-time advances</dt><dd class="tnum">${fmt.money(totalAdv)}</dd>
            <dt>All-time fees</dt><dd class="tnum">${fmt.money(totalFees, true)}</dd>
          </dl>
          <div class="mt">
            <div class="row between small"><span class="muted">Reserve released vs held</span><span class="tnum">${fmt.money(sum(closed, (i) => i.factoring.reserve))} / ${fmt.money(sum(closed, (i) => i.factoring.reserve) + reserveHeld)}</span></div>
            <div class="mt-sm">${progress(sum(closed, (i) => i.factoring.reserve), sum(closed, (i) => i.factoring.reserve) + reserveHeld, 'teal')}</div>
          </div>
          ${disputed.length ? html`<div class="notice warn mt">${ic('alert')}<span>${disputed.length} disputed invoice${disputed.length === 1 ? '' : 's'}. With recourse factoring, unresolved disputes are charged back against future advances.</span></div>` : ''}
        </div>
      </div>
    </div>

    <div class="card mt">
      ${tabs(TABS.map(([k, label]) => [k, label, counts[k]]), local.tab)}
      <div id="fact-pane"></div>
    </div>
  </div>`);
  const root = el.firstElementChild;

  charts.bars(root.querySelector('#fact-chart'), {
    labels: weeks.map((w) => fmt.date(w)),
    series: [{ name: 'Advances', values: advByWeek, color: 0 }, { name: 'Fees', values: feeByWeek, color: 2 }],
    height: 240,
  });

  const rows = local.tab === 'ready' ? ready : by(local.tab);
  renderTable(root.querySelector('#fact-pane'), rows);

  on(root, 'click', '[data-tab]', (e, b) => { local.tab = b.dataset.tab; render(el); });
  on(root, 'click', '[data-act]', async (e, b) => {
    const act = b.dataset.act; const id = b.dataset.id; const i = id ? store.invoice(id) : null;
    if (act === 'settings') openSettings(el);
    if (act === 'schedule') toast(`Schedule of accounts for ${ready.length + submitted.length} invoices prepared (simulated). Nothing was sent to ${factor.name}.`, 'info');
    if (act === 'view' && i) openInvoicePreview(i.id);
    if (act === 'submit' && i) attempt(() => store.submitToFactoring(i.id), `${i.number} submitted to factoring (simulated)`);
    if (act === 'submit-all') {
      const list = store.state.invoices.filter((x) => x.status === 'Open' && x.factoring.status === 'Not submitted');
      if (!list.length) return;
      const ok = await confirmDialog({ title: `Submit ${list.length} invoice${list.length === 1 ? '' : 's'}?`, message: `${fmt.money(sum(list, (x) => x.amount), true)} will be submitted to ${factor.name}. Expected advance about ${fmt.money(sum(list, (x) => x.amount * x.factoring.advancePct), true)}. Simulated: nothing is sent.`, confirmLabel: 'Submit all' });
      if (!ok) return;
      let n = 0;
      for (const x of list) { try { store.submitToFactoring(x.id); n++; } catch (err) { toast(`${x.number}: ${err.message}`, 'error'); } }
      if (n) toast(`${n} invoice${n === 1 ? '' : 's'} submitted to factoring (simulated)`);
    }
    if (act === 'fund' && i) attempt(() => store.setFactoringStatus(i.id, 'Funded'), `${i.number} funded: ${fmt.money(i.factoring.advance, true)} advance recorded (simulated)`);
    if (act === 'resubmit' && i) attempt(() => store.setFactoringStatus(i.id, 'Submitted'), `${i.number} resubmitted to factoring (simulated)`);
    if (act === 'dispute' && i) openDispute(i.id);
    if (act === 'release' && i) {
      const ok = await confirmDialog({ title: 'Release reserve?', message: `Confirms the broker paid ${factor.name} for ${i.number}. The reserve of ${fmt.money(i.factoring.reserve, true)} is released, the invoice is recorded as paid and closed. Simulated: no money moves.`, confirmLabel: 'Release reserve' });
      if (ok) attempt(() => store.setFactoringStatus(i.id, 'Closed'), `${i.number} closed, reserve released (simulated)`);
    }
  });
}

function renderTable(pane, rows) {
  const tab = local.tab;
  const isReady = tab === 'ready';
  if (!rows.length) {
    const msg = { ready: 'No open invoices waiting to be factored.', Submitted: 'Nothing is waiting for funding.', Funded: 'No funded invoices with reserve outstanding.', Disputed: 'No disputes. Good.', Closed: 'No closed factoring records yet.' }[tab];
    pane.innerHTML = String(html`<div class="card-body">${empty(msg, tab === 'Disputed' ? 'check' : 'factoring')}</div>`);
    return;
  }
  const est = (i) => (isReady ? { advance: i.amount * factor.advancePct, fee: i.amount * factor.feePct, reserve: i.amount * Math.max(0, 1 - factor.advancePct - factor.feePct) } : i.factoring);
  const money = (v) => (isReady ? html`<span class="muted">${fmt.money(v, true)}</span>` : fmt.money(v, true));
  const columns = [
    { key: 'number', label: 'Invoice', sort: (i) => i.number, render: (i) => html`<a class="cell-main" href="#/billing/${i.id}">${i.number}</a><div class="cell-sub">Issued ${fmt.date(i.issued)}${store.isOverdue(i) ? ' · overdue' : ''}</div>` },
    { key: 'broker', label: 'Broker', sort: (i) => store.broker(i.brokerId)?.name || '', render: (i) => { const b = store.broker(i.brokerId); return b ? html`<a href="#/brokers/${b.id}">${b.name}</a>${b.status === 'Watch' ? html`<div class="cell-sub" style="color:var(--t-amber)">Credit watch</div>` : ''}` : '—'; } },
    { key: 'amount', label: 'Amount', align: 'right', sort: (i) => i.amount, render: (i) => fmt.money(i.amount, true) },
    { key: 'advance', label: isReady ? 'Est. advance' : 'Advance', align: 'right', sort: (i) => est(i).advance, render: (i) => money(est(i).advance) },
    { key: 'fee', label: isReady ? 'Est. fee' : 'Fee', align: 'right', sort: (i) => est(i).fee, render: (i) => money(est(i).fee) },
    { key: 'reserve', label: isReady ? 'Est. reserve' : 'Reserve', align: 'right', sort: (i) => est(i).reserve, render: (i) => money(est(i).reserve) },
  ];
  if (!isReady) {
    columns.push(
      { key: 'submitted', label: 'Submitted', sort: (i) => i.factoring.submittedAt || '', render: (i) => fmt.date(i.factoring.submittedAt) },
      { key: 'funded', label: 'Funded', sort: (i) => i.factoring.fundedAt || '', render: (i) => fmt.date(i.factoring.fundedAt) },
    );
  } else {
    columns.push({ key: 'due', label: 'Due', sort: (i) => i.due, render: (i) => fmt.date(i.due) });
  }
  columns.push(
    { key: 'status', label: 'Status', sort: (i) => i.factoring.status, render: (i) => html`${badge(i.factoring.status)}${i.factoring.status === 'Disputed' && i.factoring.disputeReason ? html`<div class="cell-sub" style="color:var(--t-red);max-width:220px">${i.factoring.disputeReason}</div>` : ''}` },
    { key: 'act', label: '', render: (i) => actions(i) },
  );
  dataTable(pane, {
    key: `factoring-${tab}`,
    rows,
    search: (i) => `${i.number} ${store.broker(i.brokerId)?.name || ''} ${store.load(i.loadId)?.number || ''} ${i.factoring.disputeReason || ''}`,
    searchPlaceholder: 'Search invoice or broker',
    defaultSort: { key: isReady ? 'number' : 'submitted', dir: -1 },
    columns,
    empty: 'No invoices match.',
  });
}

function actions(i) {
  const st = i.factoring.status;
  const view = html`<button class="btn ghost xs" data-act="view" data-id="${i.id}">View</button>`;
  let main = '';
  if (st === 'Not submitted') main = html`<button class="btn primary xs" data-act="submit" data-id="${i.id}">${ic('factoring')}<span>Submit</span></button>`;
  if (st === 'Submitted') main = html`<button class="btn danger-ghost xs" data-act="dispute" data-id="${i.id}">Dispute</button><button class="btn primary xs" data-act="fund" data-id="${i.id}">${ic('check')}<span>Mark funded</span></button>`;
  if (st === 'Funded') main = html`<button class="btn danger-ghost xs" data-act="dispute" data-id="${i.id}">Dispute</button><button class="btn primary xs" data-act="release" data-id="${i.id}">Release reserve</button>`;
  if (st === 'Disputed') main = html`<button class="btn ghost xs" data-act="fund" data-id="${i.id}">Mark funded</button><button class="btn primary xs" data-act="resubmit" data-id="${i.id}">${ic('reset')}<span>Resubmit</span></button>`;
  return html`<div class="row" style="gap:4px;justify-content:flex-end">${view}${main}</div>`;
}

function openDispute(invoiceId) {
  const i = store.invoice(invoiceId);
  if (!i) return;
  const body = html`<form class="form-grid">
    <div class="full notice warn">${ic('alert')}<span><b>${i.number}</b> · ${store.broker(i.brokerId)?.name || ''} · ${fmt.money(i.amount, true)}. A disputed invoice stays on hold until it is resubmitted or funded.</span></div>
    ${field('Reason', html`<select class="select" name="preset">${options(DISPUTE_REASONS, DISPUTE_REASONS[0])}</select>`, '', 'full')}
    ${field('Details', html`<textarea class="textarea" name="details" rows="3" placeholder="What the factor or broker reported, and the next step"></textarea>`, 'Optional. Shown on the factoring list and the invoice.', 'full')}
  </form>`;
  modal({
    title: 'Open dispute', subtitle: 'Simulated: the factoring company is not contacted', body,
    actions: [{ label: 'Cancel' }, {
      label: 'Mark disputed', kind: 'danger',
      onClick: (m) => {
        const v = formValues(m.querySelector('form'));
        const base = v.preset === 'Other' ? '' : v.preset;
        const reason = [base, v.details].filter(Boolean).join(': ');
        if (!reason) { toast('Describe the dispute.', 'error'); return false; }
        return attempt(() => store.setFactoringStatus(i.id, 'Disputed', reason), `${i.number} marked disputed`) ? undefined : false;
      },
    }],
  });
}

function openSettings(el) {
  const body = html`<form class="form-grid">
    ${field('Factoring company', html`<input class="input" name="name" value="${factor.name}">`, '', 'full')}
    ${field('Advance rate (%)', html`<input class="input" type="number" name="advance" min="50" max="100" step="0.5" value="${(factor.advancePct * 100).toFixed(1)}">`)}
    ${field('Fee (%)', html`<input class="input" type="number" name="fee" min="0" max="10" step="0.1" value="${(factor.feePct * 100).toFixed(1)}">`)}
    ${field('Type', html`<select class="select" name="recourse">${options(['Recourse', 'Non-recourse'], factor.recourse)}</select>`)}
    ${field('Funding cut-off (CT)', html`<input class="input" type="time" name="cutoff" value="${factor.cutoff}">`)}
    ${field('Contact', html`<input class="input" name="contact" value="${factor.contact}">`)}
    ${field('Phone', html`<input class="input" name="phone" value="${factor.phone}">`)}
    ${field('E-mail', html`<input class="input" type="email" name="email" value="${factor.email}">`, '', 'full')}
    <p class="full notice">${ic('info')}<span>Demo: these settings change the estimates on this screen until the page is reloaded. Submitted invoices keep the rates they were submitted with. No connection to a real factoring company.</span></p>
  </form>`;
  modal({
    title: 'Factoring settings', subtitle: 'Display settings (demo)', body,
    actions: [{ label: 'Cancel' }, {
      label: 'Save', kind: 'primary',
      onClick: (m) => {
        const v = formValues(m.querySelector('form'));
        const adv = Number(v.advance) / 100; const fee = Number(v.fee) / 100;
        if (!(adv >= 0.5 && adv <= 1)) { toast('Advance rate must be between 50% and 100%.', 'error'); return false; }
        if (!(fee >= 0 && fee <= 0.1)) { toast('Fee must be between 0% and 10%.', 'error'); return false; }
        if (adv + fee > 1) { toast('Advance plus fee cannot exceed 100%.', 'error'); return false; }
        Object.assign(factor, { name: v.name || factor.name, advancePct: adv, feePct: fee, recourse: v.recourse, cutoff: v.cutoff || factor.cutoff, contact: v.contact, phone: v.phone, email: v.email });
        toast('Factoring settings updated for this session (demo)');
        if (location.hash.startsWith('#/factoring')) render(el);
        return undefined;
      },
    }],
  });
}
