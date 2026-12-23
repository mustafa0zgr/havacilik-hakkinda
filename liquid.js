/* Havacılık Hakkında — Liquid Glass arayüz katmanı
   - Kartları otomatik bulup cam sınıfı ekler (.lg açık cam, .lg-dark koyu cam, .lg-inner iç içe hafif cam)
   - Menüde ve buton gruplarında (data-seg) seçili düğmenin arkasında yaylı kayan "sıvı" kapsül
   - Butonlarda dokunma dalgası, fareyi izleyen ışık ve bölüm açılırken kartların sırayla belirmesi */
(function () {
  'use strict';
  const EXCLUDE = '#cockpitSim, .p3-wrap, .aero3d, .flip-card, header, nav, svg';
  const hasToken = (el, test) => { for (const c of el.classList) if (test(c)) return true; return false; };
  const isRounded = el => hasToken(el, c => /^rounded-(xl|2xl|3xl)$/.test(c));
  const isLight = el => hasToken(el, c => c === 'bg-white' || /^bg-slate-50(\/\d+)?$/.test(c));
  const isDark = el => hasToken(el, c => c === 'bg-slate-900' || /^from-slate-(800|900)$/.test(c));
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Erişilebilirlik: onclick ile çalışan div/kartlar klavyeyle de seçilebilsin (Tab ile odaklan, Enter/Boşluk ile aç)
  const CLICKABLE = 'main [onclick]:not(button):not(a):not(input):not(select):not(textarea):not(label):not(svg *):not([role])';
  document.addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const el = e.target;
    if (el && el.getAttribute && el.getAttribute('role') === 'button' && el.hasAttribute('onclick') && el.tagName !== 'BUTTON' && !el.classList.contains('flip-card')) {
      e.preventDefault(); el.click();
    }
  });

  // root ve altındaki öğeler (root verilmezse tüm sayfa)
  const within = (root, sel) => root ? (root.matches(sel) ? [root] : []).concat([...root.querySelectorAll('*')].filter(el => el.matches(sel))) : [...document.querySelectorAll(sel)];
  function tag(root) {
    within(root, CLICKABLE).forEach(el => {
      el.setAttribute('role', 'button');
      if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '0');
    });
    within(root, 'main *, footer *').forEach(el => {
      if (el.matches('input, select, textarea, option, svg *') || el.closest(EXCLUDE)) return;
      if (!isRounded(el)) return;
      if (isDark(el)) { el.classList.add('lg-dark'); return; }
      if (!isLight(el)) return;
      const parentGlass = el.parentElement && el.parentElement.closest('.lg, .lg-dark');
      if (parentGlass) { el.classList.add('lg-inner'); return; }
      el.classList.add('lg');
      if (el.hasAttribute('onclick') || el.classList.contains('cursor-pointer')) el.classList.add('lg-hover');
    });
  }

  // İçerik JS ile yeniden çizildiğinde yalnızca YENİ eklenen öğeleri camla (eskiden her değişiklikte tüm sayfa taranıyordu)
  const fresh = new Set();
  let queued = false;
  const mo = new MutationObserver(muts => {
    for (const m of muts) for (const n of m.addedNodes) if (n.nodeType === 1 && !n.closest(EXCLUDE)) fresh.add(n);
    if (queued || !fresh.size) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      const roots = [...fresh]; fresh.clear();
      roots.forEach(r => { if (r.isConnected && !roots.some(o => o !== r && o.contains(r))) tag(r); });
    });
  });

  // Seçili düğmenin arkasındaki kapsül: üst menü (.lg-nav) + buton grupları ([data-seg])
  const SEG_ACTIVE = '[aria-pressed="true"], .is-active, .bg-sky-600';
  function place(pill, btn, animate) {
    if (!btn || !btn.offsetWidth) { pill.style.opacity = '0'; return; }
    const pos = btn.offsetLeft + ',' + btn.offsetTop;
    const moved = pill.dataset.x !== pos;
    pill.style.width = btn.offsetWidth + 'px';
    pill.style.height = btn.offsetHeight + 'px';
    pill.style.transform = `translate(${btn.offsetLeft}px, ${btn.offsetTop}px)`;
    pill.style.opacity = '1';
    pill.dataset.x = pos;
    if (animate && moved && !reduced()) { pill.classList.remove('is-moving'); void pill.offsetWidth; pill.classList.add('is-moving'); }
  }
  function movePills(animate) {
    document.querySelectorAll('.lg-nav').forEach(nav => {
      const pill = nav.querySelector('.lg-pill');
      if (pill) place(pill, nav.querySelector('.nav-btn[aria-current="page"]'), animate);
    });
    document.querySelectorAll('[data-seg]').forEach(box => {
      let pill = box.querySelector(':scope > .lg-pill');
      if (!pill) { pill = document.createElement('span'); pill.className = 'lg-pill'; pill.setAttribute('aria-hidden', 'true'); box.prepend(pill); }
      place(pill, [...box.children].find(b => b.tagName === 'BUTTON' && b.matches(SEG_ACTIVE)), animate);
    });
  }
  // Tıklamadan sonra (onclick durumu değiştirdikten sonra) kapsülleri yeni yerine kaydır
  let pillQueued = false;
  const queuePills = () => { if (pillQueued) return; pillQueued = true; requestAnimationFrame(() => { pillQueued = false; movePills(true); }); };
  document.addEventListener('click', queuePills);

  // Dokunma dalgası: basılan noktadan yayılan ışık halkası
  document.addEventListener('pointerdown', e => {
    const b = e.target.closest && e.target.closest('body.lgx button:not(:disabled)');
    if (!b || b.classList.contains('p3-pin') || reduced()) return;
    const r = b.getBoundingClientRect(), d = Math.max(r.width, r.height) * 2.2;
    const box = document.createElement('span'), s = document.createElement('span');
    box.className = 'lg-ripple-box'; s.className = 'lg-ripple';
    s.style.cssText = `width:${d}px;height:${d}px;left:${e.clientX - r.left - d / 2}px;top:${e.clientY - r.top - d / 2}px`;
    if (getComputedStyle(b).position === 'static') b.style.position = 'relative';
    box.appendChild(s); b.appendChild(box);
    setTimeout(() => box.remove(), 650);
  }, { passive: true });

  // Bölüm açılınca kartlar sırayla yükselir
  function onSection(section) {
    movePills(true);
    if (!section || reduced()) return;
    const cards = [...section.querySelectorAll('.lg, .lg-dark')].filter(el => !el.parentElement.closest('.lg, .lg-dark')).slice(0, 10);
    cards.forEach((el, i) => { el.classList.remove('lg-stagger'); el.style.setProperty('--i', i); void el.offsetWidth; el.classList.add('lg-stagger'); });
    setTimeout(() => cards.forEach(el => el.classList.remove('lg-stagger')), 1300);
  }

  // İmleci izleyen ışık
  let pending = null, scheduled = false;
  document.addEventListener('pointermove', e => {
    if (e.pointerType === 'touch') return;
    pending = e;
    if (scheduled) return; scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      const ev = pending; pending = null; if (!ev) return;
      const card = ev.target && ev.target.closest && ev.target.closest('.lg, .lg-dark');
      if (!card) return;
      const r = card.getBoundingClientRect();
      card.style.setProperty('--mx', (ev.clientX - r.left) + 'px');
      card.style.setProperty('--my', (ev.clientY - r.top) + 'px');
    });
  }, { passive: true });

  function init() {
    tag();
    const main = document.querySelector('main');
    if (main) mo.observe(main, { childList: true, subtree: true });
    movePills(false);
    addEventListener('resize', () => movePills(false));
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => movePills(false));
  }
  window.lgOnSection = onSection;
  window.lgMovePills = movePills;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
