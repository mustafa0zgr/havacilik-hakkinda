/* Cloudflare Pages Function — GET /api/traffic?lat=41.01&lon=28.98&r=100   (r: yarıçap, km)
   Seçilen konumun çevresindeki uçakları adsb.lol'dan alır (açık ve ücretsiz ADS-B ağı, veri lisansı ODbL)
   ve sitenin kullandığı kısa biçimde döndürür. Tarayıcı adsb.lol'a doğrudan bağlanamadığı (CORS) için bu aracı gerekli.
   Aynı bölge için 8 sn önbellek: ziyaretçi çok olsa da adsb.lol'a giden istek sayısı sınırlı kalır.
   Yerelde yerel-sunucu.js aynı dosyayı çalıştırır. */
const json = (obj, status = 200, maxAge = 0) => new Response(JSON.stringify(obj), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': maxAge ? `public, max-age=${maxAge}` : 'no-store' }
});
const num = v => (typeof v === 'number' && isFinite(v) ? v : null);

export async function onRequestGet({ request, waitUntil }) {
  const q = new URL(request.url).searchParams;
  const lat = Number(q.get('lat')), lon = Number(q.get('lon')), r = Math.round(Number(q.get('r')) || 100);
  if (!(Math.abs(lat) <= 85 && Math.abs(lon) <= 180) || !(r >= 10 && r <= 250)) return json({ error: 'Geçersiz konum veya yarıçap.' }, 400);

  // Konum ~1 km'ye yuvarlanır: hem önbellek paylaşılır hem de kullanıcının tam konumu dışarı gitmez
  const la = lat.toFixed(2), lo = lon.toFixed(2), nm = Math.min(250, Math.ceil(r / 1.852));
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const key = new Request(`https://trafik-onbellek.invalid/${la}/${lo}/${r}`);
  if (cache) { const hit = await cache.match(key); if (hit) return hit; }

  let d;
  try {
    const res = await fetch(`https://api.adsb.lol/v2/point/${la}/${lo}/${nm}`, { headers: { 'User-Agent': 'havacilik-egitim-sitesi' } });
    if (!res.ok) return json({ error: `Uçuş verisi alınamadı (${res.status}).` }, 502);
    d = await res.json();
  } catch { return json({ error: 'Uçuş verisi sunucusuna ulaşılamadı.' }, 502); }

  const ac = (d.ac || []).filter(a => num(a.lat) !== null && num(a.lon) !== null).slice(0, 300).map(a => ({
    hex: String(a.hex || ''), cs: String(a.flight || '').trim(), reg: String(a.r || ''), type: String(a.t || ''), desc: String(a.desc || ''),
    lat: a.lat, lon: a.lon, ground: a.alt_baro === 'ground',
    alt: a.alt_baro === 'ground' ? 0 : num(a.alt_geom) ?? num(a.alt_baro),   // ft
    gs: num(a.gs), trk: num(a.track) ?? num(a.true_heading),                  // knot, derece
    vr: num(a.baro_rate) ?? num(a.geom_rate), sq: String(a.squawk || ''),     // ft/dk
    age: num(a.seen_pos) ?? num(a.seen) ?? 0                                   // konumun yaşı, sn
  }));
  const out = json({ now: num(d.now) || Date.now(), ac }, 200, 8);
  if (cache && waitUntil) waitUntil(cache.put(key, out.clone()));
  return out;
}
