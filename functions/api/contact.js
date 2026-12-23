/* Cloudflare Pages Function — POST /api/contact
   Projeyi Cloudflare Pages'e yüklediğinde bu dosya otomatik çalışır (klasör yolu: functions/api/contact.js).

   Cloudflare panelinde Settings → Variables and Secrets altına şunları ekle:
     TURNSTILE_SECRET   Turnstile "Secret key" (spam koruması)
     RESEND_API_KEY     resend.com API anahtarı (e-posta göndermek için; ücretsiz plan yeterli)
     CONTACT_TO         mesajların geleceği e-posta adresi
     CONTACT_FROM       gönderici, ör. "Havacılık Hakkında <iletisim@alanadi.com>" (Resend'de doğrulanmış alan adı)
*/
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export async function onRequestPost({ request, env }) {
  let d;
  try { d = await request.json(); } catch { return json({ ok: false, error: 'Geçersiz istek.' }, 400); }

  if (d.hp) return json({ ok: true }); // bot tuzağı (gizli alan dolu)

  const name = String(d.name || '').trim(), email = String(d.email || '').trim(), message = String(d.message || '').trim();
  if (!name || name.length > 100) return json({ ok: false, error: 'Ad soyad gerekli.' }, 400);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) return json({ ok: false, error: 'E-posta geçersiz.' }, 400);
  if (message.length < 3 || message.length > 4000) return json({ ok: false, error: 'Mesaj 3-4000 karakter olmalı.' }, 400);
  if (!d.consent) return json({ ok: false, error: 'Aydınlatma metnini onaylamalısın.' }, 400);

  if (env.TURNSTILE_SECRET) {
    const body = new FormData();
    body.append('secret', env.TURNSTILE_SECRET);
    body.append('response', String(d.token || ''));
    const ip = request.headers.get('CF-Connecting-IP'); if (ip) body.append('remoteip', ip);
    const v = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body }).then(r => r.json()).catch(() => ({}));
    if (!v.success) return json({ ok: false, error: 'Doğrulama başarısız, sayfayı yenileyip tekrar deneyin.' }, 403);
  }

  if (!env.RESEND_API_KEY || !env.CONTACT_TO) return json({ ok: false, error: 'Sunucu e-posta ayarları henüz yapılmadı.' }, 500);

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: env.CONTACT_FROM || 'Havacılık Hakkında <onboarding@resend.dev>',
      to: [env.CONTACT_TO],
      reply_to: email,
      subject: 'Yeni iletişim mesajı: ' + name.slice(0, 60),
      html: `<p><b>${esc(name)}</b> &lt;${esc(email)}&gt;</p><p style="white-space:pre-wrap">${esc(message)}</p>`
    })
  });
  if (!res.ok) return json({ ok: false, error: 'Mesaj gönderilemedi.' }, 502);
  return json({ ok: true });
}

export const onRequest = ({ request }) => request.method === 'POST' ? undefined : json({ ok: false, error: 'Yalnızca POST.' }, 405);
