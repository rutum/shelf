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
  fb = { authM, fsM, auth: authM.getAuth(app), db: fsM.getFirestore(app) };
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

const shareable = b => ({
  title: String(b.title).slice(0, 300), author: String(b.author || '').slice(0, 200), status: b.status,
  rating: b.rating || 0, pageCount: b.pageCount || 0, currentPage: b.currentPage || 0,
  coverURL: b.coverURL || null, dateFinished: b.dateFinished || null,
});

/** Mirrors the library (without notes) to the signed-in user's own Firestore area. */
export async function publish(profile, books) {
  const { fsM, auth, db } = await sdk();
  const uid = auth.currentUser.uid;
  await fsM.setDoc(fsM.doc(db, 'users', uid), {
    name: profile.name.slice(0, 60), sharedWith: profile.sharedWith, updatedAt: Date.now(),
  });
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
