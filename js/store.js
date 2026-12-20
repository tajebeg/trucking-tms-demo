// Demo state: one object kept in localStorage. Views read through the getters and change
// data only through the actions below, so every screen stays consistent. Actions throw an
// Error with a user-readable message when a business rule is not met.
import { config } from './config.js';
import { createSeed, isoDate, addDays } from './data.js';

export const LOAD_STATUSES = ['Booked', 'Assigned', 'Dispatched', 'In transit', 'Delivered', 'Invoiced', 'Paid', 'Cancelled'];
export const ACTIVE_STATUSES = ['Assigned', 'Dispatched', 'In transit'];
export const DOC_TYPES = { RC: 'Rate confirmation', BOL: 'Bill of lading', POD: 'Proof of delivery' };

const listeners = new Set();
let state = null;
let idx = null;

function today() { return isoDate(new Date()); }
function nowStamp() { const d = new Date(); return `${isoDate(d)}T${d.toTimeString().slice(0, 8)}`; }
const money = (n) => Math.round(n * 100) / 100;

function load() {
  try {
    const raw = localStorage.getItem(config.storageKey);
    if (raw) { const s = JSON.parse(raw); if (s && s.meta && s.meta.version === 1) return s; }
  } catch (e) { console.warn('Demo state could not be read; reseeding.', e); }
  return createSeed(config.seed);
}
function save() {
  try { localStorage.setItem(config.storageKey, JSON.stringify(state)); } catch (e) { console.warn('Demo state not saved', e); }
}
function reindex() {
  idx = {};
  for (const key of ['brokers', 'trucks', 'trailers', 'drivers', 'loads', 'invoices', 'users', 'documents', 'settlements']) {
    idx[key] = new Map(state[key].map((x) => [x.id, x]));
  }
}
function commit(activityText, kind = 'info', link = '') {
  if (activityText) state.activity.unshift({ at: nowStamp(), text: activityText, kind, link });
  state.activity = state.activity.slice(0, 200);
  reindex(); save();
  listeners.forEach((fn) => fn());
}
function fail(msg) { throw new Error(msg); }
function nextId(counter, prefix) { const n = state.counters[counter]++; return `${prefix}${n}`; }

export const store = {
  init() { state = load(); reindex(); save(); },
  subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  get state() { return state; },
  resetDemo() { state = createSeed(config.seed); commit('Demo data reset to the original sample set', 'system'); },
  today,

  // ---------- lookups
  broker: (id) => idx.brokers.get(id), truck: (id) => idx.trucks.get(id), trailer: (id) => idx.trailers.get(id),
  driver: (id) => idx.drivers.get(id), load: (id) => idx.loads.get(id), invoice: (id) => idx.invoices.get(id),
  user: (id) => idx.users.get(id), settlement: (id) => idx.settlements.get(id),
  loadByNumber: (n) => state.loads.find((l) => l.number.toLowerCase() === String(n).toLowerCase()),

  // ---------- derived values
  loadRevenue(l) { return money(l.rate + (l.accessorials || []).reduce((s, a) => s + Number(a.amount || 0), 0)); },
  ratePerMile(l) { return l.miles ? l.rate / (l.miles + (l.deadhead || 0)) : 0; },
  docsFor(loadId) { return state.documents.filter((d) => d.loadId === loadId); },
  docState(l) {
    const out = {};
    for (const t of Object.keys(DOC_TYPES)) {
      const docs = this.docsFor(l.id).filter((d) => d.type === t);
      const best = docs.find((d) => d.status === 'Approved') || docs.find((d) => d.status === 'Pending review') || docs[0];
      out[t] = best ? best.status : 'Missing';
    }
    return out;
  },
  docsRequired(l) {
    const req = ['RC'];
    if (['In transit', 'Delivered', 'Invoiced', 'Paid'].includes(l.status)) req.push('BOL');
    if (['Delivered', 'Invoiced', 'Paid'].includes(l.status)) req.push('POD');
    return req;
  },
  missingDocs(l) { const s = this.docState(l); return l.status === 'Cancelled' ? [] : this.docsRequired(l).filter((t) => s[t] === 'Missing'); },
  invoicePaid(inv) { return money(inv.payments.reduce((s, p) => s + p.amount, 0)); },
  invoiceBalance(inv) { return money(inv.amount - this.invoicePaid(inv)); },
  invoiceAge(inv) { return Math.max(0, Math.round((new Date(today()) - new Date(inv.issued)) / 86400000)); },
  isOverdue(inv) { return inv.status !== 'Paid' && inv.due < today(); },
  activeLoadFor(kind, id) {
    const key = kind === 'driver' ? 'driverId' : kind === 'truck' ? 'truckId' : 'trailerId';
    return state.loads.find((l) => l[key] === id && ACTIVE_STATUSES.includes(l.status));
  },
  truckAvailable(t) { return t.status === 'Active' && !this.activeLoadFor('truck', t.id); },
  driverAvailable(d) { return d.status === 'Active' && !this.activeLoadFor('driver', d.id); },
  complianceStatus(c) {
    if (!c.fileOnRecord) return 'Missing';
    const days = Math.round((new Date(c.expires) - new Date(today())) / 86400000);
    if (days < 0) return 'Expired';
    if (days <= 30) return 'Due soon';
    return 'Valid';
  },
  daysUntil(iso) { return Math.round((new Date(iso) - new Date(today())) / 86400000); },
  entityName(type, id) {
    if (type === 'Driver') return this.driver(id)?.name || id;
    if (type === 'Truck') return `Truck ${this.truck(id)?.unit || id}`;
    if (type === 'Trailer') return `Trailer ${this.trailer(id)?.unit || id}`;
    return state.company.name;
  },
  serviceDue(t) { return t.odometer - t.lastServiceMiles >= t.serviceIntervalMiles - 2000; },

  driverPay(d, l) {
    if (d.payType === 'mile') return money(l.miles * d.payRate);
    return money(this.loadRevenue(l) * d.payRate);
  },
  payLabel(d) { return d.payType === 'mile' ? `$${d.payRate.toFixed(2)}/mi` : `${Math.round(d.payRate * 100)}% of load`; },

  revenueBetween(from, to) {
    return money(state.loads.filter((l) => ['Delivered', 'Invoiced', 'Paid'].includes(l.status) && l.delivery.date >= from && l.delivery.date <= to)
      .reduce((s, l) => s + this.loadRevenue(l), 0));
  },
  expensesBetween(from, to) { return money(state.expenses.filter((e) => e.date >= from && e.date <= to).reduce((s, e) => s + e.amount, 0)); },
  weekStart(iso) { const d = new Date(iso + 'T12:00:00'); const day = (d.getDay() + 6) % 7; d.setDate(d.getDate() - day); return isoDate(d); },
  weeklySeries(n = 12) {
    const start = this.weekStart(today());
    return Array.from({ length: n }, (_, i) => {
      const from = addDays(start, -7 * (n - 1 - i)); const to = addDays(from, 6);
      const loads = state.loads.filter((l) => ['Delivered', 'Invoiced', 'Paid'].includes(l.status) && l.delivery.date >= from && l.delivery.date <= to);
      return { from, to, revenue: this.revenueBetween(from, to), expenses: this.expensesBetween(from, to), loads: loads.length, miles: loads.reduce((s, l) => s + l.miles, 0) };
    });
  },
  monthlySeries(n = 4) {
    const t = new Date(today() + 'T12:00:00');
    return Array.from({ length: n }, (_, i) => {
      const d = new Date(t.getFullYear(), t.getMonth() - (n - 1 - i), 1);
      const from = isoDate(d); const to = isoDate(new Date(d.getFullYear(), d.getMonth() + 1, 0));
      return { from, to, label: d.toLocaleString('en-US', { month: 'short' }), revenue: this.revenueBetween(from, to), expenses: this.expensesBetween(from, to) };
    });
  },
  metrics() {
    const t = today();
    const wk = this.weekStart(t);
    const monthFrom = t.slice(0, 8) + '01';
    const prevWk = addDays(wk, -7);
    const open = state.invoices.filter((i) => i.status !== 'Paid');
    const comp = state.compliance.map((c) => this.complianceStatus(c));
    return {
      revenueWeek: this.revenueBetween(wk, addDays(wk, 6)),
      revenuePrevWeek: this.revenueBetween(prevWk, addDays(prevWk, 6)),
      revenueMonth: this.revenueBetween(monthFrom, t),
      activeLoads: state.loads.filter((l) => ACTIVE_STATUSES.includes(l.status)).length,
      inTransit: state.loads.filter((l) => l.status === 'In transit').length,
      unassigned: state.loads.filter((l) => l.status === 'Booked').length,
      activeDrivers: state.drivers.filter((d) => d.status === 'Active').length,
      driversOnLoad: state.drivers.filter((d) => this.activeLoadFor('driver', d.id)).length,
      availableTrucks: state.trucks.filter((x) => this.truckAvailable(x)).length,
      totalTrucks: state.trucks.length,
      outstanding: money(open.reduce((s, i) => s + this.invoiceBalance(i), 0)),
      outstandingCount: open.length,
      overdue: money(open.filter((i) => this.isOverdue(i)).reduce((s, i) => s + this.invoiceBalance(i), 0)),
      overdueCount: open.filter((i) => this.isOverdue(i)).length,
      complianceExpired: comp.filter((s) => s === 'Expired' || s === 'Missing').length,
      complianceDue: comp.filter((s) => s === 'Due soon').length,
    };
  },
  // Actionable notifications, derived from the data (never stored).
  alerts() {
    const out = [];
    const t = today();
    for (const l of state.loads) {
      if (l.status === 'Booked' && l.pickup.date <= addDays(t, 2)) out.push({ level: 'warn', group: 'Dispatch', text: `${l.number} picks up ${l.pickup.date === t ? 'today' : 'soon'} and has no driver`, link: `#/dispatch`, action: 'Assign' });
      const miss = this.missingDocs(l);
      if (miss.length) out.push({ level: miss.includes('POD') ? 'danger' : 'warn', group: 'Documents', text: `${l.number}: ${miss.map((m) => DOC_TYPES[m]).join(', ')} missing`, link: `#/loads/${l.id}`, action: 'Open' });
      if (l.status === 'Delivered' && !miss.length) out.push({ level: 'info', group: 'Billing', text: `${l.number} delivered, ready to invoice`, link: `#/loads/${l.id}`, action: 'Invoice' });
    }
    for (const d of state.documents) if (d.status === 'Pending review') { const l = this.load(d.loadId); out.push({ level: 'info', group: 'Documents', text: `${DOC_TYPES[d.type]} for ${l?.number} waiting for review`, link: '#/documents', action: 'Review' }); }
    for (const i of state.invoices) {
      if (this.isOverdue(i)) out.push({ level: 'danger', group: 'Billing', text: `${i.number} is ${-this.daysUntil(i.due)} days overdue (${this.broker(i.brokerId)?.name})`, link: '#/billing', action: 'Follow up' });
      if (i.factoring.status === 'Disputed') out.push({ level: 'danger', group: 'Factoring', text: `${i.number} disputed: ${i.factoring.disputeReason}`, link: '#/factoring', action: 'Resolve' });
    }
    for (const c of state.compliance) {
      const s = this.complianceStatus(c);
      if (s !== 'Valid') out.push({ level: s === 'Due soon' ? 'warn' : 'danger', group: 'Compliance', text: `${this.entityName(c.entityType, c.entityId)}: ${c.docType} ${s === 'Missing' ? 'file missing' : s === 'Expired' ? 'expired' : `expires in ${this.daysUntil(c.expires)} days`}`, link: '#/compliance', action: 'Review' });
    }
    for (const tr of state.trucks) if (tr.status === 'Active' && this.serviceDue(tr)) out.push({ level: 'warn', group: 'Fleet', text: `Truck ${tr.unit} is due for preventive maintenance`, link: '#/fleet', action: 'Schedule' });
    const unread = state.messages.filter((m) => m.from === 'driver' && !m.read);
    if (unread.length) out.push({ level: 'info', group: 'Drivers', text: `${unread.length} unread driver message${unread.length > 1 ? 's' : ''}`, link: '#/drivers', action: 'Read' });
    const order = { danger: 0, warn: 1, info: 2 };
    return out.sort((a, b) => order[a.level] - order[b.level]);
  },

  // ---------- load workflow
  createLoad(data) {
    const broker = this.broker(data.brokerId) || fail('Choose a broker or customer.');
    if (!data.pickup?.city || !data.delivery?.city) fail('Pickup and delivery cities are required.');
    if (!(Number(data.rate) > 0)) fail('Enter the agreed rate.');
    if (!(Number(data.miles) > 0)) fail('Enter loaded miles.');
    if (data.delivery.date < data.pickup.date) fail('Delivery date cannot be before the pickup date.');
    const n = state.counters.load++;
    const l = {
      id: `L${state.loads.length + 1}-${n}`, number: `${state.company.loadPrefix}${n}`, brokerId: broker.id, brokerRef: data.brokerRef || '',
      status: 'Booked', equipment: data.equipment || 'Dry van', commodity: data.commodity || '', weight: Number(data.weight) || 0,
      pickup: { ...data.pickup }, delivery: { ...data.delivery }, miles: Number(data.miles), deadhead: Number(data.deadhead) || 0,
      rate: Number(data.rate), accessorials: [], driverId: null, truckId: null, trailerId: null,
      createdAt: nowStamp(), history: [{ at: nowStamp(), status: 'Booked', by: 'Demo Owner', note: 'Load created' }], invoiceId: null, notes: data.notes || '',
    };
    state.loads.unshift(l);
    if (data.attachRc) this._addDoc(l.id, 'RC', 'Approved', 'Demo Owner', 'Rate confirmation attached at booking');
    commit(`Load ${l.number} created for ${broker.name}`, 'load', `#/loads/${l.id}`);
    return l;
  },
  updateLoad(id, data) {
    const l = this.load(id) || fail('Load not found.');
    if (['Invoiced', 'Paid'].includes(l.status) && (data.rate !== undefined && Number(data.rate) !== l.rate)) fail('The rate cannot change after invoicing.');
    const fields = ['brokerId', 'brokerRef', 'equipment', 'commodity', 'weight', 'miles', 'deadhead', 'rate', 'notes'];
    for (const f of fields) if (data[f] !== undefined) l[f] = ['weight', 'miles', 'deadhead', 'rate'].includes(f) ? Number(data[f]) : data[f];
    if (data.pickup) l.pickup = { ...l.pickup, ...data.pickup };
    if (data.delivery) l.delivery = { ...l.delivery, ...data.delivery };
    if (l.delivery.date < l.pickup.date) fail('Delivery date cannot be before the pickup date.');
    l.history.push({ at: nowStamp(), status: l.status, by: 'Demo Owner', note: 'Load details edited' });
    commit(`Load ${l.number} updated`, 'load', `#/loads/${l.id}`);
  },
  addAccessorial(id, type, amount) {
    const l = this.load(id) || fail('Load not found.');
    if (['Invoiced', 'Paid', 'Cancelled'].includes(l.status)) fail('Charges cannot be added after invoicing.');
    if (!(Number(amount) > 0)) fail('Enter an amount.');
    l.accessorials.push({ type, amount: Number(amount) });
    l.history.push({ at: nowStamp(), status: l.status, by: 'Demo Owner', note: `${type} charge added ($${Number(amount).toFixed(2)})` });
    commit(`${type} added to ${l.number}`, 'load', `#/loads/${l.id}`);
  },
  _setStatus(l, status, note, by = 'Demo Owner') { l.status = status; l.history.push({ at: nowStamp(), status, by, note }); },
  assignLoad(id, driverId, truckId, trailerId) {
    const l = this.load(id) || fail('Load not found.');
    if (!['Booked', 'Assigned', 'Dispatched'].includes(l.status)) fail(`A load that is ${l.status.toLowerCase()} cannot be reassigned.`);
    const d = this.driver(driverId) || fail('Choose a driver.');
    const t = this.truck(truckId) || fail('Choose a truck.');
    if (d.status !== 'Active') fail(`${d.name} is not active.`);
    if (t.status !== 'Active') fail(`Truck ${t.unit} is ${t.status.toLowerCase()}.`);
    const busyD = this.activeLoadFor('driver', d.id); if (busyD && busyD.id !== l.id) fail(`${d.name} is already on ${busyD.number}.`);
    const busyT = this.activeLoadFor('truck', t.id); if (busyT && busyT.id !== l.id) fail(`Truck ${t.unit} is already on ${busyT.number}.`);
    l.driverId = d.id; l.truckId = t.id; l.trailerId = trailerId || null;
    if (l.status === 'Booked') this._setStatus(l, 'Assigned', `Assigned to ${d.name}, truck ${t.unit}`);
    else l.history.push({ at: nowStamp(), status: l.status, by: 'Demo Owner', note: `Reassigned to ${d.name}, truck ${t.unit}` });
    commit(`${l.number} assigned to ${d.name} (truck ${t.unit})`, 'load', `#/loads/${l.id}`);
  },
  unassignLoad(id) {
    const l = this.load(id) || fail('Load not found.');
    if (!['Assigned', 'Dispatched'].includes(l.status)) fail('Only assigned or dispatched loads can be unassigned.');
    l.driverId = null; l.truckId = null; l.trailerId = null;
    this._setStatus(l, 'Booked', 'Driver and truck removed');
    commit(`${l.number} unassigned`, 'load', `#/loads/${l.id}`);
  },
  dispatchLoad(id) {
    const l = this.load(id) || fail('Load not found.');
    if (l.status !== 'Assigned') fail('Assign a driver and truck before dispatching.');
    if (this.docState(l).RC === 'Missing') fail('Attach the rate confirmation before dispatching.');
    this._setStatus(l, 'Dispatched', 'Load sheet sent to the driver app (simulated)');
    const d = this.driver(l.driverId);
    state.messages.push({ id: nextId('message', 'MSG'), driverId: d.id, from: 'dispatch', text: `New load ${l.number}: ${l.pickup.city}, ${l.pickup.state} → ${l.delivery.city}, ${l.delivery.state}. Pickup ${l.pickup.date} ${l.pickup.time}.`, at: nowStamp(), read: true });
    commit(`${l.number} dispatched to ${d.name}`, 'load', `#/loads/${l.id}`);
  },
  confirmPickup(id, withBol = true) {
    const l = this.load(id) || fail('Load not found.');
    if (l.status !== 'Dispatched') fail('Only a dispatched load can be picked up.');
    if (withBol) this._addDoc(l.id, 'BOL', 'Approved', 'Driver app (simulated)', 'Captured at pickup');
    this._setStatus(l, 'In transit', withBol ? 'Pickup confirmed, BOL attached' : 'Pickup confirmed', 'Driver app (simulated)');
    commit(`Pickup confirmed for ${l.number}`, 'load', `#/loads/${l.id}`);
  },
  confirmDelivery(id) {
    const l = this.load(id) || fail('Load not found.');
    if (l.status !== 'In transit') fail('Only a load in transit can be delivered.');
    this._setStatus(l, 'Delivered', 'Delivery confirmed', 'Driver app (simulated)');
    l.delivery.date = l.delivery.date > today() ? today() : l.delivery.date;
    commit(`${l.number} delivered`, 'load', `#/loads/${l.id}`);
  },
  cancelLoad(id, reason) {
    const l = this.load(id) || fail('Load not found.');
    if (!['Booked', 'Assigned', 'Dispatched'].includes(l.status)) fail('Only loads that have not been picked up can be cancelled.');
    l.driverId = null; l.truckId = null; l.trailerId = null;
    this._setStatus(l, 'Cancelled', reason || 'Cancelled');
    commit(`${l.number} cancelled`, 'load', `#/loads/${l.id}`);
  },
  _addDoc(loadId, type, status, by, note = '', fileName = '') {
    const d = { id: nextId('doc', 'DOC'), loadId, type, status, uploadedAt: nowStamp(), uploadedBy: by, fileName: fileName || `${type.toLowerCase()}-${loadId.toLowerCase()}.pdf`, sizeKb: 120 + Math.floor(Math.random() * 600), note };
    state.documents.push(d);
    const l = this.load(loadId);
    if (l) l.history.push({ at: nowStamp(), status: l.status, by, note: `${DOC_TYPES[type]} attached${status === 'Pending review' ? ' (pending review)' : ''}` });
    return d;
  },
  uploadDocument(loadId, type, fileName, requireReview = false) {
    const l = this.load(loadId) || fail('Choose a load.');
    if (!DOC_TYPES[type]) fail('Choose a document type.');
    const d = this._addDoc(loadId, type, requireReview ? 'Pending review' : 'Approved', 'Demo Owner', 'Uploaded (simulated)', fileName);
    commit(`${DOC_TYPES[type]} uploaded for ${l.number}`, 'doc', `#/loads/${l.id}`);
    return d;
  },
  reviewDocument(docId, approve, note = '') {
    const d = state.documents.find((x) => x.id === docId) || fail('Document not found.');
    d.status = approve ? 'Approved' : 'Rejected'; d.note = note || d.note;
    const l = this.load(d.loadId);
    commit(`${DOC_TYPES[d.type]} for ${l?.number} ${approve ? 'approved' : 'rejected'}`, 'doc', `#/loads/${d.loadId}`);
  },
  deleteDocument(docId) {
    const d = state.documents.find((x) => x.id === docId) || fail('Document not found.');
    const l = this.load(d.loadId);
    if (l && ['Invoiced', 'Paid'].includes(l.status)) fail('Documents of an invoiced load are kept for the record.');
    state.documents = state.documents.filter((x) => x.id !== docId);
    commit(`${DOC_TYPES[d.type]} removed from ${l?.number}`, 'doc');
  },
  generateInvoice(loadId) {
    const l = this.load(loadId) || fail('Load not found.');
    if (l.status !== 'Delivered') fail('Only delivered loads can be invoiced.');
    const s = this.docState(l);
    if (s.POD !== 'Approved') fail(s.POD === 'Missing' ? 'Attach the proof of delivery first.' : 'Approve the proof of delivery first.');
    if (s.RC === 'Missing') fail('The rate confirmation is missing.');
    const b = this.broker(l.brokerId);
    const n = state.counters.invoice++;
    const issued = today();
    const inv = {
      id: `I${n}`, number: `${state.company.invoicePrefix}${n}`, loadId: l.id, brokerId: l.brokerId, issued, due: addDays(issued, b?.terms || state.company.invoiceTerms),
      amount: this.loadRevenue(l), payments: [], status: 'Open',
      factoring: { status: 'Not submitted', submittedAt: null, fundedAt: null, advancePct: 0.9, feePct: 0.025, advance: 0, fee: 0, reserve: 0, disputeReason: '' },
    };
    state.invoices.unshift(inv);
    l.invoiceId = inv.id;
    this._setStatus(l, 'Invoiced', `Invoice ${inv.number} created and sent to ${b?.name} (simulated)`);
    commit(`Invoice ${inv.number} created for ${l.number}`, 'billing', `#/billing/${inv.id}`);
    return inv;
  },
  recordPayment(invoiceId, { amount, date, method, reference }) {
    const inv = this.invoice(invoiceId) || fail('Invoice not found.');
    if (inv.status === 'Paid') fail('This invoice is already paid.');
    const amt = money(Number(amount));
    if (!(amt > 0)) fail('Enter the amount received.');
    if (amt > this.invoiceBalance(inv) + 0.001) fail(`The amount is more than the open balance ($${this.invoiceBalance(inv).toFixed(2)}).`);
    inv.payments.push({ id: nextId('payment', 'P'), date: date || today(), amount: amt, method: method || 'ACH', reference: reference || '' });
    const l = this.load(inv.loadId);
    if (this.invoiceBalance(inv) <= 0.001) {
      inv.status = 'Paid';
      if (inv.factoring.status !== 'Not submitted') inv.factoring.status = 'Closed';
      if (l) this._setStatus(l, 'Paid', `Payment of $${amt.toFixed(2)} recorded (${method})`);
    } else {
      inv.status = 'Partially paid';
      if (l) l.history.push({ at: nowStamp(), status: l.status, by: 'Demo Owner', note: `Partial payment $${amt.toFixed(2)} recorded` });
    }
    commit(`Payment of $${amt.toFixed(2)} recorded on ${inv.number}`, 'billing', `#/billing/${inv.id}`);
  },

  // ---------- factoring
  submitToFactoring(invoiceId) {
    const inv = this.invoice(invoiceId) || fail('Invoice not found.');
    if (inv.status === 'Paid') fail('Paid invoices cannot be factored.');
    if (inv.factoring.status !== 'Not submitted') fail('This invoice was already submitted.');
    const f = inv.factoring;
    f.status = 'Submitted'; f.submittedAt = today();
    f.fee = money(inv.amount * f.feePct); f.advance = money(inv.amount * f.advancePct); f.reserve = money(inv.amount - f.advance - f.fee);
    commit(`${inv.number} submitted to factoring (simulated)`, 'factoring', '#/factoring');
  },
  setFactoringStatus(invoiceId, status, reason = '') {
    const inv = this.invoice(invoiceId) || fail('Invoice not found.');
    const f = inv.factoring;
    const allowed = { Submitted: ['Funded', 'Disputed'], Funded: ['Disputed', 'Closed'], Disputed: ['Submitted', 'Funded'], 'Not submitted': [], Closed: [] };
    if (!allowed[f.status]?.includes(status)) fail(`Cannot change factoring from ${f.status} to ${status}.`);
    f.status = status;
    if (status === 'Funded') f.fundedAt = today();
    if (status === 'Disputed') f.disputeReason = reason || 'Dispute opened';
    if (status !== 'Disputed') f.disputeReason = '';
    if (status === 'Closed' && inv.status !== 'Paid') { this.recordPayment(inv.id, { amount: this.invoiceBalance(inv), method: 'Factoring', reference: 'Reserve released' }); return; }
    commit(`${inv.number} factoring status: ${status}`, 'factoring', '#/factoring');
  },

  // ---------- payroll
  unsettledLoads(driverId, from, to) {
    const settled = new Set(state.settlements.flatMap((s) => s.loadIds));
    return state.loads.filter((l) => l.driverId === driverId && ['Delivered', 'Invoiced', 'Paid'].includes(l.status) && l.delivery.date >= from && l.delivery.date <= to && !settled.has(l.id));
  },
  previewSettlement(driverId, from, to) {
    const d = this.driver(driverId) || fail('Choose a driver.');
    const loads = this.unsettledLoads(driverId, from, to);
    const lines = loads.map((l) => ({ loadId: l.id, number: l.number, lane: `${l.pickup.city} → ${l.delivery.city}`, miles: l.miles, revenue: this.loadRevenue(l), pay: this.driverPay(d, l) }));
    const gross = money(lines.reduce((s, x) => s + x.pay, 0));
    const deductions = [...(d.recurringDeductions || []).map((x) => ({ ...x }))];
    if (d.type === 'Owner-operator') {
      const fuel = money(state.expenses.filter((e) => e.category === 'Fuel' && e.driverId === d.id && e.date >= from && e.date <= to).reduce((s, e) => s + e.amount, 0));
      if (fuel) deductions.push({ type: 'Fuel (fuel card)', amount: fuel });
    }
    const adv = state.advances.filter((a) => a.driverId === d.id && !a.recovered);
    adv.forEach((a) => deductions.push({ type: `Advance ${a.date}`, amount: a.amount, advanceId: a.id }));
    const totalDed = money(deductions.reduce((s, x) => s + x.amount, 0));
    return { driverId, from, to, lines, gross, deductions, totalDeductions: totalDed, net: money(gross - totalDed) };
  },
  createSettlement(driverId, from, to) {
    const p = this.previewSettlement(driverId, from, to);
    if (!p.lines.length) fail('No unsettled delivered loads in this period.');
    const s = { id: nextId('settlement', 'S'), number: `ST-${1000 + state.counters.settlement}`, driverId, from, to, loadIds: p.lines.map((x) => x.loadId), lines: p.lines, gross: p.gross, deductions: p.deductions, net: p.net, status: 'Draft', createdAt: nowStamp(), paidAt: null };
    state.settlements.unshift(s);
    p.deductions.filter((x) => x.advanceId).forEach((x) => { const a = state.advances.find((y) => y.id === x.advanceId); if (a) a.recovered = true; });
    commit(`Settlement ${s.number} drafted for ${this.driver(driverId).name}`, 'payroll', `#/payroll/${s.id}`);
    return s;
  },
  setSettlementStatus(id, status) {
    const s = this.settlement(id) || fail('Settlement not found.');
    const next = { Draft: ['Approved'], Approved: ['Paid', 'Draft'] };
    if (!next[s.status]?.includes(status)) fail(`Cannot move a ${s.status.toLowerCase()} settlement to ${status.toLowerCase()}.`);
    s.status = status; if (status === 'Paid') s.paidAt = today();
    commit(`Settlement ${s.number} ${status.toLowerCase()}${status === 'Paid' ? ' (simulated, no money moved)' : ''}`, 'payroll', `#/payroll/${s.id}`);
  },
  deleteSettlement(id) {
    const s = this.settlement(id) || fail('Settlement not found.');
    if (s.status === 'Paid') fail('Paid settlements are kept for the record.');
    s.deductions.filter((x) => x.advanceId).forEach((x) => { const a = state.advances.find((y) => y.id === x.advanceId); if (a) a.recovered = false; });
    state.settlements = state.settlements.filter((x) => x.id !== id);
    commit(`Settlement ${s.number} deleted`, 'payroll');
  },
  addAdvance(driverId, amount, note) {
    const d = this.driver(driverId) || fail('Choose a driver.');
    if (!(Number(amount) > 0)) fail('Enter an amount.');
    state.advances.push({ id: nextId('advance', 'ADV'), driverId, date: today(), amount: Number(amount), note: note || 'Advance', recovered: false });
    commit(`Advance of $${Number(amount).toFixed(2)} recorded for ${d.name}`, 'payroll');
  },

  // ---------- expenses, fleet, compliance, safety
  addExpense(e) {
    if (!(Number(e.amount) > 0)) fail('Enter an amount.');
    if (!e.date) fail('Enter a date.');
    const x = { id: nextId('expense', 'E'), date: e.date, category: e.category || 'Other', truckId: e.truckId || null, driverId: e.driverId || null, vendor: e.vendor || '', state: e.state || '', gallons: e.gallons ? Number(e.gallons) : undefined, pricePerGallon: e.gallons ? money(Number(e.amount) / Number(e.gallons)) : undefined, amount: money(Number(e.amount)), note: e.note || '' };
    state.expenses.push(x);
    commit(`${x.category} expense of $${x.amount.toFixed(2)} added`, 'expense', '#/fuel');
    return x;
  },
  deleteExpense(id) { state.expenses = state.expenses.filter((x) => x.id !== id); commit('Expense removed', 'expense'); },
  addMaintenance(m) {
    if (!m.unitId || !m.type) fail('Choose a unit and service type.');
    const rec = { id: nextId('maintenance', 'M'), unitType: m.unitType || 'Truck', unitId: m.unitId, date: m.date || today(), type: m.type, odometer: Number(m.odometer) || 0, cost: money(Number(m.cost) || 0), vendor: m.vendor || '', notes: m.notes || '' };
    state.maintenance.unshift(rec);
    if (rec.unitType === 'Truck') {
      const t = this.truck(rec.unitId);
      if (t && /preventive|pm/i.test(rec.type)) t.lastServiceMiles = Math.max(rec.odometer || t.odometer, t.lastServiceMiles);
      if (t && rec.odometer > t.odometer) t.odometer = rec.odometer;
    }
    if (rec.cost) state.expenses.push({ id: nextId('expense', 'E'), date: rec.date, category: 'Repairs', truckId: rec.unitType === 'Truck' ? rec.unitId : null, driverId: null, vendor: rec.vendor, amount: rec.cost, note: rec.type });
    commit(`${rec.type} recorded`, 'fleet', '#/fleet');
  },
  setUnitStatus(kind, id, status) {
    const u = (kind === 'truck' ? this.truck(id) : this.trailer(id)) || fail('Unit not found.');
    if (status !== 'Active' && this.activeLoadFor(kind, id)) fail('This unit is on an active load.');
    u.status = status;
    commit(`${kind === 'truck' ? 'Truck' : 'Trailer'} ${u.unit} set to ${status}`, 'fleet', '#/fleet');
  },
  upsertTruck(t) {
    if (!t.unit) fail('Unit number is required.');
    if (state.trucks.some((x) => x.unit === t.unit && x.id !== t.id)) fail(`Unit ${t.unit} already exists.`);
    if (t.id) Object.assign(this.truck(t.id), t);
    else {
      const id = nextId('truck', 'T');
      state.trucks.push({ mpg: 6.8, lastServiceMiles: Number(t.odometer) || 0, serviceIntervalMiles: 25000, ...t, id, status: t.status || 'Active', odometer: Number(t.odometer) || 0, year: Number(t.year) || 2024 });
      for (const docType of ['Registration', 'Annual DOT inspection', 'Insurance card']) state.compliance.push({ id: nextId('compliance', 'C'), entityType: 'Truck', entityId: id, docType, expires: addDays(today(), 365), fileOnRecord: false });
    }
    commit(`Truck ${t.unit} saved`, 'fleet', '#/fleet');
  },
  upsertTrailer(t) {
    if (!t.unit) fail('Unit number is required.');
    if (state.trailers.some((x) => x.unit === t.unit && x.id !== t.id)) fail(`Unit ${t.unit} already exists.`);
    if (t.id) Object.assign(this.trailer(t.id), t);
    else state.trailers.push({ id: nextId('trailer', 'R'), status: 'Active', length: 53, year: 2024, ...t });
    commit(`Trailer ${t.unit} saved`, 'fleet', '#/fleet');
  },
  upsertDriver(d) {
    if (!d.name) fail('Driver name is required.');
    if (d.truckId) { const other = state.drivers.find((x) => x.truckId === d.truckId && x.id !== d.id); if (other) fail(`That truck is already assigned to ${other.name}.`); }
    if (d.id && d.status && d.status !== 'Active') { const busy = this.activeLoadFor('driver', d.id); if (busy) fail(`This driver is on ${busy.number}; reassign it first.`); }
    if (d.id) Object.assign(this.driver(d.id), d, { payRate: Number(d.payRate) });
    else {
      const id = nextId('driver', 'D');
      state.drivers.push({ rating: 5, hireDate: today(), recurringDeductions: [], homeBase: 'Dallas, TX', ...d, id, status: d.status || 'Active', payRate: Number(d.payRate) });
      // A new driver starts with the standard qualification documents, not yet on file.
      for (const docType of ['CDL', 'Medical card', 'Annual MVR review', 'Drug & alcohol clearinghouse query']) state.compliance.push({ id: nextId('compliance', 'C'), entityType: 'Driver', entityId: id, docType, expires: addDays(today(), 365), fileOnRecord: false });
    }
    commit(`Driver ${d.name} saved`, 'driver', '#/drivers');
  },
  upsertBroker(b) {
    if (!b.name) fail('Name is required.');
    if (b.id) Object.assign(this.broker(b.id), b, { terms: Number(b.terms) });
    else state.brokers.push({ id: nextId('broker', 'B'), type: 'Broker', creditScore: 75, avgDaysToPay: Number(b.terms) || 30, status: 'Approved', notes: '', ...b, terms: Number(b.terms) || 30 });
    commit(`${b.type || 'Broker'} ${b.name} saved`, 'broker', '#/brokers');
  },
  renewCompliance(id, expires) {
    const c = state.compliance.find((x) => x.id === id) || fail('Record not found.');
    if (!expires || expires <= today()) fail('Choose a future expiry date.');
    c.expires = expires; c.fileOnRecord = true;
    commit(`${c.docType} renewed for ${this.entityName(c.entityType, c.entityId)}`, 'compliance', '#/compliance');
  },
  addAccident(a) {
    if (!a.driverId || !a.description) fail('Driver and description are required.');
    state.accidents.unshift({ id: nextId('accident', 'A'), date: a.date || today(), driverId: a.driverId, truckId: a.truckId || this.driver(a.driverId)?.truckId || null, location: a.location || '', severity: a.severity || 'Minor', description: a.description, status: 'Under review' });
    commit('Accident report filed', 'safety', '#/compliance');
  },
  setAccidentStatus(id, status) { const a = state.accidents.find((x) => x.id === id) || fail('Report not found.'); a.status = status; commit(`Accident report ${status.toLowerCase()}`, 'safety', '#/compliance'); },

  // ---------- messages (simulated, never sent)
  sendMessage(driverId, text) {
    const d = this.driver(driverId) || fail('Choose a driver.');
    if (!text || !text.trim()) fail('Type a message.');
    state.messages.push({ id: nextId('message', 'MSG'), driverId, from: 'dispatch', text: text.trim(), at: nowStamp(), read: true });
    commit(`Message to ${d.name} (simulated, not sent)`, 'driver', '#/drivers');
    setTimeout(() => {
      state.messages.push({ id: nextId('message', 'MSG'), driverId, from: 'driver', text: 'Copy that. (simulated reply)', at: nowStamp(), read: false });
      commit('', '');
    }, 2500);
  },
  markMessagesRead(driverId) {
    let changed = false;
    state.messages.forEach((m) => { if (m.driverId === driverId && !m.read) { m.read = true; changed = true; } });
    if (changed) commit('', '');
  },

  // ---------- administration
  updateCompany(c) { Object.assign(state.company, c, { invoiceTerms: Number(c.invoiceTerms) || state.company.invoiceTerms }); commit('Company profile updated', 'admin', '#/admin'); },
  upsertUser(u) {
    if (!u.name || !u.email) fail('Name and e-mail are required.');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(u.email)) fail('Enter a valid e-mail address.');
    if (u.id) Object.assign(this.user(u.id), u);
    else state.users.push({ id: `U${state.users.length + 1}-${Date.now() % 10000}`, active: true, lastSeen: '—', ...u });
    commit(`User ${u.name} saved (no invitation sent in the demo)`, 'admin', '#/admin');
  },
};
