// Achievers College staff panel
const root = $('#root');
let me = null;
let main = null;
const STATUSES = ['present', 'late', 'absent', 'excused', 'sick'];
const has = (...roles) => me && (me.roles.includes('admin') || roles.some((r) => me.roles.includes(r)));
const isClassTeacher = () => me.classes.some((c) => c.is_class_teacher) || has('admin');
const guard = async (fn) => { try { await fn(); } catch (e) { if (e.status === 401) { me = null; return renderLogin(); } toast(e.message, 'error'); } };
const classOptions = (list, sel) => list.map((c) => `<option value="${c.id}" ${String(c.id) === String(sel) ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
const termOptions = (sel) => me.terms.map((t) => `<option ${t === sel ? 'selected' : ''}>${t}</option>`).join('');
const pref = { get: (k) => { try { return sessionStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { sessionStorage.setItem(k, v); } catch (e) { /* ignore */ } } };

function nav() {
  return [
    ['dashboard', 'Dashboard', true],
    ['attendance', 'Attendance', me.classes.length > 0],
    ['scores', 'Scores', has('subject_teacher', 'exams_officer')],
    ['reports', 'Report cards', has('class_teacher', 'principal', 'exams_officer') || isClassTeacher()],
    ['messages', 'Messages', true],
    ['pupils', 'Pupils', has('front_desk', 'principal', 'exams_officer') || me.classes.length > 0],
    ['parents', 'Parents', has('front_desk')],
    ['classes', 'Classes & subjects', has('admin')],
    ['staff', 'Staff', has('admin')],
    ['settings', 'School settings', has('admin', 'principal')],
  ].filter((x) => x[2]);
}

// ---------- auth ----------
function renderLogin() {
  root.innerHTML = `<div class="login-wrap"><form class="card stack" id="login">
    <div class="login-head"><img src="/img/logo-256.png" alt=""><div><h1 style="font-size:1.4rem">Staff Panel</h1><p class="muted small">Achievers College</p></div></div>
    <div><label for="u">Username</label><input id="u" autocomplete="username" required></div>
    <div><label for="p">Password</label><input id="p" type="password" autocomplete="current-password" required></div>
    <div id="lmsg" hidden></div><button class="btn btn-block" type="submit">Sign in</button>
    <p class="small muted">Forgot your password? Ask the school administrator to reset it. <a href="/">Back to website</a></p></form></div>`;
  $('#login').onsubmit = async (e) => {
    e.preventDefault();
    try { await api('/api/staff/login', { method: 'POST', body: { username: $('#u').value, password: $('#p').value } }); boot(); } catch (err) { showMsg($('#lmsg'), err.message); }
  };
}

async function boot() {
  try { me = await api('/api/staff/me'); } catch (e) { return renderLogin(); }
  if (me.must_change) return firstPassword();
  route();
}

function firstPassword() {
  root.innerHTML = `<div class="login-wrap"><form class="card stack" id="fp"><h1 style="font-size:1.35rem">Choose your password</h1>
    <p class="muted">Welcome, ${esc(me.name)}. Please replace the temporary password before you continue.</p>
    <div><label for="c">Temporary password</label><input id="c" type="password" autocomplete="current-password" required></div>
    <div><label for="n">New password <span class="hint">(at least 8 characters)</span></label><input id="n" type="password" autocomplete="new-password" required></div>
    <div><label for="n2">Type it again</label><input id="n2" type="password" autocomplete="new-password" required></div>
    <div id="fmsg" hidden></div><button class="btn btn-block" type="submit">Save and continue</button></form></div>`;
  $('#fp').onsubmit = async (e) => {
    e.preventDefault();
    if ($('#n').value !== $('#n2').value) return showMsg($('#fmsg'), 'The two new passwords are different.');
    try { await api('/api/staff/change-password', { method: 'POST', body: { current: $('#c').value, next: $('#n').value } }); boot(); } catch (err) { showMsg($('#fmsg'), err.message); }
  };
}

function shell(active) {
  root.innerHTML = `<div class="topbar"><button id="open" type="button" aria-label="Open menu">Menu</button><b>Achievers Staff</b></div>
    <div class="shell"><aside class="side" id="side">
      <a class="brand" href="/staff/"><img src="/img/logo-256.png" alt=""><span><b>Achievers College</b><small>Staff panel</small></span></a>
      ${nav().map(([k, l]) => `<a class="nav ${k === active ? 'active' : ''}" href="#${k}" ${k === active ? 'aria-current="page"' : ''}>${l}${k === 'messages' ? '<span class="count" id="msg-count" hidden></span>' : ''}</a>`).join('')}
      <div class="who"><b>${esc(me.name)}</b><span>${me.roles.map((r) => esc(me.role_names[r])).join(', ')}</span>
        <button id="cpw" type="button">Change password</button><a href="/" target="_blank" rel="noopener">View website</a><button id="out" type="button">Sign out</button></div>
    </aside><main class="main" id="main"><p class="empty">Loading…</p></main></div>`;
  $('#open').onclick = () => $('#side').classList.toggle('open');
  $('#side').addEventListener('click', (e) => { if (e.target.closest('a.nav')) $('#side').classList.remove('open'); });
  $('#out').onclick = async () => { await api('/api/staff/logout', { method: 'POST' }).catch(() => {}); me = null; location.hash = ''; renderLogin(); };
  $('#cpw').onclick = changePassword;
  main = $('#main');
  api('/api/staff/dashboard').then((d) => { const c = $('#msg-count'); if (c && d.totals.unread_messages) { c.textContent = d.totals.unread_messages; c.hidden = false; } }).catch(() => {});
}

function changePassword() {
  modal('Change password', `<form class="stack" id="cp"><div><label for="cp1">Current password</label><input id="cp1" type="password" required></div>
    <div><label for="cp2">New password <span class="hint">(at least 8 characters)</span></label><input id="cp2" type="password" required></div>
    <div id="cpm" hidden></div><button class="btn" type="submit">Save</button></form>`, {
    onMount: (m, close) => { $('#cp', m).onsubmit = async (e) => { e.preventDefault(); try { await api('/api/staff/change-password', { method: 'POST', body: { current: $('#cp1', m).value, next: $('#cp2', m).value } }); close(); toast('Password changed.'); } catch (err) { showMsg($('#cpm', m), err.message); } }; },
  });
}

function head(title, sub = '', actions = '') {
  return `<div class="page-head"><div><h1>${title}</h1>${sub ? `<p>${sub}</p>` : ''}</div><div class="row">${actions}</div></div>`;
}

function credentials(title, items, note) {
  modal(title, `<p>${note}</p><div class="table-wrap" style="margin-top:12px"><table><thead><tr><th>Name</th><th>Login</th><th>Temporary password</th></tr></thead><tbody>
    ${items.map((i) => `<tr><td>${esc(i.name)}</td><td>${esc(i.login)}</td><td><span class="secret">${esc(i.password)}</span></td></tr>`).join('')}</tbody></table></div>
    <p class="small muted" style="margin-top:10px">These passwords are shown only once. They'll be asked to choose their own password the first time they log in.</p>
    <div class="row" style="margin-top:12px"><button class="btn btn-ghost btn-sm" id="copy" type="button">Copy all</button></div>`, {
    onMount: (m) => {
      $('#copy', m).onclick = () => {
        const text = items.map((i) => `${i.name}: ${i.login} / ${i.password}`).join('\n');
        navigator.clipboard.writeText(text).then(() => toast('Copied.')).catch(() => toast('Select the table and copy it.', 'error'));
      };
    },
  });
}

// ---------- views ----------
const views = {};

views.dashboard = async () => {
  const d = await api('/api/staff/dashboard');
  const myClasses = me.classes.filter((c) => c.is_class_teacher);
  main.innerHTML = head(`Good ${new Date().getHours() < 12 ? 'morning' : new Date().getHours() < 17 ? 'afternoon' : 'evening'}, ${esc(me.name.split(' ').slice(-1)[0])}`, `${esc(d.term)}, ${esc(d.session)} · ${fmtDate(d.today, { weekday: 'long', day: 'numeric', month: 'long' })}`)
    + (me.must_change ? '' : '')
    + `${has('admin') && !d.whatsapp ? '<div class="alert alert-info" style="margin-bottom:16px">Parents get alerts inside the portal. WhatsApp alerts start once the school\'s WhatsApp Business account is connected (see the README).</div>' : ''}
    <div class="tiles">
      <div class="tile"><b>${d.totals.students}</b><span>Pupils</span></div>
      <div class="tile"><b>${d.totals.parents}</b><span>Parent accounts</span></div>
      <div class="tile"><b>${d.classes.filter((c) => c.marked).length}/${d.classes.length}</b><span>Classes marked today</span></div>
      <div class="tile"><b>${d.totals.unread_messages}</b><span>Unread conversations</span></div>
    </div>
    ${myClasses.length ? `<div class="card" style="margin-bottom:16px"><h2>Your class${myClasses.length > 1 ? 'es' : ''}</h2><div class="row" style="margin-top:10px">${myClasses.map((c) => {
      const info = d.classes.find((x) => x.id === c.id) || {};
      return `<a class="btn ${info.marked ? 'btn-ghost' : 'btn-gold'}" href="#attendance" data-class="${c.id}">${info.marked ? `${esc(c.name)}: attendance done ✓` : `Mark ${esc(c.name)} attendance`}</a>`;
    }).join('')}</div></div>` : ''}
    <div class="card"><h2>Today, class by class</h2><div class="table-wrap" style="margin-top:8px"><table><thead><tr><th>Class</th><th>Class teacher</th><th class="num">Pupils</th><th>Attendance today</th><th>${esc(d.term)} results</th></tr></thead><tbody>
      ${d.classes.map((c) => `<tr><td><strong>${esc(c.name)}</strong></td><td>${esc(c.class_teacher || '—')}</td><td class="num">${c.students}</td>
        <td>${c.marked ? `<span class="chip s-present">Marked</span>${c.not_present ? ` <span class="small muted">${c.not_present} not present</span>` : ''}` : (c.students ? '<span class="chip s-late">Not yet</span>' : '<span class="muted small">No pupils</span>')}</td>
        <td>${c.published ? '<span class="chip s-published">Published</span>' : '<span class="chip s-draft">Not published</span>'}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">No classes assigned to you yet. Ask the administrator.</td></tr>'}
    </tbody></table></div></div>`;
  $$('[data-class]', main).forEach((a) => (a.onclick = () => pref.set('att-class', a.dataset.class)));
};

// ----- attendance -----
views.attendance = async () => {
  const classes = me.classes;
  const cls = pref.get('att-class') && classes.some((c) => String(c.id) === pref.get('att-class')) ? pref.get('att-class') : (classes.find((c) => c.is_class_teacher) || classes[0]).id;
  const date = pref.get('att-date') || todayISO();
  main.innerHTML = head('Attendance', 'Mark each pupil once a day. Parents get an alert when their child is late, absent, excused or sick.')
    + `<div class="card"><div class="toolbar"><div><label for="a-class">Class</label><select id="a-class">${classOptions(classes, cls)}</select></div>
      <div><label for="a-date">Date</label><input id="a-date" type="date" value="${date}" max="${todayISO()}"></div>
      <div style="min-width:0"><button class="btn btn-ghost" id="a-sum" type="button">Term summary</button></div></div><div id="a-body"></div></div>`;
  const load = () => guard(async () => {
    pref.set('att-class', $('#a-class').value); pref.set('att-date', $('#a-date').value);
    const d = await api(`/api/staff/attendance?class_id=${$('#a-class').value}&date=${$('#a-date').value}`);
    const marks = Object.fromEntries(d.students.map((s) => [s.id, s.status || 'present']));
    const notes = Object.fromEntries(d.students.map((s) => [s.id, s.note || '']));
    const body = $('#a-body');
    if (!d.students.length) { body.innerHTML = '<p class="empty">No pupils in this class yet.</p>'; return; }
    body.innerHTML = `${d.marked ? '<div class="alert alert-ok" style="margin-bottom:12px">Attendance for this day has been saved. You can still make changes.</div>' : '<div class="alert alert-info" style="margin-bottom:12px">Everyone starts as Present. Tap a different status for anyone who isn\'t.</div>'}
      ${d.can_edit ? '' : '<div class="alert alert-warn" style="margin-bottom:12px">Only the class teacher can mark attendance for this class. You can view it.</div>'}
      <div class="att-grid">${d.students.map((s) => `<div class="att-row" data-id="${s.id}"><div class="nm"><b>${esc(s.surname)} ${esc(s.other_names)}</b><span>${esc(s.admission_no)}</span></div>
        <div class="seg" role="group" aria-label="Status for ${esc(s.other_names)}">${STATUSES.map((k) => `<button type="button" class="${k}" data-st="${k}" aria-pressed="${marks[s.id] === k}" ${d.can_edit ? '' : 'disabled'}>${STATUS_LABEL[k]}</button>`).join('')}</div>
        <input class="note full" data-note placeholder="Note for parents (optional)" value="${esc(notes[s.id])}" ${marks[s.id] === 'present' ? 'hidden' : ''} ${d.can_edit ? '' : 'disabled'} style="grid-column:1/-1"></div>`).join('')}</div>
      ${d.can_edit ? `<div class="sticky-save"><span class="small muted" id="a-count"></span><button class="btn btn-sky" id="a-save" type="button">Save attendance</button></div>` : ''}`;
    const count = () => { const c = STATUSES.map((k) => [k, Object.values(marks).filter((v) => v === k).length]).filter(([, n]) => n); const el = $('#a-count'); if (el) el.textContent = c.map(([k, n]) => `${STATUS_LABEL[k]} ${n}`).join(' · '); };
    count();
    $$('.att-row', body).forEach((row) => {
      const id = Number(row.dataset.id);
      $$('[data-st]', row).forEach((b) => (b.onclick = () => {
        marks[id] = b.dataset.st;
        $$('[data-st]', row).forEach((x) => x.setAttribute('aria-pressed', x === b));
        $('[data-note]', row).hidden = marks[id] === 'present';
        count();
      }));
      $('[data-note]', row).oninput = (e) => { notes[id] = e.target.value; };
    });
    const save = $('#a-save');
    if (save) save.onclick = () => guard(async () => {
      save.disabled = true;
      try {
        const r = await api('/api/staff/attendance', { method: 'PUT', body: { class_id: Number($('#a-class').value), date: $('#a-date').value, entries: Object.entries(marks).map(([id, status]) => ({ student_id: Number(id), status, note: status === 'present' ? '' : notes[id] })) } });
        toast(r.alerts ? `Attendance saved. ${r.alerts} parent alert${r.alerts > 1 ? 's' : ''} sent.` : 'Attendance saved.');
        load();
      } finally { save.disabled = false; }
    });
  });
  $('#a-class').onchange = load; $('#a-date').onchange = load;
  $('#a-sum').onclick = () => guard(async () => {
    const s = await api(`/api/staff/attendance/summary?class_id=${$('#a-class').value}`);
    modal(`Attendance summary: ${s.term}`, `<div class="table-wrap"><table><thead><tr><th>Pupil</th><th class="num">Days</th><th class="num">Present</th><th class="num">Late</th><th class="num">Absent</th><th class="num">Excused</th><th class="num">Sick</th></tr></thead><tbody>
      ${s.students.map((x) => `<tr><td>${esc(x.surname)} ${esc(x.other_names)}</td><td class="num">${x.opened}</td><td class="num">${x.present}</td><td class="num">${x.late}</td><td class="num">${x.absent}</td><td class="num">${x.excused}</td><td class="num">${x.sick}</td></tr>`).join('')}</tbody></table></div>`, { wide: true });
  });
  load();
};

// ----- scores -----
views.scores = async () => {
  const sheets = await api('/api/staff/score-sheets');
  if (!sheets.length) { main.innerHTML = head('Scores') + '<div class="card"><p class="empty">No subjects are assigned to you yet. Ask the administrator to assign your subjects under Classes &amp; subjects.</p></div>'; return; }
  const key = (s) => `${s.class_id}:${s.subject_id}`;
  const sel = pref.get('score-sheet') && sheets.some((s) => key(s) === pref.get('score-sheet')) ? pref.get('score-sheet') : key(sheets[0]);
  main.innerHTML = head('Scores', `1st test out of ${me.max.ca1}, 2nd test out of ${me.max.ca2}, exam out of ${me.max.exam}. Leave a row blank if the pupil doesn't take the subject.`)
    + `<div class="card"><div class="toolbar"><div style="min-width:240px"><label for="sc-sheet">Class and subject</label><select id="sc-sheet">${sheets.map((s) => `<option value="${key(s)}" ${key(s) === sel ? 'selected' : ''}>${esc(s.class_name)} · ${esc(s.subject)}${has('exams_officer') && s.teacher ? ` (${esc(s.teacher)})` : ''}</option>`).join('')}</select></div>
      <div><label for="sc-term">Term</label><select id="sc-term">${termOptions(me.current.term)}</select></div>
      <div><label for="sc-session">Session</label><input id="sc-session" value="${esc(me.current.session)}" style="width:130px"></div></div><div id="sc-body"></div></div>`;
  const load = () => guard(async () => {
    pref.set('score-sheet', $('#sc-sheet').value);
    const [classId, subjectId] = $('#sc-sheet').value.split(':');
    const d = await api(`/api/staff/scores?class_id=${classId}&subject_id=${subjectId}&term=${encodeURIComponent($('#sc-term').value)}&session=${encodeURIComponent($('#sc-session').value)}`);
    const rows = d.students.map((s) => ({ ...s }));
    const total = (r) => (r.ca1 === null && r.ca2 === null && r.exam === null) ? '' : (Number(r.ca1 || 0) + Number(r.ca2 || 0) + Number(r.exam || 0));
    $('#sc-body').innerHTML = `${d.locked ? '<div class="alert alert-warn" style="margin-bottom:12px">Results for this class are published, so scores are locked. The principal can unpublish them if a correction is needed.</div>' : ''}
      ${!d.can_edit && !d.locked ? '<div class="alert alert-info" style="margin-bottom:12px">You can view these scores. Only the subject teacher or exams officer can change them.</div>' : ''}
      <div class="table-wrap"><table><thead><tr><th>Pupil</th><th class="num">1st Test (${d.max.ca1})</th><th class="num">2nd Test (${d.max.ca2})</th><th class="num">Exam (${d.max.exam})</th><th class="num">Total</th></tr></thead><tbody>
      ${rows.map((r, i) => `<tr><td><strong>${esc(r.surname)}</strong> ${esc(r.other_names)}<br><span class="small muted">${esc(r.admission_no)}</span></td>
        ${['ca1', 'ca2', 'exam'].map((k) => `<td class="num"><input class="score-in" type="number" inputmode="numeric" min="0" max="${d.max[k]}" data-i="${i}" data-k="${k}" value="${r[k] ?? ''}" aria-label="${k} for ${esc(r.other_names)}" ${d.can_edit ? '' : 'disabled'}></td>`).join('')}
        <td class="num"><strong data-total="${i}">${total(r)}</strong></td></tr>`).join('') || '<tr><td colspan="5" class="empty">No pupils in this class.</td></tr>'}</tbody></table></div>
      ${d.can_edit ? '<div class="sticky-save"><button class="btn btn-sky" id="sc-save" type="button">Save scores</button></div>' : ''}`;
    $$('[data-k]', main).forEach((inp) => (inp.oninput = () => {
      const r = rows[inp.dataset.i]; const v = inp.value === '' ? null : Number(inp.value);
      r[inp.dataset.k] = v;
      inp.style.borderColor = v !== null && (v < 0 || v > d.max[inp.dataset.k]) ? 'var(--bad)' : '';
      $(`[data-total="${inp.dataset.i}"]`, main).textContent = total(r);
    }));
    const save = $('#sc-save');
    if (save) save.onclick = () => guard(async () => {
      await api('/api/staff/scores', { method: 'PUT', body: { class_id: Number(classId), subject_id: Number(subjectId), term: $('#sc-term').value, session: $('#sc-session').value, rows: rows.map((r) => ({ student_id: r.id, ca1: r.ca1, ca2: r.ca2, exam: r.exam })) } });
      toast('Scores saved.');
    });
  });
  $('#sc-sheet').onchange = load; $('#sc-term').onchange = load; $('#sc-session').onchange = load;
  load();
};

// ----- report cards -----
views.reports = async () => {
  const classes = me.classes.filter((c) => c.is_class_teacher || has('principal', 'exams_officer'));
  if (!classes.length) { main.innerHTML = head('Report cards') + '<div class="card"><p class="empty">You are not a class teacher for any class.</p></div>'; return; }
  const cls = pref.get('rep-class') && classes.some((c) => String(c.id) === pref.get('rep-class')) ? pref.get('rep-class') : classes[0].id;
  main.innerHTML = head('Report cards', 'Class teachers add comments and ratings. The exams officer checks the scores. The principal adds a comment and publishes.')
    + `<div class="card"><div class="toolbar"><div><label for="r-class">Class</label><select id="r-class">${classOptions(classes, cls)}</select></div>
      <div><label for="r-term">Term</label><select id="r-term">${termOptions(me.current.term)}</select></div>
      <div><label for="r-session">Session</label><input id="r-session" value="${esc(me.current.session)}" style="width:130px"></div></div><div id="r-body"></div></div>`;
  const load = () => guard(async () => {
    pref.set('rep-class', $('#r-class').value);
    const q = `class_id=${$('#r-class').value}&term=${encodeURIComponent($('#r-term').value)}&session=${encodeURIComponent($('#r-session').value)}`;
    const d = await api(`/api/staff/reports?${q}`);
    const missing = d.coverage.filter((c) => c.entered > 0 && c.entered < d.students.length);
    $('#r-body').innerHTML = `<div class="spread" style="margin-bottom:12px"><div>${d.published ? '<span class="chip s-published">Published: parents can see these report cards</span>' : '<span class="chip s-draft">Not published: parents can\'t see these yet</span>'}</div>
        ${d.can_publish ? `<button class="btn ${d.published ? 'btn-ghost' : 'btn-gold'}" id="r-pub" type="button">${d.published ? 'Unpublish' : 'Publish report cards'}</button>` : ''}</div>
      ${missing.length ? `<div class="alert alert-warn" style="margin-bottom:12px">Some pupils are missing exam scores in: ${missing.map((c) => `${esc(c.name)} (${c.entered}/${d.students.length})`).join(', ')}.</div>` : ''}
      <div class="table-wrap"><table><thead><tr><th>Pupil</th><th class="num">Subjects</th><th class="num">Average</th><th class="num">Position</th><th>Teacher's comment</th><th>Principal's comment</th><th></th></tr></thead><tbody>
      ${d.students.map((s) => `<tr><td><strong>${esc(s.surname)}</strong> ${esc(s.other_names)}</td><td class="num">${s.subjects}</td><td class="num">${s.subjects ? s.average + '%' : '—'}</td><td class="num">${s.position}</td>
        <td>${s.teacher_comment ? '<span class="chip s-present">Done</span>' : '<span class="chip s-none">Missing</span>'}</td><td>${s.principal_comment ? '<span class="chip s-present">Done</span>' : '<span class="chip s-none">Missing</span>'}</td>
        <td><button class="btn btn-sm btn-ghost" data-open="${s.id}" type="button" ${s.subjects ? '' : 'disabled'}>Open</button></td></tr>`).join('') || '<tr><td colspan="7" class="empty">No pupils in this class.</td></tr>'}</tbody></table></div>`;
    $$('[data-open]', main).forEach((b) => (b.onclick = () => openReportEditor(Number(b.dataset.open), $('#r-session').value, $('#r-term').value, load)));
    const pub = $('#r-pub');
    if (pub) pub.onclick = async () => {
      const ok = d.published
        ? await confirmBox('Unpublish report cards?', 'Parents will no longer see these report cards, and teachers can change scores and comments again.', 'Unpublish', true)
        : await confirmBox('Publish report cards?', `Parents of pupils in ${d.class_name} will be able to see the ${d.term} report cards and will get an alert. Scores and comments will be locked.`, 'Publish');
      if (!ok) return;
      guard(async () => { const r = await api('/api/staff/reports/publish', { method: 'POST', body: { class_id: Number($('#r-class').value), session: $('#r-session').value, term: $('#r-term').value, published: !d.published } }); toast(r.published ? `Published. ${r.alerts} parent alert${r.alerts === 1 ? '' : 's'} sent.` : 'Unpublished.'); load(); });
    };
  });
  $('#r-class').onchange = load; $('#r-term').onchange = load; $('#r-session').onchange = load;
  load();
};

async function openReportEditor(studentId, session, term, onSaved) {
  await guard(async () => {
    const r = await api(`/api/staff/reports/student/${studentId}?session=${encodeURIComponent(session)}&term=${encodeURIComponent(term)}`);
    const editable = r.can_comment || r.can_principal;
    const ratingSel = (k) => `<label>${esc(k)}<select data-rate="${esc(k)}" ${r.can_comment ? '' : 'disabled'}><option value="">–</option>${[5, 4, 3, 2, 1].map((v) => `<option value="${v}" ${r.ratings[k] === v ? 'selected' : ''}>${v}</option>`).join('')}</select></label>`;
    modal(`${r.student.name}: ${term}`, `
      ${editable ? `<div class="card no-print" style="margin-bottom:16px;box-shadow:none"><div class="stack">
        ${r.can_comment ? `<div><label for="tc">Class teacher's comment</label><textarea id="tc" rows="3">${esc(r.teacher_comment)}</textarea></div>
          <div><h3 style="font-size:.95rem;margin-bottom:8px">Behaviour and skills <span class="hint">(5 Excellent … 1 Poor)</span></h3><div class="rating-grid">${[...r.rating_labels.affective, ...r.rating_labels.psychomotor].map(ratingSel).join('')}</div></div>` : ''}
        ${r.can_principal ? `<div><label for="pc">${esc(r.school.principal_title)}'s comment</label><textarea id="pc" rows="3">${esc(r.principal_comment)}</textarea></div>` : ''}
        <div class="row"><button class="btn btn-sky" id="rsave" type="button">Save comments</button></div></div></div>`
        : (r.published ? '<div class="alert alert-ok no-print" style="margin-bottom:12px">Published. Unpublish the class to make changes.</div>' : '')}
      <div class="row no-print" style="margin-bottom:12px"><button class="btn btn-ghost btn-sm" id="rprint" type="button">Print</button></div>
      <div class="print-area" id="rprev">${renderReport(r)}</div>`, {
      wide: true,
      onMount: (m, close) => {
        $('#rprint', m).onclick = () => window.print();
        const save = $('#rsave', m);
        if (save) save.onclick = () => guard(async () => {
          const ratings = {}; $$('[data-rate]', m).forEach((s) => { if (s.value) ratings[s.dataset.rate] = Number(s.value); });
          const body = { session, term };
          if ($('#tc', m)) { body.teacher_comment = $('#tc', m).value; body.ratings = ratings; }
          if ($('#pc', m)) body.principal_comment = $('#pc', m).value;
          await api(`/api/staff/reports/student/${studentId}/remarks`, { method: 'PUT', body });
          toast('Comments saved.'); close(); onSaved(); openReportEditor(studentId, session, term, onSaved);
        });
      },
    });
  });
}

// ----- messages -----
views.messages = async () => {
  const threads = await api('/api/staff/threads');
  const canAll = has('principal', 'front_desk');
  main.innerHTML = head('Messages', 'Conversations with parents. Parents reply inside their portal.', '<button class="btn" id="compose" type="button">New message</button>')
    + `<div class="card" style="padding:0"><div class="thread-list">${threads.map((t) => `<button class="list-item" type="button" data-t="${t.id}">${t.staff_unread ? '<span class="dot" aria-label="Unread"></span>' : '<span style="width:10px"></span>'}
      <div class="grow"><b>${esc(t.subject)}</b><span>${esc(t.parent_name)}${t.child ? ` · ${esc(t.child)}` : ''}${t.class_name ? ` · ${esc(t.class_name)}` : ''}</span><span>${esc(t.last_body || '')}</span></div>
      <span class="small muted">${fmtWhen(t.last_at)}</span></button>`).join('') || '<p class="empty">No conversations yet.</p>'}</div></div>`;
  $$('[data-t]', main).forEach((b) => (b.onclick = () => openThread(Number(b.dataset.t))));
  $('#compose').onclick = () => guard(async () => {
    const classes = canAll ? await api('/api/staff/classes') : me.classes;
    modal('New message to parents', `<form class="stack" id="cm">
      <div><label for="cm-to">Send to</label><select id="cm-to"><option value="class">Parents of a whole class</option><option value="student">Parents of one pupil</option>${canAll ? '<option value="all">All parents</option>' : ''}</select></div>
      <div id="cm-class-w"><label for="cm-class">Class</label><select id="cm-class">${classOptions(classes)}</select></div>
      <div id="cm-st-w" hidden><label for="cm-st">Pupil</label><select id="cm-st"></select></div>
      <div><label for="cm-sub">Subject</label><input id="cm-sub" maxlength="120" required></div>
      <div><label for="cm-body">Message</label><textarea id="cm-body" rows="6" required></textarea></div>
      <p class="small muted">Each parent gets the message privately and can reply to you in their portal.</p>
      <div id="cm-msg" hidden></div><button class="btn" type="submit">Send</button></form>`, {
      onMount: (m, close) => {
        const refreshPupils = async () => {
          const list = await api(`/api/staff/students?class_id=${$('#cm-class', m).value}`);
          $('#cm-st', m).innerHTML = list.map((s) => `<option value="${s.id}">${esc(s.surname)} ${esc(s.other_names)}</option>`).join('');
        };
        $('#cm-to', m).onchange = () => {
          const v = $('#cm-to', m).value;
          $('#cm-class-w', m).hidden = v === 'all'; $('#cm-st-w', m).hidden = v !== 'student';
          if (v === 'student') refreshPupils();
        };
        $('#cm-class', m).onchange = () => { if ($('#cm-to', m).value === 'student') refreshPupils(); };
        $('#cm', m).onsubmit = async (e) => {
          e.preventDefault();
          try {
            const r = await api('/api/staff/messages', { method: 'POST', body: { to: $('#cm-to', m).value, class_id: Number($('#cm-class', m).value), student_id: Number($('#cm-st', m).value), subject: $('#cm-sub', m).value, body: $('#cm-body', m).value } });
            close(); toast(`Sent to ${r.sent} parent${r.sent === 1 ? '' : 's'}.`); views.messages();
          } catch (err) { showMsg($('#cm-msg', m), err.message); }
        };
      },
    });
  });
};

async function openThread(id) {
  await guard(async () => {
    const t = await api(`/api/staff/threads/${id}`);
    modal(t.subject, `<p class="muted small">${esc(t.parent_name)} · ${esc(t.parent_phone)}${t.child ? ` · about ${esc(t.child)}` : ''}${t.class_name ? ` (${esc(t.class_name)})` : ''}</p>
      <div class="chat">${t.messages.map((x) => `<div class="bubble ${x.sender_type === 'staff' ? 'me' : ''}">${esc(x.body)}<small>${esc(x.sender)} · ${fmtWhen(x.created_at)}</small></div>`).join('')}</div>
      <form class="stack" id="rf"><label for="rf-b">Reply</label><textarea id="rf-b" rows="3" required></textarea><div class="row end"><button class="btn" type="submit">Send reply</button></div></form>`, {
      onMount: (m, close) => {
        $('#rf', m).onsubmit = async (e) => {
          e.preventDefault();
          await guard(async () => { await api(`/api/staff/threads/${id}/messages`, { method: 'POST', body: { body: $('#rf-b', m).value } }); close(); toast('Reply sent.'); views.messages(); });
        };
      },
    });
  });
}

// ----- pupils -----
views.pupils = async () => {
  const classes = await api('/api/staff/classes');
  const canEdit = has('front_desk');
  const visible = canEdit || has('principal', 'exams_officer') ? classes : classes.filter((c) => c.mine);
  main.innerHTML = head('Pupils', canEdit ? 'Add pupils, link them to their parents, and keep class lists up to date.' : 'Pupils in your classes.',
    canEdit ? '<button class="btn btn-ghost" id="import" type="button">Import from spreadsheet</button><button class="btn" id="add" type="button">Add pupil</button>' : '')
    + `<div class="card"><div class="toolbar"><div><label for="p-class">Class</label><select id="p-class"><option value="">All classes</option>${classOptions(visible, pref.get('p-class'))}</select></div>
      <div><label for="p-q">Search</label><input id="p-q" placeholder="Name or admission number"></div>
      ${has('admin') ? '<div style="min-width:0"><button class="btn btn-ghost" id="promote" type="button">Move a class up</button></div>' : ''}</div>
      <div class="table-wrap"><table><thead><tr><th>Admission no.</th><th>Name</th><th>Class</th><th>Parents</th>${canEdit ? '<th></th>' : ''}</tr></thead><tbody id="p-rows"></tbody></table></div></div>`;
  const load = () => guard(async () => {
    pref.set('p-class', $('#p-class').value);
    const rows = await api(`/api/staff/students?class_id=${$('#p-class').value}&q=${encodeURIComponent($('#p-q').value)}`);
    $('#p-rows').innerHTML = rows.map((s) => `<tr><td>${esc(s.admission_no)}</td><td><strong>${esc(s.surname)}</strong> ${esc(s.other_names)}</td><td>${esc(s.class_name || '—')}</td>
      <td class="small">${s.parents ? esc(s.parents) : '<span class="chip s-late">No parent linked</span>'}</td>${canEdit ? `<td><button class="btn btn-sm btn-ghost" data-edit="${s.id}" type="button">Edit</button></td>` : ''}</tr>`).join('')
      || `<tr><td colspan="5" class="empty">No pupils found.</td></tr>`;
    $$('[data-edit]', main).forEach((b) => (b.onclick = () => pupilForm(Number(b.dataset.edit), classes, load)));
  });
  $('#p-class').onchange = load;
  let t; $('#p-q').oninput = () => { clearTimeout(t); t = setTimeout(load, 250); };
  if ($('#add')) $('#add').onclick = () => pupilForm(null, classes, load);
  if ($('#import')) $('#import').onclick = () => importPupils(load);
  if ($('#promote')) $('#promote').onclick = () => promote(classes, load);
  load();
};

async function pupilForm(id, classes, done) {
  await guard(async () => {
    const s = id ? await api(`/api/staff/students/${id}`) : null;
    modal(s ? `${s.surname} ${s.other_names}` : 'Add a pupil', `<form class="stack" id="pf">
      <div class="grid-2">
        <div><label for="pf-adm">Admission number</label><input id="pf-adm" value="${esc(s?.admission_no || '')}" required></div>
        <div><label for="pf-class">Class</label><select id="pf-class">${classOptions(classes, s?.class_id)}</select></div>
        <div><label for="pf-sur">Surname</label><input id="pf-sur" value="${esc(s?.surname || '')}" required></div>
        <div><label for="pf-oth">Other names</label><input id="pf-oth" value="${esc(s?.other_names || '')}" required></div>
        <div><label for="pf-g">Gender</label><select id="pf-g"><option ${s?.gender === 'Female' ? 'selected' : ''}>Female</option><option ${s?.gender === 'Male' ? 'selected' : ''}>Male</option></select></div>
        <div><label for="pf-dob">Date of birth</label><input id="pf-dob" type="date" value="${esc(s?.dob || '')}"></div>
      </div>
      ${s ? `<div><h3 style="font-size:1rem;margin-bottom:6px">Parents</h3>${s.parents.map((p) => `<div class="spread" style="padding:6px 0;border-bottom:1px solid var(--line)"><span>${esc(p.name)} · ${esc(p.phone)}</span><button class="link danger" data-unlink="${p.id}" type="button">Unlink</button></div>`).join('') || '<p class="muted small">No parent linked yet.</p>'}</div>` : ''}
      <div><h3 style="font-size:1rem;margin-bottom:6px">${s ? 'Link another parent' : 'Parent or guardian'}</h3><p class="small muted" style="margin-bottom:8px">If the phone number already belongs to a parent (for example a sibling's parent), the pupil is added to that parent's account.</p>
        <div class="grid-3"><div><label for="pp-n">Full name</label><input id="pp-n"></div><div><label for="pp-p">Phone</label><input id="pp-p" type="tel"></div><div><label for="pp-e">Email (optional)</label><input id="pp-e" type="email"></div></div></div>
      ${s ? `<label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="pf-left"> This pupil has left the school</label>` : ''}
      <div id="pf-msg" hidden></div><div class="row end"><button class="btn" type="submit">Save</button></div></form>`, {
      onMount: (m, close) => {
        $$('[data-unlink]', m).forEach((b) => (b.onclick = async () => {
          if (!(await confirmBox('Unlink parent?', 'This parent will no longer see this pupil in their portal.', 'Unlink', true))) return;
          guard(async () => { await api(`/api/staff/students/${id}/parents/${b.dataset.unlink}`, { method: 'DELETE' }); close(); toast('Parent unlinked.'); pupilForm(id, classes, done); });
        }));
        $('#pf', m).onsubmit = async (e) => {
          e.preventDefault();
          const body = { admission_no: $('#pf-adm', m).value, class_id: Number($('#pf-class', m).value), surname: $('#pf-sur', m).value, other_names: $('#pf-oth', m).value, gender: $('#pf-g', m).value, dob: $('#pf-dob', m).value };
          const parent = { name: $('#pp-n', m).value, phone: $('#pp-p', m).value, email: $('#pp-e', m).value };
          try {
            let logins = [];
            if (s) {
              if ($('#pf-left', m).checked) body.active = false;
              await api(`/api/staff/students/${id}`, { method: 'PATCH', body });
              if (parent.phone) logins = [await api(`/api/staff/students/${id}/parents`, { method: 'POST', body: parent })];
            } else {
              const r = await api('/api/staff/students', { method: 'POST', body: { ...body, parents: parent.phone ? [parent] : [] } });
              logins = r.parents;
            }
            close(); done();
            const fresh = logins.filter((l) => l.created);
            if (fresh.length) credentials('Parent login created', fresh.map((l) => ({ name: l.name, login: l.phone, password: l.password })), 'Give the parent their phone number and this temporary password to log in to the parent portal.');
            else toast(s ? 'Pupil updated.' : 'Pupil added.');
          } catch (err) { showMsg($('#pf-msg', m), err.message); }
        };
      },
    });
  });
}

function importPupils(done) {
  const template = 'admission_number,surname,other_names,gender,date_of_birth,class,parent_name,parent_phone,parent_email,parent2_name,parent2_phone\nACH/2024/001,Adeyemi,Tobi John,Male,14/03/2015,Primary 6,Mrs Kemi Adeyemi,08031234567,kemi@example.com,,';
  modal('Import pupils from a spreadsheet', `<div class="stack">
    <p>Save your Excel or Google Sheets file as <strong>CSV</strong>, with these columns (the first row must be the column names):</p>
    <pre style="white-space:pre-wrap;background:var(--bg);padding:10px;border-radius:10px;font-size:.78rem;overflow-x:auto">${esc(template)}</pre>
    <p class="small muted">Class names must match the classes in the system exactly (for example "Primary 6", "JSS 2"). Pupils with the same admission number are updated, not duplicated. Siblings who share a parent phone number are linked to the same parent account.</p>
    <div><label for="csvf">CSV file</label><input id="csvf" type="file" accept=".csv,text/csv"></div>
    <div id="im-msg" hidden></div><div class="row end"><button class="btn" id="im-go" type="button">Import</button></div></div>`, {
    onMount: (m, close) => {
      $('#im-go', m).onclick = async () => {
        const f = $('#csvf', m).files[0];
        if (!f) return showMsg($('#im-msg', m), 'Choose the CSV file first.');
        try {
          const r = await api('/api/staff/students/import', { method: 'POST', body: { csv: await f.text() } });
          close(); done();
          if (r.parents.length) credentials(`Imported ${r.added} new and ${r.updated} updated pupils`, r.parents.map((l) => ({ name: l.name, login: l.phone, password: l.password })), 'New parent logins were created. Share each parent\'s phone number and temporary password with them.');
          else toast(`Imported ${r.added} new and ${r.updated} updated pupils.`);
        } catch (err) {
          const el = $('#im-msg', m); showMsg(el, err.message);
          if (err.data?.errors) el.innerHTML = `${esc(err.message)}<ul style="margin:8px 0 0 18px">${err.data.errors.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;
        }
      };
    },
  });
}

function promote(classes, done) {
  modal('Move a class up', `<form class="stack" id="pm"><p>Use this at the start of a new session. All pupils in the first class move to the second. Start with the highest class (for example SS 3 → Left school, then SS 2 → SS 3).</p>
    <div class="grid-2"><div><label for="pm-f">From</label><select id="pm-f">${classOptions(classes)}</select></div>
    <div><label for="pm-t">To</label><select id="pm-t">${classOptions(classes)}<option value="left">Left school (graduated)</option></select></div></div>
    <div id="pm-msg" hidden></div><div class="row end"><button class="btn" type="submit">Move pupils</button></div></form>`, {
    onMount: (m, close) => {
      $('#pm', m).onsubmit = async (e) => {
        e.preventDefault();
        const f = $('#pm-f', m); const t = $('#pm-t', m);
        if (!(await confirmBox('Move pupils?', `Move every pupil in ${f.selectedOptions[0].text} to ${t.selectedOptions[0].text}?`, 'Move'))) return;
        try { const r = await api('/api/staff/students/promote', { method: 'POST', body: { from_class_id: Number(f.value), to_class_id: t.value === 'left' ? 'left' : Number(t.value) } }); close(); toast(`${r.moved} pupil${r.moved === 1 ? '' : 's'} moved.`); done(); } catch (err) { showMsg($('#pm-msg', m), err.message); }
      };
    },
  });
}

// ----- parents -----
views.parents = async () => {
  main.innerHTML = head('Parents', 'Parent accounts are created when you add a pupil with a parent phone number.')
    + `<div class="card"><div class="toolbar"><div><label for="pa-q">Search</label><input id="pa-q" placeholder="Name or phone"></div></div>
      <div class="table-wrap"><table><thead><tr><th>Name</th><th>Phone</th><th>Children</th><th>Status</th><th></th></tr></thead><tbody id="pa-rows"></tbody></table></div></div>`;
  const load = () => guard(async () => {
    const rows = await api(`/api/staff/parents?q=${encodeURIComponent($('#pa-q').value)}`);
    $('#pa-rows').innerHTML = rows.map((p) => `<tr><td><strong>${esc(p.name)}</strong>${p.email ? `<br><span class="small muted">${esc(p.email)}</span>` : ''}</td><td>${esc(p.phone)}</td><td class="small">${esc(p.children || '—')}</td>
      <td>${p.must_change ? '<span class="chip s-late">Not logged in yet</span>' : '<span class="chip s-present">Active</span>'}</td>
      <td style="white-space:nowrap"><button class="btn btn-sm btn-ghost" data-reset="${p.id}" type="button">Reset password</button></td></tr>`).join('') || '<tr><td colspan="5" class="empty">No parents found.</td></tr>';
    $$('[data-reset]', main).forEach((b) => (b.onclick = async () => {
      if (!(await confirmBox('Reset password?', 'A new temporary password will be created. The old one stops working immediately.', 'Reset password'))) return;
      guard(async () => { const r = await api(`/api/staff/parents/${b.dataset.reset}/reset-password`, { method: 'POST' }); credentials('New parent password', [{ name: r.name, login: r.phone, password: r.password }], 'Give the parent their phone number and this temporary password.'); load(); });
    }));
  });
  let t; $('#pa-q').oninput = () => { clearTimeout(t); t = setTimeout(load, 250); };
  load();
};

// ----- classes & subjects -----
views.classes = async () => {
  const [classes, staff] = await Promise.all([api('/api/staff/classes'), api('/api/staff/staff')]);
  const active = staff.filter((s) => s.active);
  const staffOpts = (sel) => `<option value="">— None —</option>${active.map((s) => `<option value="${s.id}" ${s.id === sel ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}`;
  main.innerHTML = head('Classes & subjects', 'Set each class teacher, and choose which subjects each class takes and who teaches them.', '<button class="btn btn-ghost" id="add-sub" type="button">Add subject</button><button class="btn" id="add-class" type="button">Add class</button>')
    + `<div class="card"><div class="table-wrap"><table><thead><tr><th>Class</th><th>Level</th><th class="num">Pupils</th><th>Class teacher</th><th></th></tr></thead><tbody>
      ${classes.map((c) => `<tr><td><strong>${esc(c.name)}</strong></td><td>${esc(me.levels[c.level])}</td><td class="num">${c.students}</td>
        <td><select data-ct="${c.id}" aria-label="Class teacher for ${esc(c.name)}" style="min-width:180px">${staffOpts(c.class_teacher_id)}</select></td>
        <td style="white-space:nowrap"><button class="btn btn-sm btn-ghost" data-subj="${c.id}" type="button">Subjects &amp; teachers</button> <button class="link" data-ren="${c.id}" type="button">Rename</button></td></tr>`).join('')}
    </tbody></table></div></div>`;
  $$('[data-ct]', main).forEach((s) => (s.onchange = () => guard(async () => { await api(`/api/staff/classes/${s.dataset.ct}`, { method: 'PATCH', body: { class_teacher_id: s.value ? Number(s.value) : null } }); toast('Class teacher updated.'); me = await api('/api/staff/me'); })));
  $$('[data-ren]', main).forEach((b) => (b.onclick = () => {
    const c = classes.find((x) => x.id === Number(b.dataset.ren));
    modal(`Rename ${c.name}`, `<form class="stack" id="rn"><div><label for="rn-n">Class name</label><input id="rn-n" value="${esc(c.name)}" required></div><p class="small muted">For example "Primary 5A" if you have more than one arm.</p><div class="row end"><button class="btn" type="submit">Save</button></div></form>`, {
      onMount: (m, close) => { $('#rn', m).onsubmit = (e) => { e.preventDefault(); guard(async () => { await api(`/api/staff/classes/${c.id}`, { method: 'PATCH', body: { name: $('#rn-n', m).value } }); close(); views.classes(); }); }; },
    });
  }));
  $$('[data-subj]', main).forEach((b) => (b.onclick = () => guard(async () => {
    const c = classes.find((x) => x.id === Number(b.dataset.subj));
    const list = await api(`/api/staff/classes/${c.id}/subjects`);
    modal(`${c.name}: subjects`, `<p class="small muted" style="margin-bottom:10px">Tick the subjects this class takes and choose the teacher for each. Teachers only see the subjects you assign them.</p>
      <div class="table-wrap"><table><thead><tr><th>Offered</th><th>Subject</th><th>Teacher</th></tr></thead><tbody>
      ${list.map((s) => `<tr><td><input type="checkbox" data-off="${s.subject_id}" ${s.offered ? 'checked' : ''} aria-label="Offer ${esc(s.name)}"></td><td>${esc(s.name)}</td><td><select data-tch="${s.subject_id}" aria-label="Teacher for ${esc(s.name)}">${staffOpts(s.teacher_id)}</select></td></tr>`).join('')}
      </tbody></table></div><div class="row end" style="margin-top:12px"><button class="btn" id="ss" type="button">Save</button></div>`, {
      wide: true,
      onMount: (m, close) => {
        $('#ss', m).onclick = () => guard(async () => {
          const items = list.map((s) => ({ subject_id: s.subject_id, offered: $(`[data-off="${s.subject_id}"]`, m).checked, teacher_id: $(`[data-tch="${s.subject_id}"]`, m).value || null }));
          await api(`/api/staff/classes/${c.id}/subjects`, { method: 'PUT', body: { items } });
          close(); toast('Subjects saved.'); me = await api('/api/staff/me');
        });
      },
    });
  })));
  $('#add-class').onclick = () => modal('Add a class', `<form class="stack" id="ac"><div><label for="ac-n">Class name</label><input id="ac-n" placeholder="e.g. Primary 5B" required></div>
    <div><label for="ac-l">Level</label><select id="ac-l">${Object.entries(me.levels).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div><div class="row end"><button class="btn" type="submit">Add class</button></div></form>`, {
    onMount: (m, close) => { $('#ac', m).onsubmit = (e) => { e.preventDefault(); guard(async () => { await api('/api/staff/classes', { method: 'POST', body: { name: $('#ac-n', m).value, level: $('#ac-l', m).value } }); close(); views.classes(); }); }; },
  });
  $('#add-sub').onclick = () => modal('Add a subject', `<form class="stack" id="as"><div><label for="as-n">Subject name</label><input id="as-n" required></div>
    <div><label for="as-l">Level</label><select id="as-l">${Object.entries(me.levels).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div><p class="small muted">It's added to every class at that level. Remove it from classes that don't take it under "Subjects &amp; teachers".</p><div class="row end"><button class="btn" type="submit">Add subject</button></div></form>`, {
    onMount: (m, close) => { $('#as', m).onsubmit = (e) => { e.preventDefault(); guard(async () => { await api('/api/staff/subjects', { method: 'POST', body: { name: $('#as-n', m).value, level: $('#as-l', m).value } }); close(); toast('Subject added.'); }); }; },
  });
};

// ----- staff -----
views.staff = async () => {
  const staff = await api('/api/staff/staff');
  main.innerHTML = head('Staff', 'Each person gets their own login and only sees what their role needs.', '<button class="btn" id="add-staff" type="button">Add staff member</button>')
    + `<div class="card"><div class="table-wrap"><table><thead><tr><th>Name</th><th>Username</th><th>Roles</th><th>Status</th><th></th></tr></thead><tbody>
      ${staff.map((s) => `<tr><td><strong>${esc(s.name)}</strong>${s.phone ? `<br><span class="small muted">${esc(s.phone)}</span>` : ''}</td><td>${esc(s.username)}</td><td class="small">${s.roles.map((r) => esc(me.role_names[r])).join(', ')}</td>
        <td>${s.active ? '<span class="chip s-present">Active</span>' : '<span class="chip s-none">Deactivated</span>'}</td>
        <td style="white-space:nowrap"><button class="btn btn-sm btn-ghost" data-edit="${s.id}" type="button">Edit</button> <button class="link" data-reset="${s.id}" type="button">Reset password</button></td></tr>`).join('')}
    </tbody></table></div></div>
    <div class="card" style="margin-top:16px"><h2>What each role can do</h2><div class="table-wrap" style="margin-top:8px"><table><tbody>
      <tr><td><strong>Administrator</strong></td><td>Everything: staff, classes, subjects, settings, pupils, parents</td></tr>
      <tr><td><strong>Principal / Head teacher</strong></td><td>Sees all classes and results, writes the principal's comment, publishes report cards, uploads the signature, messages any parent</td></tr>
      <tr><td><strong>Exams officer</strong></td><td>Sees and corrects all scores, checks report cards before publishing</td></tr>
      <tr><td><strong>Class teacher</strong></td><td>Marks attendance, writes comments and ratings for their class, messages its parents</td></tr>
      <tr><td><strong>Subject teacher</strong></td><td>Enters scores for the subjects assigned to them, messages parents in those classes</td></tr>
      <tr><td><strong>Front desk</strong></td><td>Adds pupils and parents, resets parent passwords, messages any parent</td></tr>
    </tbody></table></div></div>`;
  const form = (s) => modal(s ? `Edit ${s.name}` : 'Add a staff member', `<form class="stack" id="sf">
    <div class="grid-2"><div><label for="sf-n">Full name</label><input id="sf-n" value="${esc(s?.name || '')}" required></div>
    <div><label for="sf-u">Username</label><input id="sf-u" value="${esc(s?.username || '')}" ${s ? 'disabled' : 'required'} placeholder="e.g. gokon"></div>
    <div><label for="sf-p">Phone (optional)</label><input id="sf-p" type="tel" value="${esc(s?.phone || '')}"></div>
    <div><label for="sf-e">Email (optional)</label><input id="sf-e" type="email" value="${esc(s?.email || '')}"></div></div>
    <div><label>Roles</label><div class="role-boxes">${Object.entries(me.role_names).map(([k, v]) => `<label><input type="checkbox" value="${k}" ${s?.roles.includes(k) ? 'checked' : ''}> ${esc(v)}</label>`).join('')}</div>
      <p class="small muted" style="margin-top:6px">Class teachers and subject teachers also need their classes and subjects assigned under Classes &amp; subjects.</p></div>
    ${s ? `<label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="sf-act" ${s.active ? 'checked' : ''}> Account active</label>` : ''}
    <div id="sf-msg" hidden></div><div class="row end"><button class="btn" type="submit">Save</button></div></form>`, {
    onMount: (m, close) => {
      $('#sf', m).onsubmit = async (e) => {
        e.preventDefault();
        const roles = $$('.role-boxes input:checked', m).map((x) => x.value);
        const body = { name: $('#sf-n', m).value, phone: $('#sf-p', m).value, email: $('#sf-e', m).value, roles };
        try {
          if (s) { body.active = $('#sf-act', m).checked; await api(`/api/staff/staff/${s.id}`, { method: 'PATCH', body }); close(); toast('Saved.'); views.staff(); }
          else { const r = await api('/api/staff/staff', { method: 'POST', body: { ...body, username: $('#sf-u', m).value } }); close(); views.staff(); credentials('Staff login created', [{ name: body.name, login: r.username, password: r.password }], 'Give this person their username and temporary password for the staff panel.'); }
        } catch (err) { showMsg($('#sf-msg', m), err.message); }
      };
    },
  });
  $('#add-staff').onclick = () => form(null);
  $$('[data-edit]', main).forEach((b) => (b.onclick = () => form(staff.find((s) => s.id === Number(b.dataset.edit)))));
  $$('[data-reset]', main).forEach((b) => (b.onclick = async () => {
    if (!(await confirmBox('Reset password?', 'A new temporary password will be created and this person will be signed out.', 'Reset password'))) return;
    guard(async () => { const r = await api(`/api/staff/staff/${b.dataset.reset}/reset-password`, { method: 'POST' }); credentials('New staff password', [{ name: staff.find((s) => s.id === Number(b.dataset.reset)).name, login: r.username, password: r.password }], 'Give this person their new temporary password.'); });
  }));
};

// ----- settings -----
views.settings = async () => {
  const s = await api('/api/staff/settings');
  const admin = has('admin');
  const dis = admin ? '' : 'disabled';
  main.innerHTML = head('School settings')
    + `<div class="stack">
    <form class="card stack" id="st-cal"><h2>Term and session</h2><p class="muted small">Set these at the start of every term. Term dates are used to count attendance on report cards.</p>
      <div class="grid-3"><div><label for="st-ses">Current session</label><input id="st-ses" value="${esc(s.current_session)}" ${dis}></div><div><label for="st-term">Current term</label><select id="st-term" ${dis}>${termOptions(s.current_term)}</select></div><div></div>
      <div><label for="st-start">Term starts</label><input id="st-start" type="date" value="${esc(s.term_dates.start || '')}" ${dis}></div><div><label for="st-end">Term ends</label><input id="st-end" type="date" value="${esc(s.term_dates.end || '')}" ${dis}></div><div><label for="st-next">Next term begins</label><input id="st-next" type="date" value="${esc(s.term_dates.next_begins || '')}" ${dis}></div></div>
      ${admin ? '<div class="row"><button class="btn" type="submit">Save term</button></div>' : ''}</form>
    <form class="card stack" id="st-school"><h2>School details</h2><p class="muted small">Shown on the website, the parent portal and report cards.</p>
      <div class="grid-2"><div><label for="st-name">School name</label><input id="st-name" value="${esc(s.school_name)}" ${dis}></div><div><label for="st-motto">Motto</label><input id="st-motto" value="${esc(s.school_motto)}" ${dis}></div>
      <div class="full"><label for="st-addr">Address</label><input id="st-addr" value="${esc(s.school_address)}" ${dis}></div>
      <div><label for="st-ph">Phone numbers</label><input id="st-ph" value="${esc(s.school_phones)}" ${dis}></div><div><label for="st-em">Email</label><input id="st-em" type="email" value="${esc(s.school_email)}" ${dis}></div>
      <div><label for="st-wa">WhatsApp number</label><input id="st-wa" value="${esc(s.school_whatsapp ? '0' + s.school_whatsapp.slice(3) : '')}" ${dis}></div><div></div>
      <div><label for="st-pn">Principal's name</label><input id="st-pn" value="${esc(s.principal_name)}" ${dis}></div><div><label for="st-pt">Title on report cards</label><input id="st-pt" value="${esc(s.principal_title)}" ${dis}></div></div>
      ${admin ? '<div class="row"><button class="btn" type="submit">Save school details</button></div>' : ''}</form>
    <div class="card stack"><h2>Principal's signature</h2><p class="muted small">Printed on every report card. Sign on white paper, take a clear photo or scan, and upload it (PNG or JPG, under 1 MB).</p>
      <div class="row">${s.has_signature ? '<img src="/api/signature?ts=' + Date.now() + '" alt="Current signature" style="height:60px;border:1px solid var(--line);border-radius:8px;padding:4px;background:#fff">' : '<span class="chip s-late">No signature uploaded yet</span>'}</div>
      ${has('principal') ? `<div class="row"><input id="sig" type="file" accept="image/png,image/jpeg" style="max-width:320px"><button class="btn btn-sm" id="sig-up" type="button">Upload</button>${s.has_signature ? '<button class="btn btn-sm btn-ghost" id="sig-rm" type="button">Remove</button>' : ''}</div>` : ''}</div>
    ${admin ? `<div class="card stack"><h2>Parent alerts</h2>
      <p>${s.whatsapp_connected ? '<span class="chip s-present">WhatsApp Business connected</span>' : '<span class="chip s-late">WhatsApp Business not connected</span>'}</p>
      <p class="muted small">Parents always see alerts in the portal. ${s.whatsapp_connected ? 'They also get them on WhatsApp.' : 'Once the WhatsApp Business account is connected on the server, alerts are also sent to parents on WhatsApp.'}</p>
      <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="wa-on" ${s.whatsapp_alerts === '1' ? 'checked' : ''}> Send alerts by WhatsApp when connected</label>
      ${s.whatsapp_connected ? '<div><button class="btn btn-sm btn-ghost" id="wa-log" type="button">View recent WhatsApp sends</button></div>' : ''}</div>
    <div class="card stack"><h2>Backup</h2><p class="muted small">Download a copy of all school records. Keep a copy somewhere safe at least once a week.</p><div><a class="btn btn-ghost" href="/api/staff/backup">Download backup</a></div></div>` : ''}
    </div>`;
  if (admin) {
    $('#st-cal').onsubmit = (e) => { e.preventDefault(); guard(async () => {
      await api('/api/staff/settings', { method: 'PUT', body: { current_session: $('#st-ses').value.trim(), current_term: $('#st-term').value, term_dates: { start: $('#st-start').value, end: $('#st-end').value, next_begins: $('#st-next').value } } });
      me = await api('/api/staff/me'); toast('Term saved.'); }); };
    $('#st-school').onsubmit = (e) => { e.preventDefault(); guard(async () => {
      await api('/api/staff/settings', { method: 'PUT', body: { school_name: $('#st-name').value, school_motto: $('#st-motto').value, school_address: $('#st-addr').value, school_phones: $('#st-ph').value, school_email: $('#st-em').value, school_whatsapp: $('#st-wa').value, principal_name: $('#st-pn').value, principal_title: $('#st-pt').value } });
      toast('School details saved.'); }); };
    $('#wa-on').onchange = (e) => guard(async () => { await api('/api/staff/settings', { method: 'PUT', body: { whatsapp_alerts: e.target.checked } }); toast('Saved.'); });
    if ($('#wa-log')) $('#wa-log').onclick = () => guard(async () => {
      const log = await api('/api/staff/whatsapp-log');
      modal('Recent WhatsApp sends', `<div class="table-wrap"><table><thead><tr><th>When</th><th>To</th><th>Status</th><th>Message</th></tr></thead><tbody>${log.map((l) => `<tr><td>${fmtWhen(l.created_at)}</td><td>${esc(l.phone)}</td><td>${l.status === 'sent' ? '<span class="chip s-present">Sent</span>' : `<span class="chip s-absent" title="${esc(l.error || '')}">Failed</span>`}</td><td class="small">${esc(l.text)}</td></tr>`).join('') || '<tr><td colspan="4" class="empty">Nothing sent yet.</td></tr>'}</tbody></table></div>`, { wide: true });
    });
  }
  if ($('#sig-up')) $('#sig-up').onclick = () => guard(async () => {
    const f = $('#sig').files[0]; if (!f) return toast('Choose the signature image first.', 'error');
    const fd = new FormData(); fd.append('signature', f);
    await api('/api/staff/signature', { method: 'POST', body: fd }); toast('Signature uploaded.'); views.settings();
  });
  if ($('#sig-rm')) $('#sig-rm').onclick = async () => { if (await confirmBox('Remove signature?', 'Report cards will show a blank signature line.', 'Remove', true)) guard(async () => { await api('/api/staff/signature', { method: 'DELETE' }); views.settings(); }); };
};

// ---------- router ----------
async function route() {
  if (!me) return renderLogin();
  const items = nav().map((n) => n[0]);
  const h = location.hash.slice(1);
  const view = items.includes(h) ? h : 'dashboard';
  shell(view);
  await guard(() => views[view]());
}
window.addEventListener('hashchange', () => { if (me) route(); });
boot();
