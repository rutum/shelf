// Sign-in, private sync, and optional sharing of shelves, on Firebase (Auth + Firestore).
import { firebaseConfig } from './firebase-config.js';

export const enabled = Boolean(firebaseConfig.apiKey && firebaseConfig.projectId);
const V = 'https://www.gstatic.com/firebasejs/10.14.1/';
let fb;

async function sdk() {
  if (fb) return fb;
  const [appM, authM, fsM] = await Promise.all([
    import(V + 'firebase-app.js'), import(V + 'firebase-auth.js'), import(V + 'firebase-firestore.js'),
  ]);
  const app = appM.initializeApp(firebaseConfig);
  // Email/password only: no popup or redirect resolver, so no Google iframe or script is needed.
  // browserLocalPersistence keeps the user signed in on this device until they sign out.
  const auth = authM.initializeAuth(app, { persistence: [authM.indexedDBLocalPersistence, authM.browserLocalPersistence] });
  // Keep a copy of the data on the device, so each launch fetches only what changed instead of every book again.
  let db;
  try { db = fsM.initializeFirestore(app, { localCache: fsM.persistentLocalCache({ tabManager: fsM.persistentMultipleTabManager() }) }); }
  catch { db = fsM.getFirestore(app); }
  fb = { authM, fsM, auth, db };
  return fb;
}

export async function onAuth(cb) {
  const { authM, auth } = await sdk();
  authM.onAuthStateChanged(auth, cb);
}
export async function signUp(email, password) {
  const { authM, auth } = await sdk();
  const cred = await authM.createUserWithEmailAndPassword(auth, email, password);
  await authM.sendEmailVerification(cred.user);
}
export async function signIn(email, password) {
  const { authM, auth } = await sdk();
  await authM.signInWithEmailAndPassword(auth, email, password);
}
export async function resetPassword(email) {
  const { authM, auth } = await sdk();
  await authM.sendPasswordResetEmail(auth, email);
}
export async function signOutUser() { const { authM, auth } = await sdk(); await authM.signOut(auth); }
export async function resendVerification() {
  const { authM, auth } = await sdk();
  await authM.sendEmailVerification(auth.currentUser);
}
/** Refreshes the signed-in user and token so a fresh email verification is picked up. */
export async function refreshUser() {
  const { auth } = await sdk();
  if (!auth.currentUser) return null;
  await auth.currentUser.reload();
  await auth.currentUser.getIdToken(true);
  return auth.currentUser;
}

/* ---------- Sharing the Finished shelf with chosen people ---------- */

const emptyProfile = () => ({ name: '', sharedWith: [], sharingOn: false });

export async function getProfile(uid) {
  const { fsM, db } = await sdk();
  const snap = await fsM.getDoc(fsM.doc(db, 'users', uid));
  const d = snap.exists() ? snap.data() : {};
  return { ...emptyProfile(), name: String(d.name || ''), sharedWith: Array.isArray(d.sharedWith) ? d.sharedWith : [], sharingOn: !!d.sharingOn };
}

const shareable = b => ({
  title: String(b.title).slice(0, 300), author: String(b.author || '').slice(0, 200), status: b.status, rating: b.rating || 0,
  pageCount: b.pageCount || 0, coverURL: b.coverURL || null, dateFinished: b.dateFinished || null,
});
// Each shared book also lists who may read it, so the rule needs no extra lookup.
const withReaders = (b, readers) => ({ ...shareable(b), sharedWith: readers });

/** Saves the sharing profile and mirrors the shelves (never notes, tags or the wishlist) for the people listed. */
export async function publish(uid, profile, finished) {
  const { fsM, db } = await sdk();
  await fsM.setDoc(fsM.doc(db, 'users', uid), {
    name: profile.name.slice(0, 60), sharedWith: profile.sharedWith, sharingOn: !!profile.sharingOn, updatedAt: Date.now(),
  }, { merge: true });
  const col = fsM.collection(db, 'users', uid, 'books');
  const on = profile.sharingOn && profile.sharedWith.length > 0;
  const want = on ? finished : [];
  const keep = new Set(want.map(b => b.id));
  const existing = await fsM.getDocs(col);
  const ops = [
    ...want.map(b => ({ set: [fsM.doc(col, b.id), withReaders(b, profile.sharedWith)] })),
    ...existing.docs.filter(d => !keep.has(d.id)).map(d => ({ del: d.ref })),
  ];
  for (let i = 0; i < ops.length; i += 400) {
    const batch = fsM.writeBatch(db);
    for (const op of ops.slice(i, i + 400)) op.set ? batch.set(...op.set) : batch.delete(op.del);
    await batch.commit();
  }
}

/** People who shared their shelves with this (verified) email. Each person reports its own error, so one failure shows where. */
export async function loadFamily(email) {
  const { fsM, db } = await sdk();
  let people;
  try {
    people = await fsM.getDocs(fsM.query(fsM.collection(db, 'users'), fsM.where('sharedWith', 'array-contains', email)));
  } catch (e) { throw new Error(`step 1 (finding lists shared with ${email}): ${e.code || e.message}`); }
  return Promise.all(people.docs.map(async p => {
    const name = String(p.data().name || 'A friend');
    try {
      const snap = await fsM.getDocs(fsM.query(fsM.collection(db, 'users', p.id, 'books'), fsM.where('sharedWith', 'array-contains', email)));
      return { uid: p.id, name, books: snap.docs.map(d => ({ id: d.id, ...d.data() })) };
    } catch (e) { return { uid: p.id, name, books: [], error: 'step 2 (reading their books): ' + (e.code || e.message) }; }
  }));
}

/* ---------- Sync of the user's own library (private, includes notes) ---------- */

let unsubs = [];
export function stopSync() { unsubs.forEach(f => f()); unsubs = []; }

/** Live-listens to this user's library. Handlers: onBooks(docs), onError(e). */
export async function startSync(uid, h) {
  const { fsM, db } = await sdk();
  stopSync();
  unsubs.push(fsM.onSnapshot(fsM.collection(db, 'users', uid, 'library'),
    snap => h.onBooks(snap.docs.map(d => ({ id: d.id, ...d.data() }))), h.onError));
}

const libraryDoc = b => ({
  title: b.title, author: b.author, status: b.status, rating: b.rating, notes: b.notes,
  tags: b.tags || [], shared: !!b.shared, recommendedBy: b.recommendedBy || '',
  ...(b.summary ? { summary: b.summary } : {}),   // only sent when set, so older rules still accept every other book
  coverURL: b.coverURL || null, pageCount: b.pageCount, currentPage: b.currentPage,
  dateAdded: b.dateAdded, dateFinished: b.dateFinished || null, updatedAt: b.updatedAt, deleted: !!b.deleted,
});

export async function pushBooks(uid, books) {
  const { fsM, db } = await sdk();
  for (let i = 0; i < books.length; i += 400) {
    const batch = fsM.writeBatch(db);
    for (const b of books.slice(i, i + 400)) batch.set(fsM.doc(db, 'users', uid, 'library', b.id), libraryDoc(b));
    await batch.commit();
  }
}

