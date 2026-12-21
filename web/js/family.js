// Sign-in and private sync on Firebase (Auth + Firestore). Loaded only when firebase-config.js is filled in.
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

/** Family sharing was removed: delete any shared copy and profile once per device. */
export async function removeSharedCopy(uid) {
  if (localStorage.getItem('shelf.sharedCleaned')) return;
  const { fsM, db } = await sdk();
  const snap = await fsM.getDocs(fsM.collection(db, 'users', uid, 'books'));
  for (let i = 0; i < snap.docs.length; i += 400) {
    const batch = fsM.writeBatch(db);
    snap.docs.slice(i, i + 400).forEach(d => batch.delete(d.ref));
    await batch.commit();
  }
  await fsM.deleteDoc(fsM.doc(db, 'users', uid));
  localStorage.setItem('shelf.sharedCleaned', '1');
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

