// Local-first storage: all books live in this browser (localStorage).
const KEY = 'shelf.books.v1';
export const STATUSES = ['Reading', 'Want to Read', 'Finished'];

let books = load();
const listeners = new Set();

function load() {
  try { const v = JSON.parse(localStorage.getItem(KEY)); return Array.isArray(v) ? v : []; }
  catch { return []; }
}
function save() {
  localStorage.setItem(KEY, JSON.stringify(books));
  listeners.forEach(f => f());
}
const today = () => new Date().toISOString().slice(0, 10);
const norm = b => `${(b.title || '').toLowerCase()}|${(b.author || '').toLowerCase()}`;

export const getBooks = () => books;
export const getBook = id => books.find(b => b.id === id);
export const onChange = f => listeners.add(f);

export function addBook(b) {
  const book = {
    id: crypto.randomUUID(), title: '', author: '', status: 'Want to Read', rating: 0, notes: '',
    coverURL: null, pageCount: 0, currentPage: 0, dateAdded: new Date().toISOString(),
    dateFinished: null, ...b,
  };
  if (book.status === 'Finished') {
    book.dateFinished = book.dateFinished || today();
    if (book.pageCount) book.currentPage = book.pageCount;
  }
  books.unshift(book);
  save();
  return book;
}

export function updateBook(id, patch) {
  const b = getBook(id);
  if (!b) return;
  Object.assign(b, patch);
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
  save();
}

export function deleteBook(id) {
  books = books.filter(b => b.id !== id);
  save();
}

export function exportJSON() { return JSON.stringify(books, null, 2); }

/** Adds books from a backup file, skipping ones already present. Returns the number added. */
export function importJSON(text) {
  const incoming = JSON.parse(text);
  if (!Array.isArray(incoming)) throw new Error('Not a Shelf backup file.');
  const have = new Set(books.map(norm));
  let added = 0;
  for (const r of incoming) {
    if (typeof r.title !== 'string' || have.has(norm(r))) continue;
    books.push({
      id: crypto.randomUUID(), title: r.title.slice(0, 300), author: String(r.author || '').slice(0, 200),
      status: STATUSES.includes(r.status) ? r.status : 'Want to Read',
      rating: Math.min(5, Math.max(0, Number(r.rating) || 0)), notes: String(r.notes || ''),
      coverURL: typeof r.coverURL === 'string' ? r.coverURL : null,
      pageCount: Number(r.pageCount) || 0, currentPage: Number(r.currentPage) || 0,
      dateAdded: r.dateAdded || new Date().toISOString(), dateFinished: r.dateFinished || null,
    });
    have.add(norm(r));
    added++;
  }
  save();
  return added;
}
