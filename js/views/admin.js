// Administration: company profile, users and roles (preview), notification and appearance
// preferences (kept in this browser), and demo data tools (reset, export).
import { store } from '../store.js';
import { config } from '../config.js';
import { html, safe, ic, fmt, badge, pageHeader, tabs, dataTable, modal, toast, attempt, on, formValues, field, options, avatar, confirmDialog } from '../ui.js';
import { getPrefs, setPrefs, alertEnabled } from '../prefs.js';
import { resetDemo, NAV } from '../app.js';

const local = { tab: 'company' };
const ROLES = ['Owner', 'Dispatcher', 'Billing', 'Safety', 'Driver'];
const ROLE_INFO = {
  Owner: 'Full access to every module, settings and users.',
  Dispatcher: 'Books, assigns and tracks loads; manages documents and driver messages.',
  Billing: 'Invoices, payments, factoring, payroll and expenses.',
  Safety: 'Compliance records, accidents, fleet maintenance and driver files.',
  Driver: 'Own loads, documents and pay statements (driver app, future).',
};
// V = view, C = create, E = edit. Preview of the planned permission model; not enforced in the demo.
const MATRIX = {
  Owner: {},
  Dispatcher: { dashboard: 'V', loads: 'VCE', dispatch: 'VCE', fleet: 'V', drivers: 'VE', brokers: 'VC', documents: 'VCE', billing: 'V', fuel: 'VC', compliance: 'V', reports: 'V' },
  Billing: { dashboard: 'V', loads: 'V', drivers: 'V', brokers: 'VE', documents: 'VC', billing: 'VCE', factoring: 'VCE', payroll: 'VCE', fuel: 'VCE', reports: 'V' },
  Safety: { dashboard: 'V', loads: 'V', dispatch: 'V', fleet: 'VCE', drivers: 'VE', documents: 'V', fuel: 'V', compliance: 'VCE', reports: 'V' },
  Driver: { loads: 'V', documents: 'VC', payroll: 'V' },
};
const perm = (role, mod) => (role === 'Owner' ? 'VCE' : MATRIX[role]?.[mod] || '');
const NOTIFY = [
  ['dispatch', 'Dispatch', 'Loads picking up soon without a driver.'],
  ['documents', 'Documents', 'Missing rate confirmations, BOLs and PODs; documents waiting for review.'],
  ['billing', 'Billing', 'Loads ready to invoice and overdue invoices.'],
  ['factoring', 'Factoring', 'Disputed factored invoices.'],
  ['compliance', 'Compliance', 'Expired, missing or soon-expiring driver, truck and company documents.'],
  ['fleet', 'Fleet', 'Trucks due for preventive maintenance.'],
  ['drivers', 'Drivers', 'Unread driver messages.'],
];

function download(fileName, text, type) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = fileName; a.style.display = 'none';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function activeOwners(exceptId) {
  return store.state.users.filter((u) => u.role === 'Owner' && u.active && u.id !== exceptId).length;
}

function openUserDialog(userId) {
  const u = userId ? store.user(userId) : null;
  const body = html`<form class="form-grid">
    ${field('Full name', html`<input class="input" name="name" value="${u?.name || ''}" required>`, '', 'full')}
    ${field('E-mail', html`<input class="input" name="email" type="email" value="${u?.email || ''}" placeholder="name@example.com" required>`, 'Use an example.com address in the demo.', 'full')}
    ${field('Role', html`<select class="select" name="role">${options(ROLES, u?.role || 'Dispatcher')}</select>`, '', 'full')}
    <p class="full muted small" data-role-info></p>
    <div class="full notice">${ic('info')}<span>No invitation e-mail is sent in the demo, and there is no real sign-in. Roles are shown as a preview and are not enforced.</span></div>
  </form>`;
  modal({
    title: u ? `Edit user · ${u.name}` : 'Add user', body,
    actions: [{ label: 'Cancel' }, {
      label: u ? 'Save user' : 'Add user', kind: 'primary', onClick: (m) => {
        const v = formValues(m.querySelector('form'));
        if (u && u.role === 'Owner' && v.role !== 'Owner' && u.active && activeOwners(u.id) === 0) { toast('Keep at least one active Owner.', 'error'); return false; }
        const data = { name: v.name, email: v.email, role: v.role };
        if (u) data.id = u.id;
        return attempt(() => store.upsertUser(data), u ? `${v.name} saved` : `${v.name} added (no invitation sent in the demo)`) ? undefined : false;
      },
    }],
    onMount: (m) => {
      const sel = m.querySelector('[name=role]'); const info = m.querySelector('[data-role-info]');
      const upd = () => { info.textContent = ROLE_INFO[sel.value] || ''; };
      sel.addEventListener('change', upd); upd();
    },
  });
}

function companyTab(c) {
  return html`<div class="grid c-main">
    <form class="card" id="company-form">
      <div class="card-head"><h3>${ic('broker')} Company profile</h3><span class="sub">Shown on invoices and pay statements</span></div>
      <div class="card-body"><div class="form-grid">
        ${field('Company name', html`<input class="input" name="name" value="${c.name}" required>`, '', 'full')}
        ${field('Phone', html`<input class="input" name="phone" value="${c.phone}">`)}
        ${field('E-mail', html`<input class="input" name="email" type="email" value="${c.email}">`)}
        ${field('Street address', html`<input class="input" name="address" value="${c.address}">`, '', 'full')}
        ${field('City', html`<input class="input" name="city" value="${c.city}">`)}
        <div class="form-grid" style="gap:14px">
          ${field('State', html`<input class="input" name="state" value="${c.state}" maxlength="2">`)}
          ${field('ZIP', html`<input class="input" name="zip" value="${c.zip}" maxlength="10">`)}
        </div>
        <div class="form-section">${ic('invoice')} Numbering and terms</div>
        ${field('Default invoice terms (days)', html`<input class="input" name="invoiceTerms" type="number" min="0" max="120" value="${c.invoiceTerms}">`, 'Used when a broker has no terms of its own.')}
        ${field('Invoice number prefix', html`<input class="input" name="invoicePrefix" value="${c.invoicePrefix}" maxlength="8">`, 'Applies to new invoices.')}
        ${field('Load number prefix', html`<input class="input" name="loadPrefix" value="${c.loadPrefix}" maxlength="8">`, 'Applies to new loads.')}
      </div></div>
      <div class="card-foot"><button type="button" class="btn ghost" data-act="company-reset">Discard changes</button><button type="submit" class="btn primary">${ic('check')} Save profile</button></div>
    </form>
    <div class="stack">
      <div class="card"><div class="card-head"><h3>${ic('logo')} Branding</h3></div><div class="card-body">
        <dl class="kv"><dt>App name</dt><dd>${config.appName}</dd><dt>Tagline</dt><dd>${config.tagline}</dd><dt>Customer</dt><dd>${config.companyName}</dd></dl>
        <p class="muted small mt">Branding (app name, tagline, colors) is configured in <span class="mono">js/config.js</span> for future customers. No other file contains the customer or product name.</p>
      </div></div>
      <div class="notice">${ic('info')}<span>Changes are saved in this browser only. Existing invoices and loads keep their numbers; new ones use the new prefixes.</span></div>
    </div>
  </div>`;
}

function usersTab() {
  const mods = NAV.flatMap((s) => s.items.map(([k, label]) => [k, label]));
  return html`<div class="stack">
    <div class="card"><div class="card-head"><h3>${ic('users')} Users</h3><button type="button" class="btn primary sm" data-act="user-add">${ic('plus')} Add user</button></div><div id="users-tbl"></div></div>
    <div class="notice">${ic('info')}<span>No invitations are sent in the demo and there is no real sign-in. Everyone using this prototype acts as <b>Demo Owner</b>.</span></div>
    <div class="card"><div class="card-head"><h3>${ic('shield')} Permission matrix</h3><span class="sub">Preview of the planned roles · V view · C create · E edit · — no access</span></div>
      <div class="table-wrap"><table class="table compact">
        <thead><tr><th>Module</th>${ROLES.map((r) => html`<th class="num">${r}</th>`)}</tr></thead>
        <tbody>${mods.map(([k, label]) => html`<tr><td>${label}</td>${ROLES.map((r) => { const p = perm(r, k); return html`<td class="num">${p ? html`<span class="badge plain tone-${p === 'VCE' ? 'teal' : p === 'V' ? 'slate' : 'blue'}">${p.split('').join(' ')}</span>` : html`<span class="muted">—</span>`}</td>`; })}</tr>`)}</tbody>
      </table></div>
    </div>
  </div>`;
}

function notifyTab(p) {
  const all = store.alerts();
  const visible = all.filter((a) => alertEnabled(a.group));
  const countFor = (label) => all.filter((a) => a.group === label).length;
  return html`<div class="grid c-main">
    <div class="card"><div class="card-head"><h3>${ic('bell')} Notification bell</h3><span class="sub">${visible.length} of ${all.length} current alerts shown</span></div>
      <ul class="list">${NOTIFY.map(([k, label, desc]) => html`<li><div class="grow"><b>${label}</b> <span class="muted small">· ${countFor(label)} now</span><div class="muted small">${desc}</div></div>
        <label class="switch"><input type="checkbox" data-notify="${k}" aria-label="${label} notifications" ${p.notify[k] !== false ? safe('checked') : ''}></label></li>`)}</ul>
    </div>
    <div class="stack">
      <div class="card"><div class="card-head"><h3>${ic('message')} E-mail digest</h3></div><div class="card-body">
        ${field('Summary e-mail', html`<select class="select" data-digest>${options([['daily', 'Daily at 7:00'], ['weekly', 'Weekly on Monday'], ['off', 'Off']], p.notify.digest)}</select>`, 'Simulated: no e-mail is sent from the demo.')}
        <button type="button" class="btn sm mt" data-act="digest-test" ${p.notify.digest === 'off' ? safe('disabled') : ''}>${ic('external')} Send test digest (simulated)</button>
      </div></div>
      <div class="notice">${ic('info')}<span>Preferences are stored in this browser and survive "Reset demo". The bell count refreshes the next time you open a screen.</span></div>
    </div>
  </div>`;
}

function appearanceTab(p) {
  const themes = [['light', 'Light', 'Bright background for daytime'], ['dark', 'Dark', 'Easy on the eyes at night'], ['system', 'System', 'Follows your device setting']];
  return html`<div class="stack">
    <div class="card"><div class="card-head"><h3>${ic('sun')} Theme</h3></div><div class="card-body">
      <div class="row wrap" role="radiogroup" aria-label="Theme">${themes.map(([k, label, sub]) => html`<button type="button" class="theme-choice ${p.theme === k ? 'active' : ''}" role="radio" aria-checked="${p.theme === k}" data-theme-choice="${k}">
        <span class="theme-preview ${k}"><span class="s"></span><span class="m"><i></i><i></i><i></i></span></span>
        <span><b>${label}</b><br><span class="muted small">${sub}</span></span></button>`)}</div>
    </div></div>
    <div class="grid c2">
      <div class="card"><div class="card-head"><h3>${ic('list')} Density</h3></div><div class="card-body">
        <div class="btn-group" role="group" aria-label="Density">${[['comfortable', 'Comfortable'], ['compact', 'Compact']].map(([k, l]) => html`<button type="button" class="${p.density === k ? 'active' : ''}" data-density="${k}">${l}</button>`)}</div>
        <p class="muted small mt">Compact shows more table rows on screen.</p>
      </div></div>
      <div class="card"><div class="card-head"><h3>${ic('collapse')} Navigation</h3></div><div class="card-body">
        <label class="switch"><input type="checkbox" data-nav-collapsed ${p.navCollapsed ? safe('checked') : ''}><span>Start with the side navigation collapsed</span></label>
        <p class="muted small mt">Icons only on desktop. On phones the menu always opens from the menu button.</p>
      </div></div>
    </div>
  </div>`;
}

function dataTab() {
  const s = store.state;
  let kb = 0;
  try { kb = Math.round(JSON.stringify(s).length / 1024); } catch { kb = 0; }
  const counts = [['Loads', s.loads.length], ['Drivers', s.drivers.length], ['Trucks', s.trucks.length], ['Trailers', s.trailers.length], ['Invoices', s.invoices.length], ['Settlements', s.settlements.length], ['Expenses', s.expenses.length], ['Documents', s.documents.length]];
  return html`<div class="grid c-main">
    <div class="card"><div class="card-head"><h3>${ic('board')} Demo data in this browser</h3><span class="sub">Seeded ${fmt.dateLong(s.meta?.seededAt)} · about ${fmt.num(kb)} KB</span></div>
      <div class="card-body">
        <div class="stat-row">${counts.map(([l, n]) => html`<div class="stat-mini"><span>${l}</span><strong>${fmt.num(n)}</strong></div>`)}</div>
        <p class="muted small mt">All names, companies, phone numbers and amounts are fictional. Data lives only in this browser's local storage: nothing is sent to a server, and other people opening the demo see their own copy.</p>
      </div>
      <div class="card-foot"><button type="button" class="btn" data-act="export">${ic('download')} Export demo data (JSON)</button><button type="button" class="btn danger" data-act="reset">${ic('reset')} Reset demo</button></div>
    </div>
    <div class="stack">
      <div class="notice warn">${ic('alert')}<span><b>Reset demo</b> replaces every change made in this browser (new loads, invoices, payments, settlements, edits) with the original sample data. Appearance and notification settings are kept.</span></div>
      <div class="notice">${ic('info')}<span>The JSON export is a snapshot of the fictional demo data, useful for reviewing what the prototype stores.</span></div>
    </div>
  </div>`;
}

export function render(el, ctx) {
  const rerender = () => render(el, ctx);
  const s = store.state;
  const p = getPrefs();
  const c = s.company;

  el.innerHTML = String(html`<div>
    ${pageHeader({ title: 'Administration', subtitle: 'Company profile, users, notifications, appearance and demo data.' })}
    ${tabs([['company', 'Company profile'], ['users', 'Users & roles', s.users.length], ['notify', 'Notifications'], ['appearance', 'Appearance'], ['data', 'Demo data']], local.tab)}
    <div id="tab-body">${local.tab === 'company' ? companyTab(c) : local.tab === 'users' ? usersTab() : local.tab === 'notify' ? notifyTab(p) : local.tab === 'appearance' ? appearanceTab(p) : dataTab()}</div>
  </div>`);
  const root = el.firstElementChild;

  if (local.tab === 'users') {
    dataTable(root.querySelector('#users-tbl'), {
      key: 'admin-users', rows: s.users,
      search: (u) => `${u.name} ${u.email} ${u.role}`, searchPlaceholder: 'Search users',
      filters: [{ key: 'role', label: 'Role', options: ROLES, value: (u) => u.role }],
      columns: [
        { key: 'name', label: 'User', sort: (u) => u.name, render: (u) => html`<div class="row">${avatar(u.name, 'sm')}<div><div class="cell-main">${u.name}</div><div class="cell-sub">${u.email}</div></div></div>` },
        { key: 'role', label: 'Role', sort: (u) => u.role, render: (u) => badge(u.role) },
        { key: 'status', label: 'Status', sort: (u) => (u.active ? 0 : 1), render: (u) => (u.active ? badge('Active') : badge('Inactive')) },
        { key: 'seen', label: 'Last seen', sort: (u) => u.lastSeen || '', render: (u) => (/^\d{4}-\d{2}-\d{2}/.test(u.lastSeen || '') ? fmt.dateLong(u.lastSeen) : u.lastSeen || '—') },
        { key: 'act', label: '', cls: 'nowrap', render: (u) => html`<div class="row" style="justify-content:flex-end"><button type="button" class="btn ghost sm" data-act="user-edit" data-id="${u.id}">${ic('edit')} Edit</button><button type="button" class="btn ${u.active ? 'danger-ghost' : 'ghost'} sm" data-act="user-toggle" data-id="${u.id}">${u.active ? 'Deactivate' : 'Activate'}</button></div>` },
      ],
    });
  }

  // ---- events
  on(root, 'click', '[data-tab]', (e, b) => { local.tab = b.dataset.tab; rerender(); });

  const form = root.querySelector('#company-form');
  if (form) {
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = formValues(form);
      if (!v.name) { toast('Company name is required.', 'error'); return; }
      if (v.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.email)) { toast('Enter a valid e-mail address.', 'error'); return; }
      v.state = (v.state || '').toUpperCase();
      attempt(() => store.updateCompany(v), 'Company profile saved');
    });
  }

  on(root, 'change', '[data-notify]', (e, inp) => {
    setPrefs({ notify: { [inp.dataset.notify]: inp.checked } });
    toast(`${inp.checked ? 'Showing' : 'Hiding'} ${inp.dataset.notify} notifications`, 'info');
    rerender();
  });
  on(root, 'change', '[data-digest]', (e, sel) => { setPrefs({ notify: { digest: sel.value } }); toast(sel.value === 'off' ? 'E-mail digest turned off' : `E-mail digest set to ${sel.value} (simulated)`, 'info'); rerender(); });
  on(root, 'click', '[data-theme-choice]', (e, b) => { setPrefs({ theme: b.dataset.themeChoice }); rerender(); });
  on(root, 'click', '[data-density]', (e, b) => { setPrefs({ density: b.dataset.density }); rerender(); });
  on(root, 'change', '[data-nav-collapsed]', (e, inp) => { setPrefs({ navCollapsed: inp.checked }); rerender(); });

  on(root, 'click', '[data-act]', async (e, b) => {
    const act = b.dataset.act;
    if (act === 'company-reset') { rerender(); toast('Changes discarded', 'info'); }
    if (act === 'user-add') openUserDialog();
    if (act === 'user-edit') openUserDialog(b.dataset.id);
    if (act === 'user-toggle') {
      const u = store.user(b.dataset.id);
      if (!u) return;
      if (u.active && u.role === 'Owner' && activeOwners(u.id) === 0) { toast('Keep at least one active Owner.', 'error'); return; }
      if (u.active && !(await confirmDialog({ title: `Deactivate ${u.name}?`, message: 'They would no longer be able to sign in. In the demo this only changes the status; nothing is sent.', confirmLabel: 'Deactivate', danger: true }))) return;
      attempt(() => store.upsertUser({ id: u.id, name: u.name, email: u.email, active: !u.active }), `${u.name} ${u.active ? 'deactivated' : 'activated'}`);
    }
    if (act === 'digest-test') toast('Test digest simulated. No e-mail was sent.', 'info');
    if (act === 'reset') resetDemo();
    if (act === 'export') {
      const stamp = store.today();
      const slug = config.appName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      download(`${slug}-demo-data-${stamp}.json`, JSON.stringify(store.state, null, 2), 'application/json');
      toast('Demo data exported (JSON, fictional data)');
    }
  });
}
