// Dashboard: business overview, actionable alerts, performance and today's movements.
import { store, LOAD_STATUSES } from '../store.js';
import { addDays } from '../data.js';
import { html, safe, ic, fmt, badge, kpi, avatar, empty } from '../ui.js';
import * as charts from '../charts.js';
import { alertEnabled } from '../prefs.js';
import { lane } from '../workflows.js';
import { openLoadForm } from './loads.js';

const local = { period: 'weekly', group: 'All' };

export function render(el) {
  const s = store.state;
  const m = store.metrics();
  const weeks = store.weeklySeries(12);
  const t = store.today();
  const alerts = store.alerts().filter((a) => alertEnabled(a.group));
  const groups = ['All', ...new Set(alerts.map((a) => a.group))];
  if (!groups.includes(local.group)) local.group = 'All';
  const shown = alerts.filter((a) => local.group === 'All' || a.group === local.group);
  const wkTrend = m.revenuePrevWeek ? ((m.revenueWeek - m.revenuePrevWeek) / m.revenuePrevWeek) * 100 : null;
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

  const counts = Object.fromEntries(LOAD_STATUSES.map((st) => [st, s.loads.filter((l) => l.status === st).length]));
  const pipeline = ['Booked', 'Assigned', 'Dispatched', 'In transit', 'Delivered', 'Invoiced'];
  const pipeTotal = pipeline.reduce((a, k) => a + counts[k], 0) || 1;
  const tones = { Booked: 'var(--chart-5)', Assigned: 'var(--chart-4)', Dispatched: 'var(--chart-2)', 'In transit': 'var(--chart-1)', Delivered: '#3aa76d', Invoiced: 'var(--chart-3)' };

  const moves = s.loads.filter((l) => ['Booked', 'Assigned', 'Dispatched', 'In transit'].includes(l.status) && (l.pickup.date <= addDays(t, 1) || l.delivery.date <= addDays(t, 1)))
    .map((l) => ({ l, kind: ['In transit'].includes(l.status) ? 'Delivery' : 'Pickup', date: l.status === 'In transit' ? l.delivery.date : l.pickup.date, time: l.status === 'In transit' ? l.delivery.time : l.pickup.time }))
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)).slice(0, 7);

  const monthFrom = t.slice(0, 8) + '01';
  const byBroker = {};
  s.loads.filter((l) => ['Delivered', 'Invoiced', 'Paid'].includes(l.status) && l.delivery.date >= addDays(t, -30)).forEach((l) => { byBroker[l.brokerId] = (byBroker[l.brokerId] || 0) + store.loadRevenue(l); });
  const topBrokers = Object.entries(byBroker).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const topMax = topBrokers[0]?.[1] || 1;

  el.innerHTML = String(html`
  <header class="page-head">
    <div><h1>${greet}</h1><p class="muted">${new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })} · ${s.company.name}</p></div>
    <div class="page-actions"><a class="btn" href="#/dispatch">${ic('dispatch')} Dispatch center</a><button class="btn primary" data-act="new">${ic('plus')} New load</button></div>
  </header>

  <section class="grid k4" aria-label="Key figures">
    ${kpi({ label: 'Revenue this week', value: fmt.money(m.revenueWeek), trend: wkTrend, sub: 'vs last week', iconName: 'money', href: '#/reports' })}
    ${kpi({ label: 'Revenue month to date', value: fmt.money(m.revenueMonth), sub: `${s.loads.filter((l) => ['Delivered', 'Invoiced', 'Paid'].includes(l.status) && l.delivery.date >= monthFrom).length} loads delivered`, iconName: 'reports', tone: 'navy', href: '#/reports' })}
    ${kpi({ label: 'Outstanding invoices', value: fmt.money(m.outstanding), sub: m.overdueCount ? `${fmt.money(m.overdue)} overdue (${m.overdueCount})` : `${m.outstandingCount} open, none overdue`, iconName: 'invoice', tone: m.overdueCount ? 'amber' : '', href: '#/billing' })}
    ${kpi({ label: 'Compliance alerts', value: String(m.complianceExpired + m.complianceDue), sub: `${m.complianceExpired} expired or missing · ${m.complianceDue} due in 30 days`, iconName: 'shield', tone: m.complianceExpired ? 'red' : 'amber', href: '#/compliance' })}
    ${kpi({ label: 'Active loads', value: String(m.activeLoads), sub: `${m.inTransit} in transit · ${m.unassigned} unassigned`, iconName: 'loads', tone: 'blue', href: '#/loads?status=active' })}
    ${kpi({ label: 'Active drivers', value: `${m.driversOnLoad} / ${m.activeDrivers}`, sub: 'on a load / active', iconName: 'driver', tone: 'violet', href: '#/drivers' })}
    ${kpi({ label: 'Available trucks', value: `${m.availableTrucks} / ${m.totalTrucks}`, sub: `${s.trucks.filter((x) => x.status !== 'Active').length} in shop or out of service`, iconName: 'truck', href: '#/fleet' })}
    ${kpi({ label: 'Avg. rate per mile', value: fmt.money(avgRpm(), true), sub: 'delivered loads, last 30 days', iconName: 'route', tone: 'navy', href: '#/reports' })}
  </section>

  <section class="grid c-main mt">
    <div class="card">
      <div class="card-head"><h3>Performance <span class="sub">revenue and operating expenses</span></h3>
        <div class="btn-group" role="group" aria-label="Period"><button data-period="weekly" class="${local.period === 'weekly' ? 'active' : ''}">Weekly</button><button data-period="monthly" class="${local.period === 'monthly' ? 'active' : ''}">Monthly</button></div></div>
      <div class="card-body"><div id="perf"></div>
        <div class="stat-row mt">
          <div class="stat-mini"><span>Loads delivered (12 wks)</span><strong>${fmt.num(weeks.reduce((a, w) => a + w.loads, 0))}</strong></div>
          <div class="stat-mini"><span>Loaded miles (12 wks)</span><strong>${fmt.num(weeks.reduce((a, w) => a + w.miles, 0))}</strong></div>
          <div class="stat-mini"><span>Revenue (12 wks)</span><strong>${fmt.money(weeks.reduce((a, w) => a + w.revenue, 0))}</strong></div>
          <div class="stat-mini"><span>Operating ratio</span><strong>${pct(weeks.reduce((a, w) => a + w.expenses, 0), weeks.reduce((a, w) => a + w.revenue, 0))}</strong></div>
        </div>
      </div>
    </div>
    <div class="card">
      <div class="card-head"><h3>Needs your attention <span class="sub">${alerts.length} open</span></h3></div>
      <div class="tabs" style="padding:0 12px;margin:0">${groups.slice(0, 6).map((g) => html`<button class="tab ${g === local.group ? 'active' : ''}" data-group="${g}">${g}${html`<span class="tab-count">${g === 'All' ? alerts.length : alerts.filter((a) => a.group === g).length}</span>`}</button>`)}</div>
      <div style="max-height:372px;overflow:auto">
        ${shown.length ? shown.slice(0, 30).map((a) => html`<div class="alert-item"><span class="dot tone-${a.level === 'danger' ? 'red' : a.level === 'warn' ? 'amber' : 'blue'}"></span><div class="grow"><small>${a.group}</small>${a.text}</div><a class="btn xs" href="${a.link}">${a.action}</a></div>`) : empty("You're all caught up.", 'check')}
      </div>
    </div>
  </section>

  <section class="card mt">
    <div class="card-head"><h3>Load pipeline</h3><a class="btn ghost sm" href="#/loads">All loads ${ic('chevronRight')}</a></div>
    <div class="card-body">
      <div style="display:flex;height:12px;border-radius:8px;overflow:hidden;gap:2px" aria-hidden="true">${pipeline.map((k) => counts[k] ? html`<span title="${k}: ${counts[k]}" style="flex:${counts[k] / pipeTotal};background:${tones[k]}"></span>` : '')}</div>
      <div class="grid k3 mt" style="grid-template-columns:repeat(auto-fit,minmax(130px,1fr))">${pipeline.map((k) => html`<a class="stat-mini" href="#/loads?status=${encodeURIComponent(k)}" style="color:inherit;text-decoration:none"><span><i class="dot" style="background:${tones[k]};margin-right:6px"></i>${k}</span><strong>${counts[k]}</strong></a>`)}</div>
    </div>
  </section>

  <section class="grid c3 mt">
    <div class="card">
      <div class="card-head"><h3>Pickups & deliveries <span class="sub">today and tomorrow</span></h3></div>
      ${moves.length ? html`<ul class="list">${moves.map(({ l, kind, date, time }) => html`<li><span class="kpi-icon ${kind === 'Pickup' ? 'blue' : ''}" style="width:30px;height:30px">${ic(kind === 'Pickup' ? 'upload' : 'flag')}</span><div class="grow"><a class="row-link strong" href="#/loads/${l.id}">${l.number}</a> <span class="muted small">· ${kind} ${date === t ? 'today' : date < t ? fmt.date(date) : 'tomorrow'} ${time}</span><div class="small muted ellipsis">${kind === 'Pickup' ? `${l.pickup.facility}, ${l.pickup.city}` : `${l.delivery.facility}, ${l.delivery.city}`} · ${store.driver(l.driverId)?.name || 'No driver yet'}</div></div>${badge(l.status)}</li>`)}</ul>` : empty('No pickups or deliveries in the next two days.')}
    </div>
    <div class="card">
      <div class="card-head"><h3>Fleet status</h3><a class="btn ghost sm" href="#/fleet">Fleet ${ic('chevronRight')}</a></div>
      <div class="card-body"><div id="fleetdonut"></div></div>
    </div>
    <div class="card">
      <div class="card-head"><h3>Top customers <span class="sub">last 30 days</span></h3><a class="btn ghost sm" href="#/brokers">All ${ic('chevronRight')}</a></div>
      <div class="card-body">${topBrokers.length ? topBrokers.map(([id, v]) => html`<div class="hbar"><a class="ellipsis" href="#/brokers/${id}">${store.broker(id)?.name}</a><div class="progress"><span class="tone-bg-teal" style="width:${(v / topMax) * 100}%"></span></div><b class="num">${fmt.moneyShort(v)}</b></div>`) : empty('No deliveries in the last 30 days.')}</div>
    </div>
  </section>

  <section class="grid c2 mt">
    <div class="card">
      <div class="card-head"><h3>In transit now</h3><a class="btn ghost sm" href="#/dispatch">Dispatch ${ic('chevronRight')}</a></div>
      ${(() => { const rows = s.loads.filter((l) => l.status === 'In transit'); return rows.length ? html`<ul class="list">${rows.map((l) => { const d = store.driver(l.driverId); return html`<li>${avatar(d?.name || '?', 'sm')}<div class="grow"><a class="row-link strong" href="#/loads/${l.id}">${l.number}</a> <span class="muted small">· ${d?.name} · truck ${store.truck(l.truckId)?.unit || '—'}</span><div class="small">${lane(l, true)}</div></div><span class="small muted nowrap">ETA ${fmt.date(l.delivery.date)} ${l.delivery.time}</span></li>`; })}</ul>` : empty('No loads in transit.'); })()}
    </div>
    <div class="card">
      <div class="card-head"><h3>Recent activity</h3></div>
      <ul class="list">${s.activity.slice(0, 7).map((a) => html`<li><span class="dot tone-teal"></span><div class="grow small">${a.link ? html`<a class="row-link" href="${a.link}">${a.text}</a>` : a.text}</div><span class="muted xsmall nowrap">${fmt.dateTime(a.at)}</span></li>`)}</ul>
    </div>
  </section>`);

  drawPerf(el, weeks);
  const onLoad = s.trucks.filter((x) => store.activeLoadFor('truck', x.id)).length;
  charts.donut(el.querySelector('#fleetdonut'), {
    height: 170, center: `${m.availableTrucks}`, centerSub: 'available', format: (v) => `${v} ${v === 1 ? "truck" : "trucks"}`,
    items: [{ label: 'On a load', value: onLoad, color: 1 }, { label: 'Available', value: m.availableTrucks, color: 0 }, { label: 'In shop', value: s.trucks.filter((x) => x.status === 'In shop').length, color: 2 }, { label: 'Out of service', value: s.trucks.filter((x) => x.status === 'Out of service').length, color: 5 }],
  });

  el.querySelector('[data-act="new"]').addEventListener('click', () => openLoadForm());
  el.querySelectorAll('[data-period]').forEach((b) => b.addEventListener('click', () => { local.period = b.dataset.period; render(el); }));
  el.querySelectorAll('[data-group]').forEach((b) => b.addEventListener('click', () => { local.group = b.dataset.group; render(el); }));
}

function drawPerf(el, weeks) {
  const box = el.querySelector('#perf');
  if (local.period === 'weekly') {
    charts.bars(box, { labels: weeks.map((w) => fmt.date(w.from)), series: [{ name: 'Revenue', values: weeks.map((w) => w.revenue), color: 0 }, { name: 'Expenses', values: weeks.map((w) => w.expenses), color: 1 }], height: 250 });
  } else {
    const months = store.monthlySeries(4);
    charts.bars(box, { labels: months.map((x) => x.label), series: [{ name: 'Revenue', values: months.map((x) => x.revenue), color: 0 }, { name: 'Expenses', values: months.map((x) => x.expenses), color: 1 }], height: 250 });
  }
}
function avgRpm() {
  const t = store.today();
  const ls = store.state.loads.filter((l) => ['Delivered', 'Invoiced', 'Paid'].includes(l.status) && l.delivery.date >= addDays(t, -30));
  const miles = ls.reduce((a, l) => a + l.miles, 0);
  return miles ? ls.reduce((a, l) => a + store.loadRevenue(l), 0) / miles : 0;
}
const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '—');
export { safe };
