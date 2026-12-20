// Documents: every rate confirmation, BOL and POD, the review queue and the loads that are
// missing required paperwork. Route: #/documents
import { store, DOC_TYPES } from '../store.js';
import { html, ic, fmt, badge, pageHeader, kpi, tabs, dataTable, attempt, on, empty, progress, confirmDialog } from '../ui.js';
import { openUploadDialog, openDocPreview, docChips, lane } from '../workflows.js';

let local = { tab: 'all' };

const TYPE_TONE = { RC: 'blue', BOL: 'violet', POD: 'teal' };
const typeBadge = (t) => html`<span class="badge plain tone-${TYPE_TONE[t] || 'slate'}">${t}</span>`;
const LOCKED = ['Invoiced', 'Paid'];

export function render(el) {
  const s = store.state;
  const t = store.today();
  const weekFrom = store.weekStart(t);
  const docs = s.documents.map((d) => ({ d, l: store.load(d.loadId) }));
  const pending = docs.filter((x) => x.d.status === 'Pending review');
  const missingLoads = s.loads.map((l) => ({ l, miss: store.missingDocs(l) })).filter((x) => x.miss.length);
  const missingCount = missingLoads.reduce((n, x) => n + x.miss.length, 0);
  const thisWeek = s.documents.filter((d) => String(d.uploadedAt).slice(0, 10) >= weekFrom).length;
  const rejected = s.documents.filter((d) => d.status === 'Rejected').length;
  const checkLoads = s.loads.filter((l) => l.status !== 'Cancelled');
  const complete = checkLoads.filter(isComplete).length;

  el.innerHTML = String(html`<div class="view-root">
    ${pageHeader({
      title: 'Documents',
      subtitle: 'Rate confirmations, bills of lading and proofs of delivery for every load.',
      actions: html`<button class="btn primary" data-act="upload">${ic('upload')}<span>Upload document</span></button>`,
    })}
    <div class="grid k4">
      ${kpi({ label: 'Total documents', value: fmt.num(s.documents.length), sub: rejected ? `${rejected} rejected` : 'Across all loads', iconName: 'document' })}
      ${kpi({ label: 'Pending review', value: fmt.num(pending.length), sub: pending.length ? 'Check before invoicing' : 'Review queue is clear', iconName: 'clock', tone: pending.length ? 'amber' : '' })}
      ${kpi({ label: 'Missing required', value: fmt.num(missingCount), sub: `${missingLoads.length} load${missingLoads.length === 1 ? '' : 's'} affected`, iconName: 'alert', tone: missingCount ? 'red' : '' })}
      ${kpi({ label: 'Uploaded this week', value: fmt.num(thisWeek), sub: `Since ${fmt.date(weekFrom)}`, iconName: 'upload', tone: 'blue' })}
    </div>
    <div class="card mt">
      ${tabs([
        ['all', 'All documents', s.documents.length],
        ['pending', 'Pending review', pending.length],
        ['missing', 'Missing', missingLoads.length],
        ['checklist', 'Load checklist', null],
      ], local.tab)}
      <div id="doc-pane"></div>
    </div>
  </div>`);
  const root = el.firstElementChild;
  const pane = root.querySelector('#doc-pane');

  if (local.tab === 'all') renderAll(pane, docs);
  else if (local.tab === 'pending') renderPending(pane, pending);
  else if (local.tab === 'missing') renderMissing(pane, missingLoads);
  else renderChecklist(pane, checkLoads, complete);

  on(root, 'click', '[data-tab]', (e, b) => { local.tab = b.dataset.tab; render(el); });
  on(root, 'click', '[data-act]', async (e, b) => {
    const act = b.dataset.act; const id = b.dataset.id;
    if (act === 'upload') openUploadDialog(b.dataset.load ? { loadId: b.dataset.load, type: b.dataset.type || 'POD' } : {});
    if (act === 'view') openDocPreview(id);
    if (act === 'approve') attempt(() => store.reviewDocument(id, true), 'Document approved');
    if (act === 'reject') attempt(() => store.reviewDocument(id, false, 'Rejected in review'), 'Document rejected. Ask for a new copy.');
    if (act === 'delete') {
      const d = store.state.documents.find((x) => x.id === id);
      if (!d) return;
      const l = store.load(d.loadId);
      const ok = await confirmDialog({ title: 'Delete document?', message: `${DOC_TYPES[d.type]} (${d.fileName}) will be removed from ${l?.number || 'the load'}. This cannot be undone in the demo.`, confirmLabel: 'Delete', danger: true });
      if (ok) attempt(() => store.deleteDocument(id), 'Document deleted');
    }
  });
}

function docActions(d, l) {
  return html`<div class="row" style="gap:4px;justify-content:flex-end">
    <button class="btn ghost xs" data-act="view" data-id="${d.id}">View</button>
    ${d.status === 'Pending review' ? html`<button class="btn ghost xs" data-act="reject" data-id="${d.id}">Reject</button><button class="btn primary xs" data-act="approve" data-id="${d.id}">Approve</button>` : ''}
    ${d.status === 'Rejected' && l ? html`<button class="btn ghost xs" data-act="upload" data-load="${l.id}" data-type="${d.type}">Replace</button>` : ''}
    ${l && !LOCKED.includes(l.status) ? html`<button class="btn danger-ghost xs" data-act="delete" data-id="${d.id}" aria-label="Delete ${d.fileName}" title="Delete">${ic('trash')}</button>` : ''}
  </div>`;
}

function renderAll(pane, docs) {
  dataTable(pane, {
    key: 'documents-all',
    rows: docs,
    search: ({ d, l }) => `${d.fileName} ${DOC_TYPES[d.type]} ${l?.number || ''} ${l?.pickup.city || ''} ${l?.delivery.city || ''} ${d.uploadedBy}`,
    searchPlaceholder: 'Search file, load or city',
    filters: [
      { key: 'type', label: 'Type', options: Object.entries(DOC_TYPES), value: ({ d }) => d.type },
      { key: 'status', label: 'Status', options: ['Approved', 'Pending review', 'Rejected'], value: ({ d }) => d.status },
    ],
    defaultSort: { key: 'uploaded', dir: -1 },
    columns: [
      { key: 'doc', label: 'Document', sort: ({ d }) => d.type, render: ({ d }) => html`<div class="row" style="gap:8px">${typeBadge(d.type)}<div><div class="cell-main">${DOC_TYPES[d.type]}</div><div class="cell-sub">${d.fileName} · ${d.sizeKb} KB</div></div></div>` },
      { key: 'load', label: 'Load', sort: ({ l }) => l?.number || '', render: ({ l }) => (l ? html`<a href="#/loads/${l.id}">${l.number}</a>` : '—') },
      { key: 'lane', label: 'Lane', render: ({ l }) => (l ? lane(l, true) : '—') },
      { key: 'uploaded', label: 'Uploaded', sort: ({ d }) => d.uploadedAt, render: ({ d }) => html`${fmt.dateTime(d.uploadedAt)}<div class="cell-sub">${d.uploadedBy}</div>` },
      { key: 'status', label: 'Status', sort: ({ d }) => d.status, render: ({ d }) => badge(d.status) },
      { key: 'act', label: '', render: ({ d, l }) => docActions(d, l) },
    ],
    empty: 'No documents match these filters.',
  });
}

function renderPending(pane, pending) {
  if (!pending.length) { pane.innerHTML = String(html`<div class="card-body">${empty('No documents are waiting for review.', 'check')}</div>`); return; }
  const rows = [...pending].sort((a, b) => String(a.d.uploadedAt).localeCompare(String(b.d.uploadedAt)));
  pane.innerHTML = String(html`<div class="card-body">
    <p class="muted small">Oldest first. A proof of delivery must be approved before the load can be invoiced.</p>
    ${rows.map(({ d, l }) => html`<div class="doc-row">
      <span class="doc-icon">${ic('document')}</span>
      <div class="grow" style="flex:1;min-width:0">
        <div class="row wrap" style="gap:8px">${typeBadge(d.type)}<b>${DOC_TYPES[d.type]}</b>${l ? html`<a href="#/loads/${l.id}">${l.number}</a>` : ''}${l ? badge(l.status) : ''}</div>
        <div class="muted small">${d.fileName} · uploaded ${fmt.dateTime(d.uploadedAt)} by ${d.uploadedBy}${l ? html` · ${l.pickup.city}, ${l.pickup.state} → ${l.delivery.city}, ${l.delivery.state}` : ''}</div>
      </div>
      <div class="row" style="gap:6px">
        <button class="btn ghost sm" data-act="view" data-id="${d.id}">${ic('search')}<span>View</span></button>
        <button class="btn danger-ghost sm" data-act="reject" data-id="${d.id}">Reject</button>
        <button class="btn primary sm" data-act="approve" data-id="${d.id}">${ic('check')}<span>Approve</span></button>
      </div>
    </div>`)}
  </div>`);
}

function renderMissing(pane, missingLoads) {
  if (!missingLoads.length) { pane.innerHTML = String(html`<div class="card-body">${empty('Every load has its required documents.', 'check')}</div>`); return; }
  dataTable(pane, {
    key: 'documents-missing',
    rows: missingLoads,
    search: ({ l }) => `${l.number} ${l.pickup.city} ${l.delivery.city} ${store.broker(l.brokerId)?.name || ''}`,
    searchPlaceholder: 'Search loads',
    filters: [{ key: 'type', label: 'Missing', options: Object.entries(DOC_TYPES), value: ({ miss }) => (miss.includes('POD') ? 'POD' : miss.includes('BOL') ? 'BOL' : 'RC') }],
    defaultSort: { key: 'pickup', dir: -1 },
    columns: [
      { key: 'number', label: 'Load', sort: ({ l }) => l.number, render: ({ l }) => html`<a class="cell-main" href="#/loads/${l.id}">${l.number}</a><div class="cell-sub">${store.broker(l.brokerId)?.name || '—'}</div>` },
      { key: 'lane', label: 'Lane', render: ({ l }) => lane(l) },
      { key: 'pickup', label: 'Pickup', sort: ({ l }) => l.pickup.date, render: ({ l }) => fmt.date(l.pickup.date) },
      { key: 'status', label: 'Status', sort: ({ l }) => l.status, render: ({ l }) => badge(l.status) },
      { key: 'docs', label: 'Documents', render: ({ l }) => docChips(l) },
      { key: 'miss', label: 'Missing', render: ({ miss }) => html`${miss.map((m) => badge(DOC_TYPES[m], 'red'))}` },
      { key: 'act', label: '', render: ({ l, miss }) => html`<div class="row" style="gap:4px;justify-content:flex-end">${miss.map((m) => html`<button class="btn primary xs" data-act="upload" data-load="${l.id}" data-type="${m}">${ic('upload')}<span>Upload ${m}</span></button>`)}</div>` },
    ],
    empty: 'No loads match.',
  });
}

function renderChecklist(pane, loads, complete) {
  pane.innerHTML = String(html`<div class="card-body" style="padding-bottom:0">
      <div class="row wrap between">
        <div class="legend-row">
          <span><span class="doc-chip ok">OK</span> Approved</span>
          <span><span class="doc-chip pending">…</span> Pending review</span>
          <span><span class="doc-chip missing">!</span> Required, missing</span>
          <span><span class="doc-chip na">–</span> Not required yet</span>
        </div>
        <span class="muted small">${complete} of ${loads.length} loads complete</span>
      </div>
    </div><div id="doc-check"></div>`);
  dataTable(pane.querySelector('#doc-check'), {
    key: 'documents-checklist',
    rows: loads,
    search: (l) => `${l.number} ${l.pickup.city} ${l.delivery.city} ${store.broker(l.brokerId)?.name || ''}`,
    searchPlaceholder: 'Search loads',
    filters: [
      { key: 'status', label: 'Status', options: ['Booked', 'Assigned', 'Dispatched', 'In transit', 'Delivered', 'Invoiced', 'Paid'], value: (l) => l.status },
      { key: 'complete', label: 'Checklist', options: [['done', 'Complete'], ['open', 'Needs attention']], value: (l) => (isComplete(l) ? 'done' : 'open') },
    ],
    defaultSort: { key: 'pickup', dir: -1 },
    rowHref: (l) => `#/loads/${l.id}`,
    columns: [
      { key: 'number', label: 'Load', sort: (l) => l.number, render: (l) => html`<a class="cell-main" href="#/loads/${l.id}">${l.number}</a><div class="cell-sub">${store.broker(l.brokerId)?.name || '—'}</div>` },
      { key: 'lane', label: 'Lane', render: (l) => lane(l, true) },
      { key: 'pickup', label: 'Pickup', sort: (l) => l.pickup.date, render: (l) => fmt.date(l.pickup.date) },
      { key: 'status', label: 'Status', sort: (l) => l.status, render: (l) => badge(l.status) },
      { key: 'docs', label: 'RC · BOL · POD', render: (l) => docChips(l) },
      { key: 'progress', label: 'Required approved', sort: (l) => ratio(l), render: (l) => { const req = store.docsRequired(l); const st = store.docState(l); const ok = req.filter((x) => st[x] === 'Approved').length; return html`<div class="row" style="gap:8px">${progress(ok, req.length, ok === req.length ? 'teal' : 'amber')}<span class="small muted nowrap">${ok}/${req.length}</span></div>`; } },
      { key: 'act', label: '', render: (l) => { const miss = store.missingDocs(l); return html`<button class="btn ${miss.length ? 'primary' : 'ghost'} xs" data-act="upload" data-load="${l.id}" data-type="${miss[0] || 'POD'}">${ic('upload')}<span>${miss.length ? `Upload ${miss[0]}` : 'Upload'}</span></button>`; } },
    ],
    empty: 'No loads match these filters.',
  });
}

function ratio(l) { const req = store.docsRequired(l); const st = store.docState(l); return req.length ? req.filter((x) => st[x] === 'Approved').length / req.length : 1; }
function isComplete(l) { return ratio(l) === 1; }
