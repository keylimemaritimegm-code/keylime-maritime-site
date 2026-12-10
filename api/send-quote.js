// Vercel serverless function: emails website quote requests through Resend.
//
// Required environment variable (Vercel → Project → Settings → Environment Variables):
//   RESEND_API_KEY   your Resend API key (re_...)
// Optional:
//   RESEND_FROM      sender, e.g. "Key Lime Maritime <quotes@keylimemaritime.com>"
//                    (needs a domain verified in Resend). Defaults to Resend's test sender.
//   QUOTE_TO_EMAIL   where requests go. Defaults to keylimemaritime@gmail.com.

const TO_EMAIL   = process.env.QUOTE_TO_EMAIL || 'keylimemaritime@gmail.com';
const FROM_EMAIL = process.env.RESEND_FROM    || 'Key Lime Maritime Website <onboarding@resend.dev>';

const esc = (s) => String(s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const clean = (s, max) => String(s == null ? '' : s).trim().slice(0, max);

module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ success: false, message: 'Method not allowed' });
  }

  if (!process.env.RESEND_API_KEY) {
    console.error('RESEND_API_KEY is not set');
    return res.status(500).json({ success: false, message: 'Email is not configured' });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = {}; }
  }
  body = body || {};

  // Honeypot: real visitors never fill this hidden field. Pretend success for bots.
  if (clean(body.website, 200)) return res.status(200).json({ success: true });

  const subject = clean(body.subject, 150) || 'Website Quote Request';
  const fields  = Array.isArray(body.fields) ? body.fields.slice(0, 30) : [];
  const rows = fields
    .filter((f) => Array.isArray(f) && f.length === 2)
    .map(([label, value]) => [clean(label, 60), clean(value, 4000) || '—']);

  const get = (label) => (rows.find(([l]) => l.toLowerCase() === label) || [])[1] || '';
  const name  = get('name');
  const phone = get('phone');
  if (name.length < 2 || !/^[\d\s()\-+.]{7,}$/.test(phone)) {
    return res.status(400).json({ success: false, message: 'Name and phone are required' });
  }

  const replyTo = clean(body.reply_to, 200);
  const validReplyTo = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(replyTo) ? replyTo : undefined;

  const html = `
    <div style="font-family:Arial,Helvetica,sans-serif;max-width:600px;color:#0b1520">
      <h2 style="margin:0 0 4px">${esc(subject)}</h2>
      <p style="margin:0 0 18px;color:#667">New request from keylimemaritime.com</p>
      <table cellpadding="8" cellspacing="0" style="border-collapse:collapse;width:100%">
        ${rows.map(([l, v]) => `
          <tr>
            <td style="border-bottom:1px solid #e5e8ea;font-weight:bold;white-space:nowrap;vertical-align:top;width:150px">${esc(l)}</td>
            <td style="border-bottom:1px solid #e5e8ea;white-space:pre-wrap">${esc(v)}</td>
          </tr>`).join('')}
      </table>
    </div>`;
  const text = rows.map(([l, v]) => `${l}: ${v}`).join('\n');

  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: FROM_EMAIL,
        to: [TO_EMAIL],
        subject,
        html,
        text,
        ...(validReplyTo ? { reply_to: validReplyTo } : {}),
      }),
    });

    if (!r.ok) {
      const detail = await r.text();
      console.error('Resend error', r.status, detail);
      return res.status(502).json({ success: false, message: 'Email service error' });
    }
    return res.status(200).json({ success: true });
  } catch (err) {
    console.error('Resend request failed', err);
    return res.status(502).json({ success: false, message: 'Email service unreachable' });
  }
};
