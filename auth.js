/* Havacılık Hakkında — Firebase katmanı (Giriş/Kayıt, Google, Profil, Haber ve Olay veritabanı)
   index.html bu dosyayı <script type="module"> olarak yükler ve şu iki köprüyü kullanır:
     window.HH            → bu dosyanın dışa verdiği işlevler
     window.onHHAuth      → oturum değişince index.html'deki işlev çağrılır
     window.setRemoteNews / setRemoteHistory → veritabanındaki içerik değişince çağrılır
   Fotoğraflar küçültülüp Firestore'a "data URL" olarak yazılır; Firebase Storage (ücretli plan) gerekmez. */

(async function () {
'use strict';
/* Firebase web yapılandırması (Firebase Console → Proje ayarları → Genel → Web uygulaması).
   Web API anahtarı tarayıcıda görünmek üzere tasarlanmıştır; güvenlik firestore.rules ve
   Authentication → Authorized domains ile sağlanır. measurementId duruyor ama Analytics yüklenmiyor
   (KVKK: izinsiz ölçüm yapılmaz). */
const firebaseConfig = {
  apiKey: 'AIzaSyDkf5R7R8yDV4th51q3VXD90AHg2fPJbXY',
  authDomain: 'havacilik-hakkinda.firebaseapp.com',
  projectId: 'havacilik-hakkinda',
  storageBucket: 'havacilik-hakkinda.firebasestorage.app',
  messagingSenderId: '585307790295',
  appId: '1:585307790295:web:d1b0eb049c43a6ddc38992',
  measurementId: 'G-7BXJGRY1J4'
};

const configured = !/BURAYA/.test(firebaseConfig.apiKey);

const ERRORS = {
  'auth/invalid-email': 'E-posta adresi geçersiz.',
  'auth/missing-password': 'Şifre girin.',
  'auth/weak-password': 'Şifre en az 6 karakter olmalı.',
  'auth/email-already-in-use': 'Bu e-posta ile zaten bir hesap var. Giriş yapmayı deneyin.',
  'auth/invalid-credential': 'E-posta veya şifre hatalı.',
  'auth/user-not-found': 'E-posta veya şifre hatalı.',
  'auth/wrong-password': 'E-posta veya şifre hatalı.',
  'auth/too-many-requests': 'Çok fazla deneme yapıldı. Lütfen biraz bekleyip tekrar deneyin.',
  'auth/network-request-failed': 'Ağ hatası. İnternet bağlantınızı kontrol edin.',
  'auth/popup-closed-by-user': 'Google penceresi kapatıldı.',
  'auth/cancelled-popup-request': 'Google penceresi kapatıldı.',
  'auth/popup-blocked': 'Tarayıcı açılır pencereyi engelledi. Bu site için izin verip tekrar deneyin.',
  'auth/unauthorized-domain': 'Bu alan adı Firebase\'de yetkili değil (Authentication → Settings → Authorized domains).',
  'auth/operation-not-allowed': 'Bu giriş yöntemi Firebase\'de henüz etkinleştirilmemiş.',
  'auth/api-key-not-valid.-please-pass-a-valid-api-key.': 'Firebase API anahtarı geçersiz.',
  'permission-denied': 'Bu işlem için yetkin yok (Firestore kuralları).'
};
const fail = e => { const err = new Error(ERRORS[e.code] || e.message || 'Beklenmeyen bir hata oluştu.'); err.code = e.code; throw err; };
const ADMIN_ONLY = 'Bu işlem için yetkin yok.'; // üyeye yönetici rolünün varlığını hissettirmeyen genel mesaj
const notReady = () => { throw new Error('Firebase henüz yapılandırılmadı: auth.js içindeki apiKey değerini ekleyin.'); };

if (!configured) {
  /* ===== YEREL DEMO MODU (apiKey yokken) =====
     Hesaplar ve içerik yalnızca BU tarayıcının localStorage'ında tutulur; kimseyle paylaşılmaz.
     apiKey eklendiği anda bu blok hiç çalışmaz ve gerçek Firebase devreye girer. */
  const S = window.HHState;
  const DEMO = { email: 'admin@demo.local', password: 'Admin2026!' };
  const LS = {
    get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { throw new Error('Tarayıcı depolaması doldu (görseller büyük olabilir).'); } }
  };
  const sha = async t => {
    try { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('hh:' + t)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''); }
    catch (e) { return 'p:' + btoa(unescape(encodeURIComponent(t))); }
  };
  const norm = e => String(e || '').trim().toLowerCase();
  const users = () => LS.get('hh_local_users', {});
  const emptyProfile = (first, last, role) => ({ firstName: first || '', lastName: last || '', photo: '', phone: '', city: '', title: '', bio: '', role: role || 'user' });
  const toUser = u => ({ uid: u.uid, email: u.email, displayName: ((u.profile.firstName || '') + ' ' + (u.profile.lastName || '')).trim(), photoURL: null });
  const setSession = u => {
    S.user = u ? toUser(u) : null; S.profile = u ? u.profile : null; S.authReady = true;
    LS.set('hh_local_session', u ? u.email : null);
    window.onHHAuth && window.onHHAuth(S.user, S.profile);
  };
  const needUser = () => { if (!S.user) throw new Error('Önce giriş yapmalısın.'); };
  const needAdmin = () => { needUser(); if (!S.profile || S.profile.role !== 'admin') throw new Error(ADMIN_ONLY); };
  const authorOf = () => ({ authorId: S.user.uid, authorName: S.profile.firstName || S.user.email.split('@')[0], authorSurname: S.profile.lastName || '', authorPhoto: S.profile.photo || '' });
  const publish = () => {
    const sorted = k => LS.get(k, []).slice().sort((a, b) => b.ts - a.ts);
    window.setRemoteNews && window.setRemoteNews(sorted('hh_local_news'));
    window.setRemoteHistory && window.setRemoteHistory(sorted('hh_local_history'));
  };
  const add = (key, item) => { needUser(); const list = LS.get(key, []); list.push(Object.assign({ id: 'l' + Date.now() + Math.random().toString(36).slice(2, 6), ts: Date.now(), remote: true }, item, authorOf())); LS.set(key, list); publish(); };
  const noGoogle = () => { throw new Error('Google girişi için Firebase bağlanmalı. Şimdilik e-posta ile devam et.'); };

  window.HH = {
    configured: false, local: true, demoEmail: DEMO.email, demoPassword: DEMO.password,
    async login(email, pw) {
      const u = users()[norm(email)];
      if (!u || u.hash !== await sha(pw)) throw new Error('E-posta veya şifre hatalı.');
      setSession(u);
    },
    async register(email, pw, first, last) {
      const k = norm(email), all = users();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(k)) throw new Error('E-posta adresi geçersiz.');
      if (String(pw).length < 6) throw new Error('Şifre en az 6 karakter olmalı.');
      if (all[k]) throw new Error('Bu e-posta ile zaten bir hesap var. Giriş yapmayı deneyin.');
      all[k] = { uid: 'l-' + Date.now().toString(36), email: k, hash: await sha(pw), profile: emptyProfile(first, last, 'user') };
      LS.set('hh_local_users', all); setSession(all[k]);
    },
    google: noGoogle,
    async logout() { setSession(null); },
    async resetPassword() { throw new Error('Şifre sıfırlama demo modunda yok. Firebase bağlanınca çalışır.'); },
    async saveProfile(d) {
      needUser(); const all = users(), u = all[S.user.email]; if (!u) throw new Error('Hesap bulunamadı.');
      Object.assign(u.profile, { firstName: d.firstName, lastName: d.lastName, phone: d.phone, city: d.city, title: d.title, bio: d.bio, photo: d.photo });
      LS.set('hh_local_users', all); setSession(u);
    },
    addNews: async item => { needAdmin(); return add('hh_local_news', item); },
    addEvent: async item => { needAdmin(); return add('hh_local_history', item); },
    async remove(col, id) {
      needUser(); const key = col === 'news' ? 'hh_local_news' : 'hh_local_history', list = LS.get(key, []), it = list.find(x => x.id === id);
      if (!it) return;
      if (S.profile.role !== 'admin') throw new Error(ADMIN_ONLY);
      LS.set(key, list.filter(x => x.id !== id)); publish();
    }
  };

  (async () => {
    const all = users(), k = norm(DEMO.email);
    if (!all[k]) { all[k] = { uid: 'local-admin', email: k, hash: await sha(DEMO.password), profile: emptyProfile('Demo', 'Yönetici', 'admin') }; LS.set('hh_local_users', all); }
    const cur = LS.get('hh_local_session', null);
    const u = cur && users()[cur];
    S.user = u ? toUser(u) : null; S.profile = u ? u.profile : null; S.authReady = true;
    window.onHHAuth && window.onHHAuth(S.user, S.profile);
    publish();
  })();
} else {
  // Firebase yalnızca apiKey varken yüklenir (demo modu internetsiz de çalışsın)
  const V = 'https://www.gstatic.com/firebasejs/10.12.2/';
  const { initializeApp } = await import(V + 'firebase-app.js');
  const { getAuth, onAuthStateChanged, createUserWithEmailAndPassword, signInWithEmailAndPassword, signInWithPopup, GoogleAuthProvider, signOut, updateProfile, sendPasswordResetEmail } = await import(V + 'firebase-auth.js');
  const { getFirestore, doc, getDoc, setDoc, collection, addDoc, deleteDoc, onSnapshot, query, orderBy, limit, serverTimestamp } = await import(V + 'firebase-firestore.js');
  const app = initializeApp(firebaseConfig);
  const auth = getAuth(app);
  const db = getFirestore(app);
  const S = window.HHState;

  const splitName = full => { const p = (full || '').trim().split(/\s+/); return [p.slice(0, -1).join(' ') || p[0] || '', p.length > 1 ? p[p.length - 1] : '']; };

  // Yönetici mi: admins/{uid} belgesi var mı (kurallar gereği herkes yalnızca kendi belgesini sorabilir)
  async function isAdminUid(uid) { try { return (await getDoc(doc(db, 'admins', uid))).exists(); } catch (e) { return false; } }
  async function ensureProfile(user, extra) {
    const ref = doc(db, 'users', user.uid);
    const snap = await getDoc(ref);
    if (snap.exists()) return snap.data();
    const [first, last] = splitName(user.displayName);
    // Profilde rol alanı yok: yöneticiler ayrı ve yalnızca konsoldan yazılabilen "admins" koleksiyonunda tutulur
    const data = Object.assign({ firstName: first, lastName: last, photo: '', phone: '', city: '', title: '', bio: '', createdAt: serverTimestamp() }, extra || {});
    await setDoc(ref, data);
    return data;
  }

  onAuthStateChanged(auth, async user => {
    S.user = user ? { uid: user.uid, email: user.email, displayName: user.displayName, photoURL: user.photoURL } : null;
    S.profile = null;
    if (user) {
      try { S.profile = await ensureProfile(user); } catch (e) { console.warn('Profil okunamadı', e); }
      S.profile = Object.assign({}, S.profile, { role: (await isAdminUid(user.uid)) ? 'admin' : 'user' }); // rol yalnızca bellekte; profile yazılmaz
    }
    S.authReady = true;
    window.onHHAuth && window.onHHAuth(S.user, S.profile);
  });

  const authorOf = () => {
    const p = S.profile || {}, u = S.user || {};
    const [f, l] = splitName(u.displayName);
    const first = p.firstName || f || (u.email || '').split('@')[0] || 'Üye';
    return { authorId: u.uid, authorName: first, authorSurname: p.lastName || l || '', authorPhoto: p.photo || u.photoURL || '' };
  };
  const needUser = () => { if (!S.user) throw new Error('Önce giriş yapmalısın.'); };

  // İstemci kontrolü yalnızca anlaşılır hata içindir; asıl engel firestore.rules'taki isAdmin()
  const needAdmin = () => { needUser(); if (!S.profile || S.profile.role !== 'admin') throw new Error(ADMIN_ONLY); };
  async function createDoc(col, item) {
    needAdmin();
    try { await addDoc(collection(db, col), Object.assign({}, item, authorOf(), { createdAt: serverTimestamp() })); } catch (e) { fail(e); }
  }

  window.HH = {
    configured: true,
    async login(email, pw) { try { await signInWithEmailAndPassword(auth, email, pw); } catch (e) { fail(e); } },
    async register(email, pw, first, last) {
      try {
        const cred = await createUserWithEmailAndPassword(auth, email, pw);
        await updateProfile(cred.user, { displayName: (first + ' ' + last).trim() });
        await ensureProfile(cred.user, { firstName: first, lastName: last });
        S.profile = Object.assign({}, (await getDoc(doc(db, 'users', cred.user.uid))).data(), { role: 'user' });
        S.user = { uid: cred.user.uid, email: cred.user.email, displayName: cred.user.displayName, photoURL: null };
        window.onHHAuth && window.onHHAuth(S.user, S.profile);
      } catch (e) { fail(e); }
    },
    async google() { try { await signInWithPopup(auth, new GoogleAuthProvider()); } catch (e) { fail(e); } },
    async logout() { await signOut(auth); },
    async resetPassword(email) { try { await sendPasswordResetEmail(auth, email); } catch (e) { fail(e); } },
    async saveProfile(data) {
      needUser();
      try {
        const clean = { firstName: data.firstName, lastName: data.lastName, phone: data.phone, city: data.city, title: data.title, bio: data.bio, photo: data.photo, updatedAt: serverTimestamp() };
        await setDoc(doc(db, 'users', S.user.uid), clean, { merge: true });
        S.profile = Object.assign({}, S.profile, clean);
        window.onHHAuth && window.onHHAuth(S.user, S.profile);
      } catch (e) { fail(e); }
    },
    addNews: item => createDoc('news', item),
    addEvent: item => createDoc('history', item),
    async remove(col, id) { needAdmin(); try { await deleteDoc(doc(db, col, id)); } catch (e) { fail(e); } }
  };

  const toItem = d => { const x = d.data(); const t = x.createdAt && x.createdAt.toMillis ? x.createdAt.toMillis() : Date.now(); return Object.assign({ id: d.id, ts: t, remote: true }, x, { createdAt: undefined }); };
  const watch = (col, cb) => onSnapshot(query(collection(db, col), orderBy('createdAt', 'desc'), limit(80)),
    snap => cb(snap.docs.map(toItem)), err => console.warn(col + ' okunamadı:', err.code));
  watch('news', list => window.setRemoteNews && window.setRemoteNews(list));
  watch('history', list => window.setRemoteHistory && window.setRemoteHistory(list));
}
})().catch(e => console.error('auth.js', e));
