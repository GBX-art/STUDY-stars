// Study Stars - online accounts (Firebase). Loaded by index.html as a module.
// If this file or Firebase can't load, the app keeps working offline.
const SS = window.SS;
const V = '10.12.2', B = `https://www.gstatic.com/firebasejs/${V}/`;
const cfg = {
  apiKey: "AIzaSyBtKXJH3HVfrxasCJN8_d5dTRgdtbjy0P4",
  authDomain: "study-stars-cb78f.firebaseapp.com",
  projectId: "study-stars-cb78f",
  storageBucket: "study-stars-cb78f.firebasestorage.app",
  messagingSenderId: "194416058619",
  appId: "1:194416058619:web:d0acf8005ea5003c8f105e"
};

let App, A, F;
try {
  [App, A, F] = await Promise.all(['app', 'auth', 'firestore'].map(n => import(`${B}firebase-${n}.js`)));
} catch (e) { SS.failed(); throw e; }

const app = App.initializeApp(cfg);
const auth = A.getAuth(app);
let db;
try { db = F.initializeFirestore(app, { localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }) }); }
catch (e) { db = F.getFirestore(app); }

const MRATE = [5, 10, 20, 35, 50], DAY = 86400000;
let unsubs = [], pendingName = '', myBoard = null, bref = null, kref = null, myK = null, kMade = false;

// Shape a session/red star exactly the way the security rules expect.
function clean(x, src) {
  const label = String(x.label || '').slice(0, 60), end = Math.round(x.end);
  if (x.kind === 'r') return { id: String(x.id), kind: 'r', end, label, src };
  const min = Math.min(240, Math.max(1, Math.round(x.min || 1)));
  return { id: String(x.id), kind: 's', mode: x.mode === 'check' ? 'check' : 'timer', start: end - min * 60000, end, min, label, src };
}
const sref = (uid, id) => F.doc(db, 'users', uid, 'sessions', String(id));

// First sign-in: create the profile and bring in stars from offline use.
async function ensureUser(u) {
  const ref = F.doc(db, 'users', u.uid);
  const s = await F.getDoc(ref);
  if (s.exists()) return { data: s.data(), fresh: 0 };
  const name = (pendingName || u.displayName || (u.email || 'Student').split('@')[0]).trim().slice(0, 30) || 'Student';
  const photo = (u.photoURL || '').length <= 150000 ? (u.photoURL || '') : '';
  const local = SS.offline();
  await F.setDoc(ref, { name, photo, created: F.serverTimestamp(), imported: local.length });
  let moved = 0;
  try {
    for (let i = 0; i < local.length; i += 400) {
      const b = F.writeBatch(db);
      local.slice(i, i + 400).forEach(x => b.set(sref(u.uid, x.id), clean(x, 'import')));
      await b.commit(); moved += Math.min(400, local.length - i);
    }
    if (moved) SS.clearOffline();
  } catch (e) { SS.note('Some offline stars could not be moved to your account (' + (e.code || e.message) + ').'); }
  return { data: { name, photo }, fresh: moved };
}

window.SScloud = {
  google: async () => {
    try { return await A.signInWithPopup(auth, new A.GoogleAuthProvider()); }
    catch (e) { if (e.code === 'auth/popup-blocked') return A.signInWithRedirect(auth, new A.GoogleAuthProvider()); throw e; }
  },
  emailIn: (e, p) => A.signInWithEmailAndPassword(auth, e, p),
  emailUp: async (e, p, n) => {
    pendingName = n;
    const c = await A.createUserWithEmailAndPassword(auth, e, p);
    try { await A.updateProfile(c.user, { displayName: n }); } catch (x) {}
    return c;
  },
  reset: e => A.sendPasswordResetEmail(auth, e),
  out: () => A.signOut(auth),
  saveProfile: async (name, photo) => {
    const uid = auth.currentUser.uid, b = F.writeBatch(db);
    b.set(F.doc(db, 'users', uid), { name, photo }, { merge: true });
    if (myBoard) b.update(F.doc(db, 'board', uid), { name, photo: photo.length <= 60000 ? photo : '' });
    return b.commit();
  },
  // Kingdom. The security rules check every price, level and conversion.
  // Bank: base = where this exchange starts (after any expired stars), worked out by the app.
  convert: (base, n) => F.updateDoc(kref, { aca: myK.aca + n * 10, conv: base + n }),
  build: (k, type, price) => type !== 'miner'
    ? F.updateDoc(kref, new F.FieldPath('b', k), [type, 0], 'aca', myK.aca - price, 'op', k)
    : F.updateDoc(kref, new F.FieldPath('b', k), [type, 0], 'aca', myK.aca - price, 'op', k,
        'mc', (myK.mc || 0) + 1, 'mr', (myK.mr || 0) + MRATE[0], ...(myK.ml ? [] : ['ml', F.serverTimestamp()])),
  upgrade: (k, price) => myK.b[k][0] !== 'miner'
    ? F.updateDoc(kref, new F.FieldPath('b', k), [myK.b[k][0], myK.b[k][1] + 1], 'aca', myK.aca - price, 'op', k)
    : F.updateDoc(kref, new F.FieldPath('b', k), [myK.b[k][0], myK.b[k][1] + 1], 'aca', myK.aca - price, 'op', k,
        'mr', myK.mr - MRATE[myK.b[k][1]] + MRATE[myK.b[k][1] + 1]),
  move: (a, k) => F.updateDoc(kref, new F.FieldPath('b', a), F.deleteField(), new F.FieldPath('b', k), myK.b[a], 'op', a + '>' + k),
  demolish: a => myK.b[a][0] !== 'miner'
    ? F.updateDoc(kref, new F.FieldPath('b', a), F.deleteField(), 'op', 'rm>' + a)
    : F.updateDoc(kref, new F.FieldPath('b', a), F.deleteField(), 'op', 'rm>' + a, 'mc', myK.mc - 1, 'mr', myK.mr - MRATE[myK.b[a][1]]),
  // Collect whole days of mined Aca.
  claim: days => F.updateDoc(kref, { aca: myK.aca + (myK.mr || 0) * days, ml: F.Timestamp.fromMillis(myK.ml.toMillis() + days * 86400000) }),
  // Delete the account: confirm identity, remove all of the user's data, then the sign-in itself.
  deleteAccount: async pw => {
    const u = auth.currentUser; if (!u) throw new Error('Not signed in');
    if (u.providerData.some(p => p.providerId === 'google.com')) await A.reauthenticateWithPopup(u, new A.GoogleAuthProvider());
    else await A.reauthenticateWithCredential(u, A.EmailAuthProvider.credential(u.email, pw));
    unsubs.forEach(f => f()); unsubs = [];
    const uid = u.uid;
    await F.deleteDoc(F.doc(db, 'board', uid));            // leaderboard entry first
    const ss = await F.getDocs(F.collection(db, 'users', uid, 'sessions'));
    for (let i = 0; i < ss.docs.length; i += 400) { const b = F.writeBatch(db); ss.docs.slice(i, i + 400).forEach(d => b.delete(d.ref)); await b.commit(); }
    await F.deleteDoc(F.doc(db, 'kingdom', uid));
    const mine = await F.getDocs(F.query(F.collection(db, 'posts'), F.where('uid', '==', uid)));
    for (const d of mine.docs) await window.SScloud.deletePost(d.id);
    await F.deleteDoc(F.doc(db, 'users', uid));
    await A.deleteUser(u);
    return uid;
  },
  // ---------- Social ----------
  feed: (n, cb, err) => F.onSnapshot(F.query(F.collection(db, 'posts'), F.orderBy('created', 'desc'), F.limit(n)),
    s => cb(s.docs.map(d => Object.assign({ id: d.id }, d.data({ serverTimestamps: 'estimate' })))), err),
  createPost: (text, img) => F.addDoc(F.collection(db, 'posts'),
    { uid: auth.currentUser.uid, text, img, created: F.serverTimestamp(), rx: {}, cm: {}, lc: '' }),
  deletePost: async pid => {
    const cs = await F.getDocs(F.collection(db, 'posts', pid, 'comments'));
    for (let i = 0; i < cs.docs.length; i += 400) { const b = F.writeBatch(db); cs.docs.slice(i, i + 400).forEach(d => b.delete(d.ref)); await b.commit(); }
    await F.deleteDoc(F.doc(db, 'posts', pid));
  },
  react: (pid, t) => F.updateDoc(F.doc(db, 'posts', pid), new F.FieldPath('rx', auth.currentUser.uid), t || F.deleteField()),
  comments: (pid, cb, err) => F.onSnapshot(F.query(F.collection(db, 'posts', pid, 'comments'), F.orderBy('created', 'asc'), F.limit(200)),
    s => cb(s.docs.map(d => Object.assign({ id: d.id }, d.data({ serverTimestamps: 'estimate' })))), err),
  addComment: async (pid, text) => {
    const uid = auth.currentUser.uid, cr = F.doc(F.collection(db, 'posts', pid, 'comments')), b = F.writeBatch(db);
    b.set(cr, { uid, text, created: F.serverTimestamp() });
    b.update(F.doc(db, 'posts', pid), new F.FieldPath('cm', cr.id), uid, 'lc', cr.id);
    await b.commit();
  },
  delComment: async (pid, cid) => {
    const b = F.writeBatch(db);
    b.delete(F.doc(db, 'posts', pid, 'comments', cid));
    b.update(F.doc(db, 'posts', pid), new F.FieldPath('cm', cid), F.deleteField(), 'lc', cid);
    await b.commit();
  },
  // ---------- Admin ----------
  ban: (uid, reason) => F.setDoc(F.doc(db, 'bans', uid), { by: auth.currentUser.uid, at: F.serverTimestamp(), reason: String(reason || '').slice(0, 200) }),
  unban: uid => F.deleteDoc(F.doc(db, 'bans', uid)),
  // Remove a user: ban them, then delete their posts, leaderboard entry, sessions, kingdom and profile.
  removeUser: async uid => {
    try { await window.SScloud.ban(uid, 'Removed by admin'); } catch (e) { /* already banned */ }
    const ps = await F.getDocs(F.query(F.collection(db, 'posts'), F.where('uid', '==', uid)));
    for (const d of ps.docs) await window.SScloud.deletePost(d.id);
    await F.deleteDoc(F.doc(db, 'board', uid));
    const ss = await F.getDocs(F.collection(db, 'users', uid, 'sessions'));
    for (let i = 0; i < ss.docs.length; i += 400) { const b = F.writeBatch(db); ss.docs.slice(i, i + 400).forEach(d => b.delete(d.ref)); await b.commit(); }
    await F.deleteDoc(F.doc(db, 'kingdom', uid));
    await F.deleteDoc(F.doc(db, 'users', uid));
  },
  postNotice: (title, body, link) => F.addDoc(F.collection(db, 'notices'), { title, body, link, at: F.serverTimestamp(), by: auth.currentUser.uid }),
  delNotice: id => F.deleteDoc(F.doc(db, 'notices', id)),
  visit: async uid => { const s = await F.getDoc(F.doc(db, 'kingdom', uid)); return s.exists() ? s.data() : { aca: 0, conv: 0, b: {} }; }
};

// Leaderboard entry for this user. `imp` = stars from before joining (count for level only).
async function ensureBoard(uid, prof, docs) {
  const s = await F.getDoc(bref);
  if (s.exists()) return;
  const imp = Math.round(docs.filter(x => x.kind !== 'r').reduce((a, x) => a + (+x.min || 0), 0));
  await F.setDoc(bref, { name: prof.name, photo: (prof.photo || '').length <= 60000 ? (prof.photo || '') : '',
    min: 0, hours: {}, imp, lastEnd: Date.now(), last: '', days: [], win: 0, impAt: F.serverTimestamp(), cur: { d: 0, m: 0 } });
}
let pruned = false;
// The leaderboard fields that change when a session of `add` new minutes is counted.
function boardAdd(c, add) {
  const k = String(Math.floor(c.end / 3600000)), dk = Math.floor(c.end / DAY), cur = myBoard.cur;
  const L = Array.isArray(myBoard.days) ? myBoard.days : [];
  const same = cur && cur.d === dk;
  const days = same ? L : (cur && cur.m > 0 ? L.concat([cur]) : L);
  return [new F.FieldPath('hours', k), ((myBoard.hours || {})[k] || 0) + add,
    'min', (myBoard.min || 0) + add, 'lastEnd', c.end, 'last', c.id, 'days', days,
    'cur', { d: dk, m: same ? cur.m + add : add }, 'win', (myBoard.win || 0) + add];
}
const addOf = c => c.start >= myBoard.lastEnd ? c.min : Math.floor((c.end - myBoard.lastEnd) / 60000);
// Count sessions that were saved but missed by the leaderboard (oldest first, one at a time).
let lastDocs = [], pushing = 0;
async function catchUp() {
  if (!myBoard || !Array.isArray(myBoard.days) || pushing) return false;
  const s = lastDocs.filter(x => x.kind === 's' && x.src === 'online' && x.end > myBoard.lastEnd && x.end < Date.now() - 180000).sort((a, b) => a.end - b.end)[0];
  if (!s) return false;
  const add = addOf(s);
  if (add <= 0) return false;
  await F.updateDoc(bref, ...boardAdd(s, add));
  SS.lb(`+${add} min from an earlier session added to the leaderboard.`, 1);
  return true;
}
// Keep the 100-day window up to date: upgrade old entries once, then drop days older than 100 days.
let tidying = false;
async function tidyDays() {
  if (tidying || !myBoard) return;
  const today = Math.floor(Date.now() / DAY);
  tidying = true;
  try {
    if (!Array.isArray(myBoard.days)) {
      await F.updateDoc(bref, { days: [], cur: { d: today, m: myBoard.min || 0 }, win: myBoard.min || 0, impAt: F.serverTimestamp() });
    } else if (myBoard.days.length && myBoard.days[0].d <= today - 100) {
      await F.updateDoc(bref, { days: myBoard.days.slice(1), win: (myBoard.win || 0) - myBoard.days[0].m });
    } else if (myBoard.cur && myBoard.cur.m > 0 && myBoard.cur.d <= today - 100) {
      await F.updateDoc(bref, { cur: { d: myBoard.cur.d, m: 0 }, win: (myBoard.win || 0) - myBoard.cur.m });
    } else if (await catchUp()) {}
    else { tidying = false; return; }
    tidying = false; setTimeout(tidyDays, 400); return;
  } catch (e) { SS.note('Couldn’t update your 100-day stars (' + (e.code || e.message) + ').'); }
  tidying = false;
}
function pruneHours() {
  if (pruned || !myBoard || !myBoard.hours) return;
  const cut = Math.floor(Date.now() / 3600000) - 200, keep = {};
  let drop = false;
  for (const k in myBoard.hours) { if (+k >= cut) keep[k] = myBoard.hours[k]; else drop = true; }
  pruned = true;
  if (drop) F.updateDoc(bref, { hours: keep }).catch(() => {});
}
SS.ready();

A.onAuthStateChanged(auth, async u => {
  unsubs.forEach(f => f()); unsubs = []; myBoard = null; pruned = false; myK = null; kMade = false;
  if (!u) { SS.signedOut(); return; }
  bref = F.doc(db, 'board', u.uid); kref = F.doc(db, 'kingdom', u.uid);
  try {
    const { data, fresh } = await ensureUser(u);
    pendingName = '';
    SS.store.push = async x => { pushing++; try { await pushOne(x); } finally { pushing--; } };
    const pushOne = async x => {
      const c = clean(x, 'online'), r = sref(u.uid, x.id);
      if (c.kind === 's') {
        if (!myBoard) SS.lb('Saved, but your leaderboard entry wasn’t ready, so this session wasn’t counted. Reload the app.', 0);
        else {
          // Minutes not already counted (a session that overlaps the last counted one adds only its new part).
          const add = addOf(c);
          if (add <= 0) SS.lb('Saved, but this time was already counted on the leaderboard.', 0);
          else {
            const b = F.writeBatch(db);
            b.set(r, c);
            b.update(bref, ...boardAdd(c, add));
            try { await b.commit(); SS.lb(`+${add} min added to the leaderboard.`, 1); return; }
            catch (e) { SS.lb('Saved, but it couldn’t be counted on the leaderboard (' + (e.code || e.message) + '). Please send Claude a screenshot of this.', 0); }
          }
        }
      }
      try { await F.setDoc(r, c); }
      catch (e) { SS.note('Couldn’t save that to your account (' + e.code + '). Check your internet.'); }
    };
    SS.store.del = id => F.deleteDoc(sref(u.uid, id)).catch(() => {});
    SS.signedIn({ uid: u.uid, name: data.name, photo: data.photo || '', email: u.email || '', google: u.providerData.some(p => p.providerId === 'google.com') });
    if (fresh) SS.banner(`Welcome! ${fresh} offline session${fresh > 1 ? 's were' : ' was'} added to your account.`);
    let boardChecked = false;
    unsubs.push(F.onSnapshot(F.collection(db, 'users', u.uid, 'sessions'), s => {
      const docs = s.docs.map(d => d.data());
      lastDocs = docs; SS.setItems(docs); tidyDays();
      if (!boardChecked) {
        boardChecked = true;
        ensureBoard(u.uid, data, docs).catch(e => { boardChecked = false; SS.lb('Couldn’t join the leaderboard (' + (e.code || e.message) + ').', 0); });
      }
    }, e => SS.note('Sync stopped (' + e.code + '). Reload the app to try again.')));
    unsubs.push(F.onSnapshot(bref, s => { myBoard = s.exists() ? s.data() : null; pruneHours(); tidyDays(); }, () => {}));
    unsubs.push(F.onSnapshot(kref, s => {
      if (!s.exists()) {
        if (!kMade) {
          kMade = true;
          F.setDoc(kref, { aca: 0, conv: 0, b: {}, op: '' })
            .catch(e => { kMade = false; SS.note('Your kingdom couldn’t be created (' + (e.code || e.message) + ').'); });
        }
        return;
      }
      myK = s.data(); SS.kingdom(myK);
    }, e => SS.note('Your kingdom couldn’t load (' + e.code + ').')));
    F.getDoc(F.doc(db, 'admins', u.uid)).then(s => SS.admin(s.exists())).catch(() => SS.admin(false));
    unsubs.push(F.onSnapshot(F.collection(db, 'bans'), s => SS.bans(s.docs.map(d => d.id)), () => {}));
    unsubs.push(F.onSnapshot(F.query(F.collection(db, 'notices'), F.orderBy('at', 'desc'), F.limit(30)),
      s => SS.notices(s.docs.map(d => Object.assign({ id: d.id }, d.data({ serverTimestamps: 'estimate' })))), () => {}));
    unsubs.push(F.onSnapshot(F.query(F.collection(db, 'board'), F.limit(500)),
      s => SS.board(s.docs.map(d => Object.assign({ id: d.id }, d.data()))),
      e => SS.note('Leaderboard couldn’t load (' + e.code + ').')));
  } catch (e) {
    SS.note('Signed in, but your account couldn’t load (' + (e.code || e.message) + '). Check your internet and reload.');
  }
});
