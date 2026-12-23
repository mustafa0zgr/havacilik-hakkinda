# Havacılık Hakkında

Havacılığı etkileşimli olarak anlatan tek sayfalık bir web uygulaması.
Uçuşun temel kuvvetlerinden 3B uçak modeline, kokpit göstergelerinden bilgi testine kadar
konuları tarayıcıda keşfetmeye imkân verir.

**Canlı site:** https://havacilik-hakkinda.vercel.app

## Bölümler ve özellikler

- **Başlangıç** — karşılama ekranı ve konulara giriş
- **Uçuş & Parçalar** — dört uçuş kuvveti, Bernoulli kanat kesiti ve parçalarına ayrılabilen etkileşimli 3B uçak modeli
- **Bilgi Kartları** — temel havacılık bilgilerini çevrilebilir kartlarla anlatır
- **Kokpit & Test** — Airbus PFD/ND kokpit simülatörü, bilgi testi ve havacılık sözlüğü
- **Gündem & Tarih** — havacılık haberleri, tarihte bugün ve canlı araçlar
- Koyu / açık tema, mobil uyumlu arayüz, Türkçe dil
- İsteğe bağlı hesap: Firebase Authentication ile kayıt/giriş ve profil

## Kullanılan teknolojiler

HTML, CSS (derlenmiş Tailwind + özel stiller), JavaScript (ES modülleri), three.js (3B,
yalnızca gerektiğinde CDN'den yüklenir), Firebase Authentication, Cloudflare Turnstile
(iletişim formu doğrulaması), Vercel (barındırma ve sunucu tarafı fonksiyonlar).

## Proje yapısı

| Dosya / klasör | İçerik |
|---|---|
| `index.html` | Sayfa iskeleti, stiller ve uygulamanın ana mantığı |
| `ucak3d.js` | Parçalarına ayrılabilen 3B uçak modeli |
| `aero3d.js` | Dört kuvvet ve kanat kesiti (aerodinamik) sahneleri |
| `kokpit.js` | Kokpit simülatörü (PFD/ND göstergeleri, kumandalar) |
| `ilerleme.js` | Ziyaretçi ilerlemesi / tercihleri |
| `auth.js` | Firebase kimlik doğrulama bağlantısı |
| `liquid.js` | "Liquid glass" cam efekti |
| `styles.css`, `logo.png` | Stiller ve görsel |
| `api/` | Vercel sunucu fonksiyonları (iletişim, trafik) |
| `functions/api/` | Cloudflare Pages Functions karşılıkları (aynı uç noktalar) |
| `firestore.rules` | Firestore güvenlik kuralları |
| `.vercelignore`, `package.json` | Yayın ve proje ayarları |

## Yerelde çalıştırma

Klasörü basit bir statik sunucuyla açmak yeterlidir; derleme adımı yoktur:

```bash
python -m http.server 8788
```

Ardından tarayıcıda: http://localhost:8788

Not: `/api/...` uç noktaları (iletişim formu gibi) yalnızca Vercel/Cloudflare üzerinde
çalışır; yerelde sayfanın geri kalanı sorunsuz açılır.

## Yayınlama

GitHub deposu Vercel'e bağlandığında `main` dalına yapılan her push otomatik yayınlanır.
Bağlantı için Vercel panelinde projeye girip **Settings → Git → Connect Git Repository**
adımını izlemek yeterlidir.

## Güvenlik notu

Depoda gizli anahtar yoktur. `auth.js` içindeki Firebase yapılandırması istemci tarafına
açık olacak şekilde tasarlanmıştır; erişimi asıl sınırlayan şey Firestore güvenlik
kuralları ve Google/Firebase konsolundaki yetki ayarlarıdır. `.env` dosyaları
`.gitignore` ile dışarıda tutulur.

---

Kişisel eğitim ve portföy projesidir. Sitedeki bilgiler öğrenme amaçlıdır; profesyonel
havacılık kaynağı yerine geçmez.
