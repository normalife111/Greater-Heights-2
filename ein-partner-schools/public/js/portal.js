// EIN Partner Schools school portal. It lives in the website page's #portal section.
window.EIN_PORTAL = (function () {
const root = document.getElementById('portal-root');
// Look things up inside this panel only: the website page has elements with the same ids.
const $ = (sel, r = root) => r.querySelector(sel);
const $$ = (sel, r = root) => [...r.querySelectorAll(sel)];

let me = null;
let booted = false;

function renderLogin() {
  root.innerHTML = `<div class="login-wrap"><div><form class="card stack" id="pt-login">
    <div class="login-head"><img src="/img/logo.png" alt="" width="56" height="56"><div><h1 style="font-size:1.4rem">School Login</h1><p class="muted small">EIN Partner Schools Initiative</p></div></div>
    <div><label for="pt-e">Email address</label><input id="pt-e" type="email" autocomplete="username" autocapitalize="none" required></div>
    <div><label for="pt-p">Password</label><input id="pt-p" type="password" autocomplete="current-password" required></div>
    <div id="pt-lmsg" hidden></div><button class="btn btn-block" type="submit">Sign in</button>
    <p class="small muted">Your login is sent to you once EIN Africa confirms your registration. Forgot your password? Call <a href="tel:+2348133529324">+234 813 352 9324</a> to have it reset.</p></form>
    <p class="login-foot">Not a partner school yet? <a href="#register">Register your school</a></p></div></div>`;
  $('#pt-login').onsubmit = async (e) => {
    e.preventDefault();
    try { await api('/api/school/login', { method: 'POST', body: { email: $('#pt-e').value, password: $('#pt-p').value } }); boot(); } catch (err) { showMsg($('#pt-lmsg'), err.message); }
  };
}

async function boot() {
  try { me = await api('/api/school/me'); } catch (e) { return renderLogin(); }
  if (me.must_change) return firstPassword();
  dashboard();
}

function firstPassword() {
  root.innerHTML = `<div class="login-wrap"><form class="card stack" id="pt-fp"><h1 style="font-size:1.35rem">Choose your password</h1>
    <p class="muted">Welcome, ${esc(me.name)}. Please replace the temporary password before you continue.</p>
    <div><label for="pt-c">Temporary password</label><input id="pt-c" type="password" autocomplete="current-password" required></div>
    <div><label for="pt-n">New password <span class="hint">(at least 8 characters)</span></label><input id="pt-n" type="password" autocomplete="new-password" required minlength="8"></div>
    <div><label for="pt-n2">Type it again</label><input id="pt-n2" type="password" autocomplete="new-password" required></div>
    <div id="pt-fmsg" hidden></div><button class="btn btn-block" type="submit">Save and continue</button></form></div>`;
  $('#pt-fp').onsubmit = async (e) => {
    e.preventDefault();
    if ($('#pt-n').value !== $('#pt-n2').value) return showMsg($('#pt-fmsg'), 'The two new passwords are different.');
    try { await api('/api/school/change-password', { method: 'POST', body: { current: $('#pt-c').value, next: $('#pt-n').value } }); boot(); } catch (err) { showMsg($('#pt-fmsg'), err.message); }
  };
}

function dashboard() {
  const cur = me.accounts[0];
  const [next, ...later] = me.classes;
  const started = next && next.starts_at <= me.now;
  root.innerHTML = `<div class="portal-main">
      <div class="portal-bar"><div><p class="eyebrow">School portal · ${esc(me.package || 'Partner school')}</p><h1 style="font-size:1.8rem">${esc(me.name)}</h1></div>
        <div class="row"><button class="btn btn-ghost btn-sm" id="pt-cpw" type="button">Change password</button><button class="btn btn-ghost btn-sm" id="pt-out" type="button">Sign out</button></div></div>

      ${next ? `<section class="next-class" aria-labelledby="nc-t">
        <p class="eyebrow">${started ? 'Happening now' : 'Your next class'}</p>
        <h2 id="pt-nc-t" style="font-size:1.45rem">${esc(next.title)}</h2>
        <p class="when">${esc(fmtClass(next.starts_at))} <span style="font-weight:500;opacity:.8">(Lagos time)</span></p>
        ${next.note ? `<p>${esc(next.note)}</p>` : ''}
        ${next.link ? `<a class="btn" href="${esc(next.link)}" target="_blank" rel="noopener">Join the class</a><p class="small" style="opacity:.85;overflow-wrap:anywhere">${esc(next.link)}</p>`
          : '<p class="small" style="opacity:.85">The link will appear here once EIN Africa adds it.</p>'}
      </section>` : `<section class="card"><h2>Your next class</h2><p class="muted" style="margin-top:6px">No class is scheduled yet. The date and link will appear here once EIN Africa sets them.</p></section>`}

      <section class="card" aria-labelledby="pay-t">
        <div class="spread"><h2 id="pt-pay-t">Payments${cur ? `: ${esc(cur.session_label)}` : ''}</h2>${cur ? `<span class="small muted">Updated ${fmtDate(cur.updated_at)}</span>` : ''}</div>
        ${cur ? `<div class="tiles" style="margin:14px 0 0">
          <div class="tile"><b class="money">${naira(cur.amount)}</b><span>Amount</span></div>
          <div class="tile paid"><b class="money">${naira(cur.paid)}</b><span>Paid</span></div>
          <div class="tile ${cur.outstanding ? 'owe' : ''}"><b class="money">${naira(cur.outstanding)}</b><span>Outstanding</span></div>
          <div class="tile"><b class="money">${naira(cur.balance)}</b><span>Balance</span></div></div>
          ${cur.note ? `<p class="alert alert-info" style="margin-top:12px">${esc(cur.note)}</p>` : ''}
          ${cur.outstanding ? `<p class="small muted" style="margin-top:12px">Pay into <strong>EIN Educational Services</strong>, Moniepoint, account <strong>6444318924</strong>, and send your receipt on WhatsApp to <a href="https://wa.me/2348039547006" target="_blank" rel="noopener">+234 803 954 7006</a>.</p>` : ''}`
          : '<p class="muted" style="margin-top:6px">No payment record yet. EIN Africa updates this once your payment is confirmed.</p>'}
      </section>

      ${me.accounts.length > 1 ? `<section class="card"><h2>Payment history</h2><div class="table-wrap" style="margin-top:8px"><table>
        <thead><tr><th>Session</th><th class="num">Amount</th><th class="num">Paid</th><th class="num">Outstanding</th><th class="num">Balance</th></tr></thead><tbody>
        ${me.accounts.map((a) => `<tr><td>${esc(a.session_label)}</td><td class="num money">${naira(a.amount)}</td><td class="num money">${naira(a.paid)}</td><td class="num money">${naira(a.outstanding)}</td><td class="num money">${naira(a.balance)}</td></tr>`).join('')}
        </tbody></table></div></section>` : ''}

      ${later.length ? `<section class="card"><h2>Coming up</h2><div class="table-wrap" style="margin-top:8px"><table><tbody>
        ${later.map((c) => `<tr><td><strong>${esc(c.title)}</strong></td><td>${esc(fmtClass(c.starts_at))}</td><td class="num">${c.link ? `<a href="${esc(c.link)}" target="_blank" rel="noopener">Link</a>` : '<span class="small muted">Link to follow</span>'}</td></tr>`).join('')}
        </tbody></table></div></section>` : ''}

      <p class="small muted center">Questions? Call EIN Africa on <a href="tel:+2348133529324">+234 813 352 9324</a> or <a href="tel:+2348039547006">+234 803 954 7006</a>.</p>
    </div>`;
  $('#pt-out').onclick = async () => { await api('/api/school/logout', { method: 'POST' }).catch(() => {}); me = null; renderLogin(); };
  $('#pt-cpw').onclick = () => modal('Change password', `<form class="stack" id="cp"><div><label for="cp1">Current password</label><input id="cp1" type="password" autocomplete="current-password" required></div>
    <div><label for="cp2">New password <span class="hint">(at least 8 characters)</span></label><input id="cp2" type="password" autocomplete="new-password" required minlength="8"></div>
    <div id="cpm" hidden></div><div class="row end"><button class="btn" type="submit">Save</button></div></form>`, {
    onMount: (m, close) => { $('#cp', m).onsubmit = async (e) => { e.preventDefault(); try { await api('/api/school/change-password', { method: 'POST', body: { current: $('#cp1', m).value, next: $('#cp2', m).value } }); close(); toast('Password changed.'); } catch (err) { showMsg($('#cpm', m), err.message); } }; },
  });
}

// Refresh when the school comes back to the tab, so a newly added link shows up.
document.addEventListener('visibilitychange', () => { if (!document.hidden && me && !me.must_change && root.offsetParent) api('/api/school/me').then((d) => { me = d; dashboard(); }).catch(() => {}); });
// Called by the website each time the #portal section is shown: refreshes the dashboard.
function show() {
  if (!booted) { booted = true; return boot(); }
  if (me && !me.must_change) api('/api/school/me').then((d) => { me = d; dashboard(); }).catch(() => boot());
}
return { show };
})();
