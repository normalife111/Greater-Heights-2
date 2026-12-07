// Parent alerts: always saved in the portal; also sent by WhatsApp Business (Cloud API) when configured.
//
// WhatsApp setup (see README): a Meta Business account, a WhatsApp Business phone number, and an approved
// message template whose body has ONE variable, for example:
//   "Achievers College: {{1}} Open the parent portal for details."
const { db, getSetting } = require('../db');

const WA = {
  token: process.env.WHATSAPP_TOKEN || '',
  phoneId: process.env.WHATSAPP_PHONE_NUMBER_ID || '',
  template: process.env.WHATSAPP_TEMPLATE || 'school_alert',
  lang: process.env.WHATSAPP_TEMPLATE_LANG || 'en',
  version: process.env.WHATSAPP_API_VERSION || 'v23.0',
};
const whatsappEnabled = () => Boolean(WA.token && WA.phoneId);

async function sendWhatsApp(parentId, phone, text) {
  const log = db.prepare('INSERT INTO whatsapp_log (parent_id, phone, text, status, error) VALUES (?, ?, ?, ?, ?)');
  try {
    const res = await fetch(`https://graph.facebook.com/${WA.version}/${WA.phoneId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${WA.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp', to: phone, type: 'template',
        template: { name: WA.template, language: { code: WA.lang }, components: [{ type: 'body', parameters: [{ type: 'text', text: text.slice(0, 900) }] }] },
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error?.message || `HTTP ${res.status}`);
    await log.run(parentId, phone, text, 'sent', null);
  } catch (e) {
    await log.run(parentId, phone, text, 'failed', String(e.message).slice(0, 300)).catch(() => {});
  }
}

/**
 * Notify parents. `items` = [{ parentId, kind, title, body, link }].
 */
async function notify(items) {
  const ins = db.prepare('INSERT INTO notifications (parent_id, kind, title, body, link) VALUES (?, ?, ?, ?, ?)');
  for (const n of items) await ins.run(n.parentId, n.kind, n.title, n.body, n.link || null);
  if (!whatsappEnabled() || (await getSetting('whatsapp_alerts', '1')) !== '1') return;
  const phones = db.prepare('SELECT id, phone FROM parents WHERE id = ?');
  // On serverless hosts the request may end soon after, so WhatsApp sends are awaited too.
  await Promise.all(items.map(async (n) => {
    const p = await phones.get(n.parentId);
    return p ? sendWhatsApp(p.id, p.phone, n.body) : null;
  }));
}

const parentsOf = async (studentId) => (await db.prepare('SELECT parent_id FROM student_parents WHERE student_id = ?').all(studentId)).map((r) => r.parent_id);

module.exports = { notify, parentsOf, whatsappEnabled, WA };
