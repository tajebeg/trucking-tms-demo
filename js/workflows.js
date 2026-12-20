// Shared dialogs and fragments for the load → cash workflow, used by several screens.
import { store, DOC_TYPES } from './store.js';
import { config } from './config.js';
import { html, safe, ic, fmt, badge, modal, toast, attempt, formValues, field, options, esc } from './ui.js';

export const FLOW = ['Booked', 'Assigned', 'Dispatched', 'In transit', 'Delivered', 'Invoiced', 'Paid'];

export function lane(l, compact = false) {
  if (compact) return html`<span class="lane-inline">${l.pickup.city}, ${l.pickup.state} ${ic('arrowRight')} ${l.delivery.city}, ${l.delivery.state}</span>`;
  return html`<span class="lane"><b>${l.pickup.city}, ${l.pickup.state} → ${l.delivery.city}, ${l.delivery.state}</b><small>${fmt.date(l.pickup.date)} – ${fmt.date(l.delivery.date)} · ${fmt.miles(l.miles)}</small></span>`;
}

export function lifecycle(l) {
  if (l.status === 'Cancelled') return html`<div class="notice warn">${ic('alert')}<span>This load was cancelled. ${l.history[l.history.length - 1]?.note || ''}</span></div>`;
  const at = FLOW.indexOf(l.status);
  return html`<div class="steps" aria-label="Load progress">${FLOW.map((s, i) => html`<div class="step ${i < at ? 'done' : i === at ? (s === 'Paid' ? 'done' : 'current') : ''}"><span class="step-dot">${i < at || s === 'Paid' && i === at ? ic('check') : i + 1}</span>${s}</div>`)}</div>`;
}

export function docChips(l) {
  const st = store.docState(l); const req = store.docsRequired(l);
  return html`<span class="doc-chips">${Object.keys(DOC_TYPES).map((t) => {
    const s = st[t]; const cls = s === 'Approved' ? 'ok' : s === 'Pending review' ? 'pending' : req.includes(t) && l.status !== 'Cancelled' ? 'missing' : 'na';
    return html`<span class="doc-chip ${cls}" title="${DOC_TYPES[t]}: ${s}">${t}</span>`;
  })}</span>`;
}

/** The single next step that moves a load forward, used by load details and the dispatch board. */
export function nextAction(l) {
  const s = store.docState(l);
  switch (l.status) {
    case 'Booked': return { act: 'assign', label: 'Assign driver & truck', hint: 'Pick an available driver and truck for this load.' };
    case 'Assigned': return s.RC === 'Missing' ? { act: 'upload-RC', label: 'Attach rate confirmation', hint: 'The rate confirmation is required before dispatch.' } : { act: 'dispatch', label: 'Dispatch to driver', hint: 'Sends the load sheet to the driver app (simulated).' };
    case 'Dispatched': return { act: 'pickup', label: 'Confirm pickup', hint: 'Marks the load in transit and attaches the BOL captured at pickup (simulated).' };
    case 'In transit': return { act: 'deliver', label: 'Confirm delivery', hint: 'Marks the load delivered.' };
    case 'Delivered':
      if (s.POD === 'Missing') return { act: 'upload-POD', label: 'Attach proof of delivery', hint: 'A signed POD is required before invoicing.' };
      if (s.POD === 'Pending review') return { act: 'review-POD', label: 'Approve proof of delivery', hint: 'Check the POD before invoicing.' };
      return { act: 'invoice', label: 'Generate invoice', hint: 'Creates the invoice and marks the load invoiced.' };
    case 'Invoiced': return { act: 'payment', label: 'Record payment', hint: 'Record the broker or factoring payment.' };
    default: return null;
  }
}
/** Runs a nextAction().act value. Returns a promise-like result for chaining in the UI. */
export function runAction(l, act) {
  if (act === 'assign') return openAssignDialog(l.id);
  if (act === 'dispatch') return attempt(() => store.dispatchLoad(l.id), `${l.number} dispatched. Driver notified (simulated).`);
  if (act === 'pickup') return attempt(() => store.confirmPickup(l.id, true), `Pickup confirmed for ${l.number}`);
  if (act === 'deliver') return attempt(() => store.confirmDelivery(l.id), `${l.number} delivered`);
  if (act.startsWith('upload-')) return openUploadDialog({ loadId: l.id, type: act.slice(7) });
  if (act === 'review-POD') { const d = store.docsFor(l.id).find((x) => x.type === 'POD' && x.status === 'Pending review'); return d && openDocPreview(d.id); }
  if (act === 'invoice') { const inv = attempt(() => store.generateInvoice(l.id)); if (inv) { toast(`Invoice ${inv.number} created`); openInvoicePreview(inv.id); } return inv; }
  if (act === 'payment') return l.invoiceId && openPaymentDialog(l.invoiceId);
  return null;
}

export function openAssignDialog(loadId) {
  const l = store.load(loadId);
  const s = store.state;
  const drivers = s.drivers.filter((d) => d.status === 'Active').map((d) => {
    const busy = store.activeLoadFor('driver', d.id); const t = store.truck(d.truckId);
    return { d, busy: busy && busy.id !== l.id ? busy : null, t };
  }).sort((a, b) => (a.busy ? 1 : 0) - (b.busy ? 1 : 0) || a.d.name.localeCompare(b.d.name));
  const trucks = s.trucks.map((t) => ({ t, busy: store.activeLoadFor('truck', t.id) })).filter((x) => x.t.status === 'Active');
  const body = html`<form class="form-grid" id="assign">
    <div class="full notice">${ic('route')}<span><b>${l.number}</b> · ${l.pickup.city}, ${l.pickup.state} → ${l.delivery.city}, ${l.delivery.state} · pickup ${fmt.dateLong(l.pickup.date)} ${l.pickup.time} · ${l.equipment}</span></div>
    ${field('Driver', html`<select class="select" name="driverId" required>${options(drivers.map(({ d, busy, t }) => [d.id, `${d.name}${t ? ` · truck ${t.unit}` : ''}${busy ? ` — on ${busy.number}` : ' — available'}`]), l.driverId, 'Choose a driver')}</select>`, 'Available drivers are listed first. Their usual truck is selected automatically.', 'full')}
    ${field('Truck', html`<select class="select" name="truckId" required>${options(trucks.map(({ t, busy }) => [t.id, `Truck ${t.unit} · ${t.make} ${t.model}${busy && busy.id !== l.id ? ` — on ${busy.number}` : ''}`]), l.truckId, 'Choose a truck')}</select>`)}
    ${field('Trailer', html`<select class="select" name="trailerId">${options(s.trailers.filter((t) => t.status === 'Active').map((t) => [t.id, `${t.unit} · ${t.type}`]), l.trailerId, 'No trailer / customer trailer')}</select>`)}
    <p class="full muted small" id="assign-pay"></p>
  </form>`;
  modal({
    title: l.driverId ? 'Reassign load' : 'Assign driver and truck', body,
    actions: [{ label: 'Cancel' }, { label: l.driverId ? 'Save assignment' : 'Assign', kind: 'primary', onClick: (m) => { const v = formValues(m.querySelector('form')); return attempt(() => store.assignLoad(l.id, v.driverId, v.truckId, v.trailerId), `${l.number} assigned`) ? undefined : false; } }],
    onMount: (m) => {
      const f = m.querySelector('form'); const pay = m.querySelector('#assign-pay');
      const upd = () => { const d = store.driver(f.driverId.value); pay.textContent = d ? `${d.name} is paid ${store.payLabel(d)} → ${fmt.money(store.driverPay(d, l), true)} for this load.` : ''; };
      f.driverId.addEventListener('change', () => { const d = store.driver(f.driverId.value); if (d && d.truckId && store.truck(d.truckId)?.status === 'Active') f.truckId.value = d.truckId; upd(); });
      upd();
    },
  });
}

/** Simulated upload: the chosen file never leaves the browser; only its name is kept. */
export function openUploadDialog({ loadId = '', type = 'POD' } = {}) {
  const loads = store.state.loads.filter((l) => l.status !== 'Cancelled');
  const body = html`<form class="form-grid" id="up">
    ${field('Load', html`<select class="select" name="loadId" required>${options(loads.map((l) => [l.id, `${l.number} · ${l.pickup.city} → ${l.delivery.city} (${l.status})`]), loadId, 'Choose a load')}</select>`, '', 'full')}
    ${field('Document type', html`<select class="select" name="type">${options(Object.entries(DOC_TYPES), type)}</select>`)}
    ${field('Review', html`<label class="check"><input type="checkbox" name="review"> Needs review before it counts</label>`)}
    <div class="full"><div class="dropzone" tabindex="0" role="button" aria-label="Choose a file">${ic('upload')}<div><b>Drop a PDF or photo here</b> or click to choose</div><div class="small">Demo: the file stays on your device and is not uploaded anywhere.</div></div>
      <input type="file" accept=".pdf,image/*" hidden name="file"><div class="mt-sm small" id="fname"></div>
      <div class="upload-progress mt-sm" hidden><span></span></div></div>
    <div class="full"><button type="button" class="btn ghost sm" data-sample>${ic('document')} Use a sample file instead</button></div>
  </form>`;
  let fileName = '';
  modal({
    title: 'Upload document', subtitle: 'Simulated upload workflow', body,
    actions: [{ label: 'Cancel' }, {
      label: 'Upload', kind: 'primary', onClick: (m, close) => {
        const f = m.querySelector('form'); const v = formValues(f);
        if (!v.loadId) { toast('Choose a load.', 'error'); return false; }
        if (!fileName) { toast('Choose a file or use the sample file.', 'error'); return false; }
        const bar = m.querySelector('.upload-progress'); const fill = bar.querySelector('span');
        bar.hidden = false; m.querySelectorAll('.modal-foot .btn').forEach((b) => { b.disabled = true; });
        let p = 0;
        const t = setInterval(() => { p += 14; fill.style.width = `${Math.min(100, p)}%`; if (p >= 100) { clearInterval(t); close(); attempt(() => store.uploadDocument(v.loadId, v.type, fileName, f.review.checked), `${DOC_TYPES[v.type]} uploaded (simulated)`); } }, 90);
        return false;
      },
    }],
    onMount: (m) => {
      const dz = m.querySelector('.dropzone'); const inp = m.querySelector('input[type=file]'); const fn = m.querySelector('#fname');
      const setName = (n) => { fileName = n; fn.innerHTML = `${ic('check')} <b>${esc(n)}</b> ready`; };
      dz.addEventListener('click', () => inp.click());
      dz.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inp.click(); } });
      inp.addEventListener('change', () => inp.files[0] && setName(inp.files[0].name));
      dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('drag'); });
      dz.addEventListener('dragleave', () => dz.classList.remove('drag'));
      dz.addEventListener('drop', (e) => { e.preventDefault(); dz.classList.remove('drag'); const f = e.dataTransfer.files[0]; if (f) setName(f.name); });
      m.querySelector('[data-sample]').addEventListener('click', () => { const t = m.querySelector('[name=type]').value; setName(`sample-${t.toLowerCase()}-signed.pdf`); });
    },
  });
}

/** A simulated document viewer with approve / reject for pending documents. */
export function openDocPreview(docId) {
  const d = store.state.documents.find((x) => x.id === docId);
  if (!d) return;
  const l = store.load(d.loadId); const b = l && store.broker(l.brokerId); const drv = l && store.driver(l.driverId);
  const body = html`<div class="paper printable">
    <div class="paper-head"><div><h2>${DOC_TYPES[d.type].toUpperCase()}</h2><div class="muted">Sample document · ${d.fileName}</div></div><div class="right">${d.type === 'POD' && d.status === 'Approved' ? html`<span class="stamp">RECEIVED</span>` : ''}</div></div>
    <table><tbody>
      <tr><td>Load</td><td class="num"><b>${l?.number}</b> · ref ${l?.brokerRef || '—'}</td></tr>
      <tr><td>${d.type === 'RC' ? 'Broker' : 'Shipper'}</td><td class="num">${d.type === 'RC' ? b?.name : l?.pickup.facility}</td></tr>
      <tr><td>Pickup</td><td class="num">${l?.pickup.city}, ${l?.pickup.state} · ${fmt.dateLong(l?.pickup.date)}</td></tr>
      <tr><td>Delivery</td><td class="num">${l?.delivery.city}, ${l?.delivery.state} · ${fmt.dateLong(l?.delivery.date)}</td></tr>
      <tr><td>Commodity / weight</td><td class="num">${l?.commodity} · ${fmt.num(l?.weight)} lb</td></tr>
      ${d.type === 'RC' ? html`<tr><td>Agreed rate</td><td class="num"><b>${fmt.money(l?.rate, true)}</b></td></tr>` : html`<tr><td>Driver</td><td class="num">${drv?.name || '—'}</td></tr>`}
      ${d.type === 'POD' ? html`<tr><td>Received by</td><td class="num"><i>Signature on file (sample)</i></td></tr>` : ''}
    </tbody></table>
    <p class="demo-mark">Generated sample for the demo. Uploaded ${fmt.dateTime(d.uploadedAt)} by ${d.uploadedBy}. ${d.sizeKb} KB.</p>
  </div>`;
  const actions = [{ label: 'Close' }];
  if (d.status === 'Pending review') {
    actions.push({ label: 'Reject', kind: 'danger-ghost', onClick: () => attempt(() => store.reviewDocument(d.id, false, 'Rejected in review'), 'Document rejected') });
    actions.push({ label: 'Approve', kind: 'primary', onClick: () => attempt(() => store.reviewDocument(d.id, true), 'Document approved') });
  }
  modal({ title: `${DOC_TYPES[d.type]} · ${l?.number}`, subtitle: html`Status: ${badge(d.status)}`, body, size: 'lg', actions });
}

export function invoicePaper(inv) {
  const l = store.load(inv.loadId); const b = store.broker(inv.brokerId); const c = store.state.company;
  const paid = store.invoicePaid(inv); const bal = store.invoiceBalance(inv);
  return html`<div class="paper printable">
    <div class="paper-head">
      <div class="paper-brand"><span class="brand-mark">${ic('logo')}</span><div><b>${c.name}</b><div class="muted small">${c.address}<br>${c.city}, ${c.state} ${c.zip} · ${c.phone}</div></div></div>
      <div class="right"><h2>INVOICE</h2><div><b>${inv.number}</b></div><div class="muted small">Issued ${fmt.dateLong(inv.issued)} · Due ${fmt.dateLong(inv.due)}</div>${inv.status === 'Paid' ? html`<div class="mt-sm"><span class="stamp">PAID</span></div>` : ''}</div>
    </div>
    <div class="paper-head mt"><div><div class="muted small">BILL TO</div><b>${b?.name}</b><div class="small">${b?.contact}<br>${b?.city}, ${b?.state} · ${b?.email}</div></div>
      <div class="right small"><div class="muted">LOAD</div><b>${l?.number}</b><div>Broker ref ${l?.brokerRef || '—'}</div><div>Terms: net ${b?.terms ?? c.invoiceTerms} days</div></div></div>
    <table><thead><tr><th>Description</th><th class="num">Amount</th></tr></thead><tbody>
      <tr><td>Linehaul: ${l?.pickup.city}, ${l?.pickup.state} → ${l?.delivery.city}, ${l?.delivery.state}<div class="muted small">${fmt.dateLong(l?.pickup.date)} – ${fmt.dateLong(l?.delivery.date)} · ${fmt.miles(l?.miles)} · ${l?.equipment} · ${l?.commodity}</div></td><td class="num">${fmt.money(l?.rate, true)}</td></tr>
      ${(l?.accessorials || []).map((a) => html`<tr><td>${a.type}</td><td class="num">${fmt.money(a.amount, true)}</td></tr>`)}
      ${paid ? html`<tr><td>Payments received</td><td class="num">−${fmt.money(paid, true)}</td></tr>` : ''}
      <tr class="total"><td>${paid ? 'Balance due' : 'Total due'}</td><td class="num">${fmt.money(paid ? bal : inv.amount, true)}</td></tr>
    </tbody></table>
    <p class="small mt">Attached: rate confirmation, bill of lading, proof of delivery. ${inv.factoring.status !== 'Not submitted' ? 'Notice of assignment: payment to the factoring company on file.' : 'Please remit by ACH or check referencing the invoice number.'}</p>
    <p class="demo-mark">${config.appName} demo document · fictional data · not a real invoice.</p>
  </div>`;
}
export function openInvoicePreview(invoiceId) {
  const inv = store.invoice(invoiceId);
  if (!inv) return;
  modal({
    title: `Invoice ${inv.number}`, subtitle: html`${badge(inv.status)} ${inv.factoring.status !== 'Not submitted' ? badge(`Factoring: ${inv.factoring.status}`, 'teal') : ''}`, size: 'lg', body: invoicePaper(inv),
    actions: [
      { label: 'Close' },
      { label: safe(`${ic('print')} Print / PDF`), onClick: () => { window.print(); return false; } },
      { label: safe(`${ic('external')} Email to broker`), kind: 'navy', onClick: () => { toast(`Invoice ${inv.number} e-mail simulated. Nothing was sent.`, 'info'); return false; } },
      ...(inv.status !== 'Paid' ? [{ label: 'Record payment', kind: 'primary', onClick: (m, close) => { close(); setTimeout(() => openPaymentDialog(inv.id), 180); } }] : []),
    ],
  });
}

export function openPaymentDialog(invoiceId) {
  const inv = store.invoice(invoiceId);
  if (!inv) return;
  const bal = store.invoiceBalance(inv);
  const body = html`<form class="form-grid">
    <div class="full stat-row"><div class="stat-mini"><span>Invoice</span><strong>${fmt.money(inv.amount, true)}</strong></div><div class="stat-mini"><span>Open balance</span><strong>${fmt.money(bal, true)}</strong></div></div>
    ${field('Amount received', html`<input class="input" name="amount" type="number" step="0.01" min="0.01" value="${bal.toFixed(2)}" required>`)}
    ${field('Date received', html`<input class="input" name="date" type="date" value="${store.today()}" required>`)}
    ${field('Method', html`<select class="select" name="method">${options(['ACH', 'Check', 'Wire', 'Factoring', 'Quick pay'], inv.factoring.status !== 'Not submitted' ? 'Factoring' : 'ACH')}</select>`)}
    ${field('Reference', html`<input class="input" name="reference" placeholder="e.g. TRX-12345">`)}
    <p class="full muted small">Demo only: this records the payment in the app. No money moves.</p>
  </form>`;
  modal({ title: `Record payment · ${inv.number}`, subtitle: store.broker(inv.brokerId)?.name, body, actions: [{ label: 'Cancel' }, { label: 'Record payment', kind: 'primary', onClick: (m) => { const v = formValues(m.querySelector('form')); return attempt(() => store.recordPayment(inv.id, v), 'Payment recorded') ? undefined : false; } }] });
}
