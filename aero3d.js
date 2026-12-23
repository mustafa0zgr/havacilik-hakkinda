/* Havacılık Hakkında — 3B uçuş fiziği modülü (Three.js r128)
   Aero3D.flight(wrap, { onView }) : tek kutuda iki görünüm
     • Uçak: pürüzsüz yolcu uçağı, dört kuvvet oku, kanadın üstünden/altından akan hava molekülleri
     • Kanat kesiti (Bernoulli): rüzgâr tüneli, slat/flap, basınç alanı — kanada dokununca kamera yaklaşıp açılır
   İki görünüm aynı akış modelini (flowModel) paylaşır: hücum açısı ve flap ayarı ikisinde de aynıdır.
   Hafif tutuldu: gölge yok; yalnızca görünen katman, ekrandayken çizilir. */
(function () {
  'use strict';
  const T = THREE, DEG = Math.PI / 180, UP = new T.Vector3(0, 1, 0);
  const approach = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  // Piksel bütçesi: tümleşik ekran kartında asıl yük piksel sayısı; tuval en fazla ~0,6 MP çizilir (ölçüm: 1,1 MP'de ~20 ms/kare, 0,5 MP'de ~4 ms)
  const pixelRatio = (w, h) => Math.min(window.devicePixelRatio || 1, 1.5, Math.sqrt(6e5 / (w * h)));

  /* ---------- Ortak sahne: renderer, kamera, döndürme, görünürlük ---------- */
  function stage(wrap, o) {
    const canvas = wrap.querySelector('canvas');
    const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.outputEncoding = T.sRGBEncoding;
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.setClearColor(0x000000, 0);
    const scene = new T.Scene();
    const camera = new T.PerspectiveCamera(o.fov, 1, 0.1, 200);
    const base = o.cam.clone().sub(o.target);
    camera.position.copy(o.cam);
    const controls = new T.OrbitControls(camera, canvas);
    // Tekerlek yakınlaştırması kapalı: sayfa kaydırılırken tuvale takılmasın
    Object.assign(controls, { enableDamping: true, dampingFactor: 0.08, enablePan: false, enableZoom: false,
      minPolarAngle: Math.PI * 0.18, maxPolarAngle: Math.PI * 0.62, autoRotate: true, autoRotateSpeed: 0 });
    controls.target.copy(o.target);
    canvas.style.touchAction = 'pan-y'; // telefonda dikey kaydırma sayfayı kaydırsın, yatay sürükleme döndürsün
    scene.add(new T.HemisphereLight(0xdbeafe, 0x0b1220, 1.0));
    const sun = new T.DirectionalLight(0xffffff, 1.15); sun.position.set(6, 10, 8); scene.add(sun);

    let visible = false, user = false;
    controls.addEventListener('start', () => { user = true; controls.autoRotate = false; });
    new IntersectionObserver(es => { visible = es[0].intersectionRatio >= 0.1; }, { threshold: [0, 0.1] }).observe(wrap);
    function resize() {
      const w = wrap.clientWidth, h = wrap.clientHeight; if (!w || !h) return;
      renderer.setPixelRatio(pixelRatio(w, h));
      renderer.setSize(w, h, false); camera.aspect = w / h;
      // Dar ekranda (mobil) sahne kırpılmasın diye kamera geri çekilir
      if (!user) camera.position.copy(o.target).addScaledVector(base, Math.max(1, o.aspect / camera.aspect));
      camera.updateProjectionMatrix();
    }
    new ResizeObserver(resize).observe(wrap); resize();

    const clock = new T.Clock();
    function run(update) {
      (function loop() {
        requestAnimationFrame(loop);
        const dt = Math.min(clock.getDelta(), 0.05);
        if (!visible || !wrap.offsetParent || document.hidden) return;
        const t = clock.elapsedTime;
        if (!user) controls.autoRotateSpeed = 1.1 * Math.cos(t * 0.32); // kullanıcı dokunana kadar hafif salınım
        update(dt, t);
        controls.update();
        renderer.render(scene, camera);
      })();
    }
    const hold = () => { user = true; controls.autoRotate = false; }; // salınımı durdur (kamera geçişinde)
    return { scene, run, camera, controls, canvas, renderer, hold };
  }

  /* ---------- Yardımcılar ---------- */
  function arrow(hex) {
    const m = new T.MeshStandardMaterial({ color: hex, emissive: hex, emissiveIntensity: 0.55, roughness: 0.35, metalness: 0.1 });
    const shaft = new T.Mesh(new T.CylinderGeometry(0.075, 0.075, 1, 14), m);
    const head = new T.Mesh(new T.ConeGeometry(0.21, 0.5, 18), m);
    const g = new T.Group(); g.add(shaft, head);
    g.place = (origin, dir, len) => {
      g.position.copy(origin); g.quaternion.setFromUnitVectors(UP, dir);
      const s = Math.max(len - 0.5, 0.02); shaft.scale.y = s; shaft.position.y = s / 2; head.position.y = s + 0.25;
    };
    return g;
  }
  function roundRect(x, a, b, w, h, r) {
    x.beginPath(); x.moveTo(a + r, b);
    x.arcTo(a + w, b, a + w, b + h, r); x.arcTo(a + w, b + h, a, b + h, r);
    x.arcTo(a, b + h, a, b, r); x.arcTo(a, b, a + w, b, r); x.closePath();
  }
  function label(text, color, h) {
    const cv = document.createElement('canvas'), x = cv.getContext('2d');
    const font = '700 40px Inter, system-ui, sans-serif';
    x.font = font;
    const w = Math.ceil(x.measureText(text).width) + 40;
    cv.width = w; cv.height = 76;
    x.font = font; x.fillStyle = 'rgba(2,6,23,0.78)'; x.strokeStyle = color; x.lineWidth = 4;
    roundRect(x, 2, 2, w - 4, 72, 20); x.fill(); x.stroke();
    x.fillStyle = color; x.textBaseline = 'middle'; x.fillText(text, 20, 40);
    const tex = new T.CanvasTexture(cv); tex.encoding = T.sRGBEncoding; tex.anisotropy = 4;
    const s = new T.Sprite(new T.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
    h = h || 0.6; s.scale.set(h * w / 76, h, 1); s.renderOrder = 20;
    return s;
  }
  // Gökyüzü degradesinden küçük yansıma haritası: boya ve metal pürüzsüz, parlak görünsün
  function skyEnv(renderer) {
    const env = new T.Scene(), sg = new T.SphereGeometry(50, 32, 16), sp = sg.attributes.position, sc = new Float32Array(sp.count * 3);
    const top = new T.Color(0.3, 0.48, 0.8), hor = new T.Color(0.92, 0.95, 1), bot = new T.Color(0.08, 0.1, 0.13), c = new T.Color();
    for (let i = 0; i < sp.count; i++) {
      const h = sp.getY(i) / 50;
      if (h >= 0) c.copy(hor).lerp(top, Math.pow(h, 0.6)); else c.copy(hor).lerp(bot, Math.pow(-h, 0.35));
      sc[i * 3] = c.r; sc[i * 3 + 1] = c.g; sc[i * 3 + 2] = c.b;
    }
    sg.setAttribute('color', new T.BufferAttribute(sc, 3));
    env.add(new T.Mesh(sg, new T.MeshBasicMaterial({ vertexColors: true, side: T.BackSide })));
    const pm = new T.PMREMGenerator(renderer), tex = pm.fromScene(env, 0.04).texture;
    pm.dispose(); sg.dispose();
    return tex;
  }

  /* ---------- Kanat profili ---------- */
  const CH = 4.2, X0 = -2.1, SPAN = 5;
  // NACA 4 haneli profil: [üst, alt] (veter = 1). Varsayılan: kamburlu, %13 kalın (2413 benzeri)
  function naca(t, m = 0.022, p = 0.4, th = 0.13) {
    const yt = 5 * th * (0.2969 * Math.sqrt(t) - 0.126 * t - 0.3516 * t * t + 0.2843 * t * t * t - 0.1015 * t * t * t * t);
    const yc = !m ? 0 : t < p ? m / (p * p) * (2 * p * t - t * t) : m / ((1 - p) * (1 - p)) * (1 - 2 * p + 2 * p * t - t * t);
    return [yc + yt, yc - yt];
  }
  // Kesit dış hattı [x, y]: üst yüz t0→t1, alt yüz t1→t0
  function section(t0, t1, n) {
    const ts = Array.from({ length: n + 1 }, (_, i) => t0 + (t1 - t0) * (1 - Math.cos(Math.PI * i / n)) / 2);
    return ts.map(t => [X0 + t * CH, naca(t)[0] * CH]).concat(ts.slice().reverse().map(t => [X0 + t * CH, naca(t)[1] * CH]));
  }
  const MODES = {
    cruise: { aoa: 3, slat: 0, sdx: 0, sdy: 0, flap: 0, fdx: 0, fdy: 0, lift: 1, drag: 0.35 },
    takeoff: { aoa: 7, slat: 16, sdx: -0.2, sdy: -0.1, flap: 15, fdx: 0.22, fdy: -0.05, lift: 1.45, drag: 0.6 },
    landing: { aoa: 6, slat: 24, sdx: -0.26, sdy: -0.16, flap: 35, fdx: 0.34, fdy: -0.1, lift: 1.8, drag: 1.05 }
  };

  /* ---------- Ortak akış modeli: kanadın (dönmüş + flapları açık) üst/alt zarfı ve akım çizgisi fonksiyonu ---------- */
  function flowModel() {
    const P = { slat: section(0, 0.09, 14), main: section(0.09, 0.8, 40), flap: section(0.8, 1, 14) };
    const flapPivot = [X0 + 0.8 * CH, (naca(0.8)[0] + naca(0.8)[1]) / 2 * CH];
    const sp0 = [X0 + 0.09 * CH, naca(0.09)[0] * CH]; // slat'ın arka üst köşesi: dönme ekseni
    const NB = 170, EX0 = -3.4, EDX = 0.04, UPV = new Float32Array(NB), LOV = new Float32Array(NB);
    const cur = Object.assign({}, MODES.cruise), tgt = Object.assign({}, MODES.cruise);
    let iMin = 0, iMax = 0, aoaSet = null;
    const fm = { P, flapPivot, sp0, cur, LF: 1, version: 0, UPV, LOV, XC: X0 + 0.3 * CH };
    const xf = (p, ang, ox, oy, out) => { const c = Math.cos(ang), s = Math.sin(ang); out[0] = p[0] * c - p[1] * s + ox; out[1] = p[0] * s + p[1] * c + oy; return out; };
    function rebuild() {
      const wa = -cur.aoa * DEG;
      fm.LF = cur.lift * clamp((cur.aoa + 2) / 5, 0.15, 2.4); // 3°'de 1; açı arttıkça taşıma artar
      UPV.fill(-1e9); LOV.fill(1e9);
      const a = [0, 0], r = [0, 0], prev = [0, 0];
      const hit = (i, y) => { if (i < 0 || i >= NB) return; if (y > UPV[i]) UPV[i] = y; if (y < LOV[i]) LOV[i] = y; };
      // Dış hattın her kenarını x kutularına "tarar": her kutu hem üst hem alt yüzeyden değer alır
      const add = (pts, ang, ox, oy, piv) => pts.concat([pts[0]]).forEach((p, k) => {
        xf([p[0] - piv[0], p[1] - piv[1]], ang, ox, oy, a); xf(a, wa, 0, 0, r);
        if (k) {
          const f0 = (prev[0] - EX0) / EDX, f1 = (r[0] - EX0) / EDX;
          for (let i = Math.ceil(Math.min(f0, f1)); i <= Math.floor(Math.max(f0, f1)); i++) hit(i, f1 === f0 ? r[1] : prev[1] + (r[1] - prev[1]) * (i - f0) / (f1 - f0));
          hit(Math.round(f1), r[1]);
        }
        prev[0] = r[0]; prev[1] = r[1];
      });
      add(P.main, 0, 0, 0, [0, 0]);
      add(P.slat, cur.slat * DEG, sp0[0] + cur.sdx, sp0[1] + cur.sdy, sp0);
      add(P.flap, -cur.flap * DEG, flapPivot[0] + cur.fdx, flapPivot[1] + cur.fdy, flapPivot);
      iMin = UPV.findIndex(v => v > -1e8); iMax = NB - 1 - [...UPV].reverse().findIndex(v => v > -1e8);
      // Aralarda boş kalan kutuları (açık slat/flap boşluğu) komşulardan doldur
      let last = iMin;
      for (let i = iMin + 1; i <= iMax; i++) {
        if (UPV[i] < -1e8) continue;
        for (let j = last + 1; j < i; j++) { const k = (j - last) / (i - last); UPV[j] = UPV[last] + (UPV[i] - UPV[last]) * k; LOV[j] = LOV[last] + (LOV[i] - LOV[last]) * k; }
        last = i;
      }
      // Slat/flap aralığındaki küçük çentikleri doldur (akım çizgileri kırılmasın); zarf yalnızca dışa doğru genişler
      for (let pass = 0; pass < 6; pass++) for (let i = iMin + 1; i < iMax; i++) {
        UPV[i] = Math.max(UPV[i], (UPV[i - 1] + UPV[i + 1]) / 2);
        LOV[i] = Math.min(LOV[i], (LOV[i - 1] + LOV[i + 1]) / 2);
      }
      fm.version++;
    }
    fm.xMax = () => EX0 + iMax * EDX;
    fm.env = (arr, x) => {
      const xMin = EX0 + iMin * EDX, xMax = EX0 + iMax * EDX;
      if (x < xMin) return arr[iMin] * Math.exp((x - xMin) / 0.7);
      if (x > xMax) return arr[iMax] * Math.exp(-(x - xMax) / 1.8); // kanadın arkasında aşağı sapan akış yavaşça düzelir
      const f = (x - EX0) / EDX, i = Math.min(NB - 2, Math.floor(f)), k = f - i;
      return arr[i] * (1 - k) + arr[i + 1] * k;
    };
    // Serbest akışta h yüksekliğindeki akım çizgisinin x'teki yüksekliği (kesit birimleri)
    fm.F = (x, h) => h > 0 ? h + fm.env(UPV, x) * Math.exp(-h / 1.5) : h + fm.env(LOV, x) * Math.exp(h / 1.5);
    // Yerel hız / serbest akış hızı: üstte hızlanır (düşük basınç), altta yavaşlar (yüksek basınç)
    fm.speedAt = (x, h) => {
      const bump = Math.exp(-Math.pow((x - fm.XC) / 1.3, 2));
      return h > 0 ? 1 + 0.85 * fm.LF * bump * Math.exp(-h / 1.2) : Math.max(0.3, 1 - 0.3 * fm.LF * bump * Math.exp(h / 1.2));
    };
    fm.step = dt => {
      let moving = false;
      Object.keys(tgt).forEach(k => {
        cur[k] = approach(cur[k], tgt[k], 3.2, dt);
        if (Math.abs(cur[k] - tgt[k]) > 1e-3) moving = true; else cur[k] = tgt[k];
      });
      if (moving) rebuild();
    };
    fm.set = s => { aoaSet = s.aoa; tgt.aoa = s.aoa; };
    fm.setMode = (m, instant) => {
      Object.assign(tgt, MODES[m] || MODES.cruise);
      if (aoaSet !== null) tgt.aoa = aoaSet; // kesitteki açı, sayfadaki hücum açısı sürgüsünü izler
      if (instant) { Object.assign(cur, tgt); rebuild(); }
    };
    rebuild();
    return fm;
  }

  /* ---------- Pürüzsüz yüzeyler ---------- */
  // Profil kesitlerinden yüzey (loft): N açıklık istasyonu, her birinde t0..t1 veter aralığının kapalı halkası.
  // place(e, t, y, out): e = 0..1 açıklık, t = veter oranı, y = profil kalınlığı → 3B nokta. Ortak köşeler = yumuşak normaller.
  function loft(N, n, t0, t1, prof, place, caps) {
    const ts = Array.from({ length: n + 1 }, (_, i) => t0 + (t1 - t0) * (1 - Math.cos(Math.PI * i / n)) / 2);
    const lower = ts.slice().reverse().map(t => [t, 1]);
    const ring = ts.map(t => [t, 0]).concat(t0 === 0 ? lower.slice(0, -1) : lower);
    const R = ring.length, pos = [], idx = [], v = new T.Vector3();
    for (let i = 0; i < N; i++) {
      const e = i / (N - 1);
      ring.forEach(([t, side]) => { place(e, t, prof(t)[side], v); pos.push(v.x, v.y, v.z); });
    }
    for (let i = 0; i < N - 1; i++) for (let j = 0; j < R; j++) {
      const a = i * R + j, b = i * R + (j + 1) % R; idx.push(a, a + R, b, b, a + R, b + R);
    }
    (caps || []).forEach(end => { // açık ucu ortadaki noktaya yelpazeyle kapat
      const base = end ? (N - 1) * R : 0, c = [0, 0, 0];
      for (let j = 0; j < R; j++) for (let k = 0; k < 3; k++) c[k] += pos[(base + j) * 3 + k] / R;
      const ci = pos.length / 3; pos.push(...c);
      for (let j = 0; j < R; j++) idx.push(base + j, base + (j + 1) % R, ci);
    });
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    return g;
  }
  // Yumuşatılmış profil (Catmull-Rom) → LatheGeometry; dönme ekseni +x (burun / motor önü +x)
  function smoothLathe(pts, samples, segs) {
    const curve = new T.CatmullRomCurve3(pts.map(p => new T.Vector3(p[0], p[1], 0)), false, 'centripetal');
    const prof = curve.getSpacedPoints(samples).map(p => new T.Vector2(Math.max(0, p.x), p.y));
    const g = new T.LatheGeometry(prof, segs); g.rotateZ(-Math.PI / 2);
    g.userData.axial = prof.map(p => p.y); // doku yerleşimi için: profil sırası → eksen konumu
    return g;
  }

  /* ---------- Yolcu uçağı (A320 benzeri oran; burun +x, sağ kanat +z) ---------- */
  const WING = { // e = 0 kök (gövde içinde), e = 1 uç
    z: e => 0.3 + 4.6 * e, xLE: e => 1.0 - 1.7 * e, c: e => 2.1 - 1.55 * e, y: e => -0.32 + 0.28 * e, th: e => 1 - 0.3 * e
  };
  const upsweep = x => x < -1.6 ? 0.085 * Math.pow(-1.6 - x, 1.6) : 0; // kuyruk konisi yukarı kalkar

  function fuselageTexture(axial) {
    const W = 1024, H = 1024, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const x = cv.getContext('2d');
    x.fillStyle = '#f3f6fa'; x.fillRect(0, 0, W, H);
    const n = axial.length - 1;
    const vAt = ax => { for (let i = 1; i <= n; i++) if (axial[i] >= ax) { const k = (ax - axial[i - 1]) / (axial[i] - axial[i - 1]); return (i - 1 + k) / n; } return 1; };
    const py = ax => (1 - vAt(ax)) * H;               // dokuda dikey = gövde ekseni (kuyruk altta)
    const band = (u, du, a0, a1, color) => {          // u: çevre konumu (0 = sağ yan, 0.75 = üst)
      x.fillStyle = color;
      [u - 1, u, u + 1].forEach(uu => x.fillRect((uu - du / 2) * W, py(a1), du * W, py(a0) - py(a1)));
    };
    // Sağ ve sol yanda: pencere sırası (yanın biraz üstü) ve gök mavisi şerit (biraz altı)
    [[0, -1], [0.5, 1]].forEach(([side, dir]) => {
      band(side - 0.02 * dir, 0.016, -2.9, 3.35, '#0ea5e9');
      band(side - 0.034 * dir, 0.005, -2.9, 3.35, '#1e3a8a');
      for (let a = -2.55; a < 2.95; a += 0.135) band(side + 0.05 * dir, 0.017, a, a + 0.07, '#1e293b');
      band(side + 0.09 * dir, 0.05, 3.72, 4.02, '#0b1220'); // kokpit camları
    });
    const tex = new T.CanvasTexture(cv); tex.encoding = T.sRGBEncoding; tex.anisotropy = 8;
    return tex;
  }

  function airliner(envMap) {
    const g = new T.Group();
    const paint = (o) => new T.MeshPhysicalMaterial(Object.assign({ envMap, envMapIntensity: 0.9, roughness: 0.3, metalness: 0.08, clearcoat: 0.7, clearcoatRoughness: 0.18, side: T.DoubleSide }, o));
    const fusGeo = smoothLathe([[0.02, -4.45], [0.12, -4.38], [0.24, -4.1], [0.38, -3.5], [0.52, -2.6], [0.6, -1.7], [0.62, -0.8], [0.62, 2.3], [0.6, 3.0], [0.54, 3.5], [0.43, 3.95], [0.27, 4.28], [0.1, 4.45], [0, 4.5]], 110, 64);
    const fp = fusGeo.attributes.position;
    for (let i = 0; i < fp.count; i++) fp.setY(i, fp.getY(i) + upsweep(fp.getX(i)));
    g.add(new T.Mesh(fusGeo, paint({ map: fuselageTexture(fusGeo.userData.axial), side: T.FrontSide })));

    const wingMat = paint({ color: 0xd3dbe6, roughness: 0.34, metalness: 0.35, clearcoat: 0.3 });
    const slatMat = paint({ color: 0xd3dbe6, roughness: 0.34, metalness: 0.35, clearcoat: 0.3, emissive: 0x38bdf8, emissiveIntensity: 0 });
    const flapMat = paint({ color: 0xd3dbe6, roughness: 0.34, metalness: 0.35, clearcoat: 0.3, emissive: 0x10b981, emissiveIntensity: 0 });
    const tailMat = paint({ color: 0x0ea5e9 });
    const nacMat = paint({ color: 0xe6ebf2, metalness: 0.25 });
    const darkMat = new T.MeshStandardMaterial({ color: 0x111827, roughness: 0.35, metalness: 0.6, envMap, side: T.DoubleSide });
    const prof = t => naca(t);
    const sym = th => t => naca(t, 0, 0.4, th);
    const movers = [];

    [-1, 1].forEach(s => {
      // Kanat: e0..e1 açıklık, t0..t1 veter aralığı
      const place = (e0, e1) => (u, t, y, out) => {
        const e = e0 + (e1 - e0) * u, c = WING.c(e);
        return out.set(WING.xLE(e) - t * c, WING.y(e) + y * c * WING.th(e), s * WING.z(e));
      };
      const piece = (e0, e1, t0, t1, mat, caps) => new T.Mesh(loft(e0 === 0 && e1 === 1 ? 16 : 10, t1 - t0 > 0.3 ? 22 : 8, t0, t1, prof, place(e0, e1), caps), mat);
      g.add(piece(0, 1, 0.09, 0.8, wingMat));
      g.add(piece(0.62, 1, 0.8, 1, wingMat, [0]));                // aileron (sabit)
      // Hareketli flap ve slat: menteşe çizgisi etrafında döner (kesit görünümündeki ayarın aynısı)
      const hinge = (t, e, upper) => { const v = new T.Vector3(); const pr = naca(t); place(0, 1)(e, t, upper ? pr[0] : (pr[0] + pr[1]) / 2, v); return v; };
      [['flap', 0, 0.62, 0.8, 1, flapMat, hinge(0.8, 0, false), hinge(0.8, 0.62, false)],
       ['slat', 0.08, 1, 0, 0.09, slatMat, hinge(0.09, 0.08, true), hinge(0.09, 1, true)]].forEach(([kind, e0, e1, t0, t1, mat, h0, h1]) => {
        const geo = loft(10, 8, t0, t1, prof, place(e0, e1), [0, 1]); geo.translate(-h0.x, -h0.y, -h0.z);
        const grp = new T.Group(); grp.position.copy(h0); grp.add(new T.Mesh(geo, mat)); g.add(grp);
        movers.push({ kind, s, grp, pivot: h0.clone(), axis: h1.clone().sub(h0).normalize() });
      });
      // Kıvrık kanat ucu (sharklet): uç kesitten yukarı kıvrılır; emme yüzü içe bakar
      const tipE = 1, tz = WING.z(tipE), ty = WING.y(tipE), Rr = 0.75;
      g.add(new T.Mesh(loft(10, 14, 0, 1, prof, (u, t, y, out) => {
        const phi = u * 75 * DEG, c = WING.c(tipE) * (1 - 0.62 * u), xLE = WING.xLE(tipE) - 0.55 * u;
        const th = y * c * WING.th(tipE);
        return out.set(xLE - t * c, ty + Rr * (1 - Math.cos(phi)) + th * Math.cos(phi), s * (tz + Rr * Math.sin(phi)) - s * th * Math.sin(phi));
      }, [1]), wingMat));
      // Yatay stabilize
      const hsY = upsweep(-3.4) + 0.08;
      g.add(new T.Mesh(loft(8, 14, 0, 1, sym(0.1), (u, t, y, out) => {
        const c = 1.0 - 0.55 * u; return out.set(-3.05 - 0.7 * u - t * c, hsY + 0.08 * u + y * c, s * (0.2 + 1.85 * u));
      }, [1]), wingMat));
      // Motor: dudaklı kaporta, fan, spinner, egzoz konisi ve pylon
      const eng = new T.Group(); eng.position.set(0.95, -0.78, 1.75 * s); g.add(eng);
      eng.add(new T.Mesh(smoothLathe([[0.25, -0.72], [0.29, -0.6], [0.33, -0.25], [0.345, 0.2], [0.335, 0.5], [0.315, 0.64], [0.29, 0.7], [0.262, 0.66]], 40, 40), nacMat));
      const duct = new T.CylinderGeometry(0.262, 0.262, 0.6, 40, 1, true); duct.rotateZ(Math.PI / 2); duct.translate(0.36, 0, 0);
      eng.add(new T.Mesh(duct, darkMat));
      const fan = new T.CircleGeometry(0.262, 40); fan.rotateY(Math.PI / 2); fan.translate(0.5, 0, 0); eng.add(new T.Mesh(fan, darkMat));
      const spin = smoothLathe([[0.11, 0], [0.1, 0.05], [0.06, 0.13], [0, 0.19]], 16, 24); spin.translate(0.5, 0, 0); eng.add(new T.Mesh(spin, nacMat));
      const cone = smoothLathe([[0.21, 0], [0.17, -0.16], [0.07, -0.36], [0, -0.42]], 16, 24); cone.translate(-0.7, 0, 0); eng.add(new T.Mesh(cone, darkMat));
      g.add(new T.Mesh(loft(6, 10, 0, 1, sym(0.22), (u, t, y, out) => {
        const c = 1.45; return out.set(1.4 - t * c - 0.25 * u, -0.5 + 0.34 * u, 1.75 * s + y * c * 0.35);
      }), nacMat));
    });
    // Dikey stabilize
    const finY = upsweep(-3.2) + 0.3;
    g.add(new T.Mesh(loft(10, 14, 0, 1, sym(0.11), (u, t, y, out) => {
      const c = 1.65 - 1.0 * u; return out.set(-2.6 - 1.25 * u - t * c, finY + 2.0 * u, y * c);
    }, [1]), tailMat));

    return { group: g, movers, slatMat, flapMat };
  }

  /* =================== 1) UÇAK: DÖRT KUVVET + MOLEKÜLLER =================== */
  function forces(wrap, opts, fm) {
    const S = stage(wrap, { fov: 38, cam: new T.Vector3(3.4, 2.8, 15.6), target: new T.Vector3(0, 0.2, 0), aspect: 1.68 });
    // Uçak kesit sahnesiyle aynı yöne bakar: burun −x, hava +x yönünde akar (kanada yakınlaşınca ayna dönüşü olmaz)
    const root = new T.Group(); root.rotation.y = Math.PI; S.scene.add(root);
    const ac = airliner(skyEnv(S.renderer)), plane = ac.group; root.add(plane);
    const C = {
      lift: ['#34d399', 0x10b981, 'TAŞIMA (LIFT)'], weight: ['#f87171', 0xef4444, 'AĞIRLIK (WEIGHT)'],
      thrust: ['#38bdf8', 0x0ea5e9, 'İTKİ (THRUST)'], drag: ['#fbbf24', 0xf59e0b, 'SÜRÜKLENME (DRAG)']
    };
    const A = {}, L = {};
    Object.keys(C).forEach(k => { A[k] = arrow(C[k][1]); L[k] = label(C[k][2], C[k][0]); root.add(A[k], L[k]); });

    /* Kanada dokunma: ince kanat yerine büyütülmüş görünmez kutular (telefonda da kolay hedef) */
    const proxyMat = new T.MeshBasicMaterial({ visible: false });
    const proxies = [-1, 1].map(s => { const b = new T.Mesh(new T.BoxGeometry(2.6, 0.9, 4.6), proxyMat); b.position.set(-0.3, -0.25, 2.65 * s); plane.add(b); return b; });
    const hint = label('KANADA DOKUN ↓', '#fde68a', 0.5); hint.position.set(-0.9, 0.75, -4.1); plane.add(hint);
    const ray = new T.Raycaster(), ndc = new T.Vector2();
    function onWing(e) {
      const r = S.canvas.getBoundingClientRect();
      ndc.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1);
      ray.setFromCamera(ndc, S.camera);
      return ray.intersectObjects(proxies).length > 0;
    }
    let down = null, lastMove = 0, hovered = false;
    S.canvas.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY }; });
    S.canvas.addEventListener('pointerup', e => {
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 6 && onWing(e) && opts.onWingTap) opts.onWingTap();
      down = null;
    });
    S.canvas.addEventListener('pointermove', e => {
      if (e.pointerType === 'touch' || e.buttons) return;
      const now = performance.now(); if (now - lastMove < 50) return; lastMove = now;
      hovered = onWing(e); S.canvas.style.cursor = hovered ? 'pointer' : '';
    });
    S.canvas.addEventListener('pointerleave', () => { hovered = false; });

    /* Kamera geçişi: kanada yaklaş / geri dön */
    let tween = null, saved = null, hintOn = true;
    const ease = k => k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
    function flyTo(pos, tgt, dur) {
      tween = { t0: performance.now(), dur, fp: S.camera.position.clone(), ft: S.controls.target.clone(), tp: pos, tt: tgt };
      if (!dur) { S.camera.position.copy(pos); S.controls.target.copy(tgt); tween = null; }
    }
    function zoomToWing(dur) {
      S.hold(); hintOn = false;
      saved = { p: S.camera.position.clone(), t: S.controls.target.clone() };
      const w = plane.localToWorld(new T.Vector3(-0.3, -0.2, -2.6));
      flyTo(w.clone().add(new T.Vector3(0.4, 0.7, 2.6)), w, dur);
    }
    function zoomBack(dur) { if (saved) flyTo(saved.p, saved.t, dur); }

    /* Hava molekülleri: kesitteki akış modeli, kanat açıklığı boyunca yerel vetere ölçeklenerek uygulanır.
       Kanadın üstünden geçenler mavi ve hızlı, altından geçenler turuncu ve yavaş; uzaktakiler soluk serbest akış. */
    const mol = new T.Group(); root.add(mol);
    const MN = 900, XR = 10, dot = new T.SphereGeometry(0.034, 8, 6);
    const mk = (color, opacity) => { const m = new T.InstancedMesh(dot, new T.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, depthWrite: opacity >= 1 }), MN); m.frustumCulled = false; mol.add(m); return m; };
    const mUp = mk(0x7dd3fc, 1), mLo = mk(0xfbbf24, 1), mFar = mk(0xcbd5e1, 0.16);
    // Moleküller kanadın çevresinde yoğun: çoğu kanat açıklığı içinde ve kanada yakın yükseklikte
    const mols = Array.from({ length: MN }, () => {
      const sy = Math.random() < 0.5 ? -1 : 1, sz = Math.random() < 0.5 ? -1 : 1;
      const z = Math.random() < 0.85 ? sz * (0.7 + Math.random() * 4.6) : sz * (5.3 + Math.random() * 1.5);
      return { x: (Math.random() * 2 - 1) * XR, y0: sy * Math.pow(Math.random(), 1.8) * 2.6 - 0.12, z };
    });

    /* Uzak bulutlar (paralaks) */
    const cloudMat = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 1, transparent: true, opacity: 0.18, flatShading: true, depthWrite: false });
    const clouds = Array.from({ length: 6 }, (_, i) => {
      const c = new T.Group();
      for (let j = 0; j < 4; j++) { const p = new T.Mesh(new T.IcosahedronGeometry(0.7 + Math.random() * 0.6, 1), cloudMat); p.position.set(j * 0.9, Math.random() * 0.4, Math.random() * 0.5); c.add(p); }
      c.position.set(-16 + i * 6.5, -5 + Math.random() * 11, -13 - Math.random() * 4);
      root.add(c); return c;
    });

    const W = 2.3;
    const tgt = { thrust: 75, aoa: 2, gamma: 0 }, cur = Object.assign({}, tgt);
    const m4 = new T.Matrix4(), q = new T.Quaternion(), sc = new T.Vector3(), Z = new T.Vector3(0, 0, 1), pos = new T.Vector3();
    const v = new T.Vector3(), n = new T.Vector3(), b = new T.Vector3(), o = new T.Vector3(), tip = new T.Vector3();
    const DOWN = new T.Vector3(0, -1, 0), back = new T.Vector3();
    const ZERO = new T.Vector3(), ABOVE = new T.Vector3(0, 0.6, 0);
    // Dikey okların etiketi ucunda, yatay okların etiketi okun ortasının üstünde (kenardan taşmasın)
    function put(k, origin, dir, len, off) {
      A[k].place(origin, dir, len);
      L[k].position.copy(tip.copy(origin).addScaledVector(dir, off ? len * 0.5 : len + 0.45)).add(off || ZERO);
    }

    function flow(dt) {
      const al = fm.cur.aoa * DEG, ca = Math.cos(al), sa = Math.sin(al), U = 2.2 + cur.thrust * 0.04;
      let nu = 0, nl = 0, nf = 0;
      for (let i = 0; i < MN; i++) {
        const p = mols[i], az = Math.abs(p.z);
        const e = clamp((az - 0.3) / 4.6, 0, 1), c = WING.c(e), k = c / CH;
        const w = az <= 4.9 ? 1 : Math.exp(-(az - 4.9) / 0.6);   // kanat ucundan uzaklaştıkça etki söner
        const xm = WING.xLE(e) - c / 2, ym = WING.y(e);
        const rx = xm * ca - ym * sa, ry = xm * sa + ym * ca;      // kesit merkezinin rüzgâr eksenindeki yeri
        const h = (p.y0 - ry) / k, xs = (rx - p.x) / k;           // kesit birimlerinde yükseklik ve veter konumu
        const sf = 1 + (fm.speedAt(xs, h) - 1) * w;
        p.x -= U * sf * dt; if (p.x < -XR) p.x += 2 * XR;
        const F0 = fm.F(xs, h);
        let y = p.y0 + k * w * (F0 - h), z = p.z;
        const slope = -w * (fm.F(xs + 0.05, h) - fm.F(xs - 0.05, h)) / 0.1;
        const rr = Math.hypot(y, z); if (rr < 0.8) { const f = 0.8 / (rr || 1); y *= f; z *= f; } // gövdenin etrafından dolaş
        q.setFromAxisAngle(Z, Math.atan(slope)); sc.set(0.9 + 1.3 * sf, 1, 1);
        m4.compose(pos.set(p.x, y, z), q, sc);
        if (w < 0.25 || Math.abs(p.y0 - ry) > 1.7) mFar.setMatrixAt(nf++, m4);
        else if (h > 0) mUp.setMatrixAt(nu++, m4); else mLo.setMatrixAt(nl++, m4);
      }
      [[mUp, nu], [mLo, nl], [mFar, nf]].forEach(([m, c]) => { m.count = c; m.instanceMatrix.needsUpdate = true; });
    }

    S.run((dt, t) => {
      if (tween) {
        const k = ease(clamp((performance.now() - tween.t0) / tween.dur, 0, 1));
        S.camera.position.lerpVectors(tween.fp, tween.tp, k); S.controls.target.lerpVectors(tween.ft, tween.tt, k);
        if (k >= 1) tween = null;
      }
      hint.visible = hintOn; hint.material.opacity = 0.6 + 0.4 * Math.sin(t * 3.2);
      fm.step(dt);
      ['thrust', 'aoa', 'gamma'].forEach(k => { cur[k] = approach(cur[k], tgt[k], k === 'gamma' ? 1.4 : 4, dt); });
      const g = cur.gamma * DEG, th = (cur.gamma + cur.aoa) * DEG;
      plane.rotation.z = th; plane.position.y = Math.sin(t * 1.1) * 0.06;
      mol.rotation.z = g; mol.position.y = plane.position.y;   // moleküller rüzgâr ekseninde (uçuş yolu)
      v.set(Math.cos(g), Math.sin(g), 0); n.set(-Math.sin(g), Math.cos(g), 0); b.set(Math.cos(th), Math.sin(th), 0);

      // Flap / slat: kesit görünümündeki açılarla aynı; açıkken hafif renkli parlar
      const fc = fm.cur;
      ac.movers.forEach(mv => {
        const flap = mv.kind === 'flap', deg = flap ? fc.flap : fc.slat, kf = flap ? fc.flap / 35 : fc.slat / 24;
        mv.grp.quaternion.setFromAxisAngle(mv.axis, (flap ? 1 : -1) * mv.s * deg * DEG);
        mv.grp.position.copy(mv.pivot).add(o.set(flap ? -0.18 * kf : 0.1 * kf, -0.05 * kf, 0));
      });
      ac.flapMat.emissiveIntensity = 0.45 * fc.flap / 35; ac.slatMat.emissiveIntensity = 0.45 * fc.slat / 24;

      const lift = W * clamp(1 + 0.05 * (cur.aoa - 2) + 0.006 * (cur.thrust - 75), 0.55, 1.6);
      const thrust = 2 * cur.thrust / 75;
      const drag = 2 * (0.6 + 0.4 * cur.thrust / 75) * (1 + 0.0025 * (cur.aoa - 2) * (cur.aoa - 2));
      const y0 = plane.position.y;
      put('lift', o.set(0, y0, 0).addScaledVector(n, 0.7), n, lift);
      put('weight', o.set(0, y0 - 0.7, 0), DOWN, W);
      put('thrust', o.set(0, y0, 0).addScaledVector(b, 4.6), b, thrust, ABOVE);
      put('drag', o.set(0, y0, 0).addScaledVector(b, -4.5), back.copy(v).negate(), drag, ABOVE);

      flow(dt);
      const speed = 5 + cur.thrust * 0.1;
      clouds.forEach(c => {
        c.position.addScaledVector(v, -speed * 0.25 * dt);
        if (c.position.x < -20) c.position.x += 39; if (c.position.y < -7) c.position.y += 14; if (c.position.y > 7) c.position.y -= 14;
      });
    });
    return {
      set(s) { tgt.thrust = s.thrust; tgt.aoa = s.aoa; tgt.gamma = s.mode === 'climb' ? 6 : s.mode === 'descent' ? -5 : 0; },
      zoomToWing, zoomBack
    };
  }

  /* =================== 2) BERNOULLI RÜZGÂR TÜNELİ (kanat kesiti) =================== */
  function extrude(pts, pivot, mat) {
    const geo = new T.ExtrudeGeometry(new T.Shape(pts.map(p => new T.Vector2(p[0] - pivot[0], p[1] - pivot[1]))),
      { depth: SPAN, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.02, bevelSegments: 3, curveSegments: 1 });
    geo.translate(0, 0, -SPAN / 2);
    return new T.Mesh(geo, mat);
  }

  function airfoil(wrap, fm) {
    const S = stage(wrap, { fov: 36, cam: new T.Vector3(-2.6, 1.1, 10.6), target: new T.Vector3(0.4, 0, 0), aspect: 1.68 });
    const envMap = skyEnv(S.renderer);
    const wing = new T.Group(); S.scene.add(wing);
    const mk = (color) => new T.MeshPhysicalMaterial({ color, roughness: 0.3, metalness: 0.3, clearcoat: 0.5, clearcoatRoughness: 0.2, envMap, envMapIntensity: 0.8 });
    const mMain = mk(0xd5dde8), mSlat = mk(0x38bdf8), mFlap = mk(0x10b981);
    const { P, flapPivot, sp0, cur, UPV, LOV } = fm;
    const slatG = new T.Group(), flapG = new T.Group();
    slatG.add(extrude(P.slat, sp0, mSlat)); flapG.add(extrude(P.flap, flapPivot, mFlap));
    wing.add(extrude(P.main, [0, 0], mMain), slatG, flapG);
    const slatLbl = label('SLAT', '#7dd3fc', 0.34), flapLbl = label('FLAP', '#6ee7b7', 0.34);
    slatLbl.position.set(-0.35, 0.45, SPAN / 2); flapLbl.position.set(0.55, -0.45, SPAN / 2);
    slatG.add(slatLbl); flapG.add(flapLbl);
    function apply() {
      wing.rotation.z = -cur.aoa * DEG;
      slatG.position.set(sp0[0] + cur.sdx, sp0[1] + cur.sdy, 0); slatG.rotation.z = cur.slat * DEG;
      flapG.position.set(flapPivot[0] + cur.fdx, flapPivot[1] + cur.fdy, 0); flapG.rotation.z = -cur.flap * DEG;
      slatLbl.material.opacity = clamp(cur.slat / 14, 0, 1); flapLbl.material.opacity = clamp(cur.flap / 13, 0, 1);
    }

    /* Basınç alanı: kanadın arkasındaki yarı saydam renk haritası (mavi = düşük, turuncu = yüksek basınç) */
    const PW = 13, PH = 6.4, CW = 208, CHh = 102;
    const pcv = document.createElement('canvas'); pcv.width = CW; pcv.height = CHh;
    const pctx = pcv.getContext('2d'), img = pctx.createImageData(CW, CHh);
    const ptex = new T.CanvasTexture(pcv); ptex.encoding = T.sRGBEncoding;
    const field = new T.Mesh(new T.PlaneGeometry(PW, PH), new T.MeshBasicMaterial({ map: ptex, transparent: true, depthWrite: false }));
    field.position.z = -SPAN / 2 - 0.25; S.scene.add(field);
    function paintField() {
      const d = img.data, XL = X0 + 0.45 * CH;
      for (let c = 0; c < CW; c++) {
        const x = -PW / 2 + (c + 0.5) / CW * PW, u = fm.env(UPV, x), l = fm.env(LOV, x);
        const bu = Math.exp(-Math.pow((x - fm.XC) / 1.5, 2)), bl = Math.exp(-Math.pow((x - XL) / 1.7, 2));
        for (let r = 0; r < CHh; r++) {
          const y = PH / 2 - (r + 0.5) / CHh * PH, i = (r * CW + c) * 4;
          let R = 0, G = 0, B = 0, A = 0;
          if (y >= u) { A = Math.min(1, 1.1 * fm.LF * bu * Math.exp(-(y - u) / 1.1)); R = 56; G = 189; B = 248; }
          else if (y <= l) { A = Math.min(1, 0.8 * fm.LF * bl * Math.exp(-(l - y) / 0.95)); R = 245; G = 158; B = 11; }
          d[i] = R; d[i + 1] = G; d[i + 2] = B; d[i + 3] = A * 235;
        }
      }
      pctx.putImageData(img, 0, 0); ptex.needsUpdate = true;
    }

    /* Akım çizgileri (ön yüzde, duman gibi) + akan hava molekülleri */
    const HS = [0.1, 0.3, 0.55, 0.85, 1.25, 1.75];
    const LINES = HS.concat(HS.map(h => -h));
    const NP = 150, LX0 = -6.5, LX1 = 6.5;
    const lineMatU = new T.LineBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.5 });
    const lineMatL = new T.LineBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.45 });
    const lines = LINES.map(h => {
      const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.BufferAttribute(new Float32Array(NP * 3), 3));
      const ln = new T.Line(geo, h > 0 ? lineMatU : lineMatL); ln.userData.h = h; S.scene.add(ln); return ln;
    });
    function layLines() {
      lines.forEach(ln => {
        const a = ln.geometry.attributes.position, h = ln.userData.h;
        for (let i = 0; i < NP; i++) { const x = LX0 + (LX1 - LX0) * i / (NP - 1); a.setXYZ(i, x, fm.F(x, h), SPAN / 2 + 0.05); }
        a.needsUpdate = true;
      });
    }
    const ZL = [-1.7, 0, 1.7], PER = 8;
    const parts = [];
    LINES.forEach((h, li) => ZL.forEach((z, zi) => { for (let k = 0; k < PER; k++) parts.push({ h, z, x: LX0 + (LX1 - LX0) * ((k + (zi * 0.37 + li * 0.13) % 1) / PER) }); }));
    const dotGeo = new T.SphereGeometry(0.032, 8, 6);
    const up = parts.filter(p => p.h > 0), lo = parts.filter(p => p.h < 0);
    const imU = new T.InstancedMesh(dotGeo, new T.MeshBasicMaterial({ color: 0x7dd3fc }), up.length);
    const imL = new T.InstancedMesh(dotGeo, new T.MeshBasicMaterial({ color: 0xfbbf24 }), lo.length);
    S.scene.add(imU, imL);

    /* Kuvvet okları ve etiketler */
    const liftA = arrow(0x10b981), dragA = arrow(0xf59e0b);
    const liftL = label('TAŞIMA ↑', '#34d399', 0.5), dragL = label('SÜRÜKLENME', '#fbbf24', 0.42);
    S.scene.add(liftA, dragA, liftL, dragL);
    const lowL = label('HIZLI AKIŞ · DÜŞÜK BASINÇ (P↓)', '#7dd3fc', 0.46), highL = label('YAVAŞ AKIŞ · YÜKSEK BASINÇ (P↑)', '#fcd34d', 0.46);
    lowL.position.set(2.6, 2.1, -SPAN / 2); highL.position.set(-2.4, -1.95, -SPAN / 2);
    S.scene.add(lowL, highL);
    const o3 = new T.Vector3(), PX = new T.Vector3(1, 0, 0);

    const m4 = new T.Matrix4(), q = new T.Quaternion(), sc = new T.Vector3(), pos = new T.Vector3(), Z = new T.Vector3(0, 0, 1);
    function flow(im, list, dt) {
      list.forEach((p, i) => {
        const s = fm.speedAt(p.x, p.h);
        p.x += 1.7 * s * dt; if (p.x > LX1) p.x -= LX1 - LX0;
        const y = fm.F(p.x, p.h), slope = (fm.F(p.x + 0.05, p.h) - fm.F(p.x - 0.05, p.h)) / 0.1;
        q.setFromAxisAngle(Z, Math.atan(slope)); sc.set(1.4 + 1.6 * s, 1, 1);
        im.setMatrixAt(i, m4.compose(pos.set(p.x, y, p.z), q, sc));
      });
      im.instanceMatrix.needsUpdate = true;
    }
    let seen = -1;
    S.run(dt => {
      fm.step(dt);
      if (seen !== fm.version) {
        seen = fm.version; apply(); layLines(); paintField();
        const xl = fm.XC + 0.2, top = fm.env(UPV, xl);
        liftA.place(o3.set(xl, top + 0.15, 0), UP, 0.9 + 0.75 * fm.LF); liftL.position.set(xl, top + 0.15 + 0.9 + 0.75 * fm.LF + 0.4, 0);
        const xt = fm.xMax() + 0.3, mid = fm.env(UPV, xt);
        dragA.place(o3.set(xt, mid, 0), PX, 0.5 + 1.1 * cur.drag); dragL.position.set(xt + 0.5 + 1.1 * cur.drag + 0.95, mid + 0.25, 0);
      }
      flow(imU, up, dt); flow(imL, lo, dt);
    });
    // Gölgelendiricileri önceden derle: ilk açılışta takılma olmasın
    return { compile: () => S.renderer.compile(S.scene, new T.PerspectiveCamera()) };
  }

  /* =================== BİRLEŞİK MODÜL: uçak ↔ kanat kesiti (aynı kutuda yakınlaşma) =================== */
  function flight(wrap, opts) {
    opts = opts || {};
    const planeL = wrap.querySelector('[data-layer="plane"]'), wingL = wrap.querySelector('[data-layer="wing"]');
    const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
    const fm = flowModel();
    let wing = null, view = 'plane', busy = false;
    const plane = forces(planeL, { onWingTap: () => api.view('wing') }, fm);
    function ensureWing() { if (!wing) { wing = airfoil(wingL, fm); wing.compile(); } }
    // Kesit sahnesini boşta kur (gizliyken): kanada ilk dokunuşta bekleme olmasın
    (window.requestIdleCallback || setTimeout)(() => { if (!wing) { const h = wingL.hidden; wingL.hidden = false; ensureWing(); wingL.hidden = h; } }, { timeout: 4000 });
    const api = {
      set(s) { plane.set(s); fm.set(s); },
      setMode(m, instant) { fm.setMode(m, instant); },
      current: () => view,
      view(v) {
        if (v === view || busy) return;
        busy = true; if (opts.onView) opts.onView(v);
        const D = reduced() ? 0 : 650;
        const done = () => { view = v; busy = false; };
        if (v === 'wing') {
          wingL.hidden = false; ensureWing();
          plane.zoomToWing(D);
          requestAnimationFrame(() => wrap.classList.add('show-wing'));
          setTimeout(() => { planeL.hidden = true; done(); }, D);
        } else {
          planeL.hidden = false; plane.zoomBack(D);
          wrap.classList.remove('show-wing');
          setTimeout(() => { wingL.hidden = true; done(); }, D ? 500 : 0);
        }
      }
    };
    return api;
  }

  window.Aero3D = { flight, airliner, skyEnv }; // airliner + skyEnv: kokpitteki "Dışarıdan Görünüm" de aynı modeli kullanır
})();
