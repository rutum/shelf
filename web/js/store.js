// Local-first storage with merge support. Every book has a stable id (derived from title and
// author, so the same book gets the same id on every device), an updatedAt time, and a
// "deleted" flag so deletions sync too. Newest change wins per book.
const KEY = 'shelf.books.v1';
export const STATUSES = ['Reading', 'Want to Read', 'Finished', 'Abandoned'];   // the Library shelves
export const WISHLIST = 'Wishlist';                                  // saved for later, outside the shelves
const VALID = [...STATUSES, WISHLIST];

const norm = s => (s || '').toLowerCase().replace(/\s+/g, ' ').trim();
function cyrb53(str, seed = 0) {
  let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}
export const keyFor = (title, author) => 'b' + cyrb53(norm(title) + '|' + norm(author)).toString(16).padStart(14, '0');

const cleanTags = t => {
  const out = [];
  for (const x of Array.isArray(t) ? t : []) {
    const v = String(x).trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 30);
    if (v && !out.includes(v)) out.push(v);
    if (out.length >= 20) break;
  }
  return out;
};

// Dates are kept as the calendar day on the user's own clock (YYYY-MM-DD), not the UTC day.
const two = n => String(n).padStart(2, '0');
export const localDay = (d = new Date()) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
/** Reads a saved day as that calendar day locally (new Date('2026-12-31') would be UTC midnight, a day off in the Americas). */
export const parseDay = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s)) ? new Date(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) : new Date(s);
const today = () => localDay();
const num = (v, lo, hi) => Math.min(hi, Math.max(lo, Number(v) || 0));

function clean(d, id) {
  return {
    id: id || keyFor(d.title, d.author),
    title: String(d.title || '').slice(0, 300),
    author: String(d.author || '').slice(0, 200),
    status: VALID.includes(d.status) ? d.status : 'Want to Read',
    rating: num(d.rating, 0, 5),
    notes: String(d.notes || '').slice(0, 20000),
    recommendedBy: String(d.recommendedBy || '').slice(0, 100),
    summary: String(d.summary || '').slice(0, 3000),
    tags: cleanTags(d.tags),
    shared: !!d.shared,
    coverURL: typeof d.coverURL === 'string' ? d.coverURL : null,
    pageCount: num(d.pageCount, 0, 100000),
    currentPage: num(d.currentPage, 0, 100000),
    dateAdded: typeof d.dateAdded === 'string' ? d.dateAdded : new Date().toISOString(),
    dateFinished: typeof d.dateFinished === 'string' ? d.dateFinished : null,
    updatedAt: Number(d.updatedAt) || Date.parse(d.dateAdded) || Date.now(),
    deleted: !!d.deleted,
  };
}

function load() {
  let raw = [];
  try { const v = JSON.parse(localStorage.getItem(KEY)); if (Array.isArray(v)) raw = v; } catch { /* start empty */ }
  const map = new Map();
  for (const b of raw) {
    if (typeof b.title !== 'string') continue;
    const c = clean(b);                       // also migrates old random ids to stable ids
    const prev = map.get(c.id);
    if (!prev || c.updatedAt > prev.updatedAt) map.set(c.id, c);
  }
  return [...map.values()];
}

let all = load();
const dirty = new Set();
const listeners = new Set();

function save() {
  localStorage.setItem(KEY, JSON.stringify(all));
  listeners.forEach(f => f());
}
const touch = b => { b.updatedAt = Date.now(); dirty.add(b.id); };

/** The live book with this title and author, if any (matching ignores case). */
export const findBook = (title, author) => getBook(keyFor(title, author));
export const getBooks = () => all.filter(b => !b.deleted);
export const getBook = id => { const b = all.find(x => x.id === id); return b && !b.deleted ? b : undefined; };
export const onChange = f => listeners.add(f);

export function addBook(b) {
  const id = keyFor(b.title, b.author);
  const existing = all.find(x => x.id === id);
  const book = clean({ ...b, status: b.status || 'Want to Read', dateAdded: new Date().toISOString() }, id);
  if (book.status === 'Finished') {
    book.dateFinished = book.dateFinished || today();
    if (book.pageCount) book.currentPage = book.pageCount;
  }
  if (existing && !existing.deleted) return existing;     // already on a shelf
  if (existing) Object.assign(existing, book, { deleted: false }); else all.unshift(book);
  const stored = existing || book;
  touch(stored);
  save();
  return stored;
}

export function updateBook(id, patch) {
  const b = getBook(id);
  if (!b) return;
  Object.assign(b, patch);
  touch(b);
  save();
}

export function setStatus(id, status) {
  const b = getBook(id);
  if (!b) return;
  b.status = status;
  if (status === 'Finished') {
    b.dateFinished = b.dateFinished || today();
    if (b.pageCount) b.currentPage = b.pageCount;
  } else b.dateFinished = null;
  touch(b);
  save();
}

export function deleteBook(id) {
  const b = getBook(id);
  if (!b) return;
  b.deleted = true;     // kept as a marker so other devices delete it too
  b.notes = '';
  touch(b);
  save();
}

/** [tag, count] pairs for all live books, sorted by name. */
export function allTags(include = b => b.status !== WISHLIST) {
  const m = new Map();
  for (const b of getBooks().filter(include)) for (const t of b.tags || []) m.set(t, (m.get(t) || 0) + 1);
  return [...m].sort((a, b) => a[0].localeCompare(b[0]));
}
export function setTags(id, tags) { updateBook(id, { tags: cleanTags(tags) }); }
export const parseTags = text => cleanTags(String(text || '').split(','));

export function clearAll() { all = []; dirty.clear(); save(); }

export function exportJSON() { return JSON.stringify(getBooks(), null, 2); }

/** Adds books from a backup file, skipping ones already present. Returns the number added. */
export function importJSON(text) {
  const incoming = JSON.parse(text);
  if (!Array.isArray(incoming)) throw new Error('Not a Shelf backup file.');
  let added = 0;
  for (const r of incoming) {
    if (typeof r.title !== 'string' || getBook(keyFor(r.title, r.author))) continue;
    const c = clean({ ...r, deleted: false });
    const old = all.find(x => x.id === c.id);
    if (old) Object.assign(old, c); else all.push(c);
    touch(old || c);
    added++;
  }
  save();
  return added;
}

/** Minimal CSV reader: quoted fields, doubled quotes and line breaks inside quotes. */
function parseCSV(text) {
  const rows = []; let row = [], cur = '', q = false;
  const t = String(text).replace(/^\uFEFF/, '');
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
    else cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows.filter(r => r.some(x => x.trim()));
}

/** Imports a Goodreads library export (CSV). Returns { added, skipped }. */
export function importGoodreads(text) {
  const rows = parseCSV(text);
  if (rows.length < 2) throw new Error('That file has no books in it.');
  const head = rows[0].map(x => x.trim().toLowerCase());
  const col = name => head.indexOf(name);
  const iTitle = col('title');
  if (iTitle < 0) throw new Error('This does not look like a Goodreads export (no Title column).');
  const get = (r, name) => { const i = col(name); return i < 0 ? '' : String(r[i] || '').trim(); };
  const date = s => { const m = /^(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})/.exec(s); return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : null; };
  const shelves = { 'read': 'Finished', 'currently-reading': 'Reading', 'to-read': 'Want to Read' };
  let added = 0, skipped = 0;
  for (const r of rows.slice(1)) {
    const title = String(r[iTitle] || '').replace(/\s*\([^()]*#\d+[^()]*\)\s*$/, '').trim();   // drop "(Series, #2)"
    if (!title) continue;
    const author = get(r, 'author');
    const id = keyFor(title, author);
    const old = all.find(x => x.id === id);
    if (old && !old.deleted) { skipped++; continue; }
    const readOn = date(get(r, 'date read'));
    const ex = get(r, 'exclusive shelf').toLowerCase();
    const status = shelves[ex] || (readOn ? 'Finished' : 'Want to Read');
    const tags = get(r, 'bookshelves').split(',').map(s => s.trim()).filter(s => s && !shelves[s.toLowerCase()]);
    const book = clean({
      title, author, status, rating: Number(get(r, 'my rating')) || 0, notes: get(r, 'private notes'), tags,
      pageCount: Number(get(r, 'number of pages')) || 0, dateAdded: date(get(r, 'date added')) ? date(get(r, 'date added')) + 'T12:00:00.000Z' : undefined,
      dateFinished: status === 'Finished' ? (readOn || today()) : null, deleted: false,
    }, id);
    if (status === 'Finished' && book.pageCount) book.currentPage = book.pageCount;
    if (old) Object.assign(old, book); else all.push(book);
    touch(old || book);
    added++;
  }
  save();
  return { added, skipped };
}

/* ---- sync support ---- */

/** Merges books read from the cloud. Newer wins per book. Returns true if anything changed. */
export function applyRemote(docs) {
  let changed = false;
  const byId = new Map(all.map(b => [b.id, b]));
  for (const d of docs) {
    if (typeof d.title !== 'string') continue;
    const r = clean(d, d.id);
    const local = byId.get(r.id);
    if (!local) { all.push(r); byId.set(r.id, r); changed = true; }
    else if (r.updatedAt > local.updatedAt) { Object.assign(local, r); changed = true; }
  }
  if (changed) save();
  return changed;
}

/** After the first cloud read: queue every local book the cloud lacks or has an older copy of. */
export function markNewerAsDirty(remoteDocs) {
  const remote = new Map(remoteDocs.map(d => [d.id, Number(d.updatedAt) || 0]));
  for (const b of all) if (!remote.has(b.id) || b.updatedAt > remote.get(b.id)) dirty.add(b.id);
}
export function markAllDirty() { all.forEach(b => dirty.add(b.id)); }
export function takeDirty() {
  const out = all.filter(b => dirty.has(b.id));
  dirty.clear();
  return out;
}
export function requeue(books) { books.forEach(b => dirty.add(b.id)); }
