// Shared helpers for the portal and staff panel
async function api(url, opts = {}) {
  const o = { credentials: 'same-origin', ...opts, headers: { ...(opts.headers || {}) } };
  if (o.body && !(o.body instanceof FormData) && typeof o.body !== 'string') {
    o.body = JSON.stringify(o.body);
    o.headers['Content-Type'] = 'application/json';
  }
  let res;
  try { res = await fetch(url, o); } catch (e) {
    const err = new Error("Can't reach the school's server. Check your internet connection and try again."); err.status = 0; throw err;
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
const todayISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const STATUS_LABEL = { present: 'Present', late: 'Late', absent: 'Absent', excused: 'Excused', sick: 'Sick' };
const statusChip = (s) => `<span class="chip s-${s || 'none'}">${esc(STATUS_LABEL[s] || 'Not marked')}</span>`;
const initials = (name) => String(name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

function toast(text, kind = '') {
  const t = document.createElement('div');
  t.className = `toast ${kind}`; t.textContent = text; t.setAttribute('role', 'status');
  document.body.append(t);
  setTimeout(() => t.remove(), 3500);
}

function modal(title, html, { wide = false, onMount } = {}) {
  const back = document.createElement('div');
  back.className = 'modal-back';
  back.innerHTML = `<div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
    <button class="modal-x no-print" aria-label="Close" type="button">&times;</button><h2>${esc(title)}</h2><div class="modal-body">${html}</div></div>`;
  document.body.append(back);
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

function showMsg(el, text, kind = 'error') { el.className = `alert alert-${kind}`; el.textContent = text; el.hidden = false; }

const WA_ICON = '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M16 3C8.8 3 3 8.7 3 15.8c0 2.5.7 4.9 2 7L3 29l6.4-2c2 1.1 4.3 1.7 6.6 1.7 7.2 0 13-5.7 13-12.8S23.2 3 16 3zm0 23.4c-2.1 0-4.1-.6-5.9-1.7l-.4-.3-3.8 1.2 1.2-3.7-.3-.4c-1.2-1.8-1.9-3.9-1.9-6.1 0-5.9 4.9-10.6 11-10.6s11 4.8 11 10.6-4.9 11-10.9 11zm6-7.9c-.3-.2-1.9-.9-2.2-1s-.5-.2-.7.2-.8 1-1 1.2-.4.2-.7.1c-.3-.2-1.4-.5-2.6-1.6-1-.9-1.6-1.9-1.8-2.2s0-.5.1-.6l.5-.6c.2-.2.2-.4.3-.6s0-.4 0-.6l-1-2.4c-.3-.6-.5-.5-.7-.5h-.6c-.2 0-.6.1-.9.4s-1.2 1.1-1.2 2.7 1.2 3.1 1.4 3.3 2.4 3.6 5.7 5c.8.3 1.4.5 1.9.7.8.3 1.5.2 2.1.1.6-.1 1.9-.8 2.2-1.5s.3-1.4.2-1.5-.3-.2-.6-.4z"/></svg>';

// ---------- report card renderer (portal + staff) ----------
function renderReport(r, { signatureUrl = '/api/signature' } = {}) {
  const n = (v) => (v === null || v === undefined ? '' : v);
  const ratingRows = (list) => list.map((k) => `<div>${esc(k)}</div><div><strong>${r.ratings[k] ? `${r.ratings[k]}` : '–'}</strong></div>`).join('');
  return `<div class="report">
    <div class="rc-head"><img src="/img/logo-256.png" alt=""><div><h2>${esc(r.school.name)}</h2><div class="motto">${esc(r.school.motto)}</div>
      <div class="small">${esc(r.school.address)} · ${esc(r.school.phones)}${r.school.email ? ` · ${esc(r.school.email)}` : ''}</div></div><span class="spacer"></span></div>
    <div class="rc-title">${esc(r.term)} Report Sheet · ${esc(r.session)} Session</div>
    <div class="rc-info">
      <div><span>Name</span>${esc(r.student.name)}</div><div><span>Admission no.</span>${esc(r.student.admission_no)}</div>
      <div><span>Class</span>${esc(r.student.class_name)}</div><div><span>Gender</span>${esc(r.student.gender)}</div>
      <div><span>Position</span>${esc(r.position)} of ${r.class_size}</div><div><span>Average</span>${r.average}%</div>
      <div><span>Class average</span>${r.class_average}%</div><div><span>Attendance</span>${r.attendance.present} of ${r.attendance.opened} days</div>
    </div>
    <div class="table-wrap"><table>
      <thead><tr><th>Subject</th><th class="num">1st Test <span class="rc-opt">(${r.max.ca1})</span></th><th class="num">2nd Test <span class="rc-opt">(${r.max.ca2})</span></th><th class="num">Exam <span class="rc-opt">(${r.max.exam})</span></th><th class="num">Total</th><th class="center">Grade</th><th class="rc-opt">Remark</th><th class="num rc-opt">Class Avg</th><th class="num rc-opt">Highest</th><th class="num rc-opt">Lowest</th></tr></thead>
      <tbody>${r.subjects.map((s) => `<tr><td>${esc(s.subject)}</td><td class="num">${n(s.ca1)}</td><td class="num">${n(s.ca2)}</td><td class="num">${n(s.exam)}</td>
        <td class="num"><strong>${s.total}</strong></td><td class="center"><strong>${s.grade}</strong></td><td class="rc-opt">${s.remark}</td><td class="num rc-opt">${s.class_average}</td><td class="num rc-opt">${s.highest}</td><td class="num rc-opt">${s.lowest}</td></tr>`).join('')}</tbody>
      <tfoot><tr><td><strong>Total</strong></td><td colspan="3"></td><td class="num"><strong>${r.total}</strong> / ${r.obtainable}</td><td class="center"><strong>${r.overall.grade}</strong></td><td colspan="4" class="rc-opt">${r.overall.remark}</td></tr></tfoot>
    </table></div>
    <div class="rc-two">
      <div class="rc-box"><h4>Behaviour (Affective)</h4><div class="rc-kv">${ratingRows(r.rating_labels.affective)}</div></div>
      <div class="rc-box"><h4>Skills (Psychomotor)</h4><div class="rc-kv">${ratingRows(r.rating_labels.psychomotor)}</div>
        <p class="small muted" style="margin-top:6px">5 Excellent · 4 Very good · 3 Good · 2 Fair · 1 Poor</p></div>
    </div>
    <div class="rc-two">
      <div class="rc-box"><h4>Attendance</h4><div class="rc-kv">
        <div>Times school opened</div><div><strong>${r.attendance.opened}</strong></div><div>Present (incl. late)</div><div><strong>${r.attendance.present}</strong></div>
        <div>Late</div><div><strong>${r.attendance.late}</strong></div><div>Absent / excused / sick</div><div><strong>${r.attendance.absent} / ${r.attendance.excused} / ${r.attendance.sick}</strong></div></div></div>
      <div class="rc-box"><h4>Grading</h4><p class="small">${esc(r.grade_scale)}</p>${r.next_term_begins ? `<p style="margin-top:8px"><strong>Next term begins:</strong> ${fmtDate(r.next_term_begins, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p>` : ''}</div>
    </div>
    <div class="rc-box" style="margin-top:10px"><h4>Class teacher's comment</h4><p>${esc(r.teacher_comment) || '<span class="muted">—</span>'}</p></div>
    <div class="rc-box" style="margin-top:10px"><h4>${esc(r.school.principal_title || 'Principal')}'s comment</h4><p>${esc(r.principal_comment) || '<span class="muted">—</span>'}</p></div>
    <div class="rc-sign">
      <div class="small muted">${r.published ? 'Published' : 'Draft: not yet visible to parents'}</div>
      <div>${r.school.has_signature ? `<img src="${signatureUrl}" alt="Signature">` : '<div style="height:46px"></div>'}<div class="sigline">${esc(r.school.principal)}<br>${esc(r.school.principal_title || 'Principal')}</div></div>
    </div>
    <div class="rc-foot">This report was produced from the ${esc(r.school.name)} portal.</div>
  </div>`;
}
