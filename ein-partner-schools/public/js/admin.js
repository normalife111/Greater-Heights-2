// EIN Partner Schools admin panel. It lives in the website page's #admin section; its own pages use #admin/<view> addresses.
window.EIN_ADMIN = (function () {
const root = document.getElementById('admin-root');
// Look things up inside this panel only: the website page has elements with the same ids.
const $ = (sel, r = root) => r.querySelector(sel);
const $$ = (sel, r = root) => [...r.querySelectorAll(sel)];

let booted = false;
let me = null; let main = null;
const NAV = [['dashboard', 'Dashboard'], ['registrations', 'Registrations'], ['schools', 'Schools'], ['classes', 'Classes'], ['enquiries', 'Enquiries'], ['admins', 'Admin users']];
const head = (title, sub = '', actions = '') => `<div class="page-head"><div><h1>${title}</h1>${sub ? `<p>${sub}</p>` : ''}</div>${actions ? `<div class="row">${actions}</div>` : ''}</div>`;
const pkgShort = (p) => (p ? p.replace(' Partnership', '') : '—');

// ---------- auth ----------
function renderLogin() {
  root.innerHTML = `<div class="login-wrap"><div><form class="card stack" id="ad-login">
    <div class="login-head"><img src="/img/logo.png" alt="" width="56" height="56"><div><h1 style="font-size:1.4rem">Admin Panel</h1><p class="muted small">EIN Partner Schools Initiative</p></div></div>
    <div><label for="ad-u">Username</label><input id="ad-u" autocomplete="username" autocapitalize="none" required></div>
    <div><label for="ad-p">Password</label><input id="ad-p" type="password" autocomplete="current-password" required></div>
    <div id="ad-lmsg" hidden></div><button class="btn btn-block" type="submit">Sign in</button>
    <p class="small muted">Forgot your password? Ask another administrator to reset it.</p></form>
    </div></div>`;
  $('#ad-login').onsubmit = async (e) => {
    e.preventDefault();
    try { await api('/api/admin/login', { method: 'POST', body: { username: $('#ad-u').value, password: $('#ad-p').value } }); boot(); } catch (err) { showMsg($('#ad-lmsg'), err.message); }
  };
}

async function boot() {
  try { me = await api('/api/admin/me'); } catch (e) { return renderLogin(); }
  if (me.must_change) return firstPassword();
  route();
}

function firstPassword() {
  root.innerHTML = `<div class="login-wrap"><form class="card stack" id="ad-fp"><h1 style="font-size:1.35rem">Choose your password</h1>
    <p class="muted">Welcome, ${esc(me.name)}. Please replace the temporary password before you continue.</p>
    <div><label for="ad-c">Temporary password</label><input id="ad-c" type="password" autocomplete="current-password" required></div>
    <div><label for="ad-n">New password <span class="hint">(at least 10 characters)</span></label><input id="ad-n" type="password" autocomplete="new-password" required minlength="10"></div>
    <div><label for="ad-n2">Type it again</label><input id="ad-n2" type="password" autocomplete="new-password" required></div>
    <div id="ad-fmsg" hidden></div><button class="btn btn-block" type="submit">Save and continue</button></form></div>`;
  $('#ad-fp').onsubmit = async (e) => {
    e.preventDefault();
    if ($('#ad-n').value !== $('#ad-n2').value) return showMsg($('#ad-fmsg'), 'The two new passwords are different.');
    try { await api('/api/admin/change-password', { method: 'POST', body: { current: $('#ad-c').value, next: $('#ad-n').value } }); boot(); } catch (err) { showMsg($('#ad-fmsg'), err.message); }
  };
}

function changePassword() {
  modal('Change password', `<form class="stack" id="cp"><div><label for="cp1">Current password</label><input id="cp1" type="password" autocomplete="current-password" required></div>
    <div><label for="cp2">New password <span class="hint">(at least 10 characters)</span></label><input id="cp2" type="password" autocomplete="new-password" required minlength="10"></div>
    <div id="cpm" hidden></div><div class="row end"><button class="btn" type="submit">Save</button></div></form>`, {
    onMount: (m, close) => { $('#cp', m).onsubmit = async (e) => { e.preventDefault(); try { await api('/api/admin/change-password', { method: 'POST', body: { current: $('#cp1', m).value, next: $('#cp2', m).value } }); close(); toast('Password changed.'); } catch (err) { showMsg($('#cpm', m), err.message); } }; },
  });
}

function shell(active) {
  root.innerHTML = `<div class="topbar"><button id="ad-open" type="button" aria-label="Open menu">Menu</button><b>EIN Admin</b></div>
    <div class="shell"><aside class="side" id="ad-side">
      <a class="brand" href="#admin/dashboard"><img src="/img/logo.png" alt=""><span><b>EIN Partner Schools</b><small>Admin panel</small></span></a>
      ${NAV.map(([k, l]) => `<a class="side-link ${k === active ? 'active' : ''}" href="#admin/${k}" ${k === active ? 'aria-current="page"' : ''}>${l}${k === 'registrations' ? '<span class="count" id="ad-reg-count" hidden></span>' : ''}</a>`).join('')}
      <div class="who"><b>${esc(me.name)}</b><span>${esc(me.username)}</span>
        <button id="ad-cpw" type="button">Change password</button><a href="#home">View website</a><button id="ad-out" type="button">Sign out</button></div>
    </aside><main class="main" id="ad-main"><p class="empty">Loading…</p></main></div>`;
  $('#ad-open').onclick = () => $('#ad-side').classList.toggle('open');
  $('#ad-side').addEventListener('click', (e) => { if (e.target.closest('a.side-link')) $('#ad-side').classList.remove('open'); });
  $('#ad-out').onclick = async () => { await api('/api/admin/logout', { method: 'POST' }).catch(() => {}); me = null; main = null; location.hash = 'admin'; renderLogin(); };
  $('#ad-cpw').onclick = changePassword;
  main = $('#ad-main');
  refreshCount();
}
function refreshCount() {
  api('/api/admin/dashboard').then((d) => { const c = $('#ad-reg-count'); if (c) { c.textContent = d.new_registrations; c.hidden = !d.new_registrations; } }).catch(() => {});
}

function route() {
  const [view, arg] = (location.hash.replace(/^#?admin\/?/, '') || 'dashboard').split('/');
  const name = views[view] ? view : 'dashboard';
  if (!main || !$('.side')) shell(name);
  $$('.side a.side-link').forEach((a) => { const on = a.getAttribute('href') === `#admin/${name}`; a.classList.toggle('active', on); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  main.innerHTML = '<p class="empty">Loading…</p>';
  window.scrollTo(0, 0);
  views[name](arg).catch((e) => { if (e.status === 401) { me = null; main = null; return renderLogin(); } main.innerHTML = `<div class="alert alert-error">${esc(e.message)}</div>`; });
}

// ---------- views ----------
const views = {};

views.dashboard = async () => {
  const d = await api('/api/admin/dashboard');
  main.innerHTML = head(`Welcome, ${esc(me.name)}`, 'EIN Partner Schools Initiative')
    + `<div class="tiles">
      <a class="tile" href="#admin/registrations" style="text-decoration:none"><b>${d.new_registrations}</b><span>New registrations</span></a>
      <a class="tile" href="#admin/schools" style="text-decoration:none"><b>${d.schools}</b><span>Partner schools</span></a>
      <div class="tile paid"><b class="money">${naira(d.paid)}</b><span>Total paid</span></div>
      <div class="tile owe"><b class="money">${naira(d.outstanding)}</b><span>Total outstanding</span></div>
      <a class="tile" href="#admin/enquiries" style="text-decoration:none"><b>${d.open_enquiries}</b><span>Open enquiries</span></a>
    </div>
    <div class="grid-2">
      <div class="card"><div class="spread"><h2>New registrations</h2><a href="#admin/registrations" class="small">See all</a></div>
        ${d.recent.length ? `<div class="table-wrap" style="margin-top:8px"><table><tbody>${d.recent.map((r) => `<tr><td><strong>${esc(r.school_name)}</strong><br><span class="small muted">${esc(r.contact_name)}</span></td><td>${esc(pkgShort(r.package))}</td><td class="small muted">${fmtDate(r.created_at)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="empty">No new registrations.</p>'}</div>
      <div class="card"><div class="spread"><h2>Upcoming classes</h2><a href="#admin/classes" class="small">Manage</a></div>
        ${d.upcoming.length ? `<div class="table-wrap" style="margin-top:8px"><table><tbody>${d.upcoming.map((c) => `<tr><td><strong>${esc(c.title)}</strong><br><span class="small muted">${esc(fmtClass(c.starts_at))}</span></td><td class="small">${esc(c.school || 'All schools')}</td></tr>`).join('')}</tbody></table></div>` : '<p class="empty">No upcoming classes. Add one so schools see the link.</p>'}</div>
    </div>`;
};

// ----- registrations -----
views.registrations = async () => {
  const status = sessionStorage.getItem('reg-status') || 'new';
  const list = await api(`/api/admin/registrations${status === 'all' ? '' : `?status=${status}`}`);
  main.innerHTML = head('Registrations', 'Schools that filled in the registration form on the website. Approve one to create its school portal login.')
    + `<div class="card"><div class="toolbar"><div><label for="ad-r-st">Show</label><select id="ad-r-st">${[['new', 'New'], ['approved', 'Approved'], ['declined', 'Declined'], ['all', 'All']].map(([v, l]) => `<option value="${v}" ${v === status ? 'selected' : ''}>${l}</option>`).join('')}</select></div></div>
    <div class="table-wrap"><table><thead><tr><th>Ref</th><th>School</th><th>Contact</th><th>Package</th><th>Received</th><th>Status</th><th></th></tr></thead><tbody>
    ${list.map((r) => `<tr><td class="small">EIN-${String(r.id).padStart(4, '0')}</td><td><strong>${esc(r.school_name)}</strong><br><span class="small muted">${esc([r.city, r.state].filter(Boolean).join(', '))}</span></td>
      <td>${esc(r.contact_name)}<br><span class="small muted">${esc(r.phone)} · ${esc(r.email)}</span></td><td>${esc(pkgShort(r.package))}</td><td class="small">${fmtDate(r.created_at)}</td>
      <td><span class="chip s-${r.status}">${esc(r.status[0].toUpperCase() + r.status.slice(1))}</span></td>
      <td><button class="btn btn-sm btn-ghost" data-view="${r.id}" type="button">Open</button></td></tr>`).join('') || '<tr><td colspan="7" class="empty">Nothing here.</td></tr>'}
    </tbody></table></div></div>`;
  $('#ad-r-st').onchange = (e) => { sessionStorage.setItem('reg-status', e.target.value); views.registrations(); };
  $$('[data-view]', main).forEach((b) => (b.onclick = () => openRegistration(list.find((r) => r.id === Number(b.dataset.view)))));
};

function openRegistration(r) {
  const rows = [['Contact name', r.contact_name], ['School', r.school_name], ['Address', r.address], ['City', r.city], ['State', r.state], ['Phone', r.phone], ['Email', r.email],
    ['Package', r.package], ['Year established', r.year_established], ['EPS number', r.eps_number], ['Number of teachers', r.teachers],
    ['School owner training', r.date_owner && fmtDate(r.date_owner)], ['Administrators training', r.date_admin && fmtDate(r.date_admin)],
    ['Teachers training', r.date_teachers && fmtDate(r.date_teachers)], ['Parents training', r.date_parents && fmtDate(r.date_parents)], ['Received', fmtDate(r.created_at)]];
  modal(`Registration EIN-${String(r.id).padStart(4, '0')}`, `<dl class="kv">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v || '—')}</dd>`).join('')}</dl>
    <div class="row end" style="margin-top:18px">
      ${r.status === 'approved' ? `<a class="btn" href="#admin/schools/${r.school_id}" data-close>Open school</a>` : `
        <button class="btn btn-ghost btn-sm" data-del type="button">Delete</button>
        ${r.status === 'declined' ? '<button class="btn btn-ghost" data-st="new" type="button">Move back to new</button>' : '<button class="btn btn-ghost" data-st="declined" type="button">Decline</button>'}
        <button class="btn" data-approve type="button">Approve and create login</button>`}
    </div>`, {
    onMount: (m, close) => {
      const c = $('[data-close]', m); if (c) c.onclick = close;
      const a = $('[data-approve]', m);
      if (a) a.onclick = () => guard(async () => {
        const res = await api(`/api/admin/registrations/${r.id}/approve`, { method: 'POST' });
        close(); refreshCount(); views.registrations();
        credentials('School login created', [{ name: res.name, login: res.email, password: res.password, url: '/#portal' }],
          'Send these to the school. They log in under School login on the website with their email address and this temporary password.');
      });
      $$('[data-st]', m).forEach((b) => (b.onclick = () => guard(async () => { await api(`/api/admin/registrations/${r.id}/status`, { method: 'POST', body: { status: b.dataset.st } }); close(); refreshCount(); views.registrations(); })));
      const d = $('[data-del]', m);
      if (d) d.onclick = async () => { if (await confirmBox('Delete registration?', `Delete the registration from ${r.school_name}? This can’t be undone.`, 'Delete', true)) guard(async () => { await api(`/api/admin/registrations/${r.id}`, { method: 'DELETE' }); close(); refreshCount(); views.registrations(); }); };
    },
  });
}

// ----- schools -----
views.schools = async (id) => {
  if (id) return schoolPage(Number(id));
  const list = await api('/api/admin/schools');
  main.innerHTML = head('Schools', 'Partner schools with a portal login. Open a school to update its payments.', '<button class="btn" id="ad-add-school" type="button">Add school</button>')
    + `<div class="card"><div class="toolbar"><div style="flex:1"><label for="ad-q">Search</label><input id="ad-q" type="search" placeholder="School, contact or email"></div></div>
    <div class="table-wrap"><table><thead><tr><th>School</th><th>Package</th><th>Latest session</th><th class="num">Paid</th><th class="num">Outstanding</th><th>Login</th></tr></thead><tbody id="ad-s-body"></tbody></table></div></div>`;
  const draw = () => {
    const q = $('#ad-q').value.trim().toLowerCase();
    const rows = list.filter((s) => !q || [s.name, s.contact_name, s.email].join(' ').toLowerCase().includes(q));
    $('#ad-s-body').innerHTML = rows.map((s) => `<tr style="cursor:pointer${s.active ? '' : ';opacity:.55'}" data-id="${s.id}"><td><a href="#admin/schools/${s.id}"><strong>${esc(s.name)}</strong></a><br><span class="small muted">${esc(s.contact_name || '')} · ${esc(s.email)}</span></td>
      <td>${esc(pkgShort(s.package))}</td><td class="small">${esc(s.session_label || '—')}</td><td class="num money">${s.session_label ? naira(s.paid) : '—'}</td>
      <td class="num money">${s.session_label ? (s.outstanding ? `<span class="chip s-owing">${naira(s.outstanding)}</span>` : '<span class="chip s-clear">Paid up</span>') : '—'}</td>
      <td>${!s.active ? '<span class="chip s-declined">Switched off</span>' : s.must_change ? '<span class="chip s-new">Not logged in yet</span>' : '<span class="chip s-approved">Active</span>'}</td></tr>`).join('')
      || '<tr><td colspan="6" class="empty">No schools yet. Approve a registration or add a school.</td></tr>';
    $$('#ad-s-body tr[data-id]').forEach((tr) => (tr.onclick = (e) => { if (!e.target.closest('a')) location.hash = `admin/schools/${tr.dataset.id}`; }));
  };
  $('#ad-q').oninput = draw; draw();
  $('#ad-add-school').onclick = () => schoolForm();
};

function schoolFields(s = {}) {
  const f = (id, label, v, type = 'text', extra = '') => `<div><label for="sf-${id}">${label}</label><input id="sf-${id}" name="${id}" type="${type}" value="${esc(v ?? '')}" ${extra}></div>`;
  return `<div class="grid-2">${f('name', 'School name *', s.name, 'text', 'required')}${f('contact_name', 'Contact person', s.contact_name)}
    ${f('email', 'Email address * <span class="hint">(the school’s login)</span>', s.email, 'email', 'required')}${f('phone', 'Phone number', s.phone, 'tel')}
    <div class="full"><label for="sf-address">Address</label><textarea id="sf-address" name="address" rows="2">${esc(s.address || '')}</textarea></div>
    ${f('city', 'City', s.city)}${f('state', 'State', s.state)}
    <div><label for="sf-package">Package</label><select id="sf-package" name="package">${me.packages.map((p) => `<option ${p === s.package ? 'selected' : ''}>${p}</option>`).join('')}</select></div>
    ${f('teachers', 'Number of teachers', s.teachers, 'number', 'min="0"')}${f('year_established', 'Year established', s.year_established)}${f('eps_number', 'EPS number', s.eps_number)}</div>`;
}
const formData = (form) => Object.fromEntries(new FormData(form).entries());

function schoolForm(s) {
  modal(s ? 'Edit school' : 'Add school', `<form class="stack" id="sf">${schoolFields(s)}<div id="sfm" hidden></div>
    <div class="row end"><button class="btn" type="submit">${s ? 'Save' : 'Add school and create login'}</button></div></form>`, {
    wide: true,
    onMount: (m, close) => {
      $('#sf', m).onsubmit = async (e) => {
        e.preventDefault();
        try {
          if (s) { await api(`/api/admin/schools/${s.id}`, { method: 'PUT', body: formData(e.target) }); close(); toast('Saved.'); route(); return; }
          const r = await api('/api/admin/schools', { method: 'POST', body: formData(e.target) });
          close(); location.hash = `admin/schools/${r.id}`;
          credentials('School login created', [{ name: r.name, login: r.email, password: r.password, url: '/#portal' }], 'Send these to the school. They log in under School login on the website with their email address and this temporary password.');
        } catch (err) { showMsg($('#sfm', m), err.message); }
      };
    },
  });
}

async function schoolPage(id) {
  const s = await api(`/api/admin/schools/${id}`);
  main.innerHTML = `<p style="margin-bottom:8px"><a href="#admin/schools">← All schools</a></p>`
    + head(esc(s.name), `${esc(s.package || '')}${s.active ? '' : ' · <strong>Login switched off</strong>'}`,
      `<button class="btn btn-ghost" id="ad-edit" type="button">Edit details</button><button class="btn btn-ghost" id="ad-reset" type="button">Reset password</button>
       <button class="btn btn-ghost" id="ad-toggle" type="button">${s.active ? 'Switch off login' : 'Switch login back on'}</button>`)
    + `<div class="stack">
    <div class="card"><div class="spread"><div><h2>Payments</h2><p class="muted small">What the school sees on its dashboard, one row per session or term.</p></div><button class="btn" id="ad-add-acc" type="button">Add session</button></div>
      <div class="table-wrap" style="margin-top:8px"><table><thead><tr><th>Session</th><th class="num">Amount</th><th class="num">Paid</th><th class="num">Outstanding</th><th class="num">Balance</th><th>Note</th><th></th></tr></thead><tbody>
      ${s.accounts.map((a) => `<tr><td><strong>${esc(a.session_label)}</strong><br><span class="small muted">Updated ${fmtDate(a.updated_at)}</span></td><td class="num money">${naira(a.amount)}</td><td class="num money">${naira(a.paid)}</td>
        <td class="num money">${naira(a.outstanding)}</td><td class="num money">${naira(a.balance)}</td><td class="small">${esc(a.note || '')}</td>
        <td class="num"><button class="btn btn-sm btn-ghost" data-acc="${a.id}" type="button">Edit</button></td></tr>`).join('') || '<tr><td colspan="7" class="empty">No payment records yet.</td></tr>'}
      </tbody></table></div></div>
    <div class="card"><div class="spread"><div><h2>Classes for this school only</h2><p class="muted small">Classes for every school are on the <a href="#admin/classes">Classes</a> page.</p></div><button class="btn" id="ad-add-cls" type="button">Add class</button></div>
      <div class="table-wrap" style="margin-top:8px"><table><thead><tr><th>Class</th><th>Date and time</th><th>Link</th><th></th></tr></thead><tbody>
      ${s.classes.map((c) => `<tr><td><strong>${esc(c.title)}</strong>${c.note ? `<br><span class="small muted">${esc(c.note)}</span>` : ''}</td><td>${esc(fmtClass(c.starts_at))}</td>
        <td class="small">${c.link ? `<a href="${esc(c.link)}" target="_blank" rel="noopener">${esc(c.link)}</a>` : '—'}</td><td class="num"><button class="btn btn-sm btn-ghost" data-cls="${c.id}" type="button">Edit</button></td></tr>`).join('') || '<tr><td colspan="4" class="empty">None.</td></tr>'}
      </tbody></table></div></div>
    <div class="card"><h2>School details</h2><dl class="kv" style="margin-top:10px">
      ${[['Contact', s.contact_name], ['Login email', s.email], ['Phone', s.phone], ['Address', [s.address, s.city, s.state].filter(Boolean).join(', ')], ['Teachers', s.teachers], ['Year established', s.year_established], ['EPS number', s.eps_number], ['Login', s.must_change ? 'Has not logged in yet' : 'Active'], ['Added', fmtDate(s.created_at)]]
        .map(([k, v]) => `<dt>${k}</dt><dd>${esc(v || '—')}</dd>`).join('')}</dl>
      <div class="row end" style="margin-top:14px"><button class="btn btn-sm btn-danger" id="ad-del" type="button">Delete school</button></div></div></div>`;

  $('#ad-edit').onclick = () => schoolForm(s);
  $('#ad-reset').onclick = async () => {
    if (!(await confirmBox('Reset password?', `Give ${s.name} a new temporary password? Their current password will stop working.`, 'Reset'))) return;
    guard(async () => { const r = await api(`/api/admin/schools/${id}/reset-password`, { method: 'POST' }); credentials('New school password', [{ name: r.name, login: r.email, password: r.password, url: '/#portal' }], 'Send the school its new temporary password.'); route(); });
  };
  $('#ad-toggle').onclick = () => guard(async () => { await api(`/api/admin/schools/${id}/active`, { method: 'POST', body: { active: !s.active } }); route(); });
  $('#ad-del').onclick = async () => {
    if (!(await confirmBox('Delete school?', `Delete ${s.name}, its payment records and its classes? This can’t be undone. To stop access but keep the records, switch off the login instead.`, 'Delete', true))) return;
    guard(async () => { await api(`/api/admin/schools/${id}`, { method: 'DELETE' }); location.hash = 'admin/schools'; });
  };
  $('#ad-add-acc').onclick = () => accountForm(id, null, s);
  $$('[data-acc]', main).forEach((b) => (b.onclick = () => accountForm(id, s.accounts.find((a) => a.id === Number(b.dataset.acc)), s)));
  $('#ad-add-cls').onclick = () => classForm({ school_id: id });
  $$('[data-cls]', main).forEach((b) => (b.onclick = () => classForm(s.classes.find((c) => c.id === Number(b.dataset.cls)))));
}

function accountForm(schoolId, a, school) {
  const fee = school.package === 'Premium Partnership' ? 200000 : 100000;
  const v = a || { session_label: '', amount: fee, paid: 0, outstanding: fee, balance: 0 };
  const num = (id, label, val, hint = '') => `<div><label for="af-${id}">${label}${hint ? ` <span class="hint">${hint}</span>` : ''}</label><input id="af-${id}" name="${id}" inputmode="numeric" value="${esc(val)}" required></div>`;
  modal(a ? `Edit ${a.session_label}` : 'Add session', `<form class="stack" id="af">
    <div><label for="af-session_label">Session or term</label><input id="af-session_label" name="session_label" value="${esc(v.session_label)}" placeholder="e.g. 2026/2027 Second Term" required></div>
    <div class="grid-2">${num('amount', 'Amount (₦)', v.amount, 'fee for the session')}${num('paid', 'Paid (₦)', v.paid)}${num('outstanding', 'Outstanding (₦)', v.outstanding)}${num('balance', 'Balance (₦)', v.balance)}</div>
    <label style="display:flex;gap:8px;align-items:center;font-weight:600"><input type="checkbox" id="af-auto" ${a ? '' : 'checked'}> Work out Outstanding as Amount minus Paid</label>
    <div><label for="af-note">Note <span class="hint">(optional, the school sees it)</span></label><input id="af-note" name="note" value="${esc(v.note || '')}"></div>
    <div id="afm" hidden></div>
    <div class="spread">${a ? '<button class="btn btn-sm btn-danger" id="af-del" type="button">Delete</button>' : '<span></span>'}<button class="btn" type="submit">Save</button></div></form>`, {
    onMount: (m, close) => {
      const n = (id) => Number(String($(`#af-${id}`, m).value).replace(/[₦,\s]/g, '')) || 0;
      const auto = () => { if ($('#af-auto', m).checked) $('#af-outstanding', m).value = Math.max(0, n('amount') - n('paid')); };
      $('#af-amount', m).oninput = auto; $('#af-paid', m).oninput = auto; $('#af-auto', m).onchange = auto;
      // Clicking an amount selects it, so typing replaces the figure already there.
      ['amount', 'paid', 'outstanding', 'balance'].forEach((id) => $(`#af-${id}`, m).addEventListener('focus', (e) => setTimeout(() => e.target.select(), 0)));
      $('#af', m).onsubmit = async (e) => {
        e.preventDefault();
        try {
          if (a) await api(`/api/admin/accounts/${a.id}`, { method: 'PUT', body: formData(e.target) });
          else await api(`/api/admin/schools/${schoolId}/accounts`, { method: 'POST', body: formData(e.target) });
          close(); toast('Saved.'); route();
        } catch (err) { showMsg($('#afm', m), err.message); }
      };
      const d = $('#af-del', m);
      if (d) d.onclick = async () => { close(); if (await confirmBox('Delete record?', `Delete the ${a.session_label} payment record?`, 'Delete', true)) guard(async () => { await api(`/api/admin/accounts/${a.id}`, { method: 'DELETE' }); route(); }); };
    },
  });
}

// ----- classes -----
let schoolList = null;
async function classForm(c = {}) {
  schoolList = schoolList || await api('/api/admin/schools');
  const editing = Boolean(c.id);
  modal(editing ? 'Edit class' : 'Add class', `<form class="stack" id="cf">
    <div><label for="cf-title">Class title</label><input id="cf-title" name="title" value="${esc(c.title || '')}" placeholder="e.g. School Owners’ Training" required list="cf-titles">
      <datalist id="cf-titles"><option value="School Owners’ Training"><option value="School Administrators’ Training"><option value="Teachers’ Professional Development"><option value="Students’ Employability Programme"><option value="Parents’ Training"></datalist></div>
    <div class="grid-2"><div><label for="cf-starts">Date and time <span class="hint">(Lagos time)</span></label><input id="cf-starts" name="starts_at" type="datetime-local" value="${esc(c.starts_at || '')}" required></div>
      <div><label for="cf-school">For</label><select id="cf-school" name="school_id"><option value="all">All partner schools</option>${schoolList.filter((s) => s.active).map((s) => `<option value="${s.id}" ${s.id === c.school_id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></div></div>
    <div><label for="cf-link">Class link <span class="hint">(Zoom, Google Meet, etc.)</span></label><input id="cf-link" name="link" type="url" value="${esc(c.link || '')}" placeholder="https://"></div>
    <div><label for="cf-note">Note <span class="hint">(optional, e.g. meeting ID and passcode)</span></label><input id="cf-note" name="note" value="${esc(c.note || '')}"></div>
    <div id="cfm" hidden></div>
    <div class="spread">${editing ? '<button class="btn btn-sm btn-danger" id="cf-del" type="button">Delete</button>' : '<span></span>'}<button class="btn" type="submit">Save</button></div></form>`, {
    onMount: (m, close) => {
      $('#cf', m).onsubmit = async (e) => {
        e.preventDefault();
        try {
          if (editing) await api(`/api/admin/classes/${c.id}`, { method: 'PUT', body: formData(e.target) });
          else await api('/api/admin/classes', { method: 'POST', body: formData(e.target) });
          close(); toast('Saved.'); route();
        } catch (err) { showMsg($('#cfm', m), err.message); }
      };
      const d = $('#cf-del', m);
      if (d) d.onclick = async () => { close(); if (await confirmBox('Delete class?', `Delete “${c.title}”?`, 'Delete', true)) guard(async () => { await api(`/api/admin/classes/${c.id}`, { method: 'DELETE' }); route(); }); };
    },
  });
}

views.classes = async () => {
  schoolList = null;
  const past = sessionStorage.getItem('cls-past') === '1';
  const list = await api(`/api/admin/classes${past ? '?past=1' : ''}`);
  main.innerHTML = head('Classes', 'Each school sees its next class and the link on its dashboard.', '<button class="btn" id="ad-add" type="button">Add class</button>')
    + `<div class="card"><div class="toolbar"><div><label for="ad-c-when">Show</label><select id="ad-c-when"><option value="0">Upcoming</option><option value="1" ${past ? 'selected' : ''}>Past</option></select></div></div>
    <div class="table-wrap"><table><thead><tr><th>Class</th><th>Date and time</th><th>For</th><th>Link</th><th></th></tr></thead><tbody>
    ${list.map((c) => `<tr><td><strong>${esc(c.title)}</strong>${c.note ? `<br><span class="small muted">${esc(c.note)}</span>` : ''}</td><td>${esc(fmtClass(c.starts_at))}</td><td>${esc(c.school || 'All schools')}</td>
      <td class="small">${c.link ? `<a href="${esc(c.link)}" target="_blank" rel="noopener">Open link</a>` : '<span class="chip s-owing">No link yet</span>'}</td>
      <td class="num"><button class="btn btn-sm btn-ghost" data-id="${c.id}" type="button">Edit</button></td></tr>`).join('') || `<tr><td colspan="5" class="empty">No ${past ? 'past' : 'upcoming'} classes.</td></tr>`}
    </tbody></table></div></div>`;
  $('#ad-c-when').onchange = (e) => { sessionStorage.setItem('cls-past', e.target.value); views.classes(); };
  $('#ad-add').onclick = () => classForm();
  $$('[data-id]', main).forEach((b) => (b.onclick = () => classForm(list.find((c) => c.id === Number(b.dataset.id)))));
};

// ----- enquiries -----
views.enquiries = async () => {
  const list = await api('/api/admin/enquiries');
  main.innerHTML = head('Enquiries', 'Saved when someone uses the enquiry form on the Contact page. They also send it to you on WhatsApp.')
    + `<div class="card"><div class="table-wrap"><table><thead><tr><th>School</th><th>Name</th><th>Interested in</th><th>Received</th><th></th></tr></thead><tbody>
    ${list.map((q) => `<tr style="${q.handled ? 'opacity:.55' : ''}"><td><strong>${esc(q.school || '—')}</strong></td><td>${esc(q.person || '—')}</td><td class="small">${esc(q.package || '')}</td><td class="small">${fmtWhen(q.created_at)}</td>
      <td class="num"><button class="btn btn-sm btn-ghost" data-h="${q.id}" data-v="${q.handled ? 0 : 1}" type="button">${q.handled ? 'Mark open' : 'Mark handled'}</button> <button class="link danger small" data-d="${q.id}" type="button">Delete</button></td></tr>`).join('') || '<tr><td colspan="5" class="empty">No enquiries yet.</td></tr>'}
    </tbody></table></div></div>`;
  $$('[data-h]', main).forEach((b) => (b.onclick = () => guard(async () => { await api(`/api/admin/enquiries/${b.dataset.h}/handled`, { method: 'POST', body: { handled: b.dataset.v === '1' } }); views.enquiries(); })));
  $$('[data-d]', main).forEach((b) => (b.onclick = () => guard(async () => { await api(`/api/admin/enquiries/${b.dataset.d}`, { method: 'DELETE' }); views.enquiries(); })));
};

// ----- admin users -----
views.admins = async () => {
  const list = await api('/api/admin/admins');
  main.innerHTML = head('Admin users', 'Everyone who can sign in to this admin panel.', '<button class="btn" id="ad-add" type="button">Add admin</button>')
    + `<div class="card"><div class="table-wrap"><table><thead><tr><th>Name</th><th>Username</th><th>Status</th><th></th></tr></thead><tbody>
    ${list.map((a) => `<tr style="${a.active ? '' : 'opacity:.55'}"><td><strong>${esc(a.name)}</strong>${a.id === me.id ? ' <span class="small muted">(you)</span>' : ''}</td><td>${esc(a.username)}</td>
      <td>${!a.active ? '<span class="chip s-declined">Switched off</span>' : a.must_change ? '<span class="chip s-new">Not logged in yet</span>' : '<span class="chip s-approved">Active</span>'}</td>
      <td class="num">${a.id === me.id ? '' : `<button class="btn btn-sm btn-ghost" data-reset="${a.id}" type="button">Reset password</button> <button class="btn btn-sm btn-ghost" data-act="${a.id}" data-v="${a.active ? 0 : 1}" type="button">${a.active ? 'Switch off' : 'Switch on'}</button>`}</td></tr>`).join('')}
    </tbody></table></div></div>`;
  $('#ad-add').onclick = () => modal('Add admin', `<form class="stack" id="na"><div><label for="na-n">Full name</label><input id="na-n" name="name" required></div>
    <div><label for="na-u">Username <span class="hint">(letters, numbers, dots or dashes)</span></label><input id="na-u" name="username" autocapitalize="none" required></div>
    <div id="nam" hidden></div><div class="row end"><button class="btn" type="submit">Add and create login</button></div></form>`, {
    onMount: (m, close) => { $('#na', m).onsubmit = async (e) => { e.preventDefault(); try { const r = await api('/api/admin/admins', { method: 'POST', body: formData(e.target) }); close(); views.admins(); credentials('Admin login created', [{ name: r.name, login: r.username, password: r.password, url: '/#admin' }], 'Give this person their username and temporary password for Admin login on the website.'); } catch (err) { showMsg($('#nam', m), err.message); } }; },
  });
  $$('[data-reset]', main).forEach((b) => (b.onclick = () => guard(async () => { const r = await api(`/api/admin/admins/${b.dataset.reset}/reset-password`, { method: 'POST' }); credentials('New admin password', [{ name: r.name, login: r.username, password: r.password, url: '/#admin' }], 'Give this person their new temporary password.'); views.admins(); })));
  $$('[data-act]', main).forEach((b) => (b.onclick = () => guard(async () => { await api(`/api/admin/admins/${b.dataset.act}/active`, { method: 'POST', body: { active: b.dataset.v === '1' } }); views.admins(); })));
};

// Called by the website each time the #admin section is shown.
function show() {
  if (!booted) { booted = true; return boot(); }
  if (me && !me.must_change) route();
}
return { show };
})();
