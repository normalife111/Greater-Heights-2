// Oakridge admin panel (vanilla JS single page)
const $ = (sel, root = document) => root.querySelector(sel);
const main = $('#main');
const STATUSES = ['Under Review', 'Invited for Exam', 'Admitted', 'Not Admitted'];
const TERMS = ['First Term', 'Second Term', 'Third Term'];
let me = null;
let settings = { current_session: '2026/2027', current_term: 'First Term' };

// ---------- ui helpers ----------
function toast(text, kind = '') {
  const t = document.createElement('div');
  t.className = `toast ${kind}`;
  t.textContent = text;
  document.body.append(t);
  setTimeout(() => t.remove(), 3500);
}
function modal(title, html, onMount) {
  const root = $('#modal-root');
  root.innerHTML = `<div class="modal-back"><div class="modal" role="dialog" aria-modal="true">
    <button class="modal-close" aria-label="Close">&times;</button><h2>${esc(title)}</h2>${html}</div></div>`;
  const close = () => { root.innerHTML = ''; };
  $('.modal-close', root).onclick = close;
  $('.modal-back', root).addEventListener('click', (e) => { if (e.target.classList.contains('modal-back')) close(); });
  if (onMount) onMount($('.modal', root), close);
  return close;
}
const termOpts = (sel) => TERMS.map((t) => `<option ${t === sel ? 'selected' : ''}>${t}</option>`).join('');
const fail = (err) => toast(err.message, 'error');
async function guard(fn) { try { await fn(); } catch (err) { if (err.status === 401) return showLogin(); fail(err); } }

// ---------- auth ----------
function showLogin() {
  $('#app-view').classList.add('hidden');
  $('#login-view').classList.remove('hidden');
}
async function boot() {
  try {
    me = await api('/api/admin/me');
    settings = await api('/api/admin/settings');
  } catch (e) { return showLogin(); }
  $('#login-view').classList.add('hidden');
  $('#app-view').classList.remove('hidden');
  $('#who').textContent = me.name + ' (' + me.username + ')';
  go(location.hash.slice(1) || 'dashboard');
}
$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('/api/admin/login', { method: 'POST', body: { username: $('#l-user').value, password: $('#l-pass').value } });
    $('#l-pass').value = '';
    boot();
  } catch (err) { showMsg($('#login-msg'), err.message); }
});
$('#logout').addEventListener('click', async () => { await api('/api/admin/logout', { method: 'POST' }); location.hash = ''; showLogin(); });
$('#open-side').addEventListener('click', () => $('#sidebar').classList.toggle('open'));
$('#side-nav').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-view]');
  if (b) { go(b.dataset.view); $('#sidebar').classList.remove('open'); }
});
window.addEventListener('hashchange', () => { if (me) render(location.hash.slice(1) || 'dashboard'); });

function go(view) {
  if (location.hash.slice(1) === view) render(view); else location.hash = view;
}
function render(view) {
  const fn = views[view] || views.dashboard;
  document.querySelectorAll('#side-nav button').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
  main.innerHTML = '<p class="empty">Loading…</p>';
  guard(fn);
}

// ---------- views ----------
const views = {};

views.dashboard = async () => {
  const s = await api('/api/admin/stats');
  main.innerHTML = `
    <div class="page-title"><h1>Dashboard</h1><span class="pill">${esc(s.term)}, ${esc(s.session)}</span></div>
    ${me.must_change ? `<div class="alert alert-warn"><i class="fas fa-triangle-exclamation"></i> You are using the default admin password. <button class="link-btn" data-go="settings">Change it now</button>.</div>` : ''}
    ${me.payment_mode === 'test' ? `<div class="alert alert-info"><i class="fas fa-circle-info"></i> Online payments are in <strong>test mode</strong> (development only). Add your Paystack keys to accept real payments.</div>` : ''}
    ${me.payment_mode === 'offline' ? `<div class="alert alert-warn"><i class="fas fa-circle-info"></i> Online fee payment is <strong>off</strong> until Paystack keys are added on the server. Record bank, cash and POS payments under Fees &amp; Payments.</div>` : ''}
    <div class="stats">
      <div class="stat"><div class="label">Applications</div><div class="value">${s.applications_total}</div><div class="sub">${s.applications['Under Review']} awaiting review</div></div>
      <div class="stat"><div class="label">Enrolled students</div><div class="value">${s.students}</div><div class="sub">${s.fees.fully_paid} fully paid this term</div></div>
      <div class="stat"><div class="label">Fees collected</div><div class="value">${naira(s.fees.collected)}</div><div class="sub">of ${naira(s.fees.expected)} expected</div></div>
      <div class="stat"><div class="label">Outstanding fees</div><div class="value">${naira(s.fees.outstanding)}</div><div class="sub">${s.pins_unused} unused result PINs</div></div>
    </div>
    <div class="panel" style="margin-bottom:20px"><h3>Admissions pipeline</h3>
      <div class="stats" style="margin:0">${STATUSES.map((st) => `<div class="stat" style="cursor:pointer" data-status="${st}"><div class="label">${st}</div><div class="value">${s.applications[st]}</div></div>`).join('')}</div>
    </div>
    <div class="grid-2">
      <div class="panel"><h3>Recent applications</h3><div class="table-wrap"><table><thead><tr><th>App No</th><th>Name</th><th>Class</th><th>Status</th></tr></thead><tbody>
        ${s.recent_applications.map((a) => `<tr class="clickable" data-app="${a.id}"><td>${esc(a.app_no)}</td><td>${esc(a.full_name)}</td><td>${esc(a.class_applying)}</td><td>${statusBadge(a.status)}</td></tr>`).join('') || '<tr><td colspan="4" class="empty">No applications yet.</td></tr>'}
      </tbody></table></div></div>
      <div class="panel"><h3>Recent payments</h3><div class="table-wrap"><table><thead><tr><th>Student</th><th class="num">Amount</th><th>Status</th></tr></thead><tbody>
        ${s.recent_payments.map((p) => `<tr><td>${esc(p.full_name)}<br><small style="color:var(--muted)">${esc(p.student_id)} · ${esc(p.channel)}</small></td><td class="num">${naira(p.amount)}</td><td>${statusBadge(p.status)}</td></tr>`).join('') || '<tr><td colspan="3" class="empty">No payments yet.</td></tr>'}
      </tbody></table></div></div>
    </div>`;
  main.querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => go(b.dataset.go)));
  main.querySelectorAll('[data-status]').forEach((b) => (b.onclick = () => { appFilter.status = b.dataset.status; go('admissions'); }));
  main.querySelectorAll('[data-app]').forEach((r) => (r.onclick = () => openApplication(r.dataset.app)));
};

// ----- admissions -----
const appFilter = { status: '', q: '' };
views.admissions = async () => {
  main.innerHTML = `
    <div class="page-title"><h1>Admissions</h1>
      <label style="display:flex;gap:8px;align-items:center;margin:0;font-weight:500"><input type="checkbox" id="adm-open" style="width:auto" ${settings.admissions_open ? 'checked' : ''}> Accepting applications</label></div>
    <div class="toolbar">
      <select id="f-status"><option value="">All statuses</option>${STATUSES.map((s) => `<option ${s === appFilter.status ? 'selected' : ''}>${s}</option>`).join('')}</select>
      <input id="f-q" placeholder="Search name or App No" value="${esc(appFilter.q)}">
      <a class="btn btn-outline btn-sm" href="/apply" target="_blank"><i class="fas fa-plus"></i> Open public form</a>
    </div>
    <div class="panel"><div class="table-wrap"><table><thead><tr><th>App No</th><th>Applicant</th><th>Class</th><th>Parent</th><th>Submitted</th><th>Status</th></tr></thead><tbody id="app-rows"></tbody></table></div></div>`;
  $('#adm-open').onchange = (e) => guard(async () => {
    await api('/api/admin/settings', { method: 'PUT', body: { admissions_open: e.target.checked } });
    settings.admissions_open = e.target.checked;
    toast(e.target.checked ? 'Admissions are now open.' : 'Admissions are now closed.');
  });
  const load = () => guard(async () => {
    const rows = await api(`/api/admin/applications?status=${encodeURIComponent(appFilter.status)}&q=${encodeURIComponent(appFilter.q)}`);
    $('#app-rows').innerHTML = rows.map((a) => `<tr class="clickable" data-id="${a.id}"><td><strong>${esc(a.app_no)}</strong></td><td>${esc(a.full_name)}</td>
      <td>${esc(a.class_applying)}</td><td>${esc(a.parent_name)}<br><small style="color:var(--muted)">${esc(a.parent_phone)}</small></td>
      <td>${fmtDate(a.created_at)}</td><td>${statusBadge(a.status)}</td></tr>`).join('') || '<tr><td colspan="6" class="empty">No applications found.</td></tr>';
    main.querySelectorAll('tr[data-id]').forEach((r) => (r.onclick = () => openApplication(r.dataset.id, load)));
  });
  $('#f-status').onchange = (e) => { appFilter.status = e.target.value; load(); };
  let t; $('#f-q').oninput = (e) => { clearTimeout(t); t = setTimeout(() => { appFilter.q = e.target.value; load(); }, 250); };
  load();
};

async function openApplication(id, onChange = () => {}) {
  await guard(async () => {
    const a = await api(`/api/admin/applications/${id}`);
    const file = (f) => `/api/admin/uploads/${encodeURIComponent(f)}`;
    modal(`${a.app_no} — ${a.full_name}`, `
      <div style="display:flex;gap:20px;flex-wrap:wrap">
        ${a.passport_file ? `<a href="${file(a.passport_file)}" target="_blank"><img class="passport" src="${file(a.passport_file)}" alt="Passport"></a>` : ''}
        <dl class="kv" style="flex:1 1 300px">
          <dt>Date of birth</dt><dd>${fmtDate(a.dob)}</dd><dt>Gender</dt><dd>${esc(a.gender)}</dd>
          <dt>Nationality</dt><dd>${esc(a.nationality)}</dd><dt>State of origin</dt><dd>${esc(a.state_of_origin)}</dd>
          <dt>Class / Session</dt><dd>${esc(a.class_applying)} · ${esc(a.academic_session)}</dd>
          <dt>Previous school</dt><dd>${esc(a.previous_school)}</dd>
          <dt>Report card</dt><dd>${a.report_card_file ? `<a href="${file(a.report_card_file)}" target="_blank">View file</a>` : '—'}</dd>
        </dl>
      </div>
      <h3 style="margin:18px 0 8px;font-size:1.05rem">Parent / Guardian</h3>
      <dl class="kv"><dt>Name</dt><dd>${esc(a.parent_name)}</dd>
        <dt>Phone</dt><dd><a href="tel:${esc(a.parent_phone)}">${esc(a.parent_phone)}</a></dd>
        <dt>Email</dt><dd><a href="mailto:${esc(a.parent_email)}">${esc(a.parent_email)}</a></dd>
        <dt>Address</dt><dd>${esc(a.home_address)}</dd></dl>
      <h3 style="margin:18px 0 8px;font-size:1.05rem">Decision</h3>
      <div class="form-grid">
        <div><label>Status</label><select id="m-status">${STATUSES.map((s) => `<option ${s === a.status ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
        <div><label>Exam date</label><input id="m-exam" type="date" value="${esc(a.exam_date || '')}"></div>
        <div class="full"><label>Note shown to parent <span class="hint">(optional)</span></label><textarea id="m-note" rows="3">${esc(a.admin_note || '')}</textarea></div>
      </div>
      <div class="row-actions">
        <button class="btn btn-primary" id="m-save"><i class="fas fa-floppy-disk"></i> Save</button>
        ${a.status === 'Admitted' ? `<a class="btn btn-outline" href="/api/admissions/letter?app_no=${encodeURIComponent(a.app_no)}&dob=${encodeURIComponent(a.dob)}"><i class="fas fa-file-pdf"></i> Admission letter</a>
          <button class="btn btn-gold" id="m-enroll"><i class="fas fa-user-plus"></i> Enroll as student</button>` : ''}
        <button class="btn btn-danger" id="m-del" style="margin-left:auto"><i class="fas fa-trash"></i></button>
      </div>`, (m, close) => {
      $('#m-save', m).onclick = () => guard(async () => {
        await api(`/api/admin/applications/${a.id}`, { method: 'PATCH', body: { status: $('#m-status', m).value, exam_date: $('#m-exam', m).value, admin_note: $('#m-note', m).value } });
        toast('Application updated.'); close(); onChange(); if (location.hash === '#dashboard' || !location.hash) render('dashboard');
      });
      $('#m-del', m).onclick = () => guard(async () => {
        if (!confirm(`Delete application ${a.app_no}? This also deletes the uploaded files.`)) return;
        await api(`/api/admin/applications/${a.id}`, { method: 'DELETE' });
        toast('Application deleted.'); close(); onChange();
      });
      const en = $('#m-enroll', m);
      if (en) en.onclick = () => guard(async () => {
        const cls = prompt('Class to place the student in:', `${a.class_applying}A`);
        if (!cls) return;
        const boarding = confirm('Will this student be a boarder? (OK = Boarding, Cancel = Day)');
        const r = await api(`/api/admin/applications/${a.id}/enroll`, { method: 'POST', body: { class_name: cls, boarding } });
        close();
        modal('Student enrolled', `<p>Share these portal login details with the parent:</p>
          <dl class="kv" style="margin:14px 0"><dt>Student ID</dt><dd><span class="secret">${esc(r.student_id)}</span></dd><dt>Temporary password</dt><dd><span class="secret">${esc(r.password)}</span></dd></dl>
          <p class="hint" style="color:var(--muted)">The password is shown only once. You can reset it from the Students page.</p>`);
      });
    });
  });
}

// ----- students -----
views.students = async () => {
  main.innerHTML = `
    <div class="page-title"><h1>Students</h1><button class="btn btn-primary btn-sm" id="add-st"><i class="fas fa-plus"></i> Add student</button></div>
    <div class="toolbar"><input id="st-q" placeholder="Search name, ID or class"></div>
    <div class="panel"><div class="table-wrap"><table><thead><tr><th>Student ID</th><th>Name</th><th>Class</th><th>Type</th><th></th></tr></thead><tbody id="st-rows"></tbody></table></div></div>`;
  const load = (q = '') => guard(async () => {
    const rows = await api(`/api/admin/students?q=${encodeURIComponent(q)}`);
    $('#st-rows').innerHTML = rows.map((s) => `<tr><td><strong>${esc(s.student_id)}</strong></td><td>${esc(s.full_name)}</td><td>${esc(s.class_name)}</td>
      <td>${s.boarding ? 'Boarding' : 'Day'}</td><td style="white-space:nowrap">
      <button class="link-btn" data-edit="${s.id}">Edit</button> · <button class="link-btn" data-reset="${s.id}">Reset password</button> ·
      <button class="link-btn danger" data-del="${s.id}">Delete</button></td></tr>`).join('') || '<tr><td colspan="5" class="empty">No students found.</td></tr>';
    main.querySelectorAll('[data-edit]').forEach((b) => (b.onclick = () => studentForm(rows.find((s) => s.id == b.dataset.edit), load)));
    main.querySelectorAll('[data-reset]').forEach((b) => (b.onclick = () => guard(async () => {
      if (!confirm('Generate a new portal password for this student?')) return;
      const r = await api(`/api/admin/students/${b.dataset.reset}/reset-password`, { method: 'POST' });
      modal('New password', `<p>New portal password: <span class="secret">${esc(r.password)}</span></p><p style="color:var(--muted);margin-top:8px">Shown only once.</p>`);
    })));
    main.querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => guard(async () => {
      if (!confirm('Delete this student? Their payments and results will also be deleted.')) return;
      await api(`/api/admin/students/${b.dataset.del}`, { method: 'DELETE' }); toast('Student deleted.'); load();
    })));
  });
  $('#add-st').onclick = () => studentForm(null, load);
  let t; $('#st-q').oninput = (e) => { clearTimeout(t); t = setTimeout(() => load(e.target.value), 250); };
  load();
};

function studentForm(st, onDone) {
  modal(st ? `Edit ${st.student_id}` : 'Add student', `
    <form id="st-form"><div class="form-grid">
      <div class="full"><label>Full name</label><input name="full_name" required value="${esc(st?.full_name || '')}"></div>
      ${st ? '' : '<div><label>Student ID <span class="hint">(leave blank to auto-generate)</span></label><input name="student_id" placeholder="OAK/26/0001"></div>'}
      <div><label>Class</label><input name="class_name" required placeholder="e.g. JSS 1A" value="${esc(st?.class_name || '')}"></div>
      <div><label>Parent email <span class="hint">(for payment receipts)</span></label><input name="parent_email" type="email" value="${esc(st?.parent_email || '')}"></div>
      <div><label>Type</label><select name="boarding"><option value="">Day</option><option value="1" ${st?.boarding ? 'selected' : ''}>Boarding</option></select></div>
      ${st ? '' : '<div class="full"><label>Portal password <span class="hint">(leave blank to generate one)</span></label><input name="password" type="text" autocomplete="off"></div>'}
    </div><div class="row-actions"><button class="btn btn-primary" type="submit">Save</button></div></form>`, (m, close) => {
    $('#st-form', m).onsubmit = (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(e.target));
      body.boarding = body.boarding === '1';
      guard(async () => {
        if (st) { await api(`/api/admin/students/${st.id}`, { method: 'PATCH', body }); toast('Student updated.'); close(); }
        else {
          const r = await api('/api/admin/students', { method: 'POST', body });
          close();
          modal('Student added', `<dl class="kv"><dt>Student ID</dt><dd><span class="secret">${esc(r.student_id)}</span></dd><dt>Portal password</dt><dd><span class="secret">${esc(r.password)}</span></dd></dl><p style="color:var(--muted);margin-top:10px">Share with the parent. The password is shown only once.</p>`);
        }
        onDone();
      });
    };
  });
}

// ----- fees -----
views.fees = async () => {
  const items = await api('/api/admin/fee-items');
  main.innerHTML = `
    <div class="page-title"><h1>Fees &amp; Payments</h1><button class="btn btn-primary btn-sm" id="manual"><i class="fas fa-plus"></i> Record offline payment</button></div>
    <div class="grid-2">
      <div class="panel"><h3>Fee schedule (per term)</h3>
        <div class="table-wrap"><table><thead><tr><th>Item</th><th>Amount (₦)</th><th>Boarders only</th><th></th></tr></thead><tbody id="fee-rows"></tbody></table></div>
        <div class="row-actions" style="margin-top:12px"><button class="btn btn-outline btn-sm" id="fee-add"><i class="fas fa-plus"></i> Add item</button><button class="btn btn-primary btn-sm" id="fee-save">Save schedule</button></div>
      </div>
      <div class="panel"><h3>Balances</h3>
        <div class="toolbar"><select id="b-term">${termOpts(settings.current_term)}</select><select id="b-session">${sessionOptions(settings.current_session)}</select></div>
        <div class="table-wrap" style="max-height:360px;overflow-y:auto"><table><thead><tr><th>Student</th><th class="num">Due</th><th class="num">Paid</th><th class="num">Owing</th></tr></thead><tbody id="bal-rows"></tbody></table></div>
      </div>
    </div>
    <div class="panel" style="margin-top:20px"><h3>Transactions</h3>
      <div class="toolbar">
        <select id="p-status"><option value="">All statuses</option><option value="success">Successful</option><option value="pending">Pending</option><option value="failed">Failed</option></select>
        <select id="p-term"><option value="">All terms</option>${termOpts('')}</select>
        <input id="p-q" placeholder="Search reference, name or ID">
      </div>
      <div class="table-wrap"><table><thead><tr><th>Date</th><th>Reference</th><th>Student</th><th>Term</th><th>Channel</th><th class="num">Amount</th><th>Status</th></tr></thead><tbody id="pay-rows"></tbody></table></div>
    </div>`;

  let fees = items.map((i) => ({ ...i }));
  const drawFees = () => {
    $('#fee-rows').innerHTML = fees.map((f, i) => `<tr><td><input data-i="${i}" data-k="name" value="${esc(f.name)}"></td>
      <td><input data-i="${i}" data-k="amount" type="number" min="0" value="${f.amount}" style="width:130px"></td>
      <td><input data-i="${i}" data-k="boarding_only" type="checkbox" style="width:auto" ${f.boarding_only ? 'checked' : ''}></td>
      <td><button class="link-btn danger" data-rm="${i}">Remove</button></td></tr>`).join('');
    $('#fee-rows').querySelectorAll('input').forEach((inp) => (inp.oninput = () => {
      const f = fees[inp.dataset.i];
      f[inp.dataset.k] = inp.type === 'checkbox' ? inp.checked : inp.dataset.k === 'amount' ? Number(inp.value) : inp.value;
    }));
    $('#fee-rows').querySelectorAll('[data-rm]').forEach((b) => (b.onclick = () => { fees.splice(b.dataset.rm, 1); drawFees(); }));
  };
  drawFees();
  $('#fee-add').onclick = () => { fees.push({ name: '', amount: 0, boarding_only: 0 }); drawFees(); };
  $('#fee-save').onclick = () => guard(async () => { await api('/api/admin/fee-items', { method: 'PUT', body: { items: fees } }); toast('Fee schedule saved.'); loadBal(); });

  const loadBal = () => guard(async () => {
    const rows = await api(`/api/admin/fee-status?term=${encodeURIComponent($('#b-term').value)}&session=${encodeURIComponent($('#b-session').value)}`);
    $('#bal-rows').innerHTML = rows.map((r) => `<tr><td>${esc(r.full_name)}<br><small style="color:var(--muted)">${esc(r.student_id)} · ${esc(r.class_name)}</small></td>
      <td class="num">${naira(r.due)}</td><td class="num">${naira(r.paid)}</td><td class="num" style="color:${r.outstanding ? 'var(--bad)' : 'var(--ok)'}">${naira(r.outstanding)}</td></tr>`).join('') || '<tr><td colspan="4" class="empty">No students.</td></tr>';
  });
  $('#b-term').onchange = loadBal; $('#b-session').onchange = loadBal;

  const loadPay = () => guard(async () => {
    const q = new URLSearchParams({ status: $('#p-status').value, term: $('#p-term').value, q: $('#p-q').value });
    const rows = await api(`/api/admin/payments?${q}`);
    $('#pay-rows').innerHTML = rows.map((p) => `<tr><td>${fmtDate(p.paid_at || p.created_at)}</td>
      <td>${p.status === 'success' ? `<a href="/receipt?ref=${encodeURIComponent(p.reference)}" target="_blank"><code>${esc(p.reference)}</code></a>` : `<code>${esc(p.reference)}</code>`}</td>
      <td>${esc(p.full_name)}<br><small style="color:var(--muted)">${esc(p.student_id)}</small></td><td>${esc(p.term)}<br><small style="color:var(--muted)">${esc(p.academic_session)}</small></td>
      <td style="text-transform:capitalize">${esc(p.channel)}</td><td class="num">${naira(p.amount)}</td><td>${statusBadge(p.status)}</td></tr>`).join('') || '<tr><td colspan="7" class="empty">No transactions.</td></tr>';
  });
  $('#p-status').onchange = loadPay; $('#p-term').onchange = loadPay;
  let t; $('#p-q').oninput = () => { clearTimeout(t); t = setTimeout(loadPay, 250); };

  $('#manual').onclick = () => modal('Record offline payment', `
    <form id="mp"><div class="form-grid">
      <div><label>Student ID</label><input name="student_id" required placeholder="OAK/24/0108"></div>
      <div><label>Amount (₦)</label><input name="amount" type="number" min="1" required></div>
      <div><label>Term</label><select name="term">${termOpts(settings.current_term)}</select></div>
      <div><label>Session</label><select name="session">${sessionOptions(settings.current_session)}</select></div>
      <div><label>Channel</label><select name="channel"><option value="bank transfer">Bank transfer</option><option value="cash">Cash</option><option value="pos">POS</option></select></div>
      <div><label>Note</label><input name="note" placeholder="e.g. teller number"></div>
    </div><div class="row-actions"><button class="btn btn-primary" type="submit">Record payment</button></div></form>`, (m, close) => {
    $('#mp', m).onsubmit = (e) => {
      e.preventDefault();
      guard(async () => {
        const r = await api('/api/admin/payments/manual', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) });
        toast(`Payment recorded: ${r.reference}`); close(); loadPay(); loadBal();
      });
    };
  });
  loadBal(); loadPay();
};

// ----- results -----
const DEFAULT_SUBJECTS = {
  JSS: ['Mathematics', 'English Language', 'Basic Science & Technology', 'Business Studies', 'Civic Education', 'Computer Studies', 'French'],
  SS: ['English Language', 'Mathematics', 'Civic Education'],
};
views.results = async () => {
  main.innerHTML = `
    <div class="page-title"><h1>Results Entry</h1></div>
    <div class="panel"><div class="toolbar">
      <div><label>Student ID</label><input id="r-sid" placeholder="OAK/24/0108" list="r-students"></div>
      <div><label>Term</label><select id="r-term">${termOpts(settings.current_term)}</select></div>
      <div><label>Session</label><select id="r-session">${sessionOptions(settings.current_session)}</select></div>
      <button class="btn btn-primary btn-sm" id="r-load">Load</button>
    </div><datalist id="r-students"></datalist></div>
    <div id="r-editor"></div>`;
  api('/api/admin/students').then((rows) => {
    $('#r-students').innerHTML = rows.map((s) => `<option value="${esc(s.student_id)}">${esc(s.full_name)} · ${esc(s.class_name)}</option>`).join('');
  }).catch(() => {});
  $('#r-load').onclick = () => guard(loadResults);
  $('#r-sid').addEventListener('keydown', (e) => { if (e.key === 'Enter') guard(loadResults); });
};

async function loadResults() {
  const sid = $('#r-sid').value.trim(); const term = $('#r-term').value; const session = $('#r-session').value;
  if (!sid) return toast('Enter a Student ID.', 'error');
  const d = await api(`/api/admin/results?student_id=${encodeURIComponent(sid)}&term=${encodeURIComponent(term)}&session=${encodeURIComponent(session)}`);
  let rows = d.rows.length ? d.rows : (DEFAULT_SUBJECTS[d.student.class_name.startsWith('JSS') ? 'JSS' : 'SS']).map((s) => ({ subject: s, ca: 0, exam: 0 }));
  const ed = $('#r-editor');
  const draw = () => {
    ed.innerHTML = `<div class="panel" style="margin-top:20px">
      <h3>${esc(d.student.full_name)} · ${esc(d.student.class_name)} <small style="color:var(--muted);font-family:'DM Sans'">${esc(term)}, ${esc(session)}</small></h3>
      ${d.rows.length ? '' : '<div class="alert alert-info">No scores saved yet for this term. Default subjects have been filled in — edit as needed.</div>'}
      <div class="table-wrap"><table class="score-table"><thead><tr><th>Subject</th><th>CA (0–40)</th><th>Exam (0–60)</th><th class="num">Total</th><th></th></tr></thead><tbody>
      ${rows.map((r, i) => `<tr><td><input data-i="${i}" data-k="subject" value="${esc(r.subject)}"></td>
        <td><input data-i="${i}" data-k="ca" type="number" min="0" max="40" value="${r.ca}" class="inline-input"></td>
        <td><input data-i="${i}" data-k="exam" type="number" min="0" max="60" value="${r.exam}" class="inline-input"></td>
        <td class="num" data-total="${i}"><strong>${Number(r.ca) + Number(r.exam)}</strong></td>
        <td><button class="link-btn danger" data-rm="${i}">Remove</button></td></tr>`).join('')}
      </tbody></table></div>
      <button class="btn btn-outline btn-sm" id="r-add" style="margin-top:10px"><i class="fas fa-plus"></i> Add subject</button>
      <div class="form-grid" style="margin-top:18px">
        <div><label>Attendance</label><input id="r-att" placeholder="e.g. 112 / 118" value="${esc(d.meta.attendance || '')}"></div>
        <div><label>Visibility</label><select id="r-pub"><option value="1">Published (students can check)</option><option value="0" ${d.meta.published === 0 ? 'selected' : ''}>Hidden (draft)</option></select></div>
        <div class="full"><label>Class teacher's comment</label><textarea id="r-tc" rows="2">${esc(d.meta.teacher_comment || '')}</textarea></div>
        <div class="full"><label>Principal's comment</label><textarea id="r-pc" rows="2">${esc(d.meta.principal_comment || '')}</textarea></div>
      </div>
      <div class="row-actions"><button class="btn btn-primary" id="r-save"><i class="fas fa-floppy-disk"></i> Save results</button></div>
    </div>`;
    ed.querySelectorAll('input[data-i]').forEach((inp) => (inp.oninput = () => {
      const r = rows[inp.dataset.i];
      r[inp.dataset.k] = inp.dataset.k === 'subject' ? inp.value : Number(inp.value);
      const cell = ed.querySelector(`[data-total="${inp.dataset.i}"]`);
      if (cell) cell.innerHTML = `<strong>${Number(r.ca) + Number(r.exam)}</strong>`;
    }));
    ed.querySelectorAll('[data-rm]').forEach((b) => (b.onclick = () => { rows.splice(b.dataset.rm, 1); draw(); }));
    $('#r-add').onclick = () => { rows.push({ subject: '', ca: 0, exam: 0 }); draw(); };
    $('#r-save').onclick = () => guard(async () => {
      await api('/api/admin/results', { method: 'PUT', body: { student_id: d.student.student_id, term, session, rows,
        meta: { attendance: $('#r-att').value, teacher_comment: $('#r-tc').value, principal_comment: $('#r-pc').value, published: $('#r-pub').value === '1' } } });
      toast('Results saved.');
      d.rows = rows;
    });
  };
  draw();
}

// ----- pins -----
views.pins = async () => {
  main.innerHTML = `
    <div class="page-title"><h1>Result PINs</h1></div>
    <div class="panel"><h3>Generate scratch card PINs</h3>
      <div class="toolbar">
        <div><label>Term</label><select id="g-term">${termOpts(settings.current_term)}</select></div>
        <div><label>Session</label><select id="g-session">${sessionOptions(settings.current_session)}</select></div>
        <div><label>How many</label><input id="g-count" type="number" min="1" max="500" value="20" style="min-width:100px"></div>
        <div><label>Uses per PIN</label><input id="g-max" type="number" min="1" max="20" value="5" style="min-width:100px"></div>
        <button class="btn btn-primary btn-sm" id="g-go">Generate</button>
      </div>
      <p style="color:var(--muted);font-size:.9rem">Each PIN locks to the first student who uses it, and only works for the term and session it was generated for.</p>
    </div>
    <div class="panel"><div class="toolbar">
        <select id="pf-term"><option value="">All terms</option>${termOpts(settings.current_term)}</select>
        <select id="pf-session"><option value="">All sessions</option>${sessionOptions(settings.current_session)}</select>
        <button class="btn btn-outline btn-sm" id="pf-csv"><i class="fas fa-download"></i> Download CSV</button>
      </div>
      <div class="table-wrap"><table><thead><tr><th>PIN</th><th>Term</th><th>Session</th><th>Used by</th><th class="num">Uses</th><th></th></tr></thead><tbody id="pin-rows"></tbody></table></div>
    </div>`;
  let current = [];
  const load = () => guard(async () => {
    current = await api(`/api/admin/pins?term=${encodeURIComponent($('#pf-term').value)}&session=${encodeURIComponent($('#pf-session').value)}`);
    $('#pin-rows').innerHTML = current.map((p) => `<tr><td><code>${esc(p.pin)}</code></td><td>${esc(p.term)}</td><td>${esc(p.academic_session)}</td>
      <td>${esc(p.student_id || '—')}</td><td class="num">${p.uses} / ${p.max_uses}</td><td><button class="link-btn danger" data-del="${p.id}">Delete</button></td></tr>`).join('') || '<tr><td colspan="6" class="empty">No PINs.</td></tr>';
    main.querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => guard(async () => {
      if (!confirm('Delete this PIN?')) return;
      await api(`/api/admin/pins/${b.dataset.del}`, { method: 'DELETE' }); load();
    })));
  });
  $('#pf-term').onchange = load; $('#pf-session').onchange = load;
  $('#g-go').onclick = () => guard(async () => {
    const r = await api('/api/admin/pins/generate', { method: 'POST', body: { term: $('#g-term').value, session: $('#g-session').value, count: Number($('#g-count').value), max_uses: Number($('#g-max').value) } });
    toast(`${r.pins.length} PINs generated.`); load();
  });
  $('#pf-csv').onclick = () => {
    const csv = ['PIN,Term,Session,Used By,Uses,Max Uses', ...current.map((p) => [p.pin, p.term, p.academic_session, p.student_id || '', p.uses, p.max_uses].join(','))].join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = 'oakridge-result-pins.csv'; a.click();
  };
  load();
};

// ----- news -----
views.news = async () => {
  const items = await api('/api/admin/news');
  main.innerHTML = `
    <div class="page-title"><h1>News &amp; Announcements</h1><button class="btn btn-primary btn-sm" id="n-add"><i class="fas fa-plus"></i> New post</button></div>
    <div class="panel"><div class="table-wrap"><table><thead><tr><th>Date</th><th>Title</th><th>Visibility</th><th></th></tr></thead><tbody>
      ${items.map((n) => `<tr><td style="white-space:nowrap">${fmtDate(n.published_on)}</td><td><strong>${esc(n.title)}</strong><br><small style="color:var(--muted)">${esc(n.body.slice(0, 110))}${n.body.length > 110 ? '…' : ''}</small></td>
        <td>${n.is_published ? '<span class="badge badge-success">Published</span>' : '<span class="badge badge-pending">Draft</span>'}</td>
        <td style="white-space:nowrap"><button class="link-btn" data-edit="${n.id}">Edit</button> · <button class="link-btn danger" data-del="${n.id}">Delete</button></td></tr>`).join('') || '<tr><td colspan="4" class="empty">No posts yet.</td></tr>'}
    </tbody></table></div></div>`;
  const form = (n) => modal(n ? 'Edit post' : 'New post', `
    <form id="nf"><div class="form-grid">
      <div class="full"><label>Title</label><input name="title" required value="${esc(n?.title || '')}"></div>
      <div><label>Date</label><input name="published_on" type="date" value="${esc(n?.published_on || new Date().toISOString().slice(0, 10))}"></div>
      <div><label>Visibility</label><select name="is_published"><option value="1">Published</option><option value="0" ${n && !n.is_published ? 'selected' : ''}>Draft</option></select></div>
      <div class="full"><label>Body</label><textarea name="body" rows="6" required>${esc(n?.body || '')}</textarea></div>
    </div><div class="row-actions"><button class="btn btn-primary" type="submit">Save</button></div></form>`, (m, close) => {
    $('#nf', m).onsubmit = (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(e.target));
      body.is_published = body.is_published === '1';
      guard(async () => {
        await api(n ? `/api/admin/news/${n.id}` : '/api/admin/news', { method: n ? 'PUT' : 'POST', body });
        toast('Post saved.'); close(); views.news();
      });
    };
  });
  $('#n-add').onclick = () => form(null);
  main.querySelectorAll('[data-edit]').forEach((b) => (b.onclick = () => form(items.find((n) => n.id == b.dataset.edit))));
  main.querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => guard(async () => {
    if (!confirm('Delete this post?')) return;
    await api(`/api/admin/news/${b.dataset.del}`, { method: 'DELETE' }); toast('Post deleted.'); views.news();
  })));
};

// ----- settings -----
views.settings = async () => {
  const admins = await api('/api/admin/admins');
  main.innerHTML = `
    <div class="page-title"><h1>Settings</h1></div>
    <div class="grid-2">
      <div class="panel"><h3>Academic calendar</h3>
        <div class="form-grid">
          <div><label>Current session</label><input id="s-session" value="${esc(settings.current_session)}" placeholder="2026/2027"></div>
          <div><label>Current term</label><select id="s-term">${termOpts(settings.current_term)}</select></div>
        </div>
        <div class="row-actions"><button class="btn btn-primary btn-sm" id="s-save">Save</button></div>
      </div>
      <div class="panel"><h3>Change your password</h3>
        ${me.must_change ? '<div class="alert alert-warn">Please replace the default password.</div>' : ''}
        <form id="pw"><div class="form-grid">
          <div class="full"><label>Current password</label><input name="current" type="password" required autocomplete="current-password"></div>
          <div><label>New password</label><input name="next" type="password" minlength="8" required autocomplete="new-password"></div>
          <div><label>Confirm new password</label><input name="confirm" type="password" minlength="8" required autocomplete="new-password"></div>
        </div><div class="row-actions"><button class="btn btn-primary btn-sm" type="submit">Update password</button></div></form>
      </div>
    </div>
    <div class="grid-2" style="margin-top:20px">
      <div class="panel"><h3>School contact details</h3>
        <p style="color:var(--muted);font-size:.9rem;margin-bottom:12px">Shown in the website footer and on admission letters.</p>
        <div class="form-grid">
          <div class="full"><label>Address</label><input id="c-address" value="${esc(settings.school_address || '')}" placeholder="Street, city, state"></div>
          <div><label>Phone</label><input id="c-phone" value="${esc(settings.school_phone || '')}" placeholder="+234…"></div>
          <div><label>Email</label><input id="c-email" type="email" value="${esc(settings.school_email || '')}" placeholder="info@school.edu.ng"></div>
          <div class="full"><label>WhatsApp number <span class="hint">(optional, with country code)</span></label><input id="c-wa" value="${esc(settings.school_whatsapp || '')}" placeholder="2348012345678"></div>
        </div>
        <div class="row-actions"><button class="btn btn-primary btn-sm" id="c-save">Save contact details</button></div>
      </div>
      <div class="panel"><h3>Backup</h3>
        <p style="color:var(--muted);font-size:.9rem">Download a full copy of the school's records: applications, students, payments, results, PINs and news. Keep a copy somewhere safe at least once a week.</p>
        <div class="row-actions"><a class="btn btn-outline btn-sm" href="/api/admin/backup"><i class="fas fa-download"></i> Download backup</a></div>
        <p style="color:var(--muted);font-size:.85rem;margin-top:10px">Uploaded passport photos and report cards are stored separately on the server; your hosting provider's disk backups cover those.</p>
      </div>
    </div>
    <div class="panel" style="margin-top:20px"><h3>Administrators</h3>
      <div class="table-wrap"><table><thead><tr><th>Username</th><th>Name</th><th>Added</th><th></th></tr></thead><tbody>
        ${admins.map((a) => `<tr><td><strong>${esc(a.username)}</strong></td><td>${esc(a.name)}</td><td>${fmtDate(a.created_at)}</td>
          <td>${a.id === me.id ? '<span class="badge badge-success">You</span>' : `<button class="link-btn danger" data-del="${a.id}">Remove</button>`}</td></tr>`).join('')}
      </tbody></table></div>
      <form id="add-admin" style="margin-top:16px"><div class="toolbar">
        <div><label>Username</label><input name="username" required></div>
        <div><label>Full name</label><input name="name" required></div>
        <div><label>Temporary password</label><input name="password" type="text" minlength="8" required autocomplete="off"></div>
        <button class="btn btn-outline btn-sm" type="submit"><i class="fas fa-user-plus"></i> Add admin</button>
      </div></form>
    </div>`;
  $('#s-save').onclick = () => guard(async () => {
    await api('/api/admin/settings', { method: 'PUT', body: { current_session: $('#s-session').value.trim(), current_term: $('#s-term').value } });
    settings = await api('/api/admin/settings'); toast('Settings saved.');
  });
  $('#c-save').onclick = () => guard(async () => {
    await api('/api/admin/settings', { method: 'PUT', body: { school_address: $('#c-address').value, school_phone: $('#c-phone').value, school_email: $('#c-email').value.trim(), school_whatsapp: $('#c-wa').value } });
    settings = await api('/api/admin/settings'); toast('Contact details saved.');
  });
  $('#pw').onsubmit = (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    if (f.next !== f.confirm) return toast('New passwords do not match.', 'error');
    guard(async () => {
      await api('/api/admin/change-password', { method: 'POST', body: f });
      me.must_change = 0; e.target.reset(); toast('Password updated.'); views.settings();
    });
  };
  $('#add-admin').onsubmit = (e) => {
    e.preventDefault();
    guard(async () => { await api('/api/admin/admins', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); toast('Administrator added.'); views.settings(); });
  };
  main.querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => guard(async () => {
    if (!confirm('Remove this administrator?')) return;
    await api(`/api/admin/admins/${b.dataset.del}`, { method: 'DELETE' }); views.settings();
  })));
};

boot();
