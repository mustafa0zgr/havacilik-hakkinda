/* Havacılık Hakkında — İlerleme ve Rozetler
   Ziyaretçinin ilerlemesi yalnızca KENDİ tarayıcısında (localStorage: "hh_progress") tutulur; sunucuya gönderilmez.
   Diğer dosyalar şu yollarla haber verir:
     HHP.markCard(i) · HHP.markPart(k) · HHP.quizDone(seviye, doğru, toplam)
     window 'hh-stage' olayı (turbofan aşaması, ucak3d.js) · window 'hh-sim' olayı (kokpit başarıları, kokpit.js) */
(function () {
  'use strict';
  const KEY = 'hh_progress';
  const TOTAL = { cards: 12, parts: 15, stages: 7 };
  const TASKS = [
    { id: 'stall-recovered', icon: '⚠️', name: 'Stall’dan kurtul', go: 'stall' },
    { id: 'ap-capture', icon: '🤖', name: 'Otopilotla yeni irtifayı yakala', go: 'autopilot' },
    { id: 'turn360', icon: '↪️', name: 'Elle 360° dönüş yap', go: 'turn' },
    { id: 'afloor', icon: '🛡️', name: 'Alpha Floor korumasını gör', go: 'law' }
  ];
  const BADGES = [
    { id: 'cards', icon: '🗂️', name: 'Kart Koleksiyoncusu', desc: 'Bilgi kartlarının hepsini çevir.', ok: s => s.cards.length >= TOTAL.cards },
    { id: 'parts', icon: '🔧', name: 'Teknisyen Gözü', desc: '3B modelde 15 parçanın hepsini incele.', ok: s => s.parts.length >= TOTAL.parts },
    { id: 'engine', icon: '🔥', name: 'Motor Mühendisi', desc: 'Turbofan kesitindeki 7 aşamanın hepsini incele.', ok: s => s.stages.length >= TOTAL.stages },
    { id: 'perfect', icon: '🎯', name: 'Tam İsabet', desc: 'Bir testte bütün soruları doğru yanıtla.', ok: s => s.quizPerfect },
    { id: 'tech', icon: '🧰', name: 'Teknisyen Sınavı', desc: 'Teknisyen seviyesinde en az 5/6 yap.', ok: s => (s.quizBest['3'] || 0) >= 5 },
    { id: 'stall', icon: '⚠️', name: 'Stall Ustası', desc: 'Kokpitte stall’a girip kurtul.', ok: s => s.sim.includes('stall-recovered') },
    { id: 'ap', icon: '🤖', name: 'Otopilot Pilotu', desc: 'Otopilotla yeni bir irtifaya gidip düzleş.', ok: s => s.sim.includes('ap-capture') },
    { id: 'turn', icon: '↪️', name: 'Tam Tur', desc: 'Kokpitte elle 360° dönüş yap.', ok: s => s.sim.includes('turn360') },
    { id: 'shield', icon: '🛡️', name: 'Koruma Kalkanı', desc: 'Normal Law’ın Alpha Floor korumasını devreye sok.', ok: s => s.sim.includes('afloor') }
  ];

  const blank = () => ({ cards: [], parts: [], stages: [], quizBest: {}, quizPerfect: false, sim: [], badges: [] });
  function load() {
    try { const d = JSON.parse(localStorage.getItem(KEY)); return d && typeof d === 'object' ? Object.assign(blank(), d) : blank(); }
    catch (e) { return blank(); }
  }
  let S = load();
  function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* gizli sekme vb.: ilerleme bu oturumla sınırlı kalır */ } }

  const addTo = (list, v) => { if (list.includes(v)) return false; list.push(v); return true; };
  function changed() {
    // Yeni kazanılan rozetleri bul ve duyur
    BADGES.forEach(b => {
      if (b.ok(S) && addTo(S.badges, b.id) && typeof window.toast === 'function') {
        window.toast(`🏅 Yeni rozet: ${b.icon} ${b.name}`);
        if (typeof window.playChime === 'function') { playChime(988); setTimeout(() => playChime(1319), 140); }
      }
    });
    save(); render();
  }

  window.HHP = {
    markCard(i) { if (addTo(S.cards, i)) changed(); },
    markPart(k) { if (addTo(S.parts, k)) changed(); },
    markStage(id) { if (addTo(S.stages, id)) changed(); },
    quizDone(level, ok, total) {
      const k = String(level || 0);
      // Skorlar 6 soru üzerinden karşılaştırılır (havuz küçükse test daha kısa olabilir)
      const norm = total ? Math.round(ok / total * 6) : 0;
      S.quizBest[k] = Math.max(S.quizBest[k] || 0, norm);
      if (total >= 3 && ok === total) S.quizPerfect = true;
      changed();
      return Math.round(S.quizBest[k] * total / 6);
    },
    reset() {
      if (!confirm('Tüm ilerlemen ve rozetlerin bu tarayıcıdan silinecek. Emin misin?')) return;
      S = blank(); save(); render();
      if (typeof window.toast === 'function') window.toast('İlerleme sıfırlandı.');
    },
    state: () => JSON.parse(JSON.stringify(S))
  };
  window.addEventListener('hh-stage', e => window.HHP.markStage(e.detail));
  window.addEventListener('hh-sim', e => { if (addTo(S.sim, e.detail)) changed(); });

  /* ---------- Başlangıç sayfasındaki ilerleme kartı ---------- */
  function pct() {
    const best = Math.max(0, ...Object.values(S.quizBest));
    const parts = [S.cards.length / TOTAL.cards, S.parts.length / TOTAL.parts, S.stages.length / TOTAL.stages, best / 6, TASKS.filter(t => S.sim.includes(t.id)).length / TASKS.length];
    return Math.round(parts.reduce((a, b) => a + Math.min(1, b), 0) / parts.length * 100);
  }
  function render() {
    const el = document.getElementById('progressCard'); if (!el) return;
    const p = pct(), earned = BADGES.filter(b => S.badges.includes(b.id)).length;
    const best = Math.max(0, ...Object.values(S.quizBest));
    const stat = (label, val, tot, go) => `<button type="button" class="hhp-stat" onclick="${go}"><span>${label}</span><b>${val}<small>/${tot}</small></b></button>`;
    el.innerHTML = `
      <div class="p-5 sm:p-6 rounded-3xl bg-slate-50 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span class="text-xs font-mono uppercase text-violet-700 dark:text-violet-400 font-bold">🏅 İlerlemen</span>
            <h3 class="text-lg font-extrabold">Genel ilerleme %${p} · ${earned}/${BADGES.length} rozet</h3>
          </div>
          <button type="button" onclick="HHP.reset()" class="text-[11px] font-semibold text-slate-600 dark:text-slate-400 hover:text-red-600 underline">İlerlemeyi sıfırla</button>
        </div>
        <div class="hhp-bar" role="progressbar" aria-label="Genel ilerleme" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${p}"><i style="width:${p}%"></i></div>
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
          ${stat('🗂️ Çevrilen kart', S.cards.length, TOTAL.cards, "navigateTo('cards')")}
          ${stat('🔧 İncelenen parça', S.parts.length, TOTAL.parts, "navigateTo('parts')")}
          ${stat('🔥 Motor aşaması', S.stages.length, TOTAL.stages, "goLink('part','engine')")}
          ${stat('🎯 En iyi test', best, 6, "navigateTo('lab')")}
        </div>
        <div>
          <div class="text-xs font-bold mb-2">🎛️ Kokpit görevleri</div>
          <ul class="grid grid-cols-1 sm:grid-cols-2 gap-2">
            ${TASKS.map(t => { const done = S.sim.includes(t.id); return `<li class="hhp-task ${done ? 'is-done' : ''}"><span>${done ? '✅' : t.icon} ${t.name}</span>${done ? '<span class="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">Tamamlandı</span>' : `<button type="button" onclick="goLink('sim','${t.go}')">Dene →</button>`}</li>`; }).join('')}
          </ul>
        </div>
        <div>
          <div class="text-xs font-bold mb-2">Rozetler</div>
          <ul class="hhp-badges">
            ${BADGES.map(b => { const has = S.badges.includes(b.id); return `<li class="hhp-badge ${has ? 'is-on' : ''}" title="${b.desc}"><span class="hhp-badge-ic" aria-hidden="true">${has ? b.icon : '🔒'}</span><span class="hhp-badge-tx"><b>${b.name}</b><small>${b.desc}</small></span><span class="sr-only">${has ? 'Kazanıldı' : 'Henüz kazanılmadı'}</span></li>`; }).join('')}
          </ul>
        </div>
        <p class="text-[11px] text-slate-600 dark:text-slate-400">İlerlemen yalnızca bu tarayıcıda saklanır; sunucuya gönderilmez.</p>
      </div>`;
  }
  // Rozetler yüklemede de kontrol edilsin (eski kayıtlarla uyum)
  function init() { BADGES.forEach(b => { if (b.ok(S)) addTo(S.badges, b.id); }); save(); render(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
