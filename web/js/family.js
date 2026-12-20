// Family sharing on Firebase (Auth + Firestore). Loaded only when firebase-config.js is filled in.
// Shared data: title, author, shelf, rating, progress, cover. Notes are never uploaded.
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
  fb = { authM, fsM, auth, db: fsM.getFirestore(app) };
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

const profileDoc = p => ({
  name: String(p.name || '').slice(0, 60), sharedWith: p.sharedWith || [], sharingOn: !!p.sharingOn,
  profileUpdatedAt: p.updatedAt || 0, updatedAt: Date.now(),
});

const shareable = b => ({
  title: String(b.title).slice(0, 300), author: String(b.author || '').slice(0, 200), status: b.status,
  rating: b.rating || 0, pageCount: b.pageCount || 0, currentPage: b.currentPage || 0,
  coverURL: b.coverURL || null, dateFinished: b.dateFinished || null,
});

/** Mirrors the library (without notes) to the signed-in user's own Firestore area. */
export async function publish(profile, books) {
  const { fsM, auth, db } = await sdk();
  const uid = auth.currentUser.uid;
  await fsM.setDoc(fsM.doc(db, 'users', uid), profileDoc(profile), { merge: true });
  const col = fsM.collection(db, 'users', uid, 'books');
  const existing = await fsM.getDocs(col);
  const keep = new Set(books.map(b => b.id));
  const ops = [
    ...books.map(b => ({ set: [fsM.doc(col, b.id), shareable(b)] })),
    ...existing.docs.filter(d => !keep.has(d.id)).map(d => ({ del: d.ref })),
  ];
  for (let i = 0; i < ops.length; i += 400) {
    const batch = fsM.writeBatch(db);
    for (const op of ops.slice(i, i + 400)) op.set ? batch.set(...op.set) : batch.delete(op.del);
    await batch.commit();
  }
}

/** Lists people who have shared their library with this (verified) email, with their books. */
export async function loadFamily(email) {
  const { fsM, db } = await sdk();
  const people = await fsM.getDocs(fsM.query(fsM.collection(db, 'users'),
    fsM.where('sharedWith', 'array-contains', email)));
  return Promise.all(people.docs.map(async p => {
    const snap = await fsM.getDocs(fsM.collection(db, 'users', p.id, 'books'));
    return { uid: p.id, name: String(p.data().name || 'Family member'), books: snap.docs.map(d => ({ id: d.id, ...d.data() })) };
  }));
}

/* ---------- Sync of the user's own library (private, includes notes) ---------- */

let unsubs = [];
export function stopSync() { unsubs.forEach(f => f()); unsubs = []; }

/** Live-listens to this user's library and profile. Handlers: onBooks(docs), onProfile(data|null), onError(e). */
export async function startSync(uid, h) {
  const { fsM, db } = await sdk();
  stopSync();
  unsubs.push(fsM.onSnapshot(fsM.collection(db, 'users', uid, 'library'),
    snap => h.onBooks(snap.docs.map(d => ({ id: d.id, ...d.data() }))), h.onError));
  unsubs.push(fsM.onSnapshot(fsM.doc(db, 'users', uid),
    snap => h.onProfile(snap.exists() ? snap.data() : null), h.onError));
}

const libraryDoc = b => ({
  title: b.title, author: b.author, status: b.status, rating: b.rating, notes: b.notes,
  tags: b.tags || [], shared: !!b.shared, recommendedBy: b.recommendedBy || '',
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

export async function saveProfile(uid, profile) {
  const { fsM, db } = await sdk();
  await fsM.setDoc(fsM.doc(db, 'users', uid), profileDoc(profile), { merge: true });
}

/** Firebase ID token for the signed-in user, sent to the photo-recognition function. */
export async function idToken() {
  const { auth } = await sdk();
  return auth.currentUser ? auth.currentUser.getIdToken() : null;
}
