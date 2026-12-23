/* Havacılık Hakkında — A320 kokpit simülatörü
   Eğitim amaçlı, basitleştirilmiş zamana bağlı uçuş modeli:
   - Sidestick "hız komutu" verir: ittiğin sürece burun/yatış değişir, bırakınca uçak o duruşu korur (Airbus mantığı).
   - Burun açısı dikey hızı, dikey hız irtifayı belirler; yatık kaldıkça uçak döner; rudder yalnızca yana kaydırır.
   - Stall burun açısına değil HÜCUM AÇISINA (AoA = pitch − uçuş yolu açısı) bağlıdır.
   - Normal Law: pitch +30/−15°, yatış 67° (bırakınca 33°'ye döner), dönüşte burun telafisi, AoA koruması, Alpha Floor, aşırı hız koruması.
   - FCU + otopilot (AP1: HDG ve V/S, ardından ALT* ve ALT) + otomatik gaz (A/THR: SPEED).
   Hava yoğunluğu, rüzgar ve ağırlık değişimi modellenmez. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const D2R = Math.PI / 180, KT = 0.514444, G0 = 9.81;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const wrap180 = a => ((a + 540) % 360) - 180;
  const approach = (cur, target, maxRate, dt) => cur + clamp(target - cur, -maxRate * dt, maxRate * dt);

  /* ---------- Aerodinamik sabitler ---------- */
  const CLA = 0.1, A0 = 2, ACRIT = 15, CLMAX = CLA * (ACRIT + A0);
  const CL_REF = 0.45, V_REF = 250;
  const A_PROT = 11, A_MAX = 13.5, A_FLOOR = 12.5, VMO = 350;
  const speedFor = a => Math.round(V_REF * Math.sqrt(CL_REF / (CLA * (a + A0))));
  const VS1G = speedFor(ACRIT), V_AMAX = speedFor(A_MAX), V_APROT = speedFor(A_PROT), VLS = Math.round(VS1G * 1.23);
  function liftCoef(alpha, stalled) {
    if (!stalled && alpha <= ACRIT) return CLA * (alpha + A0);
    return Math.max(0.55, CLMAX - 0.09 * Math.max(0, alpha - ACRIT) - (stalled ? 0.45 : 0));
  }

  /* ---------- Durum ---------- */
  const fresh = () => ({ V: 250, gamma: 0, theta: 2.5, phi: 0, psi: 0, h: 10000, beta: 0, alpha: 2.5, n: 1, vs: 0, accel: 0, turnRate: 0,
    thetaCmd: 2.5, phiCmd: 0, thrust: 0.2, thrCmd: 0.2, DW: 0.0758,
    stalled: false, afloor: false, crashed: false, protPitch: false, protBank: false, protAoA: false, overspeed: false });
  const ctl = { stick: { x: 0, y: 0 }, stickPtr: { x: 0, y: 0 }, lever: 0.2, rudder: 0, rudderHeld: false, keys: new Set() };
  const fcu = { spd: 250, hdg: 0, alt: 10000, vs: 1500 };
  const ap = { on: false, athr: false, vmode: '', disc: 0, discReason: '' };
  let st = fresh(), law = 'normal', paused = false, learn = false, lastT = 0, lastCricket = 0, wasFloor = false, demoRudderT = 0;

  /* ---------- Başarılar (ilerleme/rozet sistemi "hh-sim" olayını dinler) ---------- */
  const ach = { stallSeen: false, sawVS: false, turnAcc: 0, floorSent: false };
  const emit = name => window.dispatchEvent(new CustomEvent('hh-sim', { detail: name }));
  function checkAchievements(dt) {
    const s = st;
    if (s.stalled) ach.stallSeen = true;
    else if (ach.stallSeen && !s.crashed && s.alpha < 9) { ach.stallSeen = false; emit('stall-recovered'); } // kanat yeniden taşıma üretiyor
    if (s.afloor && !ach.floorSent) { ach.floorSent = true; emit('afloor'); }
    if (!s.afloor) ach.floorSent = false;
    if (ap.on) {
      if (ap.vmode === 'V/S') ach.sawVS = true;
      if (ap.vmode === 'ALT' && ach.sawVS) { ach.sawVS = false; emit('ap-capture'); }
      ach.turnAcc = 0;
    } else {
      ach.sawVS = false;
      if (Math.abs(s.phi) > 8) { ach.turnAcc += s.turnRate * dt; if (Math.abs(ach.turnAcc) >= 360) { ach.turnAcc = 0; emit('turn360'); } }
    }
  }

  /* ---------- Three.js'i tek sefer yükle (3B uçak ve mini görünüm aynı kopyayı paylaşır) ---------- */
  window.hhLoadThree = window.hhLoadThree || (() => {
    if (window.THREE) return Promise.resolve();
    if (!window.__hhThreeP) window.__hhThreeP = new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = 'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js';
      s.onload = res; s.onerror = () => { window.__hhThreeP = null; rej(new Error('three.js yüklenemedi')); };
      document.head.appendChild(s);
    });
    return window.__hhThreeP;
  });

  /* ---------- Mini 3B "dışarıdan görünüm": PFD'deki duruşu uçağın kendisinde gösterir ---------- */
  let mini = null, miniLoading = false;
  function buildMini() {
    const T = window.THREE, canvas = $('ckMini3d'), box = $('ckMini3dBox');
    if (!T || !canvas) return null;
    let r;
    try { r = new T.WebGLRenderer({ canvas, antialias: true, alpha: true }); } catch (e) { box.classList.add('hidden'); return null; }
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    r.outputEncoding = T.sRGBEncoding; r.toneMapping = T.ACESFilmicToneMapping;
    const scene = new T.Scene();
    scene.fog = new T.Fog(0x9cc9ee, 40, 140);
    const cam = new T.PerspectiveCamera(38, 2, 0.5, 300);
    cam.position.set(-17, 5.5, 10); cam.lookAt(0, 0, 0);
    scene.add(new T.HemisphereLight(0xe0f2fe, 0x5b4a32, 1.0));
    const sun = new T.DirectionalLight(0xffffff, 0.8); sun.position.set(10, 20, 8); scene.add(sun);
    const grid = new T.GridHelper(400, 50, 0x8a7a55, 0x8a7a55); grid.position.y = -14; grid.material.opacity = 0.45; grid.material.transparent = true;
    const ground = new T.Mesh(new T.PlaneGeometry(600, 600).rotateX(-Math.PI / 2), new T.MeshLambertMaterial({ color: 0x7c6a48 })); ground.position.y = -14.05;
    scene.add(ground, grid);
    // Uçuş & Parçalar'daki pürüzsüz model (aero3d.js); eksenler aynı: burun +x, sağ kanat +z
    const p = new T.Group(); p.rotation.order = 'YZX'; scene.add(p);
    const model = window.Aero3D.airliner(window.Aero3D.skyEnv(r)).group;
    model.scale.setScalar(1.9); p.add(model);
    const ro = new ResizeObserver(() => { const w = box.clientWidth, h = box.clientHeight; if (w && h) { r.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); } });
    ro.observe(box);
    return { r, scene, cam, p, grid, dist: 0 };
  }
  function ensureMini() {
    if (mini || miniLoading || !$('ckMini3d')) return;
    miniLoading = true;
    // three.js + aero3d.js (model); AERO3D_JS ve loadScript index.html'de tanımlı
    window.hhLoadThree().then(() => window.Aero3D || loadScript(AERO3D_JS)).then(() => { mini = buildMini(); }).catch(() => { const b = $('ckMini3dBox'); if (b) b.classList.add('hidden'); }).finally(() => { miniLoading = false; });
  }
  function renderMini(dt, t) {
    if (!mini) return;
    const s = st, D = Math.PI / 180;
    const shake = s.stalled ? Math.sin(t / 40) * 1.2 : 0;
    // Sırası Y(yan kayma) → Z(burun) → X(yatış); sağa yatışta sağ kanat (+Z) aşağı iner
    mini.p.rotation.set(s.phi * D, -s.beta * 1.5 * D, (s.theta + shake) * D);
    mini.dist = (mini.dist + s.V * 0.02 * dt) % 8;
    mini.grid.position.x = -mini.dist;
    mini.r.render(mini.scene, mini.cam);
    const rd = $('ckMini3dRead');
    if (rd) rd.textContent = `Pitch ${s.theta >= 0 ? '+' : ''}${s.theta.toFixed(0)}° · Yatış ${Math.abs(s.phi).toFixed(0)}°${s.phi > 1 ? ' sağ' : s.phi < -1 ? ' sol' : ''}`;
  }

  /* ---------- Otopilot ---------- */
  function apOff(reason) {
    if (!ap.on) return;
    ap.on = false; ap.vmode = ''; ap.disc = 4; ap.discReason = reason;
    if (typeof playChime === 'function') { playChime(1400); setTimeout(() => playChime(1100), 160); setTimeout(() => playChime(1400), 320); }
    syncButtons();
  }
  function autopilot(dt) {
    const s = st;
    // Yön: hedefe kalan açıya göre en fazla 25° yatış
    const err = wrap180(fcu.hdg - s.psi);
    s.phiCmd = approach(s.phiCmd, clamp(err * 2, -25, 25), 5, dt);
    // Dikey: hedef irtifaya V/S ile git, yaklaşınca yumuşakça düzleş
    const dAlt = fcu.alt - s.h, mag = Math.max(fcu.vs, 300);
    const vsT = clamp(dAlt * 4, -mag, mag);
    ap.vmode = Math.abs(dAlt) < 30 && Math.abs(s.vs) < 250 ? 'ALT' : Math.abs(dAlt) * 4 < mag ? 'ALT*' : 'V/S';
    const Vms = Math.max(s.V * KT, 25);
    const gDes = Math.asin(clamp(vsT / (Vms * 196.85), -0.45, 0.45)) / D2R;
    const want = gDes + s.alpha + 1.2 * (gDes - s.gamma) - turnComp();
    s.thetaCmd = approach(s.thetaCmd, clamp(want, -10, 20), 2.5, dt);
  }
  function turnComp() { // Normal Law, 33°'ye kadar dönüşte burnu otomatik kaldırır
    if (law !== 'normal') return 0;
    const ph = Math.min(Math.abs(st.phi), 33) * D2R;
    return (1 / Math.cos(ph) - 1) * Math.max(st.alpha + A0, 0);
  }

  /* ---------- Fizik adımı ---------- */
  function step(dt) {
    const s = st;
    // Kumanda girişleri
    const sx = ctl.stick.x, sy = ctl.stick.y, shape = v => Math.sign(v) * (Math.abs(v) < 0.06 ? 0 : 0.35 * Math.abs(v) + 0.65 * v * v);
    if (ap.on && (Math.abs(sx) > 0.25 || Math.abs(sy) > 0.25)) apOff('Sidestick ile kumandaya müdahale ettin.');
    if (ap.on && Math.abs(ctl.rudder) > 4) apOff('Rudder pedalına bastın.');
    if (ap.on) autopilot(dt);
    else {
      s.thetaCmd += shape(sy) * 4 * dt;   // en fazla 4°/sn burun
      s.phiCmd += shape(sx) * 15 * dt;    // en fazla 15°/sn yatış
      if (law === 'normal' && Math.abs(sx) < 0.06 && Math.abs(s.phiCmd) > 33) s.phiCmd = approach(s.phiCmd, Math.sign(s.phiCmd) * 33, 5, dt);
    }
    // Rudder: bırakılınca ortaya döner
    if (!ctl.rudderHeld && !ctl.rudderKey && demoRudderT <= 0) ctl.rudder = approach(ctl.rudder, 0, 40, dt);
    if (demoRudderT > 0) demoRudderT -= dt;

    s.protPitch = s.protBank = s.protAoA = false;
    if (law === 'normal') {
      if (s.thetaCmd > 30 || s.thetaCmd < -15) { s.protPitch = true; s.thetaCmd = clamp(s.thetaCmd, -15, 30); }
      if (Math.abs(s.phiCmd) > 67) { s.protBank = true; s.phiCmd = clamp(s.phiCmd, -67, 67); }
    } else { s.thetaCmd = clamp(s.thetaCmd, -60, 60); s.phiCmd = clamp(s.phiCmd, -90, 90); }
    let thetaTgt = s.thetaCmd + turnComp();
    if (law === 'normal') {
      const lim = s.gamma + A_MAX;
      if (thetaTgt > lim) { s.protAoA = true; thetaTgt = lim; if (!ap.on) s.thetaCmd = Math.min(s.thetaCmd, lim + 1); }
      if (s.V > VMO + 4) { const k = clamp((s.V - VMO - 4) / 24, 0, 1); thetaTgt = Math.max(thetaTgt, 2 + 18 * k); }
    }

    // Motor gücü: manuel kol, A/THR, TOGA, Alpha Floor
    let thr = ctl.lever;
    const manToga = ctl.lever >= 0.98;
    if (ap.athr && !manToga) {
      const ff = (s.DW + Math.sin(s.gamma * D2R) - 0.02) / 0.28;
      thr = clamp(ff + 0.03 * (fcu.spd - s.V), 0, 1);
    }
    if (law === 'normal') {
      s.afloor = s.alpha > A_FLOOR || (s.afloor && s.alpha > A_PROT - 1.5);
      if (s.afloor) thr = 1;
    } else s.afloor = false;
    s.thrCmd = thr;
    s.thrust += (thr - s.thrust) * (1 - Math.exp(-dt / 1.4));   // motor tepki gecikmesi

    // Duruş
    s.theta += (thetaTgt - s.theta) * (1 - Math.exp(-dt / 0.9));
    if (s.stalled) s.theta -= 2.5 * dt;
    s.phi += (s.phiCmd - s.phi) * (1 - Math.exp(-dt / 0.7));
    s.beta += (ctl.rudder * 0.35 - s.beta) * (1 - Math.exp(-dt / 0.8));

    // Aerodinamik
    s.alpha = s.theta - s.gamma;
    if (s.alpha > ACRIT) s.stalled = true; else if (s.alpha < ACRIT - 3) s.stalled = false;
    const CL = liftCoef(s.alpha, s.stalled), q = (s.V / V_REF) ** 2;
    s.n = q * CL / CL_REF;
    const CD = 0.025 + 0.045 * CL * CL + (s.stalled ? 0.12 : 0) + 0.003 * Math.abs(s.beta);
    s.DW = q * CD / CL_REF;
    const TW = 0.02 + 0.28 * s.thrust;
    const Vms = Math.max(s.V * KT, 25), gam = s.gamma * D2R, ph = s.phi * D2R;
    s.gamma = clamp(s.gamma + (G0 / Vms) * (s.n * Math.cos(ph) - Math.cos(gam)) / D2R * dt, -70, 70);
    const dV = G0 * (TW - s.DW - Math.sin(gam));
    s.accel = dV / KT;
    s.V = Math.max(60, s.V + s.accel * dt);
    s.turnRate = (G0 * s.n * Math.sin(ph)) / (Vms * Math.max(Math.cos(gam), 0.2)) / D2R + s.beta * 0.12;
    s.psi = (s.psi + s.turnRate * dt + 360) % 360;
    s.vs = Vms * Math.sin(gam) * 196.85;
    s.h += s.vs / 60 * dt;
    s.overspeed = s.V > VMO;
    if (ap.disc > 0) ap.disc -= dt;
    if (s.h <= 0) { s.h = 0; s.crashed = true; apOff('Uçak yere çarptı.'); }
    checkAchievements(dt);
  }

  /* ---------- PFD iskeleti ---------- */
  const CX = 148, CY = 130, K = 3.2, SPD_K = 1.6, ALT_K = 0.08, HDG_K = 4;
  function vsPx(v) { const a = Math.abs(v), s = Math.sign(v); return s * (a <= 1000 ? a / 1000 * 38 : a <= 2000 ? 38 + (a - 1000) / 1000 * 22 : 60 + Math.min(a - 2000, 4000) / 4000 * 18); }
  function buildPfd() {
    const svg = $('pfdSvg'); if (!svg) return false;
    let ladder = '';
    for (let d = -30; d <= 30; d += 2.5) {
      if (!d) continue;
      const y = CY - d * K, major = d % 10 === 0, mid = d % 5 === 0, w = major ? 30 : mid ? 18 : 8;
      ladder += `<line x1="${CX - w}" y1="${y}" x2="${CX + w}" y2="${y}" stroke="#fff" stroke-width="1.2"/>`;
      if (major) ladder += `<text x="${CX - w - 4}" y="${y + 3.5}" fill="#fff" font-size="9" text-anchor="end">${Math.abs(d)}</text><text x="${CX + w + 4}" y="${y + 3.5}" fill="#fff" font-size="9">${Math.abs(d)}</text>`;
    }
    let bank = '';
    [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60].forEach(a => {
      const big = a % 30 === 0 || Math.abs(a) === 45, r2 = big ? 88 : 85, t = (a - 90) * D2R;
      bank += `<line x1="${CX + 80 * Math.cos(t)}" y1="${CY + 80 * Math.sin(t)}" x2="${CX + r2 * Math.cos(t)}" y2="${CY + r2 * Math.sin(t)}" stroke="#fff" stroke-width="1.5"/>`;
    });
    const protMark = a => { const t = (a - 90) * D2R; return `<g transform="translate(${CX + 84 * Math.cos(t)} ${CY + 84 * Math.sin(t)}) rotate(${a})"><line x1="-4" y1="-2" x2="4" y2="-2" stroke="#34d399" stroke-width="1.5"/><line x1="-4" y1="2" x2="4" y2="2" stroke="#34d399" stroke-width="1.5"/></g>`; };
    const callout = (n, x, y) => `<g><circle cx="${x}" cy="${y}" r="7.5" fill="#f59e0b" stroke="#000"/><text x="${x}" y="${y + 3.3}" fill="#111" font-size="9" font-weight="700" text-anchor="middle">${n}</text></g>`;
    svg.innerHTML = `
      <defs>
        <clipPath id="adiClip"><rect x="68" y="34" width="160" height="192" rx="16"/></clipPath>
        <clipPath id="spdClip"><rect x="4" y="34" width="56" height="192"/></clipPath>
        <clipPath id="altClip"><rect x="234" y="34" width="54" height="192"/></clipPath>
        <clipPath id="hdgClip"><rect x="68" y="233" width="160" height="26"/></clipPath>
        <pattern id="pfdRedBarber" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="3" height="6" fill="#ef4444"/><rect x="3" width="3" height="6" fill="#000"/></pattern>
        <pattern id="pfdAmbBarber" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="3" height="6" fill="#f59e0b"/><rect x="3" width="3" height="6" fill="#000"/></pattern>
      </defs>
      <rect x="0" y="0" width="320" height="28" fill="#050608"/>
      ${[64, 128, 192, 256].map(x => `<line x1="${x}" y1="3" x2="${x}" y2="25" stroke="#334155"/>`).join('')}
      <g font-size="9.5" text-anchor="middle" font-weight="700">
        <text id="fma1" x="32" y="18" fill="#34d399"></text>
        <rect id="fma1Box" x="5" y="6" width="54" height="16" fill="none" stroke="#f59e0b" stroke-width="1.4" visibility="hidden"/>
        <text id="fma2" x="96" y="18" fill="#34d399"></text>
        <text id="fma3" x="160" y="18" fill="#34d399"></text>
        <text id="fma5a" x="288" y="12" fill="#fff"></text>
        <text id="fma5b" x="288" y="24" fill="#fff"></text>
      </g>
      <g clip-path="url(#adiClip)">
        <g id="pfdHorizon">
          <rect x="-200" y="${CY - 600}" width="700" height="600" fill="#1d7fc4"/>
          <rect x="-200" y="${CY}" width="700" height="600" fill="#7a4a21"/>
          <line x1="-200" y1="${CY}" x2="500" y2="${CY}" stroke="#fff" stroke-width="1.8"/>
          ${ladder}
        </g>
        <g id="pfdFpv"><circle cx="${CX}" cy="${CY}" r="5" fill="none" stroke="#34d399" stroke-width="2"/><path d="M${CX - 16},${CY} H${CX - 5} M${CX + 5},${CY} H${CX + 16} M${CX},${CY - 5} V${CY - 11}" stroke="#34d399" stroke-width="2"/></g>
        <text id="pfdLaw" x="${CX}" y="214" fill="#34d399" font-size="8.5" text-anchor="middle">NORMAL LAW</text>
        <text id="adiWarn" x="${CX}" y="196" fill="#ef4444" font-size="15" font-weight="800" text-anchor="middle"></text>
      </g>
      <rect x="68" y="34" width="160" height="192" rx="16" fill="none" stroke="#475569" stroke-width="1.5"/>
      <path d="M${CX - 46},${CY} H${CX - 18} V${CY + 7} M${CX + 46},${CY} H${CX + 18} V${CY + 7}" stroke="#000" stroke-width="6" fill="none"/>
      <path d="M${CX - 46},${CY} H${CX - 18} V${CY + 7} M${CX + 46},${CY} H${CX + 18} V${CY + 7}" stroke="#facc15" stroke-width="3.2" fill="none"/>
      <rect x="${CX - 3}" y="${CY - 3}" width="6" height="6" fill="#000" stroke="#facc15" stroke-width="2"/>
      ${bank}
      <g id="pfdProtMarks">${protMark(-67)}${protMark(67)}</g>
      <g id="pfdBankPtr"><polygon points="${CX},${CY - 79} ${CX - 6},${CY - 70} ${CX + 6},${CY - 70}" fill="#facc15"/><rect id="pfdSlip" x="${CX - 7}" y="${CY - 68}" width="14" height="4" fill="#facc15"/></g>
      <rect x="4" y="34" width="56" height="192" fill="#3f4a5a"/>
      <g clip-path="url(#spdClip)"><g id="spdTape"></g></g>
      <line x1="4" y1="${CY}" x2="66" y2="${CY}" stroke="#facc15" stroke-width="2.5"/>
      <line id="spdTrend" x1="58" y1="${CY}" x2="58" y2="${CY}" stroke="#facc15" stroke-width="2"/>
      <rect x="6" y="${CY - 9}" width="34" height="18" fill="#000" stroke="#facc15" stroke-width="1"/>
      <text id="spdVal" x="23" y="${CY + 4}" fill="#34d399" font-size="11" font-weight="700" text-anchor="middle">250</text>
      <text id="spdTgtTxt" x="32" y="45" fill="#38bdf8" font-size="9" font-weight="700" text-anchor="middle"></text>
      <rect x="234" y="34" width="54" height="192" fill="#3f4a5a"/>
      <g clip-path="url(#altClip)"><g id="altTape"></g></g>
      <rect x="236" y="${CY - 10}" width="52" height="20" fill="#000" stroke="#facc15" stroke-width="1.2"/>
      <text id="altVal" x="262" y="${CY + 4}" fill="#34d399" font-size="11" font-weight="700" text-anchor="middle">10000</text>
      <rect x="236" y="35" width="52" height="13" fill="#000"/>
      <text id="altTgtTxt" x="262" y="45" fill="#38bdf8" font-size="9.5" font-weight="700" text-anchor="middle">10000</text>
      <rect x="291" y="50" width="26" height="160" rx="5" fill="#2a3240"/>
      ${[[-6000, '6'], [-2000, '2'], [-1000, '1'], [1000, '1'], [2000, '2'], [6000, '6']].map(([v, l]) => `<line x1="291" y1="${CY - vsPx(v)}" x2="296" y2="${CY - vsPx(v)}" stroke="#fff"/><text x="300" y="${CY - vsPx(v) + 3}" fill="#cbd5e1" font-size="7.5">${l}</text>`).join('')}
      <line x1="291" y1="${CY}" x2="298" y2="${CY}" stroke="#facc15" stroke-width="2"/>
      <line id="vsNeedle" x1="318" y1="${CY}" x2="294" y2="${CY}" stroke="#34d399" stroke-width="2.5"/>
      <text id="vsVal" x="304" y="46" fill="#34d399" font-size="8.5" font-weight="700" text-anchor="middle"></text>
      <rect x="68" y="233" width="160" height="26" fill="#3f4a5a" rx="4"/>
      <g clip-path="url(#hdgClip)"><g id="hdgTape"></g></g>
      <line x1="${CX}" y1="231" x2="${CX}" y2="246" stroke="#facc15" stroke-width="2.5"/>
      <text id="hdgTgtTxt" x="${CX}" y="229" fill="#38bdf8" font-size="8.5" font-weight="700" text-anchor="middle"></text>
      <g id="pfdLearn" visibility="hidden">
        ${callout(1, 312, 14)}${callout(2, 14, 58)}${callout(3, 86, 52)}${callout(5, 278, 58)}${callout(6, 304, 222)}${callout(7, 80, 246)}${callout(8, 196, 52)}
        <g id="pfdLearnFpv">${callout(4, CX + 26, CY - 8)}</g>
      </g>`;
    return true;
  }

  /* ---------- Çizim ---------- */
  const fmt = n => Math.round(n).toLocaleString('tr-TR');
  const hdg3 = d => { const v = Math.round(((d % 360) + 360) % 360); return String(v === 0 ? 360 : v).padStart(3, '0'); };
  function render() {
    const s = st;
    $('pfdHorizon').setAttribute('transform', `rotate(${-s.phi} ${CX} ${CY}) translate(0 ${s.theta * K})`);
    const fpvT = `rotate(${-s.phi} ${CX} ${CY}) translate(0 ${clamp(s.theta - s.gamma, -25, 25) * K})`;
    $('pfdFpv').setAttribute('transform', fpvT); $('pfdLearnFpv').setAttribute('transform', fpvT);
    $('pfdBankPtr').setAttribute('transform', `rotate(${-s.phi} ${CX} ${CY})`);
    $('pfdSlip').setAttribute('x', CX - 7 + clamp(s.beta * 1.6, -16, 16));
    $('pfdProtMarks').setAttribute('visibility', law === 'normal' ? 'visible' : 'hidden');
    $('pfdLaw').textContent = law === 'normal' ? 'NORMAL LAW' : 'DIRECT LAW';
    $('pfdLaw').setAttribute('fill', law === 'normal' ? '#34d399' : '#f59e0b');

    // Hız şeridi + mavi hedef
    let sp = '';
    const yv = v => CY - (v - s.V) * SPD_K;
    const band = (v1, v2, fill) => { const a = yv(Math.max(v1, v2)), b = yv(Math.min(v1, v2)); return `<rect x="50" y="${a}" width="8" height="${b - a}" fill="${fill}"/>`; };
    sp += band(VMO, VMO + 200, 'url(#pfdRedBarber)') + band(V_APROT, VLS, '#f59e0b');
    if (law === 'normal') sp += band(V_AMAX, V_APROT, 'url(#pfdAmbBarber)') + band(0, V_AMAX, '#ef4444');
    else sp += band(0, VS1G, 'url(#pfdRedBarber)');
    for (let v = Math.floor((s.V - 65) / 10) * 10; v <= s.V + 65; v += 10) {
      if (v < 30) continue;
      const y = yv(v);
      sp += `<line x1="${v % 20 ? 44 : 40}" y1="${y}" x2="50" y2="${y}" stroke="#fff" stroke-width="1.2"/>`;
      if (v % 20 === 0) sp += `<text x="36" y="${y + 3.5}" fill="#fff" font-size="10" text-anchor="end">${v}</text>`;
    }
    const ys = yv(fcu.spd);
    if (ys > 36 && ys < 224) sp += `<polygon points="50,${ys} 60,${ys - 6} 60,${ys + 6}" fill="#38bdf8"/>`;
    $('spdTape').innerHTML = sp;
    $('spdTgtTxt').textContent = ys <= 36 || ys >= 224 ? fcu.spd : '';
    $('spdTgtTxt').setAttribute('y', ys >= 224 ? 222 : 45);
    $('spdVal').textContent = Math.round(s.V);
    $('spdVal').setAttribute('fill', s.overspeed || s.V < VS1G ? '#ef4444' : s.V < VLS ? '#f59e0b' : '#34d399');
    $('spdTrend').setAttribute('y2', CY - clamp(s.accel * 10, -80, 80) * SPD_K);
    $('spdTrend').setAttribute('visibility', Math.abs(s.accel * 10) > 2 ? 'visible' : 'hidden');

    // İrtifa şeridi + mavi hedef
    let al = '';
    for (let a = Math.floor((s.h - 1300) / 100) * 100; a <= s.h + 1300; a += 100) {
      if (a < 0) continue;
      const y = CY - (a - s.h) * ALT_K;
      al += `<line x1="234" y1="${y}" x2="${a % 500 ? 239 : 243}" y2="${y}" stroke="#fff" stroke-width="1.2"/>`;
      if (a % 500 === 0) al += `<text x="246" y="${y + 3.5}" fill="#fff" font-size="9">${a}</text>`;
    }
    const ya = CY - (fcu.alt - s.h) * ALT_K;
    if (ya > 50 && ya < 224) al += `<rect x="234" y="${ya - 5}" width="5" height="10" fill="#38bdf8"/>`;
    const gy = CY + s.h * ALT_K; if (gy < 240) al += `<rect x="234" y="${gy}" width="54" height="200" fill="#b45309" opacity=".8"/>`;
    $('altTape').innerHTML = al;
    $('altVal').textContent = Math.round(s.h / 10) * 10;
    $('altTgtTxt').textContent = fcu.alt;

    // Dikey hız
    const vp = vsPx(clamp(s.vs, -6000, 6000)), vsCol = Math.abs(s.vs) > 6000 || (s.h < 2500 && s.vs < -2000) ? '#f59e0b' : '#34d399';
    $('vsNeedle').setAttribute('y2', CY - vp); $('vsNeedle').setAttribute('stroke', vsCol);
    $('vsVal').textContent = Math.abs(s.vs) >= 200 ? Math.round(Math.abs(s.vs) / 100) : '';
    $('vsVal').setAttribute('y', s.vs >= 0 ? 46 : 222); $('vsVal').setAttribute('fill', vsCol);

    // Pusula + mavi hedef
    let hd = '';
    for (let d = Math.floor((s.psi - 22) / 5) * 5; d <= s.psi + 22; d += 5) {
      const x = CX + (d - s.psi) * HDG_K, hh = ((d % 360) + 360) % 360;
      hd += `<line x1="${x}" y1="233" x2="${x}" y2="${hh % 10 ? 237 : 240}" stroke="#fff" stroke-width="1.2"/>`;
      if (hh % 10 === 0) hd += `<text x="${x}" y="252" fill="#fff" font-size="9" text-anchor="middle">${String(hh / 10 || 36).padStart(2, '0')}</text>`;
    }
    const he = wrap180(fcu.hdg - s.psi), hx = CX + he * HDG_K;
    if (Math.abs(he) < 19) hd += `<polygon points="${hx},233 ${hx - 6},226 ${hx + 6},226" fill="#38bdf8" transform="translate(0 7)"/>`;
    $('hdgTape').innerHTML = hd;
    $('hdgTgtTxt').textContent = Math.abs(he) >= 19 ? (he > 0 ? hdg3(fcu.hdg) + ' ▶' : '◀ ' + hdg3(fcu.hdg)) : '';
    $('hdgTgtTxt').setAttribute('x', he > 0 ? 210 : 86);

    // FMA
    const manToga = ctl.lever >= 0.98;
    $('fma1').textContent = s.afloor ? 'A.FLOOR' : manToga ? 'MAN TOGA' : ap.athr ? 'SPEED' : '';
    $('fma1').setAttribute('fill', manToga && !s.afloor ? '#fff' : '#34d399');
    $('fma1Box').setAttribute('visibility', s.afloor ? 'visible' : 'hidden');
    $('fma2').textContent = ap.on ? ap.vmode : '';
    $('fma3').textContent = ap.on ? 'HDG' : '';
    $('fma5a').textContent = ap.on ? 'AP1' : '';
    $('fma5b').textContent = ap.athr ? 'A/THR' : '';

    // Uyarılar
    let warn = '', wcls = '';
    if (s.crashed) { warn = 'YERE ÇARPTI'; wcls = 'red'; }
    else if (s.stalled) { warn = 'STALL STALL'; wcls = 'red'; }
    else if (s.overspeed) { warn = 'OVERSPEED'; wcls = 'red'; }
    else if (s.h < 1500 && s.vs < -1500) { warn = 'PULL UP'; wcls = 'red'; }
    else if (ap.disc > 0) { warn = 'AP OFF'; wcls = 'red'; }
    else if (s.afloor) { warn = 'A.FLOOR'; wcls = 'amber'; }
    else if (s.protAoA) { warn = 'α PROT'; wcls = 'amber'; }
    const w = $('ckWarn'); w.textContent = warn; w.className = 'ck-warn ' + wcls + (warn ? '' : ' hidden');
    $('adiWarn').textContent = s.stalled ? 'STALL' : (s.h < 1500 && s.vs < -1500 && !s.crashed) ? 'PULL UP' : '';

    // ND ve rüzgar tüneli
    $('ndHdgReadout').textContent = hdg3(s.psi) + '°';
    $('ndCompassGroup').setAttribute('transform', `translate(130, 145) rotate(${-s.psi})`);
    $('ndHdgBug').setAttribute('transform', `rotate(${fcu.hdg})`);
    $('ndGs').textContent = Math.round(s.V); $('ndTas').textContent = Math.round(s.V);
    const a = s.alpha;
    $('tunnelAoAText').textContent = (a > 0 ? '+' : '') + a.toFixed(1) + '°';
    $('tunnelAirfoilGroup').setAttribute('transform', `translate(145, 102) rotate(${-clamp(a, -10, 30)})`);
    $('tunnelStallVortex').classList.toggle('hidden', !s.stalled);
    $('tunnelFlowStatus').textContent = s.stalled ? '⚠️ STALL (AKIŞ KOPTU)' : a > A_PROT ? 'KRİTİĞE YAKIN' : 'LAMİNER AKIŞ';
    $('tunnelFlowStatus').className = s.stalled ? 'text-red-500 font-bold' : a > A_PROT ? 'text-amber-400 font-bold' : 'text-emerald-400 font-bold';
    const ll = s.stalled ? 18 : clamp(30 + s.n * 22, 20, 82);
    $('liftArrowLine').setAttribute('y2', -ll);
    $('liftArrowHead').setAttribute('points', `0,${-ll - 8} -6,${-ll + 4} 6,${-ll + 4}`);
    $('liftArrowLine').setAttribute('stroke', s.stalled ? '#ef4444' : '#10b981');
    $('liftArrowHead').setAttribute('fill', s.stalled ? '#ef4444' : '#10b981');

    // Kumandalar ve eğitim göstergeleri
    $('ckStickKnob').style.transform = `translate(${ctl.stick.x * 42}px, ${-ctl.stick.y * 42}px)`;
    $('ckStickRead').textContent = ap.on ? '🤖 Otopilot uçuruyor' : `Hedef: pitch ${s.thetaCmd > 0 ? '+' : ''}${s.thetaCmd.toFixed(1)}° · yatış ${Math.abs(s.phiCmd).toFixed(0)}°${s.phiCmd > 0.5 ? ' sağ' : s.phiCmd < -0.5 ? ' sol' : ''}`;
    $('ckLeverHandle').style.bottom = `calc(${ctl.lever * 100}% - 9px)`;
    $('ckLeverFill').style.height = ctl.lever * 100 + '%';
    $('ckN1').style.height = s.thrust * 100 + '%';
    $('ckThrRead').textContent = (ap.athr && !manToga ? 'A/THR ' : '') + (manToga ? 'TOGA' : '%' + Math.round(s.thrust * 100));
    $('ckRudder').value = Math.round(ctl.rudder);
    $('ckRudRead').textContent = Math.abs(ctl.rudder) < 0.5 ? '0°' : (ctl.rudder > 0 ? 'Sağ ' : 'Sol ') + Math.abs(Math.round(ctl.rudder)) + '°';
    $('ckAoA').textContent = a.toFixed(1) + '°';
    $('ckAoA').style.color = s.stalled ? '#ef4444' : a > A_PROT ? '#f59e0b' : '#34d399';
    $('ckAoAMark').style.left = clamp((a + 5) / 25 * 100, 0, 100) + '%';
    $('ckVs').textContent = (s.vs > 0 ? '+' : '') + fmt(Math.round(s.vs / 10) * 10) + ' ft/dk';
    $('ckG').textContent = s.n.toFixed(2) + ' G';
    $('ckG').style.color = s.n > 2.5 || s.n < 0 ? '#f59e0b' : '#34d399';
    $('ckTurn').textContent = Math.abs(s.turnRate).toFixed(1) + ' °/sn';
    coach();
  }

  /* ---------- Koçluk mesajları ---------- */
  let lastMsg = '';
  function coach() {
    const s = st, fb = $('simFeedbackBox');
    let msg, tone = 'info';
    const dAlt = fcu.alt - s.h, dHdg = wrap180(fcu.hdg - s.psi);
    if (s.crashed) { msg = '💥 Uçak yere çarptı. "Başa Dön" ile tekrar dene.'; tone = 'red'; }
    else if (s.stalled) { msg = `🚨 STALL: hücum açısı ${s.alpha.toFixed(1)}° (kritik ~15°). Kanat taşıma üretemiyor. Kurtarma: sidestick'i aşağı it (burnu indir), kanatları düzelt, hız toplanınca güç ver.`; tone = 'red'; }
    else if (ap.disc > 0) { msg = `⚠️ Otopilot kapandı: ${ap.discReason} Uçak son duruşunu koruyor; istersen tekrar AP1'e basabilirsin.`; tone = 'amber'; }
    else if (s.afloor) { msg = '🛡️ ALPHA FLOOR: hücum açısı sınıra yaklaştı; Normal Law motorları otomatik tam güce aldı ve burnu daha fazla kaldırmana izin vermiyor.'; tone = 'amber'; }
    else if (s.protAoA) { msg = '🛡️ Hücum açısı koruması: bu hızda burun daha fazla kalkarsa kanat stall olur; bilgisayar burnu sınırda tutuyor.'; tone = 'amber'; }
    else if (s.overspeed) { msg = '⚠️ AŞIRI HIZ: 350 kt aşıldı. Gücü azalt; Normal Law burnu kendisi de kaldırır.'; tone = 'red'; }
    else if (s.h < 1500 && s.vs < -1500) { msg = '⚠️ PULL UP: yere hızla yaklaşıyorsun. Burnu kaldır, güç ver!'; tone = 'red'; }
    else if (ap.on) {
      const lat = Math.abs(dHdg) > 2 ? `${hdg3(fcu.hdg)}° yönüne ${dHdg > 0 ? 'sağdan' : 'soldan'} dönüyor (şu an ${hdg3(s.psi)}°)` : `${hdg3(fcu.hdg)}° yönünü tutuyor`;
      const ver = ap.vmode === 'ALT' ? `${fmt(fcu.alt)} ft'te irtifayı tutuyor (ALT)` : ap.vmode === 'ALT*' ? `${fmt(fcu.alt)} ft'e yaklaştı, yumuşakça düzleşiyor (ALT*)` : `${fmt(fcu.alt)} ft'e ${dAlt > 0 ? 'tırmanıyor' : 'alçalıyor'} (V/S ${fmt(fcu.vs)} ft/dk)`;
      msg = `🤖 Otopilot: ${lat}, ${ver}.` + (ap.athr ? ` A/THR gücü ayarlayıp ${fcu.spd} kt'yi tutuyor.` : ' A/THR kapalı: hızı güç koluyla sen ayarlamalısın.');
      if (ap.vmode === 'ALT' && Math.abs(dHdg) <= 2) msg += ' Yeni bir HDG veya ALT girmeyi dene.';
    }
    else if (Math.abs(ctl.rudder) >= 6 && Math.abs(s.phi) < 5) msg = '↔️ Rudder tek başına dönüş için kullanılmaz: uçak yana kayıyor (sarı yamuk) ve sürüklenme artıyor. Dönmek için sidestick ile yatır.';
    else if (Math.abs(s.phi) > 3 && Math.abs(s.turnRate) > 0.3) msg = `↪️ ${Math.abs(s.phi).toFixed(0)}° yatışla dönüyorsun (saniyede ${Math.abs(s.turnRate).toFixed(1)}°). ` + (law === 'normal' ? 'Normal Law dönüşte burnu senin yerine biraz kaldırıyor; 33°\'den fazla yatırıp bırakırsan 33°\'ye döner.' : 'Direct Law\'da dönüşte irtifa kaybetmemek için burnu kendin kaldırmalısın.');
    else if (s.vs > 300 && s.accel < -0.3) msg = `⬆️ Tırmanıyorsun (+${fmt(s.vs)} ft/dk) ama hız düşüyor. Güç vermezsen hücum açısı büyür (şu an ${s.alpha.toFixed(1)}°).`;
    else if (s.vs < -300) msg = `⬇️ Alçalıyorsun (${fmt(s.vs)} ft/dk). Düz uçuş için burnu biraz kaldır.`;
    else if (s.vs > 300) msg = `⬆️ Tırmanıyorsun (+${fmt(s.vs)} ft/dk). Burun açısı dikey hızı belirler; irtifa zamanla artar.`;
    else msg = `✈️ Elle düz uçuş: ${fmt(s.h)} ft, ${Math.round(s.V)} kt. Dene: FCU'da HDG'yi 090, ALT'ı 15000 yap, AP1 ve A/THR'ye bas — uçak oraya kendisi gitsin.`;
    if (msg === lastMsg) return; lastMsg = msg;
    fb.textContent = msg;
    fb.className = 'ck-feedback' + (tone === 'red' ? ' is-red' : tone === 'amber' ? ' is-amber' : '');
  }

  /* ---------- Girişler: sidestick, güç kolu, rudder, klavye, FCU ---------- */
  function setupInputs() {
    // Sidestick: sürüklerken saptırma, bırakınca merkeze döner
    const pad = $('ckStick');
    let drag = false;
    const fromEv = e => { const r = pad.getBoundingClientRect(); ctl.stickPtr.x = clamp(((e.clientX - r.left) / r.width) * 2 - 1, -1, 1); ctl.stickPtr.y = clamp(-(((e.clientY - r.top) / r.height) * 2 - 1), -1, 1); };
    pad.addEventListener('pointerdown', e => { drag = true; pad.setPointerCapture(e.pointerId); fromEv(e); e.preventDefault(); $('cockpitSim').focus({ preventScroll: true }); });
    pad.addEventListener('pointermove', e => { if (drag) fromEv(e); });
    const end = () => { drag = false; ctl.stickPtr.x = ctl.stickPtr.y = 0; };
    pad.addEventListener('pointerup', end); pad.addEventListener('pointercancel', end);

    // Güç kolu
    const lev = $('ckLever'); let ldrag = false;
    const levEv = e => { const r = lev.getBoundingClientRect(); ctl.lever = clamp(1 - (e.clientY - r.top) / r.height, 0, 1); if (ctl.lever > 0.96) ctl.lever = 1; if (ctl.lever < 0.03) ctl.lever = 0; };
    lev.addEventListener('pointerdown', e => { ldrag = true; lev.setPointerCapture(e.pointerId); levEv(e); e.preventDefault(); });
    lev.addEventListener('pointermove', e => { if (ldrag) levEv(e); });
    lev.addEventListener('pointerup', () => { ldrag = false; }); lev.addEventListener('pointercancel', () => { ldrag = false; });

    // Rudder: bırakınca ortaya döner
    const rud = $('ckRudder');
    rud.addEventListener('pointerdown', () => { ctl.rudderHeld = true; });
    ['pointerup', 'pointercancel', 'blur'].forEach(ev => rud.addEventListener(ev, () => { ctl.rudderHeld = false; }));
    rud.addEventListener('input', () => { ctl.rudder = +rud.value; });

    // Klavye (yalnızca kokpit odaktayken; sayfa kaydırmasını bozmamak için)
    const root = $('cockpitSim');
    const keyMap = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'w', 'W', 's', 'S', 'a', 'A', 'd', 'D'];
    root.addEventListener('keydown', e => {
      if (e.target.tagName === 'INPUT' && e.target.type !== 'range') return;
      if (!keyMap.includes(e.key)) return;
      e.preventDefault(); ctl.keys.add(e.key.toLowerCase());
    });
    root.addEventListener('keyup', e => { ctl.keys.delete(e.key.toLowerCase()); });
    root.addEventListener('blur', () => ctl.keys.clear());

    // FCU düğmeleri: tık = 1 adım, basılı tut = hızlanarak değiştir; tekerlek; çift tık = mevcut değere eşitle
    const STEP = { spd: 1, hdg: 1, alt: 100, vs: 100 };
    const bump = (k, d, mult) => {
      if (k === 'spd') fcu.spd = clamp(fcu.spd + d * mult, 140, 350);
      if (k === 'hdg') fcu.hdg = ((fcu.hdg + d * mult) % 360 + 360) % 360;
      if (k === 'alt') fcu.alt = clamp(fcu.alt + d * 100 * mult, 1000, 39000);
      if (k === 'vs') fcu.vs = clamp(fcu.vs + d * 100 * Math.max(1, Math.round(mult / 5)), 300, 4000);
      syncFcu(); if (typeof playChime === 'function' && mult === 1) playChime(1750);
    };
    document.querySelectorAll('#fcu .fcu-win').forEach(win => {
      const k = win.dataset.k;
      win.querySelectorAll('button[data-d]').forEach(b => {
        let timer = null, count = 0;
        const d = +b.dataset.d;
        const stop = () => { clearTimeout(timer); timer = null; };
        b.addEventListener('pointerdown', e => {
          e.preventDefault(); count = 0; bump(k, d, 1);
          const rep = () => { count++; bump(k, d, count > 25 ? 10 : count > 10 ? 5 : 1); timer = setTimeout(rep, 70); };
          timer = setTimeout(rep, 380);
        });
        ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => b.addEventListener(ev, stop));
        b.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); bump(k, d, 1); } });
      });
      win.addEventListener('wheel', e => { e.preventDefault(); bump(k, e.deltaY < 0 ? 1 : -1, e.shiftKey ? 10 : 1); }, { passive: false });
      win.querySelector('output').addEventListener('dblclick', () => {
        if (k === 'spd') fcu.spd = clamp(Math.round(st.V), 140, 350);
        if (k === 'hdg') fcu.hdg = Math.round(st.psi) % 360;
        if (k === 'alt') fcu.alt = clamp(Math.round(st.h / 100) * 100, 1000, 39000);
        syncFcu();
      });
    });
    $('apBtn').addEventListener('click', () => {
      if (ap.on) { apOff('AP1 düğmesiyle kapattın.'); return; }
      if (law !== 'normal') { flash('Direct Law\'da otopilot kullanılamaz. Önce Normal Law\'a geç.'); return; }
      if (st.crashed || st.stalled) return;
      ap.on = true; ap.disc = 0; st.thetaCmd = st.theta - turnComp(); st.phiCmd = st.phi; syncButtons();
      if (typeof playChime === 'function') playChime(880);
    });
    $('athrBtn').addEventListener('click', () => { ap.athr = !ap.athr; syncButtons(); if (typeof playChime === 'function') playChime(ap.athr ? 880 : 660); });
  }
  function flash(text) { const fb = $('simFeedbackBox'); fb.textContent = '⚠️ ' + text; fb.className = 'ck-feedback is-amber'; lastMsg = fb.textContent; setTimeout(() => { lastMsg = ''; }, 3500); }
  function syncFcu() {
    $('fcuSpd').textContent = fcu.spd; $('fcuHdg').textContent = hdg3(fcu.hdg);
    $('fcuAlt').textContent = fcu.alt; $('fcuVs').textContent = fcu.vs;
  }
  function syncButtons() {
    $('apBtn').setAttribute('aria-pressed', String(ap.on)); $('athrBtn').setAttribute('aria-pressed', String(ap.athr));
  }
  function readKeys(dt) {
    const k = ctl.keys;
    const kx = (k.has('arrowright') ? 1 : 0) - (k.has('arrowleft') ? 1 : 0), ky = (k.has('arrowup') ? 1 : 0) - (k.has('arrowdown') ? 1 : 0);
    ctl.stick.x = kx ? kx * 0.7 : ctl.stickPtr.x;
    ctl.stick.y = ky ? ky * 0.6 : ctl.stickPtr.y;
    if (k.has('w')) ctl.lever = clamp(ctl.lever + 0.4 * dt, 0, 1);
    if (k.has('s')) ctl.lever = clamp(ctl.lever - 0.4 * dt, 0, 1);
    const kr = (k.has('d') ? 1 : 0) - (k.has('a') ? 1 : 0);
    ctl.rudderKey = !!kr;
    if (kr) ctl.rudder = clamp(ctl.rudder + kr * 30 * dt, -25, 25);
  }

  /* ---------- Döngü ---------- */
  function loop(t) {
    requestAnimationFrame(loop);
    const sec = $('section-lab');
    if (!sec || !sec.classList.contains('active') || document.hidden) { lastT = t; return; }
    let dt = Math.min((t - lastT) / 1000 || 0, 0.1); lastT = t;
    const frameDt = dt;
    readKeys(dt);
    if (!paused && !st.crashed) { while (dt > 0) { const h = Math.min(dt, 0.02); step(h); dt -= h; } }
    render();
    ensureMini(); renderMini(paused ? 0 : frameDt, t);
    if (typeof playChime === 'function') {
      if (st.stalled && t - lastCricket > 450) { playChime(1250); lastCricket = t; }
      if (st.afloor && !wasFloor) playChime(988);
    }
    wasFloor = st.afloor;
  }

  /* ---------- Sayfadan çağrılan fonksiyonlar ---------- */
  window.updateFlightControls = function () { if ($('pfdSvg') && $('pfdHorizon')) render(); };
  window.resetFlightControls = function () {
    st = fresh(); lastMsg = ''; Object.assign(ach, { stallSeen: false, sawVS: false, turnAcc: 0, floorSent: false });
    Object.assign(ctl, { stick: { x: 0, y: 0 }, stickPtr: { x: 0, y: 0 }, lever: 0.2, rudder: 0, rudderHeld: false }); ctl.keys.clear();
    Object.assign(fcu, { spd: 250, hdg: 0, alt: 10000, vs: 1500 });
    Object.assign(ap, { on: false, athr: false, vmode: '', disc: 0 }); demoRudderT = 0;
    syncFcu(); syncButtons();
    if (paused) window.toggleSimPause();
    window.updateFlightControls();
  };
  window.setFlightLaw = function (l) {
    law = l === 'direct' ? 'direct' : 'normal';
    $('lawNormalBtn').classList.toggle('is-on', law === 'normal');
    $('lawDirectBtn').classList.toggle('is-on', law === 'direct');
    if (law === 'direct' && ap.on) apOff('Direct Law\'da otopilot çalışmaz.');
    lastMsg = '';
  };
  window.toggleLearnMode = function () {
    learn = !learn;
    $('learnBtn').setAttribute('aria-pressed', String(learn));
    $('learnPanel').classList.toggle('hidden', !learn);
    $('pfdLearn').setAttribute('visibility', learn ? 'visible' : 'hidden');
    $('cockpitSim').classList.toggle('ck-learning', learn);
  };
  window.toggleSimPause = function () { paused = !paused; $('pauseBtn').textContent = paused ? '▶ Devam' : '⏸ Durdur'; };

  // Parçalar bölümündeki "Simülatörde Dene" butonları ve test için yardımcılar
  // Testten ve sözlükten gelince kurulan hazır senaryolar
  const SCENARIOS = {
    stall: () => { window.setFlightLaw('direct'); st.thetaCmd = 22; ctl.lever = 0; return 'Senaryo: Direct Law, burun 22° yukarıda, güç rölantide. Hızın düşüşünü ve hücum açısının büyümesini izle. Stall olunca sidestick’i aşağı it ve gücü artır.'; },
    aoa: () => { if (typeof setLeftDisplayMode === 'function') setLeftDisplayMode('tunnel'); st.thetaCmd = 9; ctl.lever = 0.15; return 'Senaryo: Rüzgar tünelinde kanadın hücum açısını izle. PFD’de yeşil kuş ile sarı uçak sembolü arasındaki fark da hücum açısıdır.'; },
    pfd: () => { if (!learn) window.toggleLearnMode(); return 'Öğrenme modu açıldı: PFD üzerindeki numaralara bak; açıklamalar panelin altında.'; },
    law: () => { window.setFlightLaw('normal'); st.V = 185; st.thetaCmd = 30; ctl.lever = 0; return 'Senaryo: Normal Law’da burun 30° yukarıda, güç düşük. Bilgisayarın hücum açısını sınırladığını ve Alpha Floor ile motorları tam güce aldığını izle.'; },
    autopilot: () => { Object.assign(fcu, { hdg: 90, alt: 15000, vs: 1500, spd: 250 }); syncFcu(); return 'Senaryo: FCU’ya HDG 090 ve ALT 15000 girildi. AP1 ve A/THR düğmelerine bas, FMA’daki V/S → ALT* → ALT geçişini izle.'; },
    turn: () => { st.phiCmd = 30; return 'Senaryo: 30° sağa yatış. Pusulanın dönüşünü ve “DÖNÜŞ” göstergesini izle; standart dönüş saniyede 3°’dir.'; },
    roll: () => { st.phiCmd = 22; }, pitch: () => { st.thetaCmd = 12; }, yaw: () => { ctl.rudder = 16; demoRudderT = 4; }
  };
  window.kokpitSim = {
    demoAxis(axis) { this.scenario(axis); },
    scenario(name) {
      window.resetFlightControls();
      if (name !== 'stall' && name !== 'law') window.setFlightLaw('normal');
      if (name !== 'aoa' && typeof setLeftDisplayMode === 'function') setLeftDisplayMode('nd');
      const f = SCENARIOS[name]; const note = f && f();
      if (note) { const fb = $('simFeedbackBox'); fb.textContent = '🎬 ' + note; fb.className = 'ck-feedback is-amber'; lastMsg = fb.textContent; setTimeout(() => { lastMsg = ''; }, 6000); }
    },
    advance(sec) { let t = sec; while (t > 0 && !st.crashed) { const h = Math.min(t, 0.02); readKeys(h); step(h); t -= h; } render(); return this.state(); },
    set(o) { if (o.fcu) Object.assign(fcu, o.fcu); if ('ap' in o) ap.on = o.ap; if ('athr' in o) ap.athr = o.athr; if ('lever' in o) ctl.lever = o.lever; if (o.stick) ctl.stickPtr = o.stick; syncFcu(); syncButtons(); },
    state: () => ({ V: +st.V.toFixed(1), h: Math.round(st.h), vs: Math.round(st.vs), theta: +st.theta.toFixed(2), gamma: +st.gamma.toFixed(2), alpha: +st.alpha.toFixed(2),
      phi: +st.phi.toFixed(1), psi: +st.psi.toFixed(1), n: +st.n.toFixed(2), thrust: +st.thrust.toFixed(2), stalled: st.stalled, afloor: st.afloor, crashed: st.crashed, ap: ap.on, vmode: ap.vmode })
  };

  function init() {
    if (!buildPfd()) return;
    setupInputs(); syncFcu(); syncButtons();
    render();
    requestAnimationFrame(t => { lastT = t; loop(t); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
