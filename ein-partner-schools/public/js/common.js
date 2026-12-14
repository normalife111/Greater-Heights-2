// Shared helpers for the school portal and admin panel (from the Achievers College portal).
// Pop-ups go into #ein-layer, which carries the panels' styles; the rest of the website is untouched.
const einLayer = () => document.getElementById('ein-layer') || document.body;
async function api(url, opts = {}) {
  const o = { credentials: 'same-origin', ...opts, headers: { ...(opts.headers || {}) } };
  if (o.body && !(o.body instanceof FormData) && typeof o.body !== 'string') {
    o.body = JSON.stringify(o.body);
    o.headers['Content-Type'] = 'application/json';
  }
  let res;
  try { res = await fetch(url, o); } catch (e) {
    const err = new Error("Can't reach the server. Check your internet connection and try again."); err.status = 0; throw err;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const err = new Error(data.error || 'Something went wrong.'); err.status = res.status; err.data = data; throw err; }
  return data;
}

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const toDate = (d) => (d ? new Date(d.length === 10 ? d + 'T12:00:00' : d.replace(' ', 'T') + 'Z') : null);
const fmtDate = (d, opts = { day: 'numeric', month: 'short', year: 'numeric' }) => (d ? toDate(d).toLocaleDateString('en-GB', opts) : '');
const fmtDay = (d) => fmtDate(d, { weekday: 'short', day: 'numeric', month: 'short' });
function fmtWhen(d) {
  if (!d) return '';
  const t = toDate(d); const diff = (Date.now() - t.getTime()) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)} min ago`;
  if (diff < 86400 && t.getDate() === new Date().getDate()) return t.toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit' });
  return t.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

function toast(text, kind = '') {
  const t = document.createElement('div');
  t.className = `toast ${kind}`; t.textContent = text; t.setAttribute('role', 'status');
  einLayer().append(t);
  setTimeout(() => t.remove(), 3500);
}

function modal(title, html, { wide = false, onMount } = {}) {
  const back = document.createElement('div');
  back.className = 'modal-back';
  back.innerHTML = `<div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
    <button class="modal-x no-print" aria-label="Close" type="button">&times;</button><h2>${esc(title)}</h2><div class="modal-body">${html}</div></div>`;
  einLayer().append(back);
  const close = () => back.remove();
  $('.modal-x', back).onclick = close;
  back.addEventListener('click', (e) => { if (e.target === back) close(); });
  document.addEventListener('keydown', function onKey(e) { if (e.key === 'Escape') { close(); document.removeEventListener('keydown', onKey); } });
  if (onMount) onMount($('.modal', back), close);
  return close;
}

function confirmBox(title, text, okLabel = 'Confirm', danger = false) {
  return new Promise((resolve) => {
    let done = false; let el = null;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    modal(title, `<p>${esc(text)}</p><div class="row end" style="margin-top:18px"><button class="btn btn-ghost" data-no type="button">Cancel</button><button class="btn ${danger ? 'btn-danger' : ''}" data-ok type="button">${esc(okLabel)}</button></div>`, {
      onMount: (m, c) => {
        el = m;
        $('[data-ok]', m).onclick = () => { finish(true); c(); };
        $('[data-no]', m).onclick = () => { finish(false); c(); };
      },
    });
    // closed with the X, Escape or a click outside = cancel
    const obs = new MutationObserver(() => { if (el && !document.body.contains(el)) { obs.disconnect(); finish(false); } });
    obs.observe(document.body, { childList: true });
  });
}

const naira = (n) => `₦${Number(n || 0).toLocaleString('en-NG')}`;
// Class times are Lagos time, stored as YYYY-MM-DDTHH:MM
function fmtClass(s) {
  if (!s) return '';
  const [d, t] = s.split('T'); const [y, m, day] = d.split('-').map(Number); const [hh, mm] = t.split(':').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, day, hh, mm));
  const date = dt.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const time = dt.toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'UTC' });
  return `${date}, ${time}`;
}

// Shows a new login and temporary password once, with a copy button.
function credentials(title, rows, note) {
  modal(title, `<p class="muted" style="margin-bottom:12px">${esc(note)}</p>
    <div class="table-wrap"><table><thead><tr><th>Name</th><th>Login</th><th>Temporary password</th></tr></thead><tbody>
    ${rows.map((i) => `<tr><td>${esc(i.name)}</td><td>${esc(i.login)}</td><td><span class="secret">${esc(i.password)}</span></td></tr>`).join('')}</tbody></table></div>
    <p class="alert alert-warn" style="margin-top:14px">This password is shown only once. They will be asked to choose their own when they first log in.</p>
    <div class="row end" style="margin-top:14px"><button class="btn btn-ghost" type="button" data-copy>Copy</button></div>`, {
    onMount: (m) => {
      $('[data-copy]', m).onclick = async () => {
        const text = rows.map((i) => `${i.name}\nLogin: ${i.login}\nTemporary password: ${i.password}\n${location.origin}${i.url || ''}`).join('\n\n');
        try { await navigator.clipboard.writeText(text); toast('Copied.'); } catch { toast('Select the text to copy it.', 'error'); }
      };
    },
  });
}

// Runs an action and shows any error as a toast.
async function guard(fn) { try { await fn(); } catch (e) { toast(e.message, 'error'); } }
function showMsg(el, text, kind = 'error') { el.className = `alert alert-${kind}`; el.textContent = text; el.hidden = false; }
