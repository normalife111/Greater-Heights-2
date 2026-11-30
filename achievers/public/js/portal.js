// Achievers College parent portal
const root = $('#root');
const ICON = {
  home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/></svg>',
  attendance: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="17" rx="2"/><path d="M8 2v4M16 2v4M3 10h18M9 15l2 2 4-4"/></svg>',
  reports: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/></svg>',
  messages: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/></svg>',
  bell: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8M10 20a2 2 0 0 0 4 0"/></svg>',
  menu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/></svg>',
};
const state = { me: null, site: null, child: null, installPrompt: null };
const store = { get: (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } } };

if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('/portal/sw.js', { scope: '/portal/' }).catch(() => {}));
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); state.installPrompt = e; });

function hideSplash() { const s = $('#splash'); if (s) { s.classList.add('hide'); setTimeout(() => s.remove(), 400); } }

async function boot() {
  const started = Date.now();
  try { state.site = await api('/api/site'); } catch (e) { state.site = {}; }
  try { state.me = await api('/api/parent/me'); } catch (e) { state.me = null; }
  await new Promise((r) => setTimeout(r, Math.max(0, 900 - (Date.now() - started)))); // let the loading screen register
  hideSplash();
  if (!state.me) return renderLogin();
  if (state.me.must_change) return renderChangePassword(true);
  const saved = Number(store.get('ach-child'));
  state.child = state.me.children.find((c) => c.id === saved) || state.me.children[0] || null;
  route();
}

// ---------- login ----------
function renderLogin() {
  const wa = state.site?.whatsapp;
  root.innerHTML = `<div class="auth"><div>
    <div class="auth-head"><img src="/img/logo-256.png" alt=""><h1>Parent Portal</h1><p>${esc(state.site?.name || 'Achievers College')}</p></div>
    <form class="card stack" id="login" novalidate>
      <div><label for="phone">Phone number</label><input id="phone" type="tel" inputmode="tel" autocomplete="username" placeholder="e.g. 0803 000 0000" required></div>
      <div><label for="pw">Password</label><input id="pw" type="password" autocomplete="current-password" required></div>
      <div id="msg" hidden></div>
      <button class="btn btn-block" type="submit">Log in</button>
      <p class="small muted">Use the phone number you gave the school. Forgot your password or don't have one yet? Contact the school office${wa ? ` on <a href="https://wa.me/${esc(wa)}" target="_blank" rel="noopener">WhatsApp</a>` : ''}.</p>
    </form></div></div>`;
  $('#login').onsubmit = async (e) => {
    e.preventDefault();
    const btn = $('#login button'); btn.disabled = true;
    try {
      await api('/api/parent/login', { method: 'POST', body: { phone: $('#phone').value, password: $('#pw').value } });
      state.me = await api('/api/parent/me');
      if (state.me.must_change) return renderChangePassword(true);
      state.child = state.me.children[0] || null;
      location.hash = '#home'; route();
    } catch (err) { showMsg($('#msg'), err.message); btn.disabled = false; }
  };
}

function renderChangePassword(first) {
  const html = `<form class="stack" id="cp">
      ${first ? '<p>Welcome! Please choose your own password before you continue. You\'ll use it with your phone number to log in.</p>' : ''}
      <div><label for="cur">${first ? 'Password the school gave you' : 'Current password'}</label><input id="cur" type="password" autocomplete="current-password" required></div>
      <div><label for="np">New password <span class="hint">(at least 6 characters)</span></label><input id="np" type="password" autocomplete="new-password" minlength="6" required></div>
      <div><label for="np2">Type the new password again</label><input id="np2" type="password" autocomplete="new-password" required></div>
      <div id="cmsg" hidden></div><button class="btn btn-block" type="submit">Save password</button></form>`;
  const submit = (m, done) => {
    $('#cp', m).onsubmit = async (e) => {
      e.preventDefault();
      if ($('#np', m).value !== $('#np2', m).value) return showMsg($('#cmsg', m), 'The two new passwords are different.');
      try {
        await api('/api/parent/change-password', { method: 'POST', body: { current: $('#cur', m).value, next: $('#np', m).value } });
        toast('Password saved.'); done();
      } catch (err) { showMsg($('#cmsg', m), err.message); }
    };
  };
  if (first) {
    root.innerHTML = `<div class="auth"><div><div class="auth-head"><img src="/img/logo-256.png" alt=""><h1>Choose a password</h1><p>${esc(state.me.name)}</p></div><div class="card">${html}</div></div></div>`;
    submit(root, async () => { state.me = await api('/api/parent/me'); state.child = state.me.children[0] || null; location.hash = '#home'; route(); });
  } else modal('Change password', html, { onMount: (m, close) => submit(m, close) });
}

// ---------- shell ----------
function shell(active) {
  const me = state.me;
  const tabs = [['home', 'Home'], ['attendance', 'Attendance'], ['reports', 'Report Card'], ['messages', 'Messages']];
  root.innerHTML = `
    <header class="app-top"><div class="inner">
      <img src="/img/logo-256.png" alt="">
      <div class="title"><b>${esc(state.site?.name || 'Achievers College')}</b><span>Parent portal</span></div>
      <button class="icon-btn" id="bell" aria-label="Alerts${me.unread ? `, ${me.unread} new` : ''}">${ICON.bell}${me.unread ? `<span class="badge">${me.unread}</span>` : ''}</button>
      <button class="icon-btn" id="more" aria-label="Account">${ICON.menu}</button>
    </div></header>
    <main class="app" id="main">
      ${me.children.length > 1 ? `<div class="kids" role="group" aria-label="Choose a child">${me.children.map((c) => `<button class="kid" type="button" data-kid="${c.id}" aria-pressed="${c.id === state.child?.id}"><span class="av">${initials(c.name)}</span>${esc(c.other_names.split(' ')[0])}</button>`).join('')}</div>` : ''}
      <div id="view"></div>
    </main>
    <nav class="bottom-nav" aria-label="Portal sections"><div class="inner">
      ${tabs.map(([k, l]) => `<a href="#${k}" class="${k === active ? 'active' : ''}" ${k === active ? 'aria-current="page"' : ''}>${ICON[k]}${l}${k === 'messages' && me.unread_messages ? `<span class="badge">${me.unread_messages}</span>` : ''}</a>`).join('')}
    </div></nav>
    ${state.site?.whatsapp ? `<a class="wa-float" href="https://wa.me/${esc(state.site.whatsapp)}" target="_blank" rel="noopener" aria-label="Chat with the school on WhatsApp">${WA_ICON}</a>` : ''}`;
  $$('[data-kid]').forEach((b) => (b.onclick = () => { state.child = me.children.find((c) => c.id === Number(b.dataset.kid)); store.set('ach-child', state.child.id); route(); }));
  $('#bell').onclick = openAlerts;
  $('#more').onclick = () => modal('My account', `<p><strong>${esc(me.name)}</strong><br><span class="muted">${esc(me.phone)}</span></p>
    <div class="stack" style="margin-top:16px"><button class="btn btn-ghost btn-block" id="m-pw" type="button">Change password</button><button class="btn btn-ghost btn-block" id="m-install" type="button">Add to home screen</button><button class="btn btn-danger btn-block" id="m-out" type="button">Log out</button></div>`, {
    onMount: (m, close) => {
      $('#m-pw', m).onclick = () => { close(); renderChangePassword(false); };
      $('#m-install', m).onclick = () => { close(); showInstall(); };
      $('#m-out', m).onclick = async () => { await api('/api/parent/logout', { method: 'POST' }).catch(() => {}); state.me = null; location.hash = ''; renderLogin(); };
    },
  });
  return $('#view');
}

async function refreshMe() { try { state.me = await api('/api/parent/me'); state.child = state.me.children.find((c) => c.id === state.child?.id) || state.me.children[0] || null; } catch (e) { if (e.status === 401) state.me = null; } }

function noChildren(view) {
  view.innerHTML = '<div class="card"><h2>No children linked yet</h2><p class="muted" style="margin-top:6px">Your account isn\'t linked to a pupil yet. Please contact the school office.</p></div>';
}

// ---------- views ----------
const views = {};

views.home = async (view) => {
  const c = state.child; if (!c) return noChildren(view);
  const first = c.other_names.split(' ')[0];
  const t = c.today;
  const headline = { present: `${first} is in school today`, late: `${first} arrived late today`, absent: `${first} was marked absent today`, excused: `${first} is excused today`, sick: `${first} is marked sick today` }[t] || 'Attendance not taken yet today';
  const a = c.attendance;
  const isStandalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  view.innerHTML = `
    <section class="hero-card"><span class="eyebrow">${esc(c.class_name || '')} · ${esc(c.admission_no)}</span><h2>${esc(c.name)}</h2><p>${esc(headline)}</p>${statusChip(t)}</section>
    <section class="stat-row" aria-label="Attendance this term">
      <div class="stat"><b>${a.present}</b><span>Days present</span></div>
      <div class="stat"><b>${a.absent + a.sick + a.excused}</b><span>Days missed</span></div>
      <div class="stat"><b>${a.late}</b><span>Times late</span></div>
    </section>
    <section class="card"><div class="spread"><h2>Report cards</h2><a class="link" href="#reports">View</a></div><p class="muted small" id="home-rep">Checking…</p></section>
    <section class="card"><div class="spread"><h2>Recent alerts</h2><button class="link" id="all-alerts" type="button">See all</button></div><div class="list" id="home-alerts"><p class="empty">Loading…</p></div></section>
    ${isStandalone ? '' : `<section class="card install"><img src="/img/icon-192.png" alt=""><div class="grow" style="flex:1"><b>Get the app</b><p class="small muted">Add the portal to your home screen so it opens like an app.</p></div><button class="btn btn-sm" id="get-app" type="button">Add</button></section>`}`;
  $('#all-alerts').onclick = openAlerts;
  if ($('#get-app')) $('#get-app').onclick = showInstall;
  api(`/api/parent/children/${c.id}/reports`).then((r) => {
    $('#home-rep').textContent = r.reports.length ? `${r.reports[0].term} ${r.reports[0].session} report card is available.` : 'No report card has been published yet this term.';
  }).catch(() => {});
  const alerts = await api('/api/parent/notifications');
  $('#home-alerts').innerHTML = alerts.slice(0, 4).map(alertItem).join('') || '<p class="empty">No alerts yet.</p>';
  bindAlertLinks($('#home-alerts'));
};

views.attendance = async (view) => {
  const c = state.child; if (!c) return noChildren(view);
  const d = await api(`/api/parent/children/${c.id}/attendance`);
  const s = d.summary;
  view.innerHTML = `
    <section class="card"><span class="eyebrow">${esc(d.term)} · ${esc(d.session)}</span><h2>${esc(c.name)}</h2>
      <p class="muted">${s.opened ? `Present on ${s.present} of ${s.opened} school days this term (${Math.round((s.present / s.opened) * 100)}%).` : 'No attendance has been recorded this term yet.'}</p>
      <div class="row" style="margin-top:12px">${['present', 'late', 'absent', 'excused', 'sick'].map((k) => `<span class="chip s-${k}">${STATUS_LABEL[k]}: ${s[k]}</span>`).join('')}</div></section>
    <section class="card"><h2>Attendance history</h2><p class="muted small">Latest first</p>
      <div class="list" style="margin-top:6px">${d.records.map((r) => {
        const dt = toDate(r.date);
        return `<div class="list-item"><div class="cal-ic"><b>${dt.getDate()}</b><span>${dt.toLocaleDateString('en-GB', { month: 'short' })}</span></div><div class="grow"><b>${dt.toLocaleDateString('en-GB', { weekday: 'long' })}</b></div>${statusChip(r.status)}</div>`;
      }).join('') || '<p class="empty">No records yet.</p>'}</div></section>`;
};

views.reports = async (view) => {
  const c = state.child; if (!c) return noChildren(view);
  const d = await api(`/api/parent/children/${c.id}/reports`);
  view.innerHTML = `<section class="card" style="background:linear-gradient(135deg,var(--navy),var(--navy-2));color:#fff;border:0"><span class="eyebrow" style="color:var(--gold)">Results</span><h2 style="color:#fff">Report cards</h2><p style="color:#d3e1f5">Published report sheets for ${esc(c.other_names.split(' ')[0])}.</p></section>
    <section class="card"><h2>${esc(c.name)}</h2><p class="muted small">${esc(c.class_name || '')} · ${esc(c.admission_no)}</p>
      <div class="list" style="margin-top:8px">${d.reports.map((r) => `<button class="list-item" type="button" data-s="${esc(r.session)}" data-t="${esc(r.term)}"><div class="dot"></div><div class="grow"><b>${esc(r.term)}</b><span>${esc(r.session)} session</span></div><span class="chip s-published">View</span></button>`).join('')
        || `<div class="alert alert-info" style="margin-top:8px">Results for ${esc(d.current.term)} are being prepared. You'll get an alert as soon as the report card is published.</div>`}</div></section>`;
  $$('[data-s]', view).forEach((b) => (b.onclick = () => openReport(c.id, b.dataset.s, b.dataset.t)));
};

async function openReport(childId, session, term) {
  try {
    const r = await api(`/api/parent/children/${childId}/report?session=${encodeURIComponent(session)}&term=${encodeURIComponent(term)}`);
    modal(`${term} report card`, `<div class="row no-print" style="margin-bottom:12px"><button class="btn btn-sm" id="print" type="button">Print or save as PDF</button></div><div class="print-area">${renderReport(r)}</div>`, {
      wide: true, onMount: (m) => { $('#print', m).onclick = () => window.print(); },
    });
  } catch (e) { toast(e.message, 'error'); }
}

views.messages = async (view) => {
  const threads = await api('/api/parent/threads');
  view.innerHTML = `<section class="spread"><div><h2>Messages</h2><p class="muted small">Messages between you and the school</p></div><button class="btn btn-sm" id="new" type="button">New message</button></section>
    <section class="card"><div class="list">${threads.map((t) => `<a class="list-item" href="#thread-${t.id}">${t.unread ? '<span class="dot" aria-label="Unread"></span>' : '<span style="width:10px"></span>'}
      <div class="grow"><b>${esc(t.subject)}</b><span>${t.child ? `${esc(t.child)} · ` : ''}${esc(t.last_body || '')}</span></div><span class="small muted">${fmtWhen(t.last_at)}</span></a>`).join('') || '<p class="empty">No messages yet. Messages from the school will appear here.</p>'}</div></section>`;
  $('#new').onclick = () => modal('Message the school', `<form class="stack" id="nm">
      ${state.me.children.length ? `<div><label for="nm-child">About</label><select id="nm-child"><option value="">General (not about one child)</option>${state.me.children.map((c) => `<option value="${c.id}" ${c.id === state.child?.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>` : ''}
      <div><label for="nm-sub">Subject</label><input id="nm-sub" maxlength="120" required></div>
      <div><label for="nm-body">Message</label><textarea id="nm-body" rows="5" required></textarea></div>
      <div id="nm-msg" hidden></div><button class="btn btn-block" type="submit">Send</button></form>`, {
    onMount: (m, close) => {
      $('#nm', m).onsubmit = async (e) => {
        e.preventDefault();
        try {
          const r = await api('/api/parent/threads', { method: 'POST', body: { student_id: $('#nm-child', m)?.value || null, subject: $('#nm-sub', m).value, body: $('#nm-body', m).value } });
          close(); toast('Message sent.'); location.hash = `#thread-${r.id}`;
        } catch (err) { showMsg($('#nm-msg', m), err.message); }
      };
    },
  });
};

async function threadView(view, id) {
  const t = await api(`/api/parent/threads/${id}`);
  view.innerHTML = `<a class="link" href="#messages">← All messages</a>
    <section><h2>${esc(t.subject)}</h2>${t.child ? `<p class="muted small">About ${esc(t.child)}</p>` : ''}</section>
    <section class="chat">${t.messages.map((m) => `<div class="bubble ${m.sender_type === 'parent' ? 'me' : 'them'}">${esc(m.body)}<small>${m.sender_type === 'parent' ? 'You' : esc(m.sender)} · ${fmtWhen(m.created_at)}</small></div>`).join('')}</section>
    <form class="reply-bar" id="rp"><label for="rp-body" class="sr" hidden>Reply</label><textarea id="rp-body" placeholder="Write a reply…" required></textarea><button class="btn" type="submit">Send</button></form>`;
  window.scrollTo(0, document.body.scrollHeight);
  $('#rp').onsubmit = async (e) => {
    e.preventDefault();
    const body = $('#rp-body').value.trim(); if (!body) return;
    try { await api(`/api/parent/threads/${id}/messages`, { method: 'POST', body: { body } }); route(); } catch (err) { toast(err.message, 'error'); }
  };
  refreshMe();
}

// ---------- alerts ----------
function alertItem(n) {
  return `<button class="list-item" type="button" data-link="${esc(n.link || '')}">${n.read_at ? '<span style="width:10px"></span>' : '<span class="dot" aria-label="New"></span>'}
    <div class="grow"><b>${esc(n.title)}</b><span style="white-space:normal">${esc(n.body)}</span></div><span class="small muted">${fmtWhen(n.created_at)}</span></button>`;
}
function bindAlertLinks(el, close) {
  $$('[data-link]', el).forEach((b) => (b.onclick = () => {
    const [kind, a, s, t] = (b.dataset.link || '').split(':');
    if (close) close();
    const pick = (id) => { const k = state.me.children.find((c) => c.id === Number(id)); if (k) { state.child = k; store.set('ach-child', k.id); } };
    if (kind === 'thread') location.hash = `#thread-${a}`;
    else if (kind === 'attendance') { pick(a); location.hash = '#attendance'; route(); }
    else if (kind === 'report') { pick(a); openReport(Number(a), s, t); }
  }));
}
async function openAlerts() {
  const list = await api('/api/parent/notifications');
  modal('Alerts', `<div class="list">${list.map(alertItem).join('') || '<p class="empty">No alerts yet.</p>'}</div>`, { onMount: (m, close) => bindAlertLinks(m, close) });
  if (list.some((n) => !n.read_at)) { await api('/api/parent/notifications/read', { method: 'POST' }); state.me.unread = 0; const b = $('#bell .badge'); if (b) b.remove(); }
}

function showInstall() {
  if (state.installPrompt) { state.installPrompt.prompt(); state.installPrompt = null; return; }
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  modal('Add to your home screen', ios
    ? '<ol class="stack" style="padding-left:20px"><li>Open this page in <strong>Safari</strong>.</li><li>Tap the <strong>Share</strong> button (the square with an arrow).</li><li>Choose <strong>Add to Home Screen</strong>, then tap <strong>Add</strong>.</li></ol>'
    : '<ol class="stack" style="padding-left:20px"><li>Open this page in <strong>Chrome</strong>.</li><li>Tap the <strong>⋮</strong> menu at the top right.</li><li>Choose <strong>Add to Home screen</strong> or <strong>Install app</strong>.</li></ol>');
}

// ---------- router ----------
async function route() {
  if (!state.me) return renderLogin();
  const h = location.hash.slice(1) || 'home';
  const tab = h.startsWith('thread-') ? 'messages' : (views[h] ? h : 'home');
  await refreshMe(); // keep alert and message counts current
  if (!state.me) return renderLogin();
  const view = shell(tab);
  view.innerHTML = '<p class="empty">Loading…</p>';
  try {
    if (h.startsWith('thread-')) await threadView(view, Number(h.slice(7)));
    else await views[tab](view);
  } catch (e) {
    if (e.status === 401) { state.me = null; return renderLogin(); }
    view.innerHTML = `<div class="alert alert-error">${esc(e.message)}</div>`;
  }
}
window.addEventListener('hashchange', route);
boot();
