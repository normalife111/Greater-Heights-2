// Shared header/footer and helpers for the public site
(function () {
  if (document.body.classList.contains('admin')) return; // admin panel has its own layout
  const links = [
    ['/', 'Home'], ['/#about', 'About'], ['/#programs', 'Academics'], ['/#news', 'News'],
    ['/admission-status', 'Admission Status'], ['/fees', 'Pay Fees'], ['/results', 'Results'],
  ];
  const here = location.pathname.replace(/\.html$/, '').replace(/\/$/, '') || '/';

  const header = document.createElement('header');
  header.className = 'site-header';
  header.innerHTML = `
    <div class="container">
      <a class="brand" href="/"><img src="/img/logo.jpg" alt="Oakridge crest">
        <span>Oakridge<small>International Academy</small></span></a>
      <button class="menu-toggle" aria-label="Open menu" aria-expanded="false"><i class="fas fa-bars"></i></button>
      <ul class="nav">
        ${links.map(([href, label]) => `<li><a href="${href}" class="${href === here ? 'active' : ''}">${label}</a></li>`).join('')}
        <li><a href="/apply" class="nav-cta">Apply Now</a></li>
      </ul>
    </div>`;
  document.body.prepend(header);
  const nav = header.querySelector('.nav');
  const toggle = header.querySelector('.menu-toggle');
  toggle.addEventListener('click', () => {
    const open = nav.classList.toggle('open');
    toggle.setAttribute('aria-expanded', open);
  });
  nav.addEventListener('click', (e) => { if (e.target.tagName === 'A') nav.classList.remove('open'); });

  const footer = document.createElement('footer');
  footer.className = 'site-footer';
  footer.innerHTML = `
    <div class="container">
      <div class="footer-grid">
        <div>
          <h4>Oakridge International Academy</h4>
          <p>A co-educational day and boarding secondary school dedicated to academic distinction, character development and digital innovation.</p>
        </div>
        <div>
          <h4>Portals</h4>
          <a href="/apply">Online Admission</a>
          <a href="/admission-status">Admission Status</a>
          <a href="/fees">School Fees</a>
          <a href="/results">Result Checker</a>
        </div>
        <div>
          <h4>Contact</h4>
          <div id="footer-contact"></div>
          <a href="/admin">Staff Login</a>
        </div>
      </div>
      <div class="footer-bottom">
        <span>© ${new Date().getFullYear()} Oakridge International Academy. All rights reserved.</span>
        <span>JSS 1 – SS 3 · Nigerian Curriculum & Cambridge IGCSE</span>
      </div>
    </div>`;
  document.body.append(footer);

  // contact details are managed by the admin under Settings
  fetch('/api/site').then((r) => r.json()).then((site) => {
    const c = site.contact || {};
    const e = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    const wa = String(c.whatsapp || '').replace(/\D/g, '');
    footer.querySelector('#footer-contact').innerHTML = [
      c.address && `<p>${e(c.address)}</p>`,
      c.phone && `<a href="tel:${e(c.phone)}">${e(c.phone)}</a>`,
      c.email && `<a href="mailto:${e(c.email)}">${e(c.email)}</a>`,
      wa && `<a href="https://wa.me/${wa}" target="_blank" rel="noopener">WhatsApp us</a>`,
    ].filter(Boolean).join('');
  }).catch(() => {});
})();

async function api(url, opts = {}) {
  const o = { credentials: 'same-origin', ...opts, headers: { ...(opts.headers || {}) } };
  if (o.body && !(o.body instanceof FormData) && typeof o.body !== 'string') {
    o.body = JSON.stringify(o.body);
    o.headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(url, o);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const err = new Error(data.error || 'Request failed.'); err.status = res.status; throw err; }
  return data;
}

const naira = (n) => '₦' + Number(n || 0).toLocaleString('en-NG');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// dates are 'YYYY-MM-DD' (local) or SQLite 'YYYY-MM-DD HH:MM:SS' (UTC)
const fmtDate = (d) => d ? new Date(d.length === 10 ? d + 'T00:00:00' : d.replace(' ', 'T') + 'Z')
  .toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const statusBadge = (s) => {
  const cls = { 'Under Review': 'review', 'Invited for Exam': 'exam', Admitted: 'admitted', 'Not Admitted': 'not',
    success: 'success', pending: 'pending', failed: 'failed' }[s] || 'review';
  return `<span class="badge badge-${cls}">${esc(s)}</span>`;
};
function showMsg(el, text, kind = 'error') {
  el.className = `alert alert-${kind}`;
  el.textContent = text;
  el.classList.remove('hidden');
}
function sessionOptions(current) {
  const y = parseInt((current || '2026/2027').slice(0, 4), 10);
  return [y - 2, y - 1, y, y + 1].map((s) => `${s}/${s + 1}`)
    .map((s) => `<option ${s === current ? 'selected' : ''}>${s}</option>`).join('');
}
