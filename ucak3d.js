/* Havacılık Hakkında — 3B Uçak Modeli
   Three.js (r128) + OrbitControls ile kodla çizilmiş dar gövdeli bir yolcu uçağı.
   Eksenler: +X burun, +Y yukarı, +Z sağ kanat. Birimler yaklaşık metre.
   Kullanım: const v = Plane3D.create(wrapEl, { onSelect, names, hudEl, pinsEl, tipEl });  */
(function () {
  'use strict';
  const T = window.THREE;
  const DEG = Math.PI / 180;
  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp01 = v => Math.max(0, Math.min(1, v));
  const easeInOut = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const col = hex => new T.Color(hex).convertSRGBToLinear();
  const GROUND_Y = -4.0;

  /* ---------- Uçuş fazları: hareketli yüzeylerin hedef değerleri ---------- */
  const PHASES = {
    park:    { flap: 0,       slat: 0, spoiler: 0,       gear: 1, fan: 0.03, plume: 0,    apu: 1,    pitch: 0,       alt: 0, speed: 0,   ground: 1, door: 1, land: 0, beacon: 0, strobe: 0,
               hud: [['HIZ', '0 KT'], ['İRTİFA', '0 FT'], ['FLAP', 'CONF 0'], ['İNİŞ TAKIMI', 'AŞAĞI · KİLİTLİ'], ['SPOILER', 'KAPALI'], ['GÜÇ', 'APU AÇIK · MOTORLAR KAPALI']] },
    takeoff: { flap: 15 * DEG, slat: 1, spoiler: 0,      gear: 0, fan: 1,    plume: 1,    apu: 0.15, pitch: 9 * DEG, alt: 3, speed: 1,   ground: 1, door: 0, land: 1, beacon: 1, strobe: 1,
               hud: [['HIZ', '165 KT'], ['İRTİFA', '1.500 FT'], ['FLAP', 'CONF 1+F'], ['İNİŞ TAKIMI', 'TOPLANIYOR'], ['SPOILER', 'KAPALI'], ['GÜÇ', 'TOGA · TAM İTKİ']] },
    cruise:  { flap: 0,       slat: 0, spoiler: 0,       gear: 0, fan: 0.75, plume: 0.55, apu: 0,    pitch: 2 * DEG, alt: 6, speed: 1.6, ground: 0, door: 0, land: 0, beacon: 1, strobe: 1,
               hud: [['HIZ', 'M.78 · 450 KT'], ['İRTİFA', 'FL350'], ['FLAP', 'TEMİZ KANAT'], ['İNİŞ TAKIMI', 'YUKARI'], ['SPOILER', 'KAPALI'], ['GÜÇ', 'SEYİR İTKİSİ']] },
    landing: { flap: 35 * DEG, slat: 1, spoiler: 50 * DEG, gear: 1, fan: 0.35, plume: 0.25, apu: 0.5,  pitch: 3 * DEG, alt: 0, speed: 0.7, ground: 1, door: 0, land: 1, beacon: 1, strobe: 1,
               hud: [['HIZ', '138 KT'], ['İRTİFA', 'TEKER KOYMA'], ['FLAP', 'CONF FULL'], ['İNİŞ TAKIMI', 'AŞAĞI · KİLİTLİ'], ['SPOILER', 'AÇIK (GROUND)'], ['GÜÇ', 'RÖLANTİ · REVERSER']] }
  };

  /* Parçaya odaklanırken kameranın bakış yönü ve uzaklığı */
  const FOCUS = {
    radome:   { dir: [1, 0.3, 0.65],   dist: 13 },
    cockpit:  { dir: [1, 0.55, 0.8],   dist: 12 },
    gear:     { dir: [0.35, -0.12, 1], dist: 15 },
    engine:   { dir: [0.3, 0.35, 1],   dist: 9 },
    winglet:  { dir: [0.4, 0.25, 1],   dist: 9 },
    paxdoor:  { dir: [0.7, 0.15, -1],  dist: 11 },
    cargodoor:{ dir: [0.35, -0.05, 1], dist: 12 },
    lights:   { dir: [1, 0.12, 0.55],  dist: 22 },
    keelbeam: { dir: [0.25, -0.35, 1], dist: 18 },
    spoiler:  { dir: [-0.35, 1, 0.55], dist: 16 },
    wing:     { dir: [0.1, 1, 0.45],   dist: 30 },
    aileron:  { dir: [-0.5, 0.8, 0.6], dist: 14 },
    rudder:   { dir: [-0.8, 0.3, 0.8], dist: 17 },
    elevator: { dir: [-0.8, 0.6, 0.7], dist: 15 },
    apu:      { dir: [-1, 0.3, 0.6],   dist: 12 }
  };
  const VIEWS = { iso: [24, 11, 30], side: [0, 3, 50], top: [0.01, 58, 0.01], front: [48, 4, 0.01], rear: [-36, 11, 24] };

  /* ---------- Gövde profili (x, yarıçap) ---------- */
  const FUS = [[-18.5, 0], [-18.45, 0.28], [-18.2, 0.42], [-17, 0.72], [-16.5, 0.83], [-15.5, 1.05], [-13.5, 1.45], [-11.5, 1.78], [-9.5, 1.96], [-8, 2],
               [12.5, 2], [13.8, 1.95], [14.8, 1.84], [15.6, 1.68], [16.3, 1.47], [16.9, 1.23], [17.4, 0.97], [17.8, 0.72], [18.1, 0.5], [18.32, 0.3], [18.46, 0.14], [18.52, 0]];
  function fusR(x) {
    for (let i = 1; i < FUS.length; i++) if (x <= FUS[i][0]) { const [x0, r0] = FUS[i - 1], [x1, r1] = FUS[i]; return r0 + (r1 - r0) * (x - x0) / (x1 - x0); }
    return 0;
  }
  // Gövde ekseninin yüksekliği: kuyruk konisi yukarı kalkık, burun hafifçe aşağı eğik (gerçek uçaklardaki gibi)
  const tailLift = x => (x < -8 ? Math.pow((-8 - x) / 10.5, 1.6) * 1.25 : x > 12.5 ? -Math.pow((x - 12.5) / 6, 2) * 0.42 : 0);
  function profileBetween(a, b, step) { const p = []; for (let x = a; x < b - 1e-6; x += step) p.push([x, fusR(x)]); p.push([b, fusR(b)]); return p; }

  // X ekseni boyunca dönel yüzey (LatheGeometry Y ekseninde döner; X'e çeviriyoruz)
  function latheX(profile, segs, phiStart, phiLen) {
    const g = new T.LatheGeometry(profile.map(([x, r]) => new T.Vector2(Math.max(r, 0.0001), x)), segs, phiStart || 0, phiLen || Math.PI * 2);
    g.rotateZ(-Math.PI / 2);
    return g;
  }
  function applyTailLift(g) {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + tailLift(p.getX(i)));
    p.needsUpdate = true; g.computeVertexNormals(); return g;
  }
  function paintFuselage(g) {
    const p = g.attributes.position, c = new Float32Array(p.count * 3);
    const white = col(0xf4f6f9), belly = col(0xc4ccd6);
    for (let i = 0; i < p.count; i++) {
      const yr = p.getY(i) - tailLift(p.getX(i));
      let k = white;
      if (yr < -1.32) k = belly;
      c[i * 3] = k.r; c[i * 3 + 1] = k.g; c[i * 3 + 2] = k.b;
    }
    g.setAttribute('color', new T.BufferAttribute(c, 3));
    return g;
  }

  // Gövde yüzeyini izleyen ince şerit (boya bantları ve yazı için). s=+1 sağ, -1 sol yan.
  function hullStrip(x0, x1, y0, y1, s, N, M, lift) {
    const pos = [], uv = [], idx = [];
    for (let i = 0; i <= N; i++) for (let j = 0; j <= M; j++) {
      const x = lerp(x0, x1, i / N), r = fusR(x) + lift, y = Math.max(-r, Math.min(r, lerp(y0, y1, j / M)));
      pos.push(x, y + tailLift(x), s * Math.sqrt(Math.max(r * r - y * y, 0)));
      uv.push(s > 0 ? i / N : 1 - i / N, j / M);
    }
    for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) { const a = i * (M + 1) + j, b = a + M + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    return g;
  }

  function mat(hex, o) { return new T.MeshStandardMaterial(Object.assign({ color: col(hex), roughness: 0.42, metalness: 0.18 }, o || {})); }
  function glowMat(hex, opacity, o) {
    return new T.MeshStandardMaterial(Object.assign({ color: col(hex), emissive: col(hex), emissiveIntensity: 0.55, roughness: 0.5, metalness: 0,
      transparent: true, opacity, depthWrite: false, side: T.DoubleSide }, o || {}));
  }

  /* ---------- Kanat / stabilize üretici ----------
     Planform (x, z) düzleminde çizilir, kalınlık uca doğru incelir. Kumanda yüzeyleri (flap, aileron, elevator, rudder)
     ayrı parça olarak menteşe hattı etrafında döner. */
  function surfGeom(pts, thickFn, mirror, bevel) {
    const sh = new T.Shape(pts.map(([x, z]) => new T.Vector2(x, mirror ? -z : z)));
    const g = new T.ExtrudeGeometry(sh, { depth: 0.2, bevelEnabled: true, bevelThickness: 0.4, bevelSize: bevel, bevelSegments: 3, steps: 1, curveSegments: 1 });
    g.translate(0, 0, -0.1);
    g.rotateX(Math.PI / 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) * thickFn(Math.abs(p.getZ(i))));
    p.needsUpdate = true; g.computeVertexNormals();
    return g;
  }
  function buildSurface(spec, mirror) {
    const { root, tip } = spec, s = mirror ? -1 : 1;
    const f = z => (z - root.z) / (tip.z - root.z);
    const leAt = z => lerp(root.le, tip.le, f(z)), teAt = z => lerp(root.te, tip.te, f(z));
    const thickAt = z => lerp(spec.thick, spec.tipThick, clamp01(f(z)));
    const ctrl = (spec.surfaces || []).slice().sort((a, b) => b.z1 - a.z1);
    const pts = [[root.le, root.z], [tip.le, tip.z], [tip.te, tip.z]];
    ctrl.forEach(c => pts.push([teAt(c.z1), c.z1], [teAt(c.z1) + c.chord, c.z1], [teAt(c.z0) + c.chord, c.z0], [teAt(c.z0), c.z0]));
    pts.push([root.te, root.z]);
    const group = new T.Group();
    const main = new T.Mesh(surfGeom(pts, thickAt, mirror, 0.06), spec.mat.clone());
    group.add(main);
    const controls = ctrl.map(c => {
      const q = [[teAt(c.z1) + c.chord - 0.03, c.z1 - 0.04], [teAt(c.z1), c.z1 - 0.04], [teAt(c.z0), c.z0 + 0.04], [teAt(c.z0) + c.chord - 0.03, c.z0 + 0.04]];
      const g = surfGeom(q, z => thickAt(z) * 0.8, mirror, 0.03);
      const H0 = new T.Vector3(teAt(c.z0) + c.chord, 0, s * c.z0), H1 = new T.Vector3(teAt(c.z1) + c.chord, 0, s * c.z1);
      g.translate(-H0.x, -H0.y, -H0.z);
      const m = new T.Mesh(g, (c.mat || spec.ctrlMat || spec.mat).clone());
      m.position.copy(H0); group.add(m);
      const axis = H1.clone().sub(H0).normalize();
      return { key: c.key, id: c.id, mesh: m, mid: H0.clone().lerp(H1, 0.5).add(new T.Vector3(-c.chord * 0.5, 0, 0)),
               set(a) { m.quaternion.setFromAxisAngle(axis, a * s); } };
    });
    return { group, main, controls, leAt, teAt, thickAt, s };
  }

  /* Sharklet: kanat ucundan (z=17) kavisle yukarı kalkan, profilli (kalınlığı değişen) bir yüzeyin "loft" geometrisi */
  function sharkletGeom(w, mirror) {
    const s = mirror ? -1 : 1, K = 18;
    const prof = [0, 0.03, 0.1, 0.22, 0.38, 0.56, 0.74, 0.9, 1];
    const half = u => Math.sin(Math.PI * Math.pow(u, 0.55)) * 0.5;
    const ring = prof.concat(prof.slice(1, -1).reverse()), R = ring.length, upper = prof.length;
    const pos = [];
    let pz = 0, py = 0;
    for (let k = 0; k <= K; k++) {
      const t = k / K, th = Math.min(1, t / 0.42) * 78 * DEG;
      if (k > 0) { const ds = t <= 0.42 ? 0.105 : 0.165; pz += Math.cos(th) * ds; py += Math.sin(th) * ds; }
      const le = lerp(w.leAt(17), -5.75, Math.pow(t, 1.1)), chord = lerp(w.leAt(17) - w.teAt(17), 0.55, Math.pow(t, 0.9));
      const thick = lerp(w.thickAt(17), 0.06, t), nz = -Math.sin(th), ny = Math.cos(th);
      ring.forEach((u, i) => {
        const sign = i < upper ? 1 : -1, off = sign * half(u) * thick;
        pos.push(le - u * chord, py + ny * off, s * (17 + pz + nz * off));
      });
    }
    const idx = [];
    for (let k = 0; k < K; k++) for (let i = 0; i < R; i++) {
      const a = k * R + i, b = k * R + (i + 1) % R, c = (k + 1) * R + i, d = (k + 1) * R + (i + 1) % R;
      idx.push(a, c, b, b, c, d);
    }
    // Uç kapağı
    const top = K * R, cIdx = pos.length / 3; let cx = 0, cy = 0, cz = 0;
    for (let i = 0; i < R; i++) { cx += pos[(top + i) * 3]; cy += pos[(top + i) * 3 + 1]; cz += pos[(top + i) * 3 + 2]; }
    pos.push(cx / R, cy / R, cz / R);
    for (let i = 0; i < R; i++) idx.push(top + i, top + (i + 1) % R, cIdx);
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    return g;
  }

  /* Kapı çizimi (kanvas): dış çerçeve, conta çizgisi, pencere ve kol. fill=true ise gövde boyası da çizilir (açılan kapılar için). */
  function doorTexture(kind, fill, y0, y1) {
    const cv = document.createElement('canvas');
    cv.width = kind === 'cargo' ? 512 : 256; cv.height = kind === 'cargo' ? 256 : kind === 'exit' ? 448 : 512;
    const c = cv.getContext('2d'), W = cv.width, H = cv.height;
    const Y = y => (1 - (y - y0) / (y1 - y0)) * H;
    if (fill) {
      c.fillStyle = '#f4f6f9'; c.fillRect(0, 0, W, H);
      c.fillStyle = '#c4ccd6'; c.fillRect(0, Y(-1.32), W, H);
      c.fillStyle = '#0ea5e9'; c.fillRect(0, Y(-0.5), W, Y(-0.8) - Y(-0.5));
      c.fillStyle = '#1e3a8a'; c.fillRect(0, Y(-0.38), W, Y(-0.5) - Y(-0.38));
    }
    const rr = (x, y, w, h, r) => { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); };
    const m = 8, rad = kind === 'cargo' ? 26 : 40;
    c.lineWidth = 7; c.strokeStyle = '#7b8798'; rr(m, m, W - 2 * m, H - 2 * m, rad); c.stroke();
    c.lineWidth = 2.5; c.strokeStyle = '#aab4c2'; rr(m + 12, m + 12, W - 2 * m - 24, H - 2 * m - 24, rad - 10); c.stroke();
    if (kind === 'pax' || kind === 'exit') {
      c.fillStyle = '#111827'; rr(W * 0.33, H * (kind === 'exit' ? 0.3 : 0.2), W * 0.34, H * (kind === 'exit' ? 0.2 : 0.13), 18); c.fill();
      c.fillStyle = kind === 'exit' ? '#dc2626' : '#64748b'; rr(W * 0.62, H * 0.52, W * 0.14, H * 0.05, 6); c.fill();
    } else {
      c.fillStyle = '#64748b'; rr(W * 0.18, H * 0.74, W * 0.12, H * 0.06, 5); c.fill(); rr(W * 0.7, H * 0.74, W * 0.12, H * 0.06, 5); c.fill();
    }
    const tex = new T.CanvasTexture(cv); tex.encoding = T.sRGBEncoding; tex.anisotropy = 8;
    return tex;
  }

  /* Turbofan kesit aşamaları (sağ motor; motor yerel ekseni, +X ön) */
  const ENGINE_STAGES = [
    { id: 'fan', n: 'Fan', c: '#e2e8f0', x: 1.55, r: 0.78,
      d: 'Önde dönen büyük fan, havanın çoğunu (yaklaşık %90) çekirdeğin etrafındaki bypass kanalından geriye iter ve itkinin büyük kısmını bu üretir. Kalan hava çekirdeğe girer.' },
    { id: 'lpc', n: 'Alçak Basınç Kompresörü', c: '#7dd3fc', x: 0.98, r: 0.5,
      d: 'Booster da denir. Fanla aynı mile bağlıdır ve çekirdeğe giren havayı ilk kez sıkıştırır.' },
    { id: 'hpc', n: 'Yüksek Basınç Kompresörü', c: '#818cf8', x: 0.12, r: 0.42,
      d: 'Çok kademeli kanat sıraları havayı adım adım sıkıştırır; hava ısınır ve hacmi küçülür. Modern motorlarda toplam basınç oranı 30–50 katına ulaşır.' },
    { id: 'comb', n: 'Yanma Odası', c: '#fb923c', x: -0.72, r: 0.46,
      d: 'Sıkıştırılmış havaya yakıt püskürtülür ve sürekli yanar. Gaz sıcaklığı 1.500 °C’nin üzerine çıkar; bu enerji türbinleri döndürür.' },
    { id: 'hpt', n: 'Yüksek Basınç Türbini', c: '#f87171', x: -1.08, r: 0.45,
      d: 'En sıcak gazla karşılaşan türbindir. Gazdan enerji alıp yüksek basınç kompresörünü döndürür; kanatları içlerindeki soğutma kanallarıyla korunur.' },
    { id: 'lpt', n: 'Alçak Basınç Türbini', c: '#fbbf24', x: -1.62, r: 0.5,
      d: 'Kalan enerjiyle ortadaki ince mili döndürür; bu mil öndeki fanı ve booster’ı çevirir. Yani fan, arkadaki türbinle çalışır.' },
    { id: 'nozzle', n: 'Egzoz Nozulu', c: '#94a3b8', x: -2.7, r: 0.36,
      d: 'Sıcak gaz nozuldan hızlanarak geriye atılır. Bypass havasıyla birlikte uçağı ileri iten tepki kuvvetini (itki) oluşturur.' }
  ];
  const CUT_C = -0.34, CUT_W = 1.15; // kesilen dilimin merkezi ve yarı genişliği (radyan)

  /* ======================================================================= */
  function create(wrap, opts) {
    opts = opts || {};
    const canvas = wrap.querySelector('canvas');
    const names = opts.names || {};
    let renderer;
    try { renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' }); }
    catch (e) { throw new Error('WebGL desteklenmiyor'); }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5)); // 2x ekranlarda 1.5: ~%45 daha az piksel, fark edilmiyor
    renderer.outputEncoding = T.sRGBEncoding;
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate = false; // gölge her 3 karede bir yeniden çizilir (döngüde); fark görünmez, GPU yükü azalır
    renderer.setClearColor(0x000000, 0);

    const scene = new T.Scene();
    scene.fog = new T.Fog(0x0b1424, 80, 200);
    const camera = new T.PerspectiveCamera(35, 1, 0.5, 700);
    camera.position.set(...VIEWS.iso);
    const controls = new T.OrbitControls(camera, canvas);
    Object.assign(controls, { enableDamping: true, dampingFactor: 0.08, minDistance: 7, maxDistance: 95, maxPolarAngle: Math.PI * 0.6,
      autoRotate: true, autoRotateSpeed: 0.55, screenSpacePanning: true });

    /* Ortam yansıması: gökyüzü degradesi + güneşten üretilen yansıma haritası (metal/cam parlaklığı için) */
    {
      const env = new T.Scene();
      const sg = new T.SphereGeometry(50, 48, 24), sp = sg.attributes.position, sc = new Float32Array(sp.count * 3);
      const top = new T.Color(0.32, 0.5, 0.82), hor = new T.Color(0.95, 0.96, 1.0), bot = new T.Color(0.09, 0.1, 0.12), tmp = new T.Color();
      for (let i = 0; i < sp.count; i++) {
        const h = sp.getY(i) / 50;
        if (h >= 0) tmp.copy(hor).lerp(top, Math.pow(h, 0.6)); else tmp.copy(hor).lerp(bot, Math.pow(-h, 0.35));
        sc[i * 3] = tmp.r; sc[i * 3 + 1] = tmp.g; sc[i * 3 + 2] = tmp.b;
      }
      sg.setAttribute('color', new T.BufferAttribute(sc, 3));
      env.add(new T.Mesh(sg, new T.MeshBasicMaterial({ vertexColors: true, side: T.BackSide })));
      const sunDisc = new T.Mesh(new T.SphereGeometry(4, 16, 8), new T.MeshBasicMaterial({ color: new T.Color(12, 11, 9) }));
      sunDisc.position.set(22, 32, 16); env.add(sunDisc);
      const pm = new T.PMREMGenerator(renderer);
      scene.environment = pm.fromScene(env, 0.03).texture;
      pm.dispose();
    }

    /* Işıklar */
    scene.add(new T.HemisphereLight(0xd6ecff, 0x1a2230, 0.5));
    const sun = new T.DirectionalLight(0xfff6e8, 1.6);
    sun.position.set(18, 32, 14); sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -28, right: 28, top: 28, bottom: -28, near: 1, far: 100 });
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.bias = -0.0006;
    scene.add(sun, sun.target);
    const rim = new T.DirectionalLight(0x7dd3fc, 0.5); rim.position.set(-22, 8, -18); scene.add(rim);

    const plane = new T.Group(); scene.add(plane);
    const parts = {};          // anahtar -> { meshes: [] }
    const exterior = [];       // X-Ray modunda saydamlaşan dış yüzeyler
    const rayTargets = [];     // tıklama/örtme testleri
    const anchors = {};        // etiket noktaları
    const allMats = new Set();

    function reg(key, mesh, o) {
      o = o || {};
      mesh.castShadow = o.shadow !== false; mesh.receiveShadow = true;
      if (key) { (parts[key] = parts[key] || { meshes: [] }).meshes.push(mesh); mesh.userData.part = key; }
      if (o.ext !== false) exterior.push(mesh);
      if (o.ray !== false) rayTargets.push(mesh);
      const m = mesh.material; allMats.add(m);
      if (!m.userData.init) { m.userData.init = true; m.userData.baseEmissive = m.emissive ? m.emissive.clone() : null; m.userData.baseEI = m.emissiveIntensity || 0; m.userData.baseOpacity = m.opacity; }
      return mesh;
    }
    function anchor(key, parent, x, y, z) { const a = new T.Object3D(); a.position.set(x, y, z); parent.add(a); anchors[key] = a; }

    /* ---------- Gövde ---------- */
    const RADOME_X = 17.75; // radome yalnızca burnun en ucundaki küçük koni
    const fus = new T.Mesh(paintFuselage(applyTailLift(latheX(profileBetween(-16.5, RADOME_X, 0.2), 128))),
      new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.26, metalness: 0.22, envMapIntensity: 0.9, side: T.DoubleSide }));
    plane.add(reg(null, fus));

    const radome = new T.Mesh(applyTailLift(latheX(profileBetween(RADOME_X, 18.52, 0.05), 64)), mat(0xaeb8c4, { roughness: 0.55, metalness: 0.05, side: T.DoubleSide }));
    plane.add(reg('radome', radome)); anchor('radome', plane, 18.25, tailLift(18.25) + 0.15, 0.25);
    // Radome ile gövde arasında ince ek çizgisi
    const seam = new T.Mesh(new T.TorusGeometry(fusR(RADOME_X) + 0.005, 0.018, 6, 64).rotateY(Math.PI / 2), mat(0x64748b, { roughness: 0.6 }));
    seam.position.set(RADOME_X, tailLift(RADOME_X), 0); plane.add(reg('radome', seam, { shadow: false }));

    const tailCone = new T.Mesh(applyTailLift(latheX(profileBetween(-18.5, -16.5, 0.1), 64)), mat(0xd5dbe3, { side: T.DoubleSide }));
    plane.add(reg('apu', tailCone));
    const apuNoz = new T.Mesh(new T.CylinderGeometry(0.2, 0.25, 0.4, 24).rotateZ(Math.PI / 2), mat(0x2b2f36, { metalness: 0.7, roughness: 0.35 }));
    apuNoz.position.set(-18.55, tailLift(-18.5), 0); plane.add(reg('apu', apuNoz));
    const apuGlow = new T.Mesh(new T.SphereGeometry(0.42, 16, 12), new T.MeshBasicMaterial({ color: 0xfb923c, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false }));
    apuGlow.position.set(-18.95, tailLift(-18.5), 0); plane.add(apuGlow);
    anchor('apu', plane, -18.3, tailLift(-18.3) + 0.35, 0.3);

    // Kokpit camları (iki yan bant)
    const cockMat = mat(0x0b1220, { roughness: 0.05, metalness: 0.9, envMapIntensity: 1.4, side: T.DoubleSide });
    // Kokpit camları: burnun üst-yan kısmında ince bir bant (y ≈ 0.45r…0.78r), ortada direk boşluğu
    const winProf = profileBetween(15.4, 16.15, 0.05).map(([x, r]) => [x, r + 0.015]);
    const a0 = Math.asin(0.45), a1 = Math.asin(0.78);
    [[Math.PI + a0, a1 - a0], [2 * Math.PI - a1, a1 - a0]].forEach(([st, ln]) => plane.add(reg('cockpit', new T.Mesh(applyTailLift(latheX(winProf, 10, st, ln)), cockMat))));
    { // ön cam (iki panel, ortada ince direk)
      const fw = profileBetween(15.8, 16.2, 0.04).map(([x, r]) => [x, r + 0.015]);
      [[3 * Math.PI / 2 - (Math.PI / 2 - a1), (Math.PI / 2 - a1) - 0.04], [3 * Math.PI / 2 + 0.04, (Math.PI / 2 - a1) - 0.04]]
        .forEach(([st, ln]) => plane.add(reg('cockpit', new T.Mesh(applyTailLift(latheX(fw, 6, st, ln)), cockMat))));
    }
    anchor('cockpit', plane, 15.8, tailLift(15.8) + 1.3, 0.95);

    // Gövde yazısı (iki yanda, pencerelerin üstünde) — kanvas dokusu, gövde eğrisini izleyen şerit
    {
      const cv = document.createElement('canvas'); cv.width = 2048; cv.height = 128;
      const tex = new T.CanvasTexture(cv); tex.encoding = T.sRGBEncoding; tex.anisotropy = 8;
      const draw = () => {
        const c = cv.getContext('2d'); c.clearRect(0, 0, cv.width, cv.height);
        c.fillStyle = '#1e3a8a'; c.textAlign = 'center'; c.textBaseline = 'middle';
        c.font = '800 92px Cinzel, Georgia, serif';
        if ('letterSpacing' in c) c.letterSpacing = '10px';
        c.fillText('HAVACILIK HAKKINDA', cv.width / 2, cv.height / 2 + 4);
        tex.needsUpdate = true;
      };
      draw();
      if (document.fonts && document.fonts.load) document.fonts.load('800 92px Cinzel').then(draw).catch(() => {});
      [1, -1].forEach(s => {
        const g = hullStrip(-3.5, 8.5, 0.82, 1.32, s, 40, 4, 0.012);
        const m = new T.Mesh(g, new T.MeshStandardMaterial({ map: tex, alphaTest: 0.4, roughness: 0.3, metalness: 0.1, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 }));
        plane.add(reg(null, m, { shadow: false, ray: false }));
      });
    }

    // Gövde boyunca keskin kenarlı mavi + lacivert şerit
    [[0x0ea5e9, -0.8, -0.5], [0x1e3a8a, -0.5, -0.38]].forEach(([hex, y0, y1]) => {
      const sm = mat(hex, { roughness: 0.28, metalness: 0.2, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1 });
      [1, -1].forEach(s => plane.add(reg(null, new T.Mesh(hullStrip(-14.6, 17.4, y0, y1, s, 180, 3, 0.008), sm), { shadow: false, ray: false })));
    });

    // Yolcu pencereleri
    const winXs = []; for (let x = -10.6; x <= 12.05; x += 0.53) if (!(x > 10.4 && x < 11.5) && !(x > -9.6 && x < -8.9)) winXs.push(x);
    const pw = new T.InstancedMesh(new T.BoxGeometry(0.22, 0.3, 0.07), mat(0x111827, { roughness: 0.2, metalness: 0.6, emissive: col(0xffc477), emissiveIntensity: 0.05 }), winXs.length * 2);
    const m4 = new T.Matrix4(); let wi = 0;
    winXs.forEach(x => [1, -1].forEach(s => { m4.makeTranslation(x, 0.38 + tailLift(x), s * Math.sqrt(Math.max(fusR(x) ** 2 - 0.38 ** 2, 0))); pw.setMatrixAt(wi++, m4); }));
    plane.add(reg(null, pw, { shadow: false, ray: false }));

    /* ---------- Kapılar ----------
       Yolcu kapıları (ön/arka, iki yanda), kanat üstü acil çıkışlar ve sağ alt yandaki kargo kapıları.
       Sol ön yolcu kapısı (L1, biniş kapısı) ve kargo kapıları park fazında açılır. */
    const DOORS = [
      { key: 'paxdoor', kind: 'pax', x: 13.3, s: -1, w: 0.85, y0: -0.75, y1: 1.1, open: 'swing' },
      { key: 'paxdoor', kind: 'pax', x: 13.3, s: 1, w: 0.85, y0: -0.75, y1: 1.1 },
      { key: 'paxdoor', kind: 'pax', x: -12.9, s: -1, w: 0.85, y0: -0.75, y1: 1.1 },
      { key: 'paxdoor', kind: 'pax', x: -12.9, s: 1, w: 0.85, y0: -0.75, y1: 1.1 },
      { key: 'paxdoor', kind: 'exit', x: 0.0, s: 1, w: 0.52, y0: -0.12, y1: 0.86 }, { key: 'paxdoor', kind: 'exit', x: 1.06, s: 1, w: 0.52, y0: -0.12, y1: 0.86 },
      { key: 'paxdoor', kind: 'exit', x: 0.0, s: -1, w: 0.52, y0: -0.12, y1: 0.86 }, { key: 'paxdoor', kind: 'exit', x: 1.06, s: -1, w: 0.52, y0: -0.12, y1: 0.86 },
      { key: 'cargodoor', kind: 'cargo', x: 8.4, s: 1, w: 1.8, y0: -1.72, y1: -0.9, open: 'lift' },
      { key: 'cargodoor', kind: 'cargo', x: -7.2, s: 1, w: 1.8, y0: -1.72, y1: -0.9, open: 'lift' }
    ];
    const openDoors = [];
    const holeMat = mat(0x0b0f17, { roughness: 0.9, metalness: 0, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1 });
    DOORS.forEach(d => {
      const g = hullStrip(d.x - d.w / 2, d.x + d.w / 2, d.y0, d.y1, d.s, 10, 14, d.open ? 0.02 : 0.014);
      if (!d.open) {
        const m = new T.Mesh(g, new T.MeshStandardMaterial({ map: doorTexture(d.kind, false, d.y0, d.y1), alphaTest: 0.4, roughness: 0.35, metalness: 0.1, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3 }));
        plane.add(reg(d.key, m, { shadow: false }));
        return;
      }
      // Açılabilen kapı: menteşe noktasına göre döner; arkasında karanlık kapı boşluğu görünür
      const hole = new T.Mesh(hullStrip(d.x - d.w / 2 + 0.03, d.x + d.w / 2 - 0.03, d.y0 + 0.03, d.y1 - 0.03, d.s, 8, 12, 0.006), holeMat);
      hole.visible = false; plane.add(hole);
      const ym = d.open === 'lift' ? d.y1 : (d.y0 + d.y1) / 2, xh = d.open === 'lift' ? d.x : d.x + d.w / 2;
      const r = fusR(xh) + 0.02, pivot = new T.Vector3(xh, ym + tailLift(xh), d.s * Math.sqrt(Math.max(r * r - ym * ym, 0)));
      g.translate(-pivot.x, -pivot.y, -pivot.z);
      const pg = new T.Group(); pg.position.copy(pivot); pg.userData.z0 = pivot.z; plane.add(pg);
      const m = new T.Mesh(g, new T.MeshStandardMaterial({ map: doorTexture(d.kind, true, d.y0, d.y1), roughness: 0.3, metalness: 0.15, side: T.DoubleSide }));
      pg.add(reg(d.key, m)); openDoors.push({ d, pg, hole });
    });
    anchor('paxdoor', plane, 13.3, 0.6, -2.05);
    anchor('cargodoor', plane, 8.4, -1.3, 1.62);
    function setDoors(v) {
      openDoors.forEach(({ d, pg, hole }) => {
        hole.visible = v > 0.02;
        if (d.open === 'swing') { // önce dışarı çıkar, sonra ileri doğru gövdeye paralel açılır
          pg.position.z = pg.userData.z0 + d.s * clamp01(v * 3) * 0.18;
          pg.rotation.y = d.s * clamp01((v - 0.15) / 0.85) * 160 * DEG;
        } else {
          pg.rotation.x = -d.s * v * 95 * DEG;
        }
      });
    }

    // Kanat-gövde birleşim kaporta (belly fairing)
    const fairing = new T.Mesh(new T.SphereGeometry(1, 40, 20), mat(0xc4ccd6, { roughness: 0.45 }));
    fairing.scale.set(6.8, 0.95, 1.95); fairing.position.set(0.1, -1.5, 0); plane.add(reg(null, fairing));

    /* ---------- Kanatlar ---------- */
    const WING = {
      root: { z: 1.6, le: 3.6, te: -3.2 }, tip: { z: 17, le: -3.9, te: -5.5 }, thick: 0.62, tipThick: 0.2,
      mat: mat(0xd9dfe6, { roughness: 0.32, metalness: 0.3 }), ctrlMat: mat(0xc3cbd4, { roughness: 0.4, metalness: 0.25 }),
      surfaces: [{ id: 'flap', key: 'wing', z0: 1.9, z1: 10.4, chord: 1.45 }, { id: 'aileron', key: 'aileron', z0: 11.0, z1: 15.6, chord: 1.0, mat: mat(0x9fd8c2, { roughness: 0.4, metalness: 0.2 }) }]
    };
    const wings = [false, true].map(mirror => {
      const w = buildSurface(WING, mirror), s = w.s;
      w.group.position.set(0, -1.15, 0); w.group.rotation.x = -s * 5 * DEG; plane.add(w.group);
      reg('wing', w.main);
      w.controls.forEach(c => reg(c.key, c.mesh));
      // Spoiler panelleri (kanat üstü, flap menteşesinin önünde)
      w.spoilers = [[4.0, 6.0], [6.1, 8.1], [8.2, 10.2]].map(([z0, z1]) => {
        const xh = z => w.teAt(z) + 1.45 + 0.85, ym = w.thickAt((z0 + z1) / 2) / 2 + 0.01;
        const q = [[xh(z1), z1], [xh(z1) - 0.85, z1], [xh(z0) - 0.85, z0], [xh(z0), z0]];
        const g = surfGeom(q, () => 0.07, mirror, 0.02); g.translate(0, ym, 0);
        const H0 = new T.Vector3(xh(z0), ym, s * z0), H1 = new T.Vector3(xh(z1), ym, s * z1);
        g.translate(-H0.x, -H0.y, -H0.z);
        const m = new T.Mesh(g, mat(0xe2b3bb, { roughness: 0.4, metalness: 0.2 })); m.position.copy(H0); w.group.add(m); reg('spoiler', m);
        const axis = H1.clone().sub(H0).normalize();
        return { set(a) { m.quaternion.setFromAxisAngle(axis, -a * s); } };
      });
      // Hücum kenarı slatları
      w.slats = [[3.0, 9.4], [9.6, 16.6]].map(([z0, z1]) => {
        const q = [[w.leAt(z0) + 0.02, z0], [w.leAt(z1) + 0.02, z1], [w.leAt(z1) - 0.6, z1], [w.leAt(z0) - 0.6, z0]];
        const m = new T.Mesh(surfGeom(q, z => w.thickAt(z) * 1.04, mirror, 0.06), mat(0xc9d6e2, { roughness: 0.3, metalness: 0.35 }));
        w.group.add(m); reg('wing', m); return m;
      });
      // Flap ray kaportaları (kanat altındaki kanoya benzer çıkıntılar)
      const canoeMat = mat(0xc4ccd6, { roughness: 0.35, metalness: 0.25 });
      [3.6, 8.3, 12.6].forEach(z => {
        const c = new T.Mesh(new T.SphereGeometry(1, 24, 12), canoeMat);
        c.scale.set(1.7, 0.2, 0.17); c.position.set(w.teAt(z) + 0.55, -w.thickAt(z) / 2 - 0.1, s * z); w.group.add(c); reg('wing', c);
      });
      // Seyrüsefer ışıkları: sağ uç yeşil, sol uç kırmızı + beyaz flaşör
      const navCol = s > 0 ? 0x22c55e : 0xef4444;
      const nav = new T.Mesh(new T.SphereGeometry(0.11, 12, 8), new T.MeshBasicMaterial({ color: navCol }));
      nav.position.set(w.leAt(16.85) + 0.02, 0, s * 16.85); w.group.add(reg('lights', nav, { shadow: false, ext: false }));
      const halo = new T.Mesh(new T.SphereGeometry(0.42, 16, 10), new T.MeshBasicMaterial({ color: navCol, transparent: true, opacity: 0.35, blending: T.AdditiveBlending, depthWrite: false }));
      halo.position.copy(nav.position); w.group.add(halo);
      const strobe = new T.Mesh(new T.SphereGeometry(0.5, 16, 10), new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false }));
      strobe.position.set(w.teAt(16.9) + 0.3, 0.02, s * 16.95); w.group.add(strobe);
      w.strobe = strobe;

      // İniş ışığı (kanat kökü, hücum kenarı altı): lamba + ışık konisi + piste vuran spot ışık
      const lp = new T.Vector3(w.leAt(3.4) - 0.3, -0.24, s * 3.4);
      const lamp = new T.Mesh(new T.SphereGeometry(0.13, 14, 10), new T.MeshBasicMaterial({ color: 0xfff7e0 }));
      lamp.position.copy(lp); w.group.add(reg('lights', lamp, { shadow: false, ext: false }));
      const beam = new T.Mesh(new T.ConeGeometry(2.2, 18, 28, 1, true).rotateZ(Math.PI / 2).translate(9, 0, 0),
        new T.MeshBasicMaterial({ color: 0xfff1c9, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide }));
      beam.position.copy(lp); beam.rotation.z = -7 * DEG; w.group.add(beam);
      const spot = new T.SpotLight(0xfff1d6, 0, 70, 0.38, 0.6, 1.2);
      spot.position.copy(lp); spot.target.position.set(lp.x + 30, -9, s * 6); w.group.add(spot, spot.target);
      w.landing = { lamp, beam, spot };
      if (s > 0) anchor('lights', w.group, lp.x, lp.y - 0.05, lp.z + 0.2);

      // Sharklet (kavisli kanat ucu): kanat ucundan yumuşak bir kavisle yukarı kalkan, ucu incelen yüzey
      const wl = new T.Mesh(sharkletGeom(w, mirror), mat(0x1e3a8a, { roughness: 0.28, metalness: 0.35, side: T.DoubleSide }));
      w.group.add(wl); reg('winglet', wl);
      if (s > 0) anchor('winglet', w.group, -5.5, 1.45, 17.9);
      return w;
    });
    const wR = wings[0]; // sağ kanat (mirror=false, +Z)
    {
      const ai = wR.controls.find(c => c.id === 'aileron');
      anchor('wing', wR.group, lerp(wR.leAt(12.5), wR.teAt(12.5), 0.4), 0.25, 12.5);
      anchor('aileron', wR.group, ai.mid.x, 0.2, ai.mid.z);
      anchor('spoiler', wR.group, wR.teAt(7.1) + 1.9, 0.4, 7.1);
    }

    /* ---------- Yatay stabilize + elevator ---------- */
    const HSTAB = { root: { z: 0.5, le: -13.6, te: -17.2 }, tip: { z: 6.2, le: -16.6, te: -18.3 }, thick: 0.34, tipThick: 0.12,
      mat: mat(0xd9dfe6, { roughness: 0.32, metalness: 0.3 }), surfaces: [{ id: 'elev', key: 'elevator', z0: 0.9, z1: 5.9, chord: 0.95, mat: mat(0xa9d3ea, { roughness: 0.4, metalness: 0.2 }) }] };
    const hstabs = [false, true].map(mirror => {
      const h = buildSurface(HSTAB, mirror);
      h.group.position.set(0, 0.55, 0); h.group.rotation.x = -h.s * 6 * DEG; plane.add(h.group);
      reg('elevator', h.main); h.controls.forEach(c => reg(c.key, c.mesh));
      return h;
    });
    anchor('elevator', hstabs[0].group, hstabs[0].controls[0].mid.x, 0.15, 4.2);

    /* ---------- Dikey stabilize + rudder ---------- */
    const FIN = { root: { z: 1.0, le: -10.8, te: -16.9 }, tip: { z: 7.4, le: -15.2, te: -17.7 }, thick: 0.5, tipThick: 0.18,
      mat: mat(0x1e3a8a, { roughness: 0.28, metalness: 0.3 }), surfaces: [{ id: 'rud', key: 'rudder', z0: 1.4, z1: 7.1, chord: 1.4, mat: mat(0x2c4fa8, { roughness: 0.3, metalness: 0.3 }) }] };
    const fin = buildSurface(FIN, false);
    fin.group.rotation.x = -Math.PI / 2; fin.group.position.set(0, 0.6, 0); plane.add(fin.group);
    reg('rudder', fin.main); fin.controls.forEach(c => reg(c.key, c.mesh));
    anchor('rudder', fin.group, fin.controls[0].mid.x, -0.3, 5.0);

    // Kuyruk boyası: dikey stabilizenin iki yüzüne gökyüzü mavisi kavisli şeritler + küçük uçak simgesi
    {
      const xmin = FIN.tip.te - 0.2, xmax = FIN.root.le + 0.2, zmin = FIN.root.z, zmax = FIN.tip.z;
      const W = 512, H = 512, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
      const c = cv.getContext('2d');
      const U = x => (x - xmin) / (xmax - xmin) * W, V = z => (1 - (z - zmin) / (zmax - zmin)) * H;
      c.beginPath(); // yalnızca sabit stabilize (rudder hariç) alanı
      c.moveTo(U(FIN.root.le), V(FIN.root.z)); c.lineTo(U(FIN.tip.le), V(FIN.tip.z));
      c.lineTo(U(fin.teAt(FIN.tip.z) + 1.45), V(FIN.tip.z)); c.lineTo(U(fin.teAt(FIN.root.z) + 1.45), V(FIN.root.z)); c.closePath(); c.clip();
      // Hücum kenarına paralel, hafif kavisli bantlar (alttan arkaya doğru genişler)
      const band = (rootA, rootB, tipA, tipB, color) => {
        c.beginPath();
        c.moveTo(U(rootA), V(FIN.root.z)); c.quadraticCurveTo(U((rootA + tipA) / 2 + 0.6), V(4.2), U(tipA), V(FIN.tip.z));
        c.lineTo(U(tipB), V(FIN.tip.z)); c.quadraticCurveTo(U((rootB + tipB) / 2 + 0.6), V(4.2), U(rootB), V(FIN.root.z));
        c.closePath(); c.fillStyle = color; c.fill();
      };
      band(-11.9, -13.6, -15.45, -15.95, '#0ea5e9');
      band(-13.85, -14.25, -16.05, -16.25, '#e0f2fe');
      const tex = new T.CanvasTexture(cv); tex.encoding = T.sRGBEncoding; tex.anisotropy = 8;
      [1, -1].forEach(side => {
        const g = new T.PlaneGeometry(xmax - xmin, zmax - zmin, 1, 12).rotateX(Math.PI / 2);
        g.translate((xmin + xmax) / 2, 0, (zmin + zmax) / 2);
        const p = g.attributes.position;
        for (let i = 0; i < p.count; i++) p.setY(i, side * (fin.thickAt(p.getZ(i)) / 2 + 0.012));
        p.needsUpdate = true; g.computeVertexNormals();
        const m = new T.Mesh(g, new T.MeshStandardMaterial({ map: tex, alphaTest: 0.4, roughness: 0.28, metalness: 0.2, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 }));
        fin.group.add(m); reg('rudder', m, { shadow: false, ray: false });
      });
    }

    // Çakar ışıklar: gövde üstü/altı kırmızı beacon, kuyruk ucunda beyaz ışık
    const beacons = [[2.5, 2.03], [1.0, -2.0]].map(([x, y]) => {
      const b = new T.Mesh(new T.SphereGeometry(0.45, 16, 10), new T.MeshBasicMaterial({ color: 0xff2d2d, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false }));
      b.position.set(x, y, 0); plane.add(b); return b;
    });
    const tailLight = new T.Mesh(new T.SphereGeometry(0.08, 10, 8), new T.MeshBasicMaterial({ color: 0xffffff }));
    tailLight.position.set(-18.53, tailLift(-18.5) + 0.35, 0); plane.add(reg('lights', tailLight, { shadow: false, ext: false }));
    beacons.forEach(b => reg('lights', b, { shadow: false, ext: false, ray: false }));

    // Logo ışıkları: yatay stabilizenin üstünden kuyruk boyasını aydınlatır
    const logoLights = [1, -1].map(s => {
      const l = new T.SpotLight(0xfff3dc, 0.9, 16, 0.55, 0.7, 1);
      l.position.set(-15.2, 1.1, s * 2.6); l.target.position.set(-14.2, 4.6, 0); plane.add(l, l.target); return l;
    });
    // Taksi ışığı (burun iniş takımında) — iniş takımıyla birlikte hareket eder
    const taxi = {};

    /* ---------- Motorlar ---------- */
    const NAC_P = [[-2.35, 0.5], [-2.0, 0.72], [-1.2, 0.95], [0, 1.08], [1.2, 1.1], [1.85, 1.06], [2.15, 0.98]];
    const INNER_P = [[-1.9, 0.62], [1.0, 0.92], [2.12, 0.95]], BAND_P = [[-0.6, 1.105], [0.4, 1.115]];
    const engines = [1, -1].map(s => {
      const g = new T.Group(); g.position.set(2.8, -2.1, s * 5.9); plane.add(g);
      const nac = new T.Mesh(latheX(NAC_P, 64), mat(0xe9edf2, { roughness: 0.22, metalness: 0.3, side: T.DoubleSide }));
      const inner = new T.Mesh(latheX(INNER_P, 48), mat(0x161b22, { roughness: 0.7, side: T.DoubleSide }));
      const lip = new T.Mesh(new T.TorusGeometry(0.98, 0.07, 12, 48).rotateY(Math.PI / 2), mat(0xaab4c0, { metalness: 0.8, roughness: 0.25 })); lip.position.x = 2.15;
      const band = new T.Mesh(latheX(BAND_P, 48), mat(0x0ea5e9, { side: T.DoubleSide }));
      const fan = new T.Group(); fan.position.x = 1.55;
      const bladeMat = mat(0x4b5563, { metalness: 0.7, roughness: 0.35 });
      for (let i = 0; i < 22; i++) {
        const b = new T.Mesh(new T.BoxGeometry(0.03, 0.62, 0.17), bladeMat);
        const p = new T.Group(); p.rotation.x = i * Math.PI * 2 / 22; b.position.y = 0.55; b.rotation.y = 0.55; p.add(b); fan.add(p); reg('engine', b, { shadow: false });
      }
      const spinner = new T.Mesh(new T.ConeGeometry(0.3, 0.55, 24).rotateZ(-Math.PI / 2), mat(0xdfe5ec, { metalness: 0.5, roughness: 0.3 })); spinner.position.x = 0.25; fan.add(spinner);
      const core = new T.Mesh(new T.ConeGeometry(0.42, 1.0, 24).rotateZ(Math.PI / 2), mat(0x6b7280, { metalness: 0.8, roughness: 0.3 })); core.position.x = -2.75;
      const pylon = new T.Mesh(new T.BoxGeometry(3.6, 0.6, 0.26), mat(0xdfe5ec)); pylon.position.set(-0.5, 1.25, 0);
      const plume = new T.Mesh(new T.ConeGeometry(0.5, 6, 20, 1, true).rotateZ(Math.PI / 2), new T.MeshBasicMaterial({ color: 0x93c5fd, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide }));
      plume.position.x = -5.9;
      g.add(nac, inner, lip, band, fan, core, pylon, plume);
      [nac, inner, lip, band, spinner, core, pylon].forEach(m => reg('engine', m));
      const e = { g, fan, plume, nac, inner, band, bladeMat, spinner, core };
      if (s > 0) e.cut = buildCutaway(e);
      return e;
    });
    anchor('engine', engines[0].g, -0.2, 0.35, 1.0);

    /* ---------- Turbofan kesit görünümü (yalnızca sağ motor, motor seçilince açılır) ---------- */
    function buildCutaway(e) {
      const phiStart = CUT_C + CUT_W, phiLen = Math.PI * 2 - 2 * CUT_W;
      // Kesik dış kaplamalar (tam olanların yerine geçer)
      const cutNac = new T.Mesh(latheX(NAC_P, 64, phiStart, phiLen), e.nac.material);
      const cutInner = new T.Mesh(latheX(INNER_P, 48, phiStart, phiLen), e.inner.material);
      const cutBand = new T.Mesh(latheX(BAND_P, 48, phiStart, phiLen), e.band.material);
      const shell = [cutNac, cutInner, cutBand];
      shell.forEach(m => { m.visible = false; e.g.add(m); reg('engine', m); });
      const inside = new T.Group(); inside.visible = false; e.g.add(inside);
      const stageMeshes = {}; ENGINE_STAGES.forEach(st => { stageMeshes[st.id] = []; });
      const smat = (hex, o) => { const m = mat(hex, Object.assign({ metalness: 0.65, roughness: 0.3, emissive: col(0x000000) }, o || {})); return m; };
      const tagStage = (id, m) => { m.userData.part = 'engine'; m.userData.stage = id; stageMeshes[id].push(m); rayTargets.push(m); return m; };
      // Çekirdek gövdesi (kesik)
      const coreCase = new T.Mesh(latheX([[-2.5, 0.44], [-2.0, 0.5], [-1.3, 0.53], [-0.6, 0.51], [0.3, 0.53], [1.0, 0.58], [1.3, 0.6]], 48, phiStart, phiLen), smat(0x9aa4b2, { side: T.DoubleSide, metalness: 0.5 }));
      inside.add(coreCase);
      const lpSpool = new T.Group(), hpSpool = new T.Group(); inside.add(lpSpool, hpSpool);
      const lpShaft = new T.Mesh(new T.CylinderGeometry(0.05, 0.05, 4.0, 12).rotateZ(Math.PI / 2), smat(0xe4e4e7)); lpShaft.position.x = -0.45; lpSpool.add(lpShaft);
      const hpShaft = new T.Mesh(new T.CylinderGeometry(0.12, 0.12, 2.0, 16).rotateZ(Math.PI / 2), smat(0x71717a)); hpShaft.position.x = -0.25; hpSpool.add(hpShaft);
      // Kanat sırası (disk + kanatçıklar)
      function stageRow(id, spool, x, hub, tip, hex, nBlades) {
        const m = smat(hex);
        const disk = new T.Mesh(new T.CylinderGeometry(hub, hub, 0.07, 28).rotateZ(Math.PI / 2), m); disk.position.x = x; spool.add(tagStage(id, disk));
        const blades = new T.InstancedMesh(new T.BoxGeometry(0.06, tip - hub, 0.05), m, nBlades);
        const q = new T.Matrix4(), rot = new T.Matrix4(), tw = new T.Matrix4().makeRotationY(0.5);
        for (let i = 0; i < nBlades; i++) {
          rot.makeRotationX(i * Math.PI * 2 / nBlades);
          q.makeTranslation(x, (hub + tip) / 2, 0); q.premultiply(rot); q.multiply(tw);
          blades.setMatrixAt(i, q);
        }
        spool.add(tagStage(id, blades));
      }
      [1.12, 0.98, 0.84].forEach(x => stageRow('lpc', lpSpool, x, 0.3, 0.55, 0x7dd3fc, 26));
      for (let i = 0; i < 9; i++) { const t = i / 8; stageRow('hpc', hpSpool, lerp(0.66, -0.42, t), lerp(0.22, 0.3, t), lerp(0.47, 0.38, t), 0x818cf8, 30); }
      [-1.02, -1.15].forEach(x => stageRow('hpt', hpSpool, x, 0.27, 0.45, 0xef4444, 28));
      for (let i = 0; i < 5; i++) { const t = i / 4; stageRow('lpt', lpSpool, lerp(-1.32, -1.95, t), 0.26, lerp(0.42, 0.49, t), 0xf59e0b, 30); }
      // Yanma odası: halka şeklinde gövde + yanıp sönen alevler
      const combMat = smat(0xf97316, { emissive: col(0xf97316), emissiveIntensity: 0.9, metalness: 0.2 });
      const comb = new T.Mesh(new T.TorusGeometry(0.38, 0.09, 12, 40).rotateY(Math.PI / 2), combMat); comb.position.x = -0.72; inside.add(tagStage('comb', comb));
      const flameMat = new T.MeshBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0.8, blending: T.AdditiveBlending, depthWrite: false });
      const flames = [];
      for (let i = 0; i < 12; i++) {
        const a = i * Math.PI * 2 / 12, f = new T.Mesh(new T.ConeGeometry(0.06, 0.32, 10).rotateZ(Math.PI / 2), flameMat);
        f.position.set(-0.86, -0.38 * Math.sin(a), 0.38 * Math.cos(a)); inside.add(f); flames.push(f);
      }
      // Fan ve nozul aşamaları mevcut parçalara bağlanır
      e.fan.children.forEach(p => p.children.forEach(b => stageMeshes.fan.push(b)));
      stageMeshes.fan.push(e.spinner); stageMeshes.nozzle.push(e.core);
      e.spinner.userData.stage = 'fan'; e.core.userData.stage = 'nozzle';
      e.fan.children.forEach(p => p.children.forEach(b => { b.userData.stage = 'fan'; }));

      // Hava akışı parçacıkları: bypass (soğuk, mavi) ve çekirdek (sıkıştıkça mor, yanınca turuncu-kırmızı)
      const NB = 70, NC = 110, N = NB + NC;
      // Her renk grubu ayrı bir InstancedMesh (soğuk / sıkışmış / yanan / sıcak egzoz)
      const pGeo = new T.SphereGeometry(0.04, 6, 4);
      const buckets = [0x0ea5e9, 0x8b5cf6, 0xf59e0b, 0xdc2626].map(c => {
        const im = new T.InstancedMesh(pGeo, new T.MeshBasicMaterial({ color: c }), N); im.count = 0; im.frustumCulled = false; inside.add(im); return im;
      });
      const P = Array.from({ length: N }, (_, i) => ({ core: i >= NB, x: -3 + Math.random() * 5.3, phi: CUT_C + (Math.random() * 2 - 1) * (CUT_W - 0.08), k: Math.random() }));
      const pm = new T.Matrix4();
      const coreTip = x => x > 0.9 ? 0.5 : x > -0.5 ? lerp(0.44, 0.36, (0.9 - x) / 1.4) : x > -1.2 ? 0.42 : 0.46;
      function updateParticles(dt, speed) {
        const cnt = [0, 0, 0, 0];
        P.forEach(p => {
          const v = (p.core ? 1.6 : 2.8) * (0.4 + speed);
          p.x -= v * dt;
          const xEnd = p.core ? -3.2 : -2.6, xStart = p.core ? 1.35 : 2.2;
          if (p.x < xEnd) { p.x = xStart + Math.random() * 0.3; p.phi = CUT_C + (Math.random() * 2 - 1) * (CUT_W - 0.08); }
          let r, b = 0;
          if (p.core) {
            const hub = p.x > 0.9 ? 0.3 : p.x > -0.5 ? lerp(0.22, 0.3, (0.9 - p.x) / 1.4) : 0.27;
            r = lerp(hub + 0.04, coreTip(p.x) - 0.04, p.k);
            if (p.x < -2.0) r *= lerp(1, 0.6, clamp01((-2.0 - p.x) / 1.2));
            b = p.x > 0.9 ? 0 : p.x > -0.6 ? 1 : p.x > -1.0 ? 2 : 3;
          } else {
            const nacIn = p.x > 1.0 ? 0.9 : lerp(0.62, 0.9, clamp01((p.x + 1.9) / 2.9));
            r = lerp(0.64, nacIn - 0.06, p.k);
            if (p.x < -1.9) r = lerp(0.48, 0.58, p.k);
          }
          pm.makeTranslation(p.x, -r * Math.sin(p.phi), r * Math.cos(p.phi));
          buckets[b].setMatrixAt(cnt[b]++, pm);
        });
        buckets.forEach((im, i) => { im.count = cnt[i]; im.instanceMatrix.needsUpdate = true; });
      }
      // Aşama etiket noktaları (kesik yüzün üzerinde, üst-alt sırayla)
      const stageAnchors = {};
      ENGINE_STAGES.forEach((st, i) => {
        const phi = i % 2 ? CUT_C + 0.75 : CUT_C - 0.75, r = st.r * 0.95;
        const a = new T.Object3D(); a.position.set(st.x, -r * Math.sin(phi), r * Math.cos(phi)); e.g.add(a); stageAnchors[st.id] = a;
      });
      let on = false;
      return {
        stageMeshes, stageAnchors,
        set(v) {
          if (v === on) return; on = v;
          inside.visible = v; shell.forEach(m => { m.visible = v; }); [e.nac, e.inner, e.band].forEach(m => { m.visible = !v; });
        },
        isOn: () => on,
        update(dt, time, lpAngle, speed) {
          if (!on) return;
          lpSpool.rotation.x = lpAngle; hpSpool.rotation.x = lpAngle * 2.4;
          combMat.emissiveIntensity = 0.7 + 0.35 * Math.sin(time * 23) * Math.sin(time * 7.3);
          flames.forEach((f, i) => { const k = 0.8 + 0.35 * Math.sin(time * 19 + i * 1.7); f.scale.set(k, 1, 1); });
          flameMat.opacity = 0.55 + 0.25 * Math.sin(time * 13);
          updateParticles(dt, speed);
        }
      };
    }
    const cutaway = engines[0].cut;

    /* ---------- İniş takımları ---------- */
    const strutMat = mat(0xa3adb9, { metalness: 0.75, roughness: 0.3 }), tireMat = mat(0x15181d, { roughness: 0.92, metalness: 0 }), hubMat = mat(0xcbd5e1, { metalness: 0.8, roughness: 0.25 });
    function makeGear(px, py, pz, len, r, w, offs) {
      const g = new T.Group(); g.position.set(px, py, pz); plane.add(g);
      const strut = new T.Mesh(new T.CylinderGeometry(0.11, 0.13, len, 14), strutMat); strut.position.y = -len / 2; g.add(reg('gear', strut));
      const axle = new T.Mesh(new T.CylinderGeometry(0.06, 0.06, Math.abs(offs[0] - offs[offs.length - 1]) + w, 10).rotateX(Math.PI / 2), strutMat); axle.position.y = -len; g.add(reg('gear', axle));
      offs.forEach(dz => {
        const t = new T.Mesh(new T.CylinderGeometry(r, r, w, 28).rotateX(Math.PI / 2), tireMat); t.position.set(0, -len, dz); g.add(reg('gear', t));
        const h = new T.Mesh(new T.CylinderGeometry(r * 0.55, r * 0.55, w + 0.03, 20).rotateX(Math.PI / 2), hubMat); h.position.set(0, -len, dz); g.add(reg('gear', h));
      });
      return g;
    }
    const noseGear = makeGear(13.4, -1.15, 0, 2.45, 0.42, 0.28, [-0.24, 0.24]);
    const mainGears = [1, -1].map(s => ({ s, g: makeGear(-0.4, -1.3, s * 3.7, 2.15, 0.56, 0.36, [-0.27, 0.27]) }));
    anchor('gear', mainGears[0].g, 0, -1.6, 0.45);
    { // Taksi ışığı burun iniş takımı üzerinde
      taxi.lamp = new T.Mesh(new T.SphereGeometry(0.1, 12, 8), new T.MeshBasicMaterial({ color: 0xfff7e0 }));
      taxi.lamp.position.set(0.16, -1.55, 0); noseGear.add(reg('lights', taxi.lamp, { shadow: false, ext: false }));
      taxi.beam = new T.Mesh(new T.ConeGeometry(1.8, 14, 24, 1, true).rotateZ(Math.PI / 2).translate(7, 0, 0),
        new T.MeshBasicMaterial({ color: 0xfff1c9, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide }));
      taxi.beam.position.copy(taxi.lamp.position); taxi.beam.rotation.z = -9 * DEG; noseGear.add(taxi.beam);
    }

    /* ---------- İç yapı / X-Ray katmanları ---------- */
    const layers = { fuel: [], hydraulic: [], pressure: [], structure: [] };
    // Keel beam (seçilebilir iç parça)
    const keel = new T.Mesh(new T.BoxGeometry(8.5, 0.26, 0.55), glowMat(0x6366f1, 1, { depthWrite: true, transparent: false }));
    keel.position.set(0.3, -1.72, 0); plane.add(reg('keelbeam', keel, { ext: false })); keel.visible = false;
    anchor('keelbeam', plane, 1.8, -1.72, 0.3);

    // Yakıt tankları
    wings.forEach(w => {
      const q = [[w.leAt(1.9) - 0.55, 1.9], [w.leAt(13.8) - 0.45, 13.8], [w.teAt(13.8) + 1.25, 13.8], [w.teAt(1.9) + 1.6, 1.9]];
      const m = new T.Mesh(surfGeom(q, z => w.thickAt(z) * 0.7, w.s < 0, 0.04), glowMat(0xf59e0b, 0.6)); w.group.add(m); layers.fuel.push(m);
    });
    { const c = new T.Mesh(new T.BoxGeometry(4.2, 0.75, 2.6), glowMat(0xf59e0b, 0.6)); c.position.set(0.2, -1.45, 0); plane.add(c); layers.fuel.push(c); }

    // Hidrolik hatlar
    const hydMat = glowMat(0x10b981, 0.95, { emissiveIntensity: 0.9 });
    const tube = (pts, parent) => { const m = new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(pts.map(p => new T.Vector3(...p))), 90, 0.065, 8), hydMat); (parent || plane).add(m); layers.hydraulic.push(m); };
    const trunkY = x => -1.42 + tailLift(x) * 0.9;
    tube([[13.4, -1.2, 0.4], [9, trunkY(9), 0.5], [3, trunkY(3), 0.5], [-4, trunkY(-4), 0.45], [-10, trunkY(-10), 0.35], [-14.5, trunkY(-14.5) + 0.6, 0.2], [-15.6, 2.2, 0.1], [-16.4, 6.8, 0.05]]);
    [1, -1].forEach(s => {
      tube([[-14.6, trunkY(-14.6) + 0.9, 0.2 * s], [-16.0, 0.75, 2.5 * s], [-16.7, 0.95, 5.6 * s]]);
      tube([[0, trunkY(0), 0.5 * s], [-0.3, -1.4, 2.4 * s], [-0.4, -1.35, 3.7 * s]]);
    });
    wings.forEach(w => tube([[0, -0.35, w.s * 1.2], [w.teAt(2) + 1.65, 0, w.s * 2], [w.teAt(8) + 1.6, 0, w.s * 8], [w.teAt(15) + 1.1, 0, w.s * 15]], w.group));

    // Basınçlı kabin
    {
      const cap = new T.Mesh(applyTailLift(latheX([[-10.6, 0], [-10.35, 0.9], [-9.9, 1.55], [-9.3, 1.85], [14.4, 1.75], [14.9, 1.2], [15.1, 0]], 48)), glowMat(0x38bdf8, 0.28, { emissiveIntensity: 0.4 }));
      plane.add(cap); layers.pressure.push(cap);
      const bulk = new T.Mesh(new T.CircleGeometry(1.75, 40).rotateY(Math.PI / 2), glowMat(0x7dd3fc, 0.55)); bulk.position.set(-10.3, tailLift(-10.3), 0); plane.add(bulk); layers.pressure.push(bulk);
    }
    // Yapı: gövde çerçeveleri + kabin tabanı
    {
      const frMat = glowMat(0xfb7185, 0.7, { emissiveIntensity: 0.45 });
      for (let x = -13.5; x <= 14.2; x += 1.5) {
        const r = new T.Mesh(new T.TorusGeometry(fusR(x) - 0.07, 0.045, 6, 48).rotateY(Math.PI / 2), frMat); r.position.set(x, tailLift(x), 0); plane.add(r); layers.structure.push(r);
      }
      const floor = new T.Mesh(new T.BoxGeometry(26, 0.05, 3.5), glowMat(0xfda4af, 0.35)); floor.position.set(1.5, -0.6, 0); plane.add(floor); layers.structure.push(floor);
      layers.structure.push(keel);
    }
    Object.values(layers).flat().forEach(m => { m.userData.layerBase = m.material.opacity; m.castShadow = false; });

    /* ---------- Zemin: pist, çim, bulutlar, hız çizgileri ---------- */
    const groundMats = [];
    const ground = new T.Group(); scene.add(ground);
    const gm = (hex, o) => { const m = mat(hex, Object.assign({ roughness: 0.95, metalness: 0 }, o)); groundMats.push(m); return m; };
    const grass = new T.Mesh(new T.PlaneGeometry(700, 700).rotateX(-Math.PI / 2), gm(0x15241b)); grass.position.y = GROUND_Y - 0.03; grass.receiveShadow = true;
    const runway = new T.Mesh(new T.PlaneGeometry(320, 30).rotateX(-Math.PI / 2), gm(0x2a313b)); runway.position.y = GROUND_Y; runway.receiveShadow = true;
    ground.add(grass, runway);
    const lineMat = gm(0xe5e7eb, { roughness: 0.7 });
    [-14, 14].forEach(z => { const e = new T.Mesh(new T.BoxGeometry(320, 0.02, 0.35), lineMat); e.position.set(0, GROUND_Y + 0.01, z); e.receiveShadow = true; ground.add(e); });
    const DASH_GAP = 10, dashCount = 34;
    const dashes = new T.InstancedMesh(new T.BoxGeometry(5, 0.02, 0.45), lineMat, dashCount); dashes.receiveShadow = true; ground.add(dashes);
    let dashOffset = 0;
    function layoutDashes() { for (let i = 0; i < dashCount; i++) { m4.makeTranslation(-160 + i * DASH_GAP - dashOffset, GROUND_Y + 0.012, 0); dashes.setMatrixAt(i, m4); } dashes.instanceMatrix.needsUpdate = true; }
    layoutDashes();

    const clouds = new T.Group(); scene.add(clouds);
    const cloudMat = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0, transparent: true, opacity: 0, depthWrite: false });
    const puff = new T.IcosahedronGeometry(1, 1);
    for (let i = 0; i < 12; i++) {
      const side = i % 2 ? 1 : -1; // uçağın altına ve iki yanına, önünü kapatmayacak şekilde
      const c = new T.Group(); c.position.set(-90 + Math.random() * 180, -16 + Math.random() * 6, side * (22 + Math.random() * 45));
      for (let j = 0; j < 5; j++) { const p = new T.Mesh(puff, cloudMat); p.scale.setScalar(2 + Math.random() * 2.5); p.position.set((j - 2) * 2.6 + Math.random(), Math.random() * 1.2, Math.random() * 2); c.add(p); }
      clouds.add(c);
    }
    const STREAKS = 70;
    const streakMat = new T.MeshBasicMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false });
    const streaks = new T.InstancedMesh(new T.BoxGeometry(3.2, 0.035, 0.035), streakMat, STREAKS); scene.add(streaks);
    const streakPos = Array.from({ length: STREAKS }, () => new T.Vector3(-70 + Math.random() * 140, -6 + Math.random() * 20, -38 + Math.random() * 76));

    /* ---------- Durum ---------- */
    let phaseKey = 'park';
    const st = Object.assign({}, PHASES.park);
    let selKey = null, hoverKey = null, xr = { fuel: 0, hydraulic: 0, pressure: 0, structure: 0 }, xrT = { fuel: 0, hydraulic: 0, pressure: 0, structure: 0 };
    let ghost = 0, lastGhost = -1, lastSel = null, demoT = 0, fanAngle = 0, tween = null, visible = true, userTouched = false;

    function setPhase(p) {
      if (!PHASES[p]) return; phaseKey = p;
      if (opts.hudEl) opts.hudEl.innerHTML = PHASES[p].hud.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('');
    }
    function setXray(o) { Object.keys(xrT).forEach(k => { xrT[k] = o && o[k] ? 1 : 0; }); }
    function select(k) {
      selKey = parts[k] ? k : null; demoT = 0;
      const eng = selKey === 'engine';
      if (cutaway) { cutaway.set(eng); showEngineUI(eng); if (eng) setStage(null, false); }
      updatePins(true);
    }

    function flyTo(target, pos, dur) { tween = { t0: performance.now(), dur: dur || 1100, fromT: controls.target.clone(), toT: target, fromP: camera.position.clone(), toP: pos }; }
    const narrow = () => (wrap.clientWidth / Math.max(wrap.clientHeight, 1)) < 1.05;
    // Dar ekranda motor paneli alttadır; motoru görüntünün üst yarısına almak için hedefi aşağı kaydır
    const panelBelow = () => wrap.clientWidth < 900;
    function focus(k) {
      const a = anchors[k], f = FOCUS[k]; if (!a || !f) return;
      plane.updateMatrixWorld(true);
      const t = a.getWorldPosition(new T.Vector3());
      if (k === 'engine' && panelBelow()) t.y -= 1.6;
      const d = new T.Vector3(...f.dir).normalize().multiplyScalar(f.dist * (narrow() ? 1.45 : 1));
      stopAuto(); flyTo(t, t.clone().add(d));
    }
    function setView(v) {
      const off = VIEWS[v]; if (!off) return;
      const c = new T.Vector3(0, plane.position.y, 0);
      flyTo(c, c.clone().add(new T.Vector3(...off).multiplyScalar(narrow() ? 1.4 : 1)));
    }
    function stopAuto() { if (controls.autoRotate) { controls.autoRotate = false; opts.onAutoRotateChange && opts.onAutoRotateChange(false); } }
    controls.addEventListener('start', () => { tween = null; if (!userTouched) { userTouched = true; stopAuto(); } });

    /* ---------- Etiket iğneleri ---------- */
    const pinsEl = opts.pinsEl, tipEl = opts.tipEl;
    const order = ['radome', 'cockpit', 'gear', 'engine', 'keelbeam', 'spoiler', 'wing', 'aileron', 'rudder', 'elevator', 'apu', 'winglet', 'paxdoor', 'cargodoor', 'lights'];
    const pins = {};
    if (pinsEl) order.forEach((k, i) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'p3-pin'; b.dataset.part = k;
      b.setAttribute('aria-label', (names[k] || k) + ' parçasını incele');
      b.innerHTML = `<span class="p3-dot">${i + 1}</span><span class="p3-name">${names[k] || k}</span>`;
      b.addEventListener('click', e => { e.stopPropagation(); opts.onSelect && opts.onSelect(k); });
      pinsEl.appendChild(b); pins[k] = { el: b, occluded: false };
    });
    // Turbofan aşama noktaları ve bilgi paneli (yalnızca motor seçiliyken görünür)
    let stageSel = null;
    const stagePins = {}, panel = opts.enginePanelEl;
    if (pinsEl && cutaway) ENGINE_STAGES.forEach((stg, i) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'p3-pin p3-sub'; b.style.display = 'none';
      b.setAttribute('aria-label', stg.n);
      b.innerHTML = `<span class="p3-dot" style="background:${stg.c}">${String.fromCharCode(65 + i)}</span><span class="p3-name">${stg.n}</span>`;
      b.addEventListener('click', ev => { ev.stopPropagation(); setStage(stg.id, true); });
      pinsEl.appendChild(b); stagePins[stg.id] = b;
    });
    if (panel && cutaway) {
      panel.innerHTML = `<div class="p3-eng-head"><b>Turbofan kesit görünümü</b><span>Hava fandan egzoza akar · mavi soğuk → kırmızı sıcak</span></div>
        <ol class="p3-eng-list">${ENGINE_STAGES.map((stg, i) => `<li><button type="button" data-stage="${stg.id}"><i style="background:${stg.c}">${String.fromCharCode(65 + i)}</i>${stg.n}</button></li>`).join('')}</ol>
        <p class="p3-eng-desc"></p>`;
      panel.querySelectorAll('[data-stage]').forEach(b => b.addEventListener('click', () => setStage(b.dataset.stage, true)));
    }
    const ENG_INTRO = 'Hava önden girer: fan → kompresörler (sıkıştırma) → yanma odası (yakıt yanar) → türbinler (enerji alınır) → egzoz. Bir aşamaya tıkla.';
    function setStage(id, fly) {
      stageSel = id;
      if (id) window.dispatchEvent(new CustomEvent('hh-stage', { detail: id })); // ilerleme/rozet sistemi için
      if (panel) {
        panel.querySelectorAll('[data-stage]').forEach(b => b.classList.toggle('is-active', b.dataset.stage === id));
        const stg = ENGINE_STAGES.find(x => x.id === id);
        panel.querySelector('.p3-eng-desc').innerHTML = stg ? `<b style="color:${stg.c}">${stg.n}:</b> ${stg.d}` : ENG_INTRO;
      }
      if (fly && id && cutaway) {
        plane.updateMatrixWorld(true);
        const t = cutaway.stageAnchors[id].getWorldPosition(new T.Vector3());
        if (panelBelow()) t.y -= 0.7;
        stopAuto(); flyTo(t, t.clone().add(new T.Vector3(0.15, 0.3, 1).normalize().multiplyScalar(narrow() ? 7.5 : 5.5)));
      }
    }
    function showEngineUI(on) {
      if (panel) panel.classList.toggle('hidden', !on);
      Object.values(stagePins).forEach(b => { b.style.display = on ? '' : 'none'; });
    }

    const ray = new T.Raycaster(), v3 = new T.Vector3(), v3b = new T.Vector3();
    let pinFrame = 0;
    function updatePins(force) {
      if (!pinsEl) return;
      const w = wrap.clientWidth, h = wrap.clientHeight;
      if (cutaway && cutaway.isOn()) ENGINE_STAGES.forEach(stg => {
        const b = stagePins[stg.id]; if (!b) return;
        cutaway.stageAnchors[stg.id].getWorldPosition(v3); v3.project(camera);
        b.style.transform = `translate(${((v3.x * 0.5 + 0.5) * w).toFixed(1)}px, ${((-v3.y * 0.5 + 0.5) * h).toFixed(1)}px)`;
        b.classList.toggle('is-sel', stg.id === stageSel);
      });
      // Örtme testi (modele ışın atmak) pahalı: her karede yalnızca SIRADAKİ tek etiket denetlenir.
      // Eskiden 6 karede bir 22 etiketin hepsi birden denetleniyordu → düzenli ~40 ms takılma.
      const f = pinFrame++, occKey = f % 2 ? null : order[(f >> 1) % order.length]; // iki karede bir, sıradaki etiket
      order.forEach(k => {
        const p = pins[k], a = anchors[k]; if (!p || !a) return;
        a.getWorldPosition(v3);
        if (force || k === occKey) {
          v3b.copy(v3).sub(camera.position); const dist = v3b.length(); v3b.normalize();
          ray.set(camera.position, v3b); ray.far = dist;
          const hits = ray.intersectObjects(rayTargets, false).filter(hh => hh.object.visible && (hh.object.material.opacity > 0.5) && hh.object.userData.part !== k && hh.distance < dist - 0.3);
          p.occluded = hits.length > 0;
        }
        v3.project(camera);
        const off = v3.z > 1 || Math.abs(v3.x) > 1.1 || Math.abs(v3.y) > 1.1;
        const x = (v3.x * 0.5 + 0.5) * w, y = (-v3.y * 0.5 + 0.5) * h;
        p.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
        p.el.style.display = off || (k === 'engine' && cutaway && cutaway.isOn()) ? 'none' : '';
        p.el.classList.toggle('is-sel', k === selKey);
        p.el.classList.toggle('is-occluded', p.occluded && k !== selKey);
      });
    }

    /* ---------- Fare / dokunma ile seçim ---------- */
    const ndc = new T.Vector2();
    function pick(ev) {
      const r = canvas.getBoundingClientRect();
      ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera); ray.far = Infinity;
      const hit = ray.intersectObjects(rayTargets, false).find(hh => hh.object.visible && isShown(hh.object) && (hh.object.material.opacity > 0.4 || hh.object.userData.part === selKey));
      pick.stage = hit && hit.object.userData.stage && cutaway && cutaway.isOn() ? hit.object.userData.stage : null;
      return hit && hit.object.userData.part ? hit.object.userData.part : null;
    }
    // Nesne ve tüm ebeveynleri görünür mü (gizli gruptaki parçalar tıklanmasın)
    function isShown(o) { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; }
    let down = null, dragging = false;
    canvas.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY }; dragging = true; if (tipEl) tipEl.classList.add('hidden'); });
    canvas.addEventListener('pointerup', e => {
      dragging = false;
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 6) {
        const k = pick(e);
        if (pick.stage) setStage(pick.stage, false);
        else if (k && opts.onSelect) opts.onSelect(k);
      }
      down = null;
    });
    let lastMove = 0;
    canvas.addEventListener('pointermove', e => {
      if (dragging || e.pointerType === 'touch') return;
      const now = performance.now(); if (now - lastMove < 40) return; lastMove = now;
      hoverKey = pick(e);
      canvas.style.cursor = hoverKey ? 'pointer' : 'grab';
      if (tipEl) {
        if (hoverKey) {
          const r = wrap.getBoundingClientRect();
          const stg = pick.stage && ENGINE_STAGES.find(x => x.id === pick.stage);
          tipEl.textContent = stg ? stg.n : (names[hoverKey] || hoverKey);
          tipEl.style.transform = `translate(${e.clientX - r.left + 14}px, ${e.clientY - r.top + 14}px)`;
          tipEl.classList.remove('hidden');
        } else tipEl.classList.add('hidden');
      }
    });
    canvas.addEventListener('pointerleave', () => { hoverKey = null; if (tipEl) tipEl.classList.add('hidden'); });

    /* ---------- Boyutlandırma / görünürlük ---------- */
    function resize() {
      const w = wrap.clientWidth, h = wrap.clientHeight; if (!w || !h) return;
      // Piksel bütçesi: tümleşik ekran kartında asıl yük piksel sayısı (ölçüm: 1,1 MP'de ~20 ms/kare, 0,5 MP'de ~4 ms)
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5, Math.sqrt(6e5 / (w * h))));
      renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
    }
    const ro = new ResizeObserver(resize); ro.observe(wrap); resize();
    // %10'dan azı görünüyorsa çizme: iki büyük 3B sahne sayfa kenarında aynı anda çalışmasın
    const io = new IntersectionObserver(es => { visible = es[0].intersectionRatio >= 0.1; }, { threshold: [0, 0.1] }); io.observe(wrap);

    /* ---------- Yardımcılar ---------- */
    function setOpacity(m, o) {
      const tr = o < 0.999;
      if (m.transparent !== tr) { m.transparent = tr; m.depthWrite = !tr; m.needsUpdate = true; }
      m.opacity = o;
    }
    const amber = col(0xf59e0b), sky = col(0x38bdf8);
    function applyHighlights(time) {
      const pulse = 0.45 + 0.25 * Math.sin(time * 4);
      allMats.forEach(m => { if (m.emissive && m.userData.baseEmissive) { m.emissive.copy(m.userData.baseEmissive); m.emissiveIntensity = m.userData.baseEI; } });
      const cutOn = cutaway && cutaway.isOn();
      if (hoverKey && hoverKey !== selKey && parts[hoverKey]) parts[hoverKey].meshes.forEach(me => { if (me.material.emissive) { me.material.emissive.copy(sky); me.material.emissiveIntensity = 0.35; } });
      if (selKey && parts[selKey]) parts[selKey].meshes.forEach(me => { if (me.material.emissive) { me.material.emissive.copy(amber); me.material.emissiveIntensity = cutOn && selKey === 'engine' ? 0.08 : pulse; } });
      // Seçili turbofan aşamasını parlat, diğer iç parçalar kendi rengiyle kalsın
      if (cutOn) ENGINE_STAGES.forEach(stg => cutaway.stageMeshes[stg.id].forEach(me => {
        const m = me.material; if (!m.emissive || stg.id === 'comb') return;
        if (stg.id === stageSel) { m.emissive.set(0x38bdf8); m.emissiveIntensity = pulse * 0.9; }
        else if (!m.userData.init) { m.emissive.set(0x000000); m.emissiveIntensity = 0; }
      }));
    }
    function approach(cur, target, rate, dt) { return cur + (target - cur) * (1 - Math.exp(-rate * dt)); }

    /* ---------- Döngü ---------- */
    const clock = new T.Clock();
    let firstFrame = true, rafId = 0, prevPlaneY = 0, shadowTick = 0;
    function loop() {
      rafId = requestAnimationFrame(loop);
      const dt = Math.min(clock.getDelta(), 0.05);
      if (!visible || !wrap.offsetParent) return;
      const time = clock.elapsedTime, tgt = PHASES[phaseKey];

      // Faz değerlerine yumuşak geçiş
      ['flap', 'slat', 'spoiler', 'fan', 'plume', 'apu', 'pitch', 'alt', 'speed', 'ground'].forEach(k => { st[k] = approach(st[k], tgt[k], k === 'alt' || k === 'pitch' ? 1.2 : 2.2, dt); });
      st.gear = approach(st.gear, tgt.gear, 1.3, dt);
      demoT += dt;
      const demo = a => Math.sin(demoT * 2.4) * a;

      // Kumanda yüzeyleri
      wings.forEach(w => {
        w.controls.forEach(c => {
          if (c.id === 'flap') c.set(st.flap);
          if (c.id === 'aileron') c.set(selKey === 'aileron' ? demo(18 * DEG) * w.s : 0);
        });
        const sp = Math.max(st.spoiler, selKey === 'spoiler' ? 40 * DEG : 0);
        w.spoilers.forEach(s => s.set(sp));
        w.slats.forEach(m => m.position.set(0.5 * st.slat, -0.22 * st.slat, 0));
      });
      hstabs.forEach(h => h.controls.forEach(c => c.set(selKey === 'elevator' ? demo(15 * DEG) : 0)));
      fin.controls.forEach(c => c.set(selKey === 'rudder' ? demo(20 * DEG) : 0));

      // İniş takımları
      const gr = 1 - st.gear;
      noseGear.rotation.z = gr * 100 * DEG;
      mainGears.forEach(({ s, g }) => { g.rotation.x = s * gr * 92 * DEG; });
      const gearVis = st.gear > 0.03 || selKey === 'gear';
      noseGear.visible = gearVis; mainGears.forEach(({ g }) => { g.visible = gearVis; });

      // Motor fanı, egzoz, APU
      // Kesit görünümünde parçalar seçilebilsin diye fan "yavaş çekimde" döner
      const engSel = selKey === 'engine';
      const fanSpeed = engSel ? 0.12 : st.fan;
      fanAngle += fanSpeed * 28 * dt;
      engines.forEach(e => { e.fan.rotation.x = fanAngle; e.plume.material.opacity = st.plume * (0.2 + 0.04 * Math.sin(time * 30)); e.plume.scale.set(0.8 + st.plume * 0.4, 1, 1); });
      if (cutaway) cutaway.update(dt, time, fanAngle, 0.8);
      apuGlow.material.opacity = st.apu * (0.55 + 0.15 * Math.sin(time * 9));

      // Dış ışıklar: faza göre açılır; "Dış Aydınlatma" seçilince hepsi yanar
      const lightsSel = selKey === 'lights';
      ['door', 'land', 'beacon', 'strobe'].forEach(k => { st[k] = approach(st[k], tgt[k], k === 'door' ? 1.4 : 4, dt); });
      const landV = lightsSel ? 1 : st.land, beaconV = lightsSel ? 1 : st.beacon, strobeV = lightsSel ? 1 : st.strobe;
      const bPhase = time % 1.2;
      beacons.forEach(b => { b.material.opacity = (bPhase < 0.12 ? 0.85 : 0) * beaconV; });
      const sPhase = time % 1.5, strobeOn = sPhase < 0.05 || (sPhase > 0.15 && sPhase < 0.2);
      wings.forEach(w => {
        w.strobe.material.opacity = strobeOn ? 0.95 * strobeV : 0;
        w.landing.beam.material.opacity = 0.1 * landV; w.landing.spot.intensity = 2.2 * landV;
        w.landing.lamp.material.color.setScalar(0.35 + 0.65 * landV);
      });
      taxi.beam.material.opacity = 0.09 * landV * (st.gear > 0.5 ? 1 : 0);
      taxi.lamp.material.color.setScalar(0.35 + 0.65 * landV);

      // Kapılar: park fazında L1 yolcu kapısı ve kargo kapıları açık; seçilince gösterim için açılır
      setDoors(selKey === 'paxdoor' || selKey === 'cargodoor' ? 1 : st.door);

      // Uçak duruşu
      const airborne = clamp01(st.alt / 2);
      plane.position.y = st.alt;
      plane.rotation.z = st.pitch + Math.sin(time * 0.9) * 0.006 * airborne;
      plane.rotation.x = Math.sin(time * 0.6) * 0.012 * airborne;
      const dy = plane.position.y - prevPlaneY; prevPlaneY = plane.position.y;
      if (dy) { camera.position.y += dy; controls.target.y += dy; if (tween) { tween.fromT.y += dy; tween.toT.y += dy; tween.fromP.y += dy; tween.toP.y += dy; } }

      // Zemin, bulutlar, hız çizgileri
      groundMats.forEach(m => setOpacity(m, st.ground));
      ground.visible = st.ground > 0.02;
      dashOffset = (dashOffset + st.speed * 32 * dt) % DASH_GAP; layoutDashes();
      setOpacity(cloudMat, (1 - st.ground) * 0.85); clouds.visible = st.ground < 0.98;
      clouds.children.forEach(c => { c.position.x -= st.speed * 14 * dt; if (c.position.x < -100) c.position.x += 200; });
      streakMat.opacity = Math.min(st.speed, 1) * 0.32;
      streaks.visible = st.speed > 0.03;
      if (streaks.visible) {
        streakPos.forEach((p, i) => { p.x -= st.speed * 55 * dt; if (p.x < -70) p.x += 140; m4.makeTranslation(p.x, p.y + plane.position.y, p.z); streaks.setMatrixAt(i, m4); });
        streaks.instanceMatrix.needsUpdate = true;
      }

      // X-Ray katmanları ve saydam dış kaplama
      let anyX = 0;
      Object.keys(layers).forEach(k => {
        xr[k] = approach(xr[k], xrT[k], 5, dt); anyX = Math.max(anyX, xr[k]);
        layers[k].forEach(m => { if (m === keel) return; m.visible = xr[k] > 0.01; m.material.opacity = (m.userData.layerBase || 0.6) * xr[k]; });
      });
      keel.visible = xr.structure > 0.01 || selKey === 'keelbeam';
      const hydPulse = 0.6 + 0.4 * Math.sin(time * 5); hydMat.emissiveIntensity = 0.5 + 0.6 * hydPulse;
      const ghostT = Math.max(anyX, selKey === 'keelbeam' ? 1 : 0, selKey === 'gear' && st.gear < 0.5 ? 1 : 0);
      ghost = approach(ghost, ghostT, 5, dt);
      if (Math.abs(ghost - lastGhost) > 0.002 || lastSel !== selKey) {
        lastGhost = ghost; lastSel = selKey;
        exterior.forEach(me => setOpacity(me.material, me.userData.part && me.userData.part === selKey ? 1 : 1 - 0.84 * ghost));
        // Aynı malzemeyi paylaşan seçili parça varsa tekrar opak yap
        if (selKey && parts[selKey]) parts[selKey].meshes.forEach(me => setOpacity(me.material, 1));
      }

      // Kamera geçişi
      if (tween) {
        const k = easeInOut(clamp01((performance.now() - tween.t0) / tween.dur));
        controls.target.lerpVectors(tween.fromT, tween.toT, k);
        camera.position.lerpVectors(tween.fromP, tween.toP, k);
        if (k >= 1) tween = null;
      }
      controls.update();
      applyHighlights(time);
      if (firstFrame || ++shadowTick % 3 === 0) renderer.shadowMap.needsUpdate = true;
      renderer.render(scene, camera);
      updatePins(false);
      if (firstFrame) { firstFrame = false; opts.onReady && opts.onReady(); }
    }
    loop();

    return {
      setPhase, select, focus, setXray, setView,
      setAutoRotate(on) { controls.autoRotate = !!on; if (on) tween = null; },
      getAutoRotate: () => controls.autoRotate,
      setLabels(on) { wrap.classList.toggle('p3-labels-off', !on); },
      dispose() { cancelAnimationFrame(rafId); ro.disconnect(); io.disconnect(); controls.dispose(); renderer.dispose(); }
    };
  }

  window.Plane3D = { create };
})();
