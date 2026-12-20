// Reports: profitability for a chosen period, revenue by driver / truck / broker, operating
// expenses by category, and CSV export of every table (built in the browser; fictional data).
import { store } from '../store.js';
import { config } from '../config.js';
import { addDays, isoDate } from '../data.js';
import { html, ic, fmt, pageHeader, kpi, tabs, dataTable, toast, on, empty, progress } from '../ui.js';
import * as charts from '../charts.js';

const local = { period: 'w12', from: '', to: '', table: 'weekly' };
const DONE = ['Delivered', 'Invoiced', 'Paid'];
const PERIODS = [['w4', 'Last 4 weeks'], ['w12', 'Last 12 weeks'], ['q', 'This quarter'], ['custom', 'Custom']];

function range() {
  const t = store.today();
  const wk = store.weekStart(t);
  if (local.period === 'w4') return { from: addDays(wk, -21), to: t };
  if (local.period === 'w12') return { from: addDays(wk, -77), to: t };
  if (local.period === 'q') { const d = new Date(t + 'T12:00:00'); return { from: isoDate(new Date(d.getFullYear(), Math.floor(d.getMonth() / 3) * 3, 1)), to: t }; }
  let from = local.from || addDays(wk, -77);
  let to = local.to || t;
  if (from > to) [from, to] = [to, from];
  return { from, to };
}

function csvDownload(fileName, header, rows) {
  const cell = (v) => {
    let s = v == null ? '' : String(v);
    if (typeof v === 'string' && /^[=+@]/.test(s)) s = `'${s}`; // keep spreadsheet formulas from running
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n');
  const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = fileName; a.style.display = 'none';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function group(loads, keyFn) {
  const m = new Map();
  for (const l of loads) {
    const k = keyFn(l) || '—';
    const g = m.get(k) || { key: k, revenue: 0, loads: 0, miles: 0 };
    g.revenue += store.loadRevenue(l); g.loads += 1; g.miles += l.miles;
    m.set(k, g);
  }
  return [...m.values()].map((g) => ({ ...g, rpm: g.miles ? g.revenue / g.miles : 0 })).sort((a, b) => b.revenue - a.revenue);
}

export function render(el, ctx) {
  const rerender = () => render(el, ctx);
  const s = store.state;
  const r = range();
  const loads = s.loads.filter((l) => DONE.includes(l.status) && l.delivery.date >= r.from && l.delivery.date <= r.to);
  const expenses = s.expenses.filter((e) => e.date >= r.from && e.date <= r.to);
  const revenue = loads.reduce((a, l) => a + store.loadRevenue(l), 0);
  const expTotal = expenses.reduce((a, e) => a + e.amount, 0);
  const profit = revenue - expTotal;
  const miles = loads.reduce((a, l) => a + l.miles, 0);

  // Weekly buckets (Monday weeks) clipped to the period, at most 53.
  const weeks = [];
  for (let wf = store.weekStart(r.from); wf <= r.to && weeks.length < 53; wf = addDays(wf, 7)) {
    const from = wf < r.from ? r.from : wf; const wt = addDays(wf, 6); const to = wt > r.to ? r.to : wt;
    const rev = store.revenueBetween(from, to); const exp = store.expensesBetween(from, to);
    const n = loads.filter((l) => l.delivery.date >= from && l.delivery.date <= to).length;
    weeks.push({ from, to, label: fmt.date(wf), revenue: rev, expenses: exp, profit: rev - exp, loads: n });
  }

  const byDriver = group(loads, (l) => l.driverId).map((g) => ({ ...g, name: store.driver(g.key)?.name || 'Unassigned' }));
  const byTruck = group(loads, (l) => l.truckId).map((g) => ({ ...g, name: store.truck(g.key) ? `Truck ${store.truck(g.key).unit}` : 'No truck' }));
  const byBroker = group(loads, (l) => l.brokerId).map((g) => ({ ...g, name: store.broker(g.key)?.name || 'Unknown', type: store.broker(g.key)?.type || '' }));
  const catMap = {};
  expenses.forEach((e) => { const c = catMap[e.category] || { name: e.category, amount: 0, count: 0 }; c.amount += e.amount; c.count += 1; catMap[e.category] = c; });
  const byCat = Object.values(catMap).sort((a, b) => b.amount - a.amount);

  const tableDefs = {
    weekly: {
      label: 'Weekly P&L', rows: weeks,
      header: ['Week from', 'Week to', 'Loads', 'Revenue', 'Expenses', 'Operating profit'],
      csv: (w) => [w.from, w.to, w.loads, w.revenue.toFixed(2), w.expenses.toFixed(2), w.profit.toFixed(2)],
      columns: [
        { key: 'from', label: 'Week', sort: (w) => w.from, render: (w) => `${fmt.date(w.from)} – ${fmt.date(w.to)}` },
        { key: 'loads', label: 'Loads', align: 'right', sort: (w) => w.loads, render: (w) => w.loads },
        { key: 'rev', label: 'Revenue', align: 'right', sort: (w) => w.revenue, render: (w) => fmt.money(w.revenue) },
        { key: 'exp', label: 'Expenses', align: 'right', sort: (w) => w.expenses, render: (w) => fmt.money(w.expenses) },
        { key: 'profit', label: 'Operating profit', align: 'right', sort: (w) => w.profit, render: (w) => html`<b class="${w.profit < 0 ? 'tone-red' : ''}" style="background:none">${fmt.money(w.profit)}</b>` },
        { key: 'margin', label: 'Margin', align: 'right', sort: (w) => (w.revenue ? w.profit / w.revenue : 0), render: (w) => (w.revenue ? fmt.pct(w.profit / w.revenue) : '—') },
      ],
    },
    drivers: {
      label: 'Drivers', rows: byDriver,
      header: ['Driver', 'Loads', 'Loaded miles', 'Revenue', 'Revenue per mile'],
      csv: (g) => [g.name, g.loads, g.miles, g.revenue.toFixed(2), g.rpm.toFixed(2)],
      columns: groupColumns('Driver', (g) => (store.driver(g.key) ? html`<a class="cell-main" href="#/drivers/${g.key}">${g.name}</a>` : g.name)),
    },
    trucks: {
      label: 'Trucks', rows: byTruck,
      header: ['Truck', 'Loads', 'Loaded miles', 'Revenue', 'Revenue per mile'],
      csv: (g) => [g.name, g.loads, g.miles, g.revenue.toFixed(2), g.rpm.toFixed(2)],
      columns: groupColumns('Truck', (g) => (store.truck(g.key) ? html`<a class="cell-main" href="#/fleet/truck/${g.key}">${g.name}</a>` : g.name)),
    },
    brokers: {
      label: 'Brokers & customers', rows: byBroker,
      header: ['Customer', 'Type', 'Loads', 'Loaded miles', 'Revenue', 'Revenue per mile', 'Share of revenue'],
      csv: (g) => [g.name, g.type, g.loads, g.miles, g.revenue.toFixed(2), g.rpm.toFixed(2), revenue ? (g.revenue / revenue * 100).toFixed(1) + '%' : ''],
      columns: [
        ...groupColumns('Customer', (g) => (store.broker(g.key) ? html`<a class="cell-main" href="#/brokers/${g.key}">${g.name}</a><div class="cell-sub">${g.type}</div>` : g.name)),
        { key: 'share', label: 'Share', align: 'right', sort: (g) => g.revenue, render: (g) => (revenue ? fmt.pct(g.revenue / revenue, 1) : '—') },
      ],
    },
    expenses: {
      label: 'Expense categories', rows: byCat,
      header: ['Category', 'Entries', 'Amount', 'Share of expenses'],
      csv: (c) => [c.name, c.count, c.amount.toFixed(2), expTotal ? (c.amount / expTotal * 100).toFixed(1) + '%' : ''],
      columns: [
        { key: 'name', label: 'Category', sort: (c) => c.name, render: (c) => html`<span class="cell-main">${c.name}</span>` },
        { key: 'count', label: 'Entries', align: 'right', sort: (c) => c.count, render: (c) => c.count },
        { key: 'amount', label: 'Amount', align: 'right', sort: (c) => c.amount, render: (c) => html`<b>${fmt.money(c.amount)}</b>` },
        { key: 'share', label: 'Share', align: 'right', sort: (c) => c.amount, render: (c) => (expTotal ? fmt.pct(c.amount / expTotal, 1) : '—') },
      ],
    },
  };
  if (!tableDefs[local.table]) local.table = 'weekly';
  const def = tableDefs[local.table];

  const maxDriver = byDriver[0]?.revenue || 0;
  el.innerHTML = String(html`<div>
    ${pageHeader({
      title: 'Reports',
      subtitle: `Profitability and revenue mix · ${fmt.dateLong(r.from)} – ${fmt.dateLong(r.to)}`,
      actions: html`<div class="btn-group" role="group" aria-label="Report period">${PERIODS.map(([k, l]) => html`<button type="button" class="${local.period === k ? 'active' : ''}" data-period="${k}">${l}</button>`)}</div>
        ${local.period === 'custom' ? html`<input type="date" class="input sm" style="width:auto" data-range="from" value="${r.from}" aria-label="From date"><input type="date" class="input sm" style="width:auto" data-range="to" value="${r.to}" aria-label="To date">` : ''}`,
    })}
    <div class="grid k3 mb">
      ${kpi({ label: 'Revenue', value: fmt.money(revenue), sub: 'delivered, invoiced and paid loads', iconName: 'money' })}
      ${kpi({ label: 'Expenses', value: fmt.money(expTotal), sub: `${expenses.length} entries`, iconName: 'fuel', tone: 'amber' })}
      ${kpi({ label: 'Operating profit', value: fmt.money(profit), sub: 'revenue minus expenses (before driver pay)', iconName: 'reports', tone: profit < 0 ? 'red' : 'navy' })}
      ${kpi({ label: 'Operating margin', value: revenue ? fmt.pct(profit / revenue, 1) : '—', sub: 'profit ÷ revenue', iconName: 'dashboard', tone: 'violet' })}
      ${kpi({ label: 'Revenue per mile', value: miles ? fmt.money(revenue / miles, true) : '—', sub: `${fmt.miles(miles)} loaded`, iconName: 'route', tone: 'blue' })}
      ${kpi({ label: 'Loads', value: fmt.num(loads.length), sub: loads.length ? `avg ${fmt.money(revenue / loads.length)} per load` : 'none in this period', iconName: 'loads' })}
    </div>
    <div class="card mb"><div class="card-head"><h3>${ic('reports')} Profitability trend</h3><span class="sub">Weekly revenue, expenses and operating profit</span></div><div class="card-body"><div id="trend"></div></div></div>
    <div class="grid c2 mb">
      <div class="card"><div class="card-head"><h3>${ic('driver')} Revenue by driver</h3><button type="button" class="btn ghost sm" data-csv="drivers">${ic('download')} CSV</button></div><div class="card-body">
        ${byDriver.length ? byDriver.slice(0, 8).map((g) => html`<div class="hbar"><span class="ellipsis" title="${g.name}">${g.name}</span>${progress(g.revenue, maxDriver, 'teal')}<b class="num">${fmt.moneyShort(g.revenue)}</b></div>`) : empty('No delivered loads in this period.')}
        ${byDriver.length > 8 ? html`<p class="muted small mt-sm">Top 8 of ${byDriver.length} drivers. See the Drivers table below for all.</p>` : ''}
      </div></div>
      <div class="card"><div class="card-head"><h3>${ic('truck')} Revenue by truck</h3><button type="button" class="btn ghost sm" data-csv="trucks">${ic('download')} CSV</button></div><div class="card-body"><div id="by-truck"></div></div></div>
      <div class="card"><div class="card-head"><h3>${ic('broker')} Revenue by broker</h3><button type="button" class="btn ghost sm" data-csv="brokers">${ic('download')} CSV</button></div><div class="card-body"><div id="by-broker"></div></div></div>
      <div class="card"><div class="card-head"><h3>${ic('fuel')} Operating expenses by category</h3><button type="button" class="btn ghost sm" data-csv="expenses">${ic('download')} CSV</button></div><div class="card-body"><div id="by-cat"></div></div></div>
    </div>
    <div class="card">
      <div class="card-head"><h3>${ic('list')} Report tables</h3><button type="button" class="btn sm" data-csv="${local.table}">${ic('download')} Export ${def.label} (CSV)</button></div>
      ${tabs(Object.entries(tableDefs).map(([k, d]) => [k, d.label, d.rows.length]), local.table, 'data-table')}
      <div id="rep-tbl"></div>
    </div>
    <p class="muted small mt">Operating profit here is revenue minus recorded expenses; driver pay from settlements is shown under Payroll. All figures are fictional demo data.</p>
  </div>`);
  const root = el.firstElementChild;

  // charts
  const trendEl = root.querySelector('#trend');
  if (weeks.length) {
    charts.line(trendEl, {
      labels: weeks.map((w) => w.label), height: 260,
      series: [
        { name: 'Revenue', values: weeks.map((w) => w.revenue), color: 0, area: true },
        { name: 'Expenses', values: weeks.map((w) => w.expenses), color: 2 },
        { name: 'Operating profit', values: weeks.map((w) => w.profit), color: 1, dashed: true },
      ],
    });
  } else trendEl.innerHTML = String(empty('No data for this period.'));

  const truckEl = root.querySelector('#by-truck');
  if (byTruck.length) {
    const top = byTruck.slice(0, 12);
    charts.bars(truckEl, { labels: top.map((g) => g.name.replace('Truck ', '')), series: [{ name: 'Revenue', values: top.map((g) => Math.round(g.revenue)) }], height: 230 });
  } else truckEl.innerHTML = String(empty('No delivered loads in this period.'));

  const donutTop = (list, valueKey) => {
    const top = list.slice(0, 5).map((g, i) => ({ label: g.name, value: g[valueKey], color: [0, 1, 2, 3, 5][i] }));
    const rest = list.slice(5).reduce((a, g) => a + g[valueKey], 0);
    if (rest > 0) top.push({ label: `Other (${list.length - 5})`, value: rest, color: 4 });
    return top;
  };
  const brokerEl = root.querySelector('#by-broker');
  if (byBroker.length) charts.donut(brokerEl, { items: donutTop(byBroker, 'revenue'), center: fmt.moneyShort(revenue), centerSub: 'revenue' });
  else brokerEl.innerHTML = String(empty('No delivered loads in this period.'));
  const catEl = root.querySelector('#by-cat');
  if (byCat.length) charts.donut(catEl, { items: donutTop(byCat, 'amount'), center: fmt.moneyShort(expTotal), centerSub: 'expenses' });
  else catEl.innerHTML = String(empty('No expenses in this period.'));

  dataTable(root.querySelector('#rep-tbl'), { key: `report-${local.table}`, rows: def.rows, columns: def.columns, pageSize: 15, empty: 'No data for this period.' });

  // events
  on(root, 'click', '[data-period]', (e, b) => {
    if (b.dataset.period === 'custom' && local.period !== 'custom') { local.from = r.from; local.to = r.to; }
    local.period = b.dataset.period; rerender();
  });
  on(root, 'change', '[data-range]', (e, inp) => { if (!inp.value) return; local[inp.dataset.range] = inp.value; rerender(); });
  on(root, 'click', '[data-table]', (e, b) => { local.table = b.dataset.table; rerender(); });
  on(root, 'click', '[data-csv]', (e, b) => {
    const d = tableDefs[b.dataset.csv];
    if (!d) return;
    if (!d.rows.length) { toast('Nothing to export for this period.', 'info'); return; }
    const slug = config.appName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    csvDownload(`${slug}-${b.dataset.csv}-${r.from}-to-${r.to}.csv`, d.header, d.rows.map(d.csv));
    toast(`${d.label} exported (${d.rows.length} rows, CSV)`);
  });
}

function groupColumns(label, nameCell) {
  return [
    { key: 'name', label, sort: (g) => g.name, render: nameCell },
    { key: 'loads', label: 'Loads', align: 'right', sort: (g) => g.loads, render: (g) => g.loads },
    { key: 'miles', label: 'Loaded miles', align: 'right', sort: (g) => g.miles, render: (g) => fmt.num(g.miles) },
    { key: 'revenue', label: 'Revenue', align: 'right', sort: (g) => g.revenue, render: (g) => html`<b>${fmt.money(g.revenue)}</b>` },
    { key: 'rpm', label: 'Rev/mile', align: 'right', sort: (g) => g.rpm, render: (g) => (g.rpm ? fmt.money(g.rpm, true) : '—') },
  ];
}
