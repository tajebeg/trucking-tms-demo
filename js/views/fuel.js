// Fuel & Expenses: fuel purchases (with a simulated fuel-card import), all operating expenses,
// fuel efficiency per truck and a simplified IFTA preview. Fictional data only.
import { store } from '../store.js';
import { addDays, isoDate } from '../data.js';
import { html, safe, ic, fmt, badge, pageHeader, kpi, tabs, dataTable, modal, toast, attempt, on, formValues, field, options, empty, confirmDialog } from '../ui.js';
import * as charts from '../charts.js';

const local = { tab: 'fuel', quarter: 'current' };
const DONE = ['Delivered', 'Invoiced', 'Paid'];
const STATES = ['AL', 'AR', 'AZ', 'CO', 'GA', 'IL', 'KS', 'LA', 'MO', 'MS', 'NM', 'OK', 'TN', 'TX'];
const FUEL_VENDORS = ['Pilot', "Love's", 'TA Petro', 'Flying J', "Buc-ee's Fleet"];
const CATEGORIES = ['Fuel', 'Tolls', 'Repairs', 'Insurance', 'Office', 'Truck payments', 'Permits', 'Lumper', 'Parking', 'Other'];
const CAT_TONE = { Fuel: 'teal', Tolls: 'blue', Repairs: 'amber', Insurance: 'violet', Office: 'slate', 'Truck payments': 'navy', Permits: 'green', Lumper: 'amber', Parking: 'slate', Other: 'muted' };
// Fictional sample tax rates ($ per gallon). Not current rates; for the preview only.
const SAMPLE_RATES = { AL: 0.29, AR: 0.285, AZ: 0.26, CO: 0.205, GA: 0.33, IL: 0.455, KS: 0.26, LA: 0.2, MO: 0.195, MS: 0.18, NM: 0.21, OK: 0.19, TN: 0.27, TX: 0.2 };
const DEFAULT_RATE = 0.25;

const truckLabel = (id) => { const t = store.truck(id); return t ? `Truck ${t.unit}` : '—'; };
const fuelRows = () => store.state.expenses.filter((e) => e.category === 'Fuel');
const sum = (arr, fn) => arr.reduce((a, x) => a + (Number(fn(x)) || 0), 0);

/** MPG per truck over [from, to]: loaded + deadhead miles on its delivered loads ÷ gallons bought. */
function efficiency(from, to) {
  const s = store.state;
  return s.trucks.map((t) => {
    const loads = s.loads.filter((l) => l.truckId === t.id && DONE.includes(l.status) && l.delivery.date >= from && l.delivery.date <= to);
    const miles = sum(loads, (l) => l.miles + (l.deadhead || 0));
    const fuel = s.expenses.filter((e) => e.category === 'Fuel' && e.truckId === t.id && e.date >= from && e.date <= to);
    const gallons = sum(fuel, (e) => e.gallons);
    const spend = sum(fuel, (e) => e.amount);
    const est = miles && gallons ? miles / gallons : null;
    const plausible = est != null && est >= 4 && est <= 10;
    const mpg = plausible ? est : Number(t.mpg) || 6.5;
    const source = plausible ? 'Estimated' : est != null ? 'Profile (estimate out of range)' : 'Profile (no data)';
    const ppg = gallons ? spend / gallons : null;
    return { t, loads: loads.length, miles, gallons, spend, est, mpg, source, ppg, cpm: ppg != null ? ppg / mpg : null };
  });
}
function fleetMpg(rows) {
  const withFuel = rows.filter((r) => r.gallons > 0);
  if (withFuel.length) return sum(withFuel, (r) => r.mpg * r.gallons) / sum(withFuel, (r) => r.gallons);
  const all = store.state.trucks.map((t) => Number(t.mpg) || 0).filter(Boolean);
  return all.length ? all.reduce((a, b) => a + b, 0) / all.length : 6.5;
}

function quarterRange(which) {
  const d = new Date(store.today() + 'T12:00:00');
  let y = d.getFullYear(); let q = Math.floor(d.getMonth() / 3);
  if (which === 'previous') { q -= 1; if (q < 0) { q = 3; y -= 1; } }
  return { from: isoDate(new Date(y, q * 3, 1)), to: isoDate(new Date(y, q * 3 + 3, 0)), label: `Q${q + 1} ${y}` };
}

function rnd(min, max) { return min + Math.random() * (max - min); }
function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

/** Simulated fuel-card import: 3–5 realistic purchases dated today. */
function importFuelCard() {
  const s = store.state;
  const trucks = s.trucks.filter((t) => t.status === 'Active');
  if (!trucks.length) { toast('No active trucks to import fuel for.', 'error'); return; }
  const n = 3 + Math.floor(Math.random() * 3);
  const chosen = [...trucks].sort(() => Math.random() - 0.5).slice(0, Math.min(n, trucks.length));
  const today = store.today();
  const count = attempt(() => {
    let c = 0;
    for (const t of chosen) {
      const gallons = Math.round(rnd(95, 190) * 10) / 10;
      const ppg = Math.round(rnd(3.49, 3.99) * 1000) / 1000;
      const drv = s.drivers.find((d) => d.truckId === t.id);
      store.addExpense({ date: today, category: 'Fuel', truckId: t.id, driverId: drv ? drv.id : null, vendor: pick(FUEL_VENDORS), state: pick(['TX', 'TX', 'TX', 'OK', 'AR', 'LA', 'NM']), gallons, amount: Math.round(gallons * ppg * 100) / 100, note: 'Fuel card import (simulated)' });
      c++;
    }
    return c;
  });
  if (count) toast(`Fuel card statement imported (simulated): ${count} transactions added`);
}

function openFuelDialog() {
  const s = store.state;
  const body = html`<form class="form-grid">
    ${field('Date', html`<input class="input" name="date" type="date" value="${store.today()}" required>`)}
    ${field('Truck', html`<select class="select" name="truckId" required>${options(s.trucks.map((t) => [t.id, `Truck ${t.unit} · ${t.make} ${t.model}`]), '', 'Choose a truck')}</select>`)}
    ${field('Driver', html`<select class="select" name="driverId">${options(s.drivers.map((d) => [d.id, d.name]), '', 'No driver')}</select>`, 'Filled in from the truck when possible.')}
    ${field('Vendor', html`<select class="select" name="vendor">${options([...FUEL_VENDORS, 'Other'], FUEL_VENDORS[0])}</select>`)}
    ${field('State', html`<select class="select" name="state">${options(STATES, 'TX')}</select>`, 'Used for the IFTA preview.')}
    ${field('Gallons', html`<input class="input" name="gallons" type="number" min="0.1" step="0.1" placeholder="150.0" required>`)}
    ${field('Price per gallon', html`<input class="input" name="ppg" type="number" min="0.01" step="0.001" value="3.699" required>`)}
    ${field('Total', html`<input class="input" name="total" readonly value="$0.00" tabindex="-1">`)}
    <p class="full muted small">Demo only: recorded in this browser; no fuel card provider is contacted.</p>
  </form>`;
  modal({
    title: 'Add fuel purchase', body,
    actions: [{ label: 'Cancel' }, {
      label: 'Add purchase', kind: 'primary', onClick: (m) => {
        const v = formValues(m.querySelector('form'));
        if (!v.truckId) { toast('Choose a truck.', 'error'); return false; }
        const g = Number(v.gallons); const p = Number(v.ppg);
        if (!(g > 0)) { toast('Enter the gallons purchased.', 'error'); return false; }
        if (!(p > 0)) { toast('Enter the price per gallon.', 'error'); return false; }
        return attempt(() => store.addExpense({ date: v.date, category: 'Fuel', truckId: v.truckId, driverId: v.driverId || null, vendor: v.vendor, state: v.state, gallons: g, amount: Math.round(g * p * 100) / 100 }), 'Fuel purchase added') ? undefined : false;
      },
    }],
    onMount: (m) => {
      const f = m.querySelector('form');
      const upd = () => { f.total.value = fmt.money((Number(f.gallons.value) || 0) * (Number(f.ppg.value) || 0), true); };
      f.gallons.addEventListener('input', upd); f.ppg.addEventListener('input', upd);
      f.truckId.addEventListener('change', () => { const d = store.state.drivers.find((x) => x.truckId === f.truckId.value); if (d) f.driverId.value = d.id; });
    },
  });
}

function openExpenseDialog() {
  const s = store.state;
  const body = html`<form class="form-grid">
    ${field('Date', html`<input class="input" name="date" type="date" value="${store.today()}" required>`)}
    ${field('Category', html`<select class="select" name="category">${options(CATEGORIES, 'Repairs')}</select>`)}
    ${field('Amount', html`<input class="input" name="amount" type="number" min="0.01" step="0.01" placeholder="0.00" required>`)}
    ${field('Vendor', html`<input class="input" name="vendor" placeholder="e.g. Metro Truck Service">`)}
    ${field('Truck', html`<select class="select" name="truckId">${options(s.trucks.map((t) => [t.id, `Truck ${t.unit}`]), '', 'Company-wide / none')}</select>`)}
    ${field('Driver', html`<select class="select" name="driverId">${options(s.drivers.map((d) => [d.id, d.name]), '', 'None')}</select>`)}
    <div class="full form-grid" data-fuel-only hidden>
      ${field('Gallons', html`<input class="input" name="gallons" type="number" min="0.1" step="0.1">`, 'Fuel only')}
      ${field('State', html`<select class="select" name="state">${options(STATES, 'TX')}</select>`, 'Fuel only, for IFTA')}
    </div>
    ${field('Note', html`<input class="input" name="note" placeholder="Optional">`, '', 'full')}
  </form>`;
  modal({
    title: 'Add expense', body,
    actions: [{ label: 'Cancel' }, {
      label: 'Add expense', kind: 'primary', onClick: (m) => {
        const v = formValues(m.querySelector('form'));
        const isFuel = v.category === 'Fuel';
        return attempt(() => store.addExpense({ date: v.date, category: v.category, amount: v.amount, vendor: v.vendor, truckId: v.truckId || null, driverId: v.driverId || null, note: v.note, gallons: isFuel && Number(v.gallons) > 0 ? Number(v.gallons) : undefined, state: isFuel ? v.state : '' }), `${v.category} expense added`) ? undefined : false;
      },
    }],
    onMount: (m) => {
      const f = m.querySelector('form'); const box = m.querySelector('[data-fuel-only]');
      const sync = () => { box.hidden = f.category.value !== 'Fuel'; };
      f.category.addEventListener('change', sync); sync();
    },
  });
}

export function render(el, ctx) {
  const rerender = () => render(el, ctx);
  const s = store.state;
  const t = store.today();
  const d30 = addDays(t, -30);
  const fuel30 = fuelRows().filter((e) => e.date >= d30 && e.date <= t);
  const gal30 = sum(fuel30, (e) => e.gallons);
  const spend30 = sum(fuel30, (e) => e.amount);
  const exp30 = s.expenses.filter((e) => e.date >= d30 && e.date <= t);
  const eff = efficiency(addDays(t, -60), t);
  const fMpg = fleetMpg(eff);

  el.innerHTML = String(html`<div>
    ${pageHeader({
      title: 'Fuel & Expenses',
      subtitle: 'Fuel purchases, operating costs, fuel efficiency and an IFTA preview.',
      actions: html`<button type="button" class="btn" data-act="import">${ic('upload')} Import fuel card statement (simulated)</button><button type="button" class="btn" data-act="add-fuel">${ic('fuel')} Add fuel purchase</button><button type="button" class="btn primary" data-act="add-expense">${ic('plus')} Add expense</button>`,
    })}
    <div class="grid k4 mb">
      ${kpi({ label: 'Fuel spend (30 days)', value: fmt.money(spend30), sub: `${fuel30.length} purchases`, iconName: 'fuel' })}
      ${kpi({ label: 'Gallons (30 days)', value: fmt.num(gal30), sub: gal30 ? `avg ${fmt.money(spend30 / gal30, true)}/gal` : 'no purchases', iconName: 'filter', tone: 'navy' })}
      ${kpi({ label: 'All expenses (30 days)', value: fmt.money(sum(exp30, (e) => e.amount)), sub: `${exp30.length} entries`, iconName: 'money', tone: 'amber' })}
      ${kpi({ label: 'Fleet fuel economy', value: `${fMpg.toFixed(1)} mpg`, sub: 'last 60 days, gallon-weighted', iconName: 'truck', tone: 'violet' })}
    </div>
    ${tabs([['fuel', 'Fuel', fuelRows().length], ['expenses', 'Expenses', s.expenses.length], ['mpg', 'Fuel efficiency'], ['ifta', 'IFTA preview']], local.tab)}
    <div id="tab-body"></div>
  </div>`);
  const root = el.firstElementChild;
  const body = root.querySelector('#tab-body');

  if (local.tab === 'fuel') {
    const rows = fuelRows();
    const states = [...new Set(rows.map((e) => e.state).filter(Boolean))].sort();
    body.innerHTML = String(html`<div class="card"><div class="card-head"><h3>${ic('fuel')} Fuel transactions</h3><span class="sub">Fuel-card and manual purchases</span></div><div id="fuel-tbl"></div></div>`);
    dataTable(body.querySelector('#fuel-tbl'), {
      key: 'fuel-tx', rows, pageSize: 15,
      search: (e) => `${e.vendor} ${truckLabel(e.truckId)} ${store.driver(e.driverId)?.name || ''} ${e.state || ''}`, searchPlaceholder: 'Search vendor, truck, driver',
      filters: [
        { key: 'truck', label: 'Truck', options: s.trucks.map((x) => [x.id, `Truck ${x.unit}`]), value: (e) => e.truckId || '' },
        { key: 'state', label: 'State', options: states, value: (e) => e.state || '' },
      ],
      defaultSort: { key: 'date', dir: -1 },
      empty: 'No fuel purchases match these filters.',
      columns: [
        { key: 'date', label: 'Date', sort: (e) => `${e.date} ${e.id.padStart(8, '0')}`, render: (e) => fmt.dateLong(e.date) },
        { key: 'truck', label: 'Truck', sort: (e) => store.truck(e.truckId)?.unit || '', render: (e) => (e.truckId ? html`<a href="#/fleet/truck/${e.truckId}">${truckLabel(e.truckId)}</a>` : '—') },
        { key: 'driver', label: 'Driver', sort: (e) => store.driver(e.driverId)?.name || '', render: (e) => store.driver(e.driverId)?.name || '—' },
        { key: 'vendor', label: 'Vendor', sort: (e) => e.vendor, render: (e) => html`<span class="cell-main">${e.vendor || '—'}</span>${e.note ? html`<div class="cell-sub">${e.note}</div>` : ''}` },
        { key: 'state', label: 'State', sort: (e) => e.state || '', render: (e) => e.state || '—' },
        { key: 'gal', label: 'Gallons', align: 'right', sort: (e) => e.gallons || 0, render: (e) => (e.gallons ? Number(e.gallons).toFixed(1) : '—') },
        { key: 'ppg', label: 'Price/gal', align: 'right', sort: (e) => e.pricePerGallon || 0, render: (e) => (e.pricePerGallon ? `$${Number(e.pricePerGallon).toFixed(3)}` : '—') },
        { key: 'amount', label: 'Amount', align: 'right', sort: (e) => e.amount, render: (e) => html`<b>${fmt.money(e.amount, true)}</b>` },
        { key: 'act', label: '', render: (e) => html`<button type="button" class="btn danger-ghost xs" data-act="del-exp" data-id="${e.id}" aria-label="Delete fuel purchase">${ic('trash')}</button>` },
      ],
    });
  }

  if (local.tab === 'expenses') {
    const cats = [...new Set(s.expenses.map((e) => e.category))].sort();
    body.innerHTML = String(html`<div class="grid c-main">
      <div class="card"><div class="card-head"><h3>${ic('money')} All expenses</h3><button type="button" class="btn primary sm" data-act="add-expense">${ic('plus')} Add expense</button></div><div id="exp-tbl"></div></div>
      <div class="card"><div class="card-head"><h3>${ic('reports')} By category</h3><span class="sub">Last 30 days</span></div><div class="card-body"><div id="cat-donut"></div></div></div>
    </div>`);
    dataTable(body.querySelector('#exp-tbl'), {
      key: 'expenses-all', rows: s.expenses, pageSize: 15,
      search: (e) => `${e.category} ${e.vendor} ${e.note || ''} ${truckLabel(e.truckId)}`, searchPlaceholder: 'Search vendor, note, truck',
      filters: [
        { key: 'cat', label: 'Category', options: cats, value: (e) => e.category },
        { key: 'truck', label: 'Truck', options: s.trucks.map((x) => [x.id, `Truck ${x.unit}`]), value: (e) => e.truckId || '' },
      ],
      defaultSort: { key: 'date', dir: -1 },
      columns: [
        { key: 'date', label: 'Date', sort: (e) => `${e.date} ${e.id.padStart(8, '0')}`, render: (e) => fmt.dateLong(e.date) },
        { key: 'cat', label: 'Category', sort: (e) => e.category, render: (e) => badge(e.category, CAT_TONE[e.category] || 'slate') },
        { key: 'vendor', label: 'Vendor / note', sort: (e) => e.vendor || '', render: (e) => html`<span class="cell-main">${e.vendor || '—'}</span>${e.note ? html`<div class="cell-sub">${e.note}</div>` : ''}` },
        { key: 'truck', label: 'Truck', sort: (e) => store.truck(e.truckId)?.unit || '', render: (e) => (e.truckId ? truckLabel(e.truckId) : html`<span class="muted">Company</span>`) },
        { key: 'amount', label: 'Amount', align: 'right', sort: (e) => e.amount, render: (e) => html`<b>${fmt.money(e.amount, true)}</b>` },
        { key: 'act', label: '', render: (e) => html`<button type="button" class="btn danger-ghost xs" data-act="del-exp" data-id="${e.id}" aria-label="Delete expense">${ic('trash')}</button>` },
      ],
    });
    const byCat = {};
    exp30.forEach((e) => { byCat[e.category] = (byCat[e.category] || 0) + e.amount; });
    const sorted = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
    const top = sorted.slice(0, 5).map(([label, value], i) => ({ label, value, color: [0, 1, 2, 3, 5][i] }));
    const rest = sorted.slice(5).reduce((a, [, v]) => a + v, 0);
    if (rest > 0) top.push({ label: 'Other', value: rest, color: 4 });
    const donutEl = body.querySelector('#cat-donut');
    if (top.length) charts.donut(donutEl, { items: top, center: fmt.moneyShort(sum(exp30, (e) => e.amount)), centerSub: '30-day total' });
    else donutEl.innerHTML = String(empty('No expenses in the last 30 days.'));
  }

  if (local.tab === 'mpg') {
    const rows = eff.filter((r) => r.gallons > 0 || r.miles > 0);
    const shown = rows.length ? rows : eff;
    body.innerHTML = String(html`<div class="stack">
      <div class="card"><div class="card-head"><h3>${ic('truck')} Miles per gallon by truck</h3><span class="sub">Last 60 days · fleet ${fMpg.toFixed(1)} mpg</span></div>
        <div class="card-body"><div id="mpg-chart"></div></div></div>
      <div class="notice">${ic('info')}<span><b>How this is estimated:</b> loaded plus deadhead miles on each truck's delivered loads ÷ gallons bought for that truck in the same 60 days. When there is no data, or the estimate falls outside 4–10 mpg (for example because local or empty moves without a load are not in the sample data), the truck's profile MPG is used instead. Cost per mile = average price per gallon ÷ MPG used.</span></div>
      <div class="card"><div class="card-head"><h3>${ic('list')} Efficiency detail</h3></div><div id="mpg-tbl"></div></div>
    </div>`);
    charts.bars(body.querySelector('#mpg-chart'), {
      labels: shown.map((r) => r.t.unit), series: [{ name: 'MPG', values: shown.map((r) => Math.round(r.mpg * 10) / 10) }],
      format: (v) => Number(v).toFixed(1), tipFormat: (v) => `${Number(v).toFixed(1)} mpg`, height: 240,
    });
    dataTable(body.querySelector('#mpg-tbl'), {
      key: 'fuel-mpg', rows: eff, pageSize: 20,
      defaultSort: { key: 'mpg', dir: -1 },
      columns: [
        { key: 'truck', label: 'Truck', sort: (r) => r.t.unit, render: (r) => html`<a class="cell-main" href="#/fleet/truck/${r.t.id}">Truck ${r.t.unit}</a><div class="cell-sub">${r.t.make} ${r.t.model} · ${r.t.status}</div>` },
        { key: 'loads', label: 'Loads', align: 'right', sort: (r) => r.loads, render: (r) => r.loads },
        { key: 'miles', label: 'Load miles', align: 'right', sort: (r) => r.miles, render: (r) => fmt.num(r.miles) },
        { key: 'gal', label: 'Gallons', align: 'right', sort: (r) => r.gallons, render: (r) => fmt.num(r.gallons) },
        { key: 'est', label: 'Estimate', align: 'right', sort: (r) => r.est || 0, render: (r) => (r.est != null ? r.est.toFixed(1) : '—') },
        { key: 'mpg', label: 'MPG used', align: 'right', sort: (r) => r.mpg, render: (r) => html`<b>${r.mpg.toFixed(1)}</b>` },
        { key: 'src', label: 'Source', sort: (r) => r.source, render: (r) => badge(r.source, r.source === 'Estimated' ? 'teal' : 'slate') },
        { key: 'spend', label: 'Fuel spend', align: 'right', sort: (r) => r.spend, render: (r) => fmt.money(r.spend) },
        { key: 'cpm', label: 'Fuel cost/mi', align: 'right', sort: (r) => r.cpm || 0, render: (r) => (r.cpm != null ? `$${r.cpm.toFixed(2)}` : '—') },
      ],
    });
  }

  if (local.tab === 'ifta') {
    const q = quarterRange(local.quarter);
    const to = q.to > t ? t : q.to;
    const qEff = efficiency(q.from, to);
    const mpg = fleetMpg(qEff);
    const miles = {}; const gallons = {};
    s.loads.filter((l) => DONE.includes(l.status) && l.delivery.date >= q.from && l.delivery.date <= to).forEach((l) => {
      const m = l.miles + (l.deadhead || 0);
      miles[l.pickup.state] = (miles[l.pickup.state] || 0) + m / 2;
      miles[l.delivery.state] = (miles[l.delivery.state] || 0) + m / 2;
    });
    fuelRows().filter((e) => e.date >= q.from && e.date <= to && e.state).forEach((e) => { gallons[e.state] = (gallons[e.state] || 0) + (Number(e.gallons) || 0); });
    const rows = [...new Set([...Object.keys(miles), ...Object.keys(gallons)])].sort().map((st) => {
      const mi = miles[st] || 0; const taxable = mi / mpg; const paid = gallons[st] || 0; const net = taxable - paid;
      const rate = SAMPLE_RATES[st] ?? DEFAULT_RATE;
      return { st, mi, taxable, paid, net, rate, due: net * rate };
    });
    const tot = { mi: sum(rows, (r) => r.mi), taxable: sum(rows, (r) => r.taxable), paid: sum(rows, (r) => r.paid), net: sum(rows, (r) => r.net), due: sum(rows, (r) => r.due) };
    const signed = (v) => (v < 0 ? `(${fmt.money(-v, true)})` : fmt.money(v, true));
    const gal = (v) => (v < 0 ? `(${fmt.num(-v)})` : fmt.num(v));
    body.innerHTML = String(html`<div class="stack">
      <div class="notice warn">${ic('alert')}<span><b>Preview only, not an IFTA filing.</b> Miles are a simplified estimate: each delivered load's miles (including deadhead) are split 50/50 between its pickup and delivery states; real IFTA needs state-by-state miles from GPS or trip records. Tax rates are fictional <b>sample rates, not current</b>. Fuel volume in the sample data is not reconciled to load miles, so credits may be overstated.</span></div>
      <div class="card">
        <div class="card-head"><h3>${ic('flag')} IFTA by state · ${q.label}</h3>
          <div class="row wrap"><div class="btn-group" role="group" aria-label="Quarter">${[['current', quarterRange('current').label], ['previous', quarterRange('previous').label]].map(([k, l]) => html`<button type="button" class="${local.quarter === k ? 'active' : ''}" data-quarter="${k}">${l}</button>`)}</div>
          <span class="muted small">${fmt.dateLong(q.from)} – ${fmt.dateLong(to)}${to < q.to ? ' (to date)' : ''}</span></div></div>
        <div class="card-body"><div class="stat-row">
          <div class="stat-mini"><span>Total miles (est.)</span><strong>${fmt.num(tot.mi)}</strong></div>
          <div class="stat-mini"><span>Fleet MPG</span><strong>${mpg.toFixed(2)}</strong></div>
          <div class="stat-mini"><span>Taxable gallons</span><strong>${fmt.num(tot.taxable)}</strong></div>
          <div class="stat-mini"><span>Tax-paid gallons</span><strong>${fmt.num(tot.paid)}</strong></div>
          <div class="stat-mini"><span>Net tax (credit)</span><strong>${signed(tot.due)}</strong></div>
        </div></div>
        <div class="table-wrap"><table class="table cards-sm">
          <thead><tr><th>State</th><th class="num">Miles (est.)</th><th class="num">Taxable gal</th><th class="num">Tax-paid gal</th><th class="num">Net taxable gal</th><th class="num">Sample rate</th><th class="num">Tax due (credit)</th></tr></thead>
          <tbody>${rows.length ? rows.map((r) => html`<tr>
              <td data-label="State"><b>${r.st}</b></td>
              <td class="num" data-label="Miles (est.)">${fmt.num(r.mi)}</td>
              <td class="num" data-label="Taxable gal">${fmt.num(r.taxable)}</td>
              <td class="num" data-label="Tax-paid gal">${fmt.num(r.paid)}</td>
              <td class="num" data-label="Net taxable gal">${gal(r.net)}</td>
              <td class="num" data-label="Sample rate">$${r.rate.toFixed(3)}</td>
              <td class="num" data-label="Tax due (credit)">${signed(r.due)}</td></tr>`)
            : html`<tr><td colspan="7">${empty('No delivered loads or fuel purchases in this quarter.')}</td></tr>`}
            ${rows.length ? html`<tr>
              <td data-label="State"><b>Total</b></td>
              <td class="num" data-label="Miles (est.)"><b>${fmt.num(tot.mi)}</b></td>
              <td class="num" data-label="Taxable gal"><b>${fmt.num(tot.taxable)}</b></td>
              <td class="num" data-label="Tax-paid gal"><b>${fmt.num(tot.paid)}</b></td>
              <td class="num" data-label="Net taxable gal"><b>${gal(tot.net)}</b></td>
              <td class="num" data-label="Sample rate"></td>
              <td class="num" data-label="Tax due (credit)"><b>${signed(tot.due)}</b></td></tr>` : ''}
          </tbody></table></div>
        <div class="card-foot"><span class="muted small" style="margin-right:auto">Taxable gallons = miles ÷ fleet MPG. Net taxable = taxable − tax-paid. Amounts in parentheses are credits.</span>
          <button type="button" class="btn sm" data-act="ifta-file">${ic('external')} File return (simulated)</button></div>
      </div>
    </div>`);
  }

  // ---- events
  on(root, 'click', '[data-tab]', (e, b) => { local.tab = b.dataset.tab; rerender(); });
  on(root, 'click', '[data-quarter]', (e, b) => { local.quarter = b.dataset.quarter; rerender(); });
  on(root, 'click', '[data-act]', async (e, b) => {
    const act = b.dataset.act;
    if (act === 'import') importFuelCard();
    if (act === 'add-fuel') openFuelDialog();
    if (act === 'add-expense') openExpenseDialog();
    if (act === 'ifta-file') toast('IFTA filing is not part of the demo (simulated). Use this preview to check your numbers; nothing was sent.', 'info');
    if (act === 'del-exp') {
      const x = s.expenses.find((y) => y.id === b.dataset.id);
      if (!x) return;
      if (await confirmDialog({ title: 'Delete expense?', message: `${x.category} · ${x.vendor || 'no vendor'} · ${fmt.money(x.amount, true)} on ${fmt.dateLong(x.date)} will be removed from the demo data.`, confirmLabel: 'Delete', danger: true })) {
        attempt(() => store.deleteExpense(x.id), 'Expense deleted');
      }
    }
  });
}
