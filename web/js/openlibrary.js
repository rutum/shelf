// Book search from up to three sources, merged: Apple Books (clean titles and covers), Open Library
// (large catalog, page counts) and Google Books (broadest catalog; needs a key). Only the search text is sent.
import { googleBooksKey } from './google-config.js';
/** Titles of books about a book (study guides, summaries, workbooks), which carry different covers. */
const JUNK = /study guide|summary|summaries|workbook|analysis|key takeaways|companion|conversation starters|trivia|discussion guide|book review|journal for|cliffsnotes|sparknotes|joosr|instaread|quicklet|blinkist|summary of/i;
const norm = s => (s || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

// Apple allows only about 20 searches a minute and answers 403 after that. Bulk work (covers for a whole library)
// goes through a gate that spaces searches out, and pauses Apple for a minute and a half if it says no.
const sleep = ms => new Promise(r => setTimeout(r, ms));
let appleNext = 0, appleBlockedUntil = 0, appleSkipped = 0;
async function appleSlot() {
  const now = Date.now();
  const wait = Math.max(0, appleNext - now);
  appleNext = Math.max(now, appleNext) + 3300;
  if (wait) await sleep(wait);
}

async function fromApple(q, gate) {
  try {
    if (gate) {
      if (Date.now() < appleBlockedUntil) { appleSkipped = Date.now(); return null; }
      await appleSlot();
    }
    const res = await fetch('https://itunes.apple.com/search?' + new URLSearchParams({ term: q, entity: 'ebook', limit: '15' }));
    if (res.status === 403 || res.status === 429) { appleBlockedUntil = Date.now() + 90000; appleSkipped = Date.now(); return null; }
    if (!res.ok) return null;
    const data = await res.json();
    return (data.results || []).filter(d => d.trackName).map(d => ({
      title: d.trackName,
      author: d.artistName || 'Unknown',
      coverURL: d.artworkUrl100 ? d.artworkUrl100.replace(/\/\d+x\d+bb\./, '/400x600bb.') : null,
      pageCount: 0,
    }));
  } catch { return null; }
}

async function fromGoogle(q) {
  if (!googleBooksKey) return [];          // not configured: skip quietly
  try {
    const res = await fetch('https://www.googleapis.com/books/v1/volumes?' + new URLSearchParams({
      q, maxResults: '20', printType: 'books', key: googleBooksKey }));
    if (!res.ok) return null;
    const data = await res.json();
    return (data.items || []).filter(i => i.volumeInfo && i.volumeInfo.title).map(i => {
      const v = i.volumeInfo;
      const img = v.imageLinks && (v.imageLinks.thumbnail || v.imageLinks.smallThumbnail);
      return {
        title: v.subtitle && v.title.length < 40 ? `${v.title}: ${v.subtitle}` : v.title,
        author: (v.authors && v.authors[0]) || 'Unknown',
        coverURL: img ? img.replace(/^http:/, 'https:').replace('&edge=curl', '') : null,
        pageCount: Number.isInteger(v.pageCount) ? v.pageCount : 0,
      };
    });
  } catch { return null; }
}

async function fromOpenLibrary(q) {
  try {
    const res = await fetch('https://openlibrary.org/search.json?' + new URLSearchParams({
      q, limit: '20', fields: 'title,author_name,cover_i,number_of_pages_median' }));
    if (!res.ok) return null;
    const data = await res.json();
    return (data.docs || []).filter(d => d.title).map(d => ({
      title: d.title,
      author: (d.author_name && d.author_name[0]) || 'Unknown',
      coverURL: Number.isInteger(d.cover_i) ? `https://covers.openlibrary.org/b/id/${d.cover_i}-M.jpg` : null,
      pageCount: Number.isInteger(d.number_of_pages_median) ? d.number_of_pages_median : 0,
    }));
  } catch { return null; }
}

/** Resolves to a list of matches. Throws if neither source could be reached. */
/** Searches the catalogs. Bulk callers pass gate: true to stay inside Apple's rate limit, and apple: false to skip Apple. */
export async function searchBooks(q, { apple: useApple = true, gate = false } = {}) {
  if (!q.trim()) return [];
  const [apple, ol, google] = await Promise.all([useApple ? fromApple(q, gate) : Promise.resolve([]), fromOpenLibrary(q), fromGoogle(q)]);
  if (apple === null && ol === null && google === null) throw new Error('Could not reach the book search services.');
  const out = [];
  const seen = new Map();
  for (const r of [...(apple || []), ...(google || []), ...(ol || [])]) {
    const key = norm(r.title) + '|' + norm(r.author).split(' ').pop();
    const prev = seen.get(key);
    if (prev) {   // same book from the other source: fill in what is missing
      prev.coverURL = prev.coverURL || r.coverURL;
      prev.pageCount = prev.pageCount || r.pageCount;
      continue;
    }
    seen.set(key, r);
    out.push(r);
  }
  out.sort((a, b) => JUNK.test(a.title) - JUNK.test(b.title));   // companion books after the real ones (stable sort)
  return out.slice(0, 25);
}

/** ISBN-13 (978...) to ISBN-10, which is also the book's Amazon product code. */
const isbn10 = i13 => {
  if (!/^978\d{10}$/.test(i13)) return null;
  const b = i13.slice(3, 12);
  let s = 0;
  for (let k = 0; k < 9; k++) s += (10 - k) * Number(b[k]);
  const c = (11 - (s % 11)) % 11;
  return b + (c === 10 ? 'X' : String(c));
};

/** True when the address loads as a real picture (Amazon answers with a 1 pixel image when it has none). */
const probe = url => new Promise(resolve => {
  const im = new Image();
  const done = ok => { im.onload = im.onerror = null; resolve(ok); };
  im.onload = () => done(im.naturalWidth > 10);
  im.onerror = () => done(false);
  setTimeout(() => done(false), 6000);
  im.src = url;
});

/** Last resort: find the book's ISBNs in Open Library, then try the covers Amazon and Open Library hold for them. */
async function coverByIsbn(title, author) {
  try {
    const res = await fetch('https://openlibrary.org/search.json?' + new URLSearchParams({ q: `${title} ${author}`.trim(), limit: '4', fields: 'title,isbn' }));
    if (!res.ok) return null;
    const t = norm(title);
    const docs = ((await res.json()).docs || []).filter(d => d.isbn && (norm(d.title) === t || norm(d.title).includes(t) || t.includes(norm(d.title))));
    for (const d of docs) {
      for (const isbn of d.isbn.filter(i => /^\d{13}$/.test(i)).slice(0, 5)) {
        const a = isbn10(isbn);
        const tries = [a && `https://m.media-amazon.com/images/P/${a}.01._SCLZZZZZZZ_.jpg`, `https://covers.openlibrary.org/b/isbn/${isbn}-M.jpg?default=false`].filter(Boolean);
        for (const u of tries) if (!exclude.includes(u) && await probe(u)) return { coverURL: u, pageCount: 0 };
      }
    }
  } catch { /* no cover found this way */ }
  return null;
}

/** Finds a cover. With strict, a network failure throws (so callers can retry later) instead of looking like "no cover exists". */
export const RETRY = Object.freeze({ retry: true });   // returned when Apple was rate limiting, so "no cover" is not certain

export async function lookupCover(title, author, strict = false, exclude = []) {
  const started = Date.now();
  const t = norm(title);
  const lastName = norm(author).split(' ').pop();
  const ok = rs => rs.filter(r => r.coverURL && !JUNK.test(r.title) && !exclude.includes(r.coverURL));   // never a study guide, summary or workbook
  const sameAuthor = r => lastName && norm(r.author).includes(lastName);
  const sameTitle = r => norm(r.title) === t || norm(r.title).startsWith(t) || t.startsWith(norm(r.title));
  const best = rs => { const c = ok(rs); return c.find(r => norm(r.title) === t && sameAuthor(r)) || c.find(r => norm(r.title) === t) || c.find(r => sameTitle(r) && sameAuthor(r)) || null; };
  const loose = rs => best(rs) || ok(rs).find(sameAuthor) || ok(rs)[0] || null;
  let hit = null;
  try {
    // Open Library has no rate limit, so try it first and only use Apple when it has no good match.
    hit = best(await searchBooks(`${title} ${author}`, { apple: false }));
    if (!hit) hit = loose(await searchBooks(`${title} ${author}`, { gate: true }));
  } catch (e) { if (strict) throw e; return null; }
  if (!hit) { try { hit = loose(await searchBooks(title, { gate: true })); } catch { /* keep going */ } }   // the author's spelling may differ
  if (!hit) hit = await coverByIsbn(title, author);
  if (!hit && appleSkipped >= started) return strict ? RETRY : null;
  return hit;
}

/* ---- Book summaries (fetched when a book is opened, cached on this device only) ---- */

const SUM_KEY = 'shelf.summaries.v1';
const sumCache = (() => { try { return JSON.parse(localStorage.getItem(SUM_KEY)) || {}; } catch { return {}; } })();
const misses = new Set();

/** Turns publisher HTML into plain text without ever inserting it into the page. */
function plain(html) {
  const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
  doc.querySelectorAll('br,p,li').forEach(n => n.after('\n'));
  return (doc.body.textContent || '').replace(/[ \t]+/g, ' ').replace(/\n\s*\n\s*/g, '\n\n').trim().slice(0, 1500);
}

export const cachedSummary = id => sumCache[id] || '';

/** Returns a plain-text summary for the book, or '' if none was found. Cached by book id. */
export async function lookupSummary(id, title, author) {
  if (sumCache[id]) return sumCache[id];
  if (misses.has(id)) return '';
  const t = norm(title);
  let text = '';
  try {
    const res = await fetch('https://itunes.apple.com/search?' + new URLSearchParams({ term: `${title} ${author}`, entity: 'ebook', limit: '8' }));
    if (res.ok) {
      const rs = ((await res.json()).results || []).filter(d => d.description);
      const hit = rs.find(d => norm(d.trackName) === t) || rs.find(d => norm(d.trackName).includes(t) || t.includes(norm(d.trackName)));
      if (hit) text = plain(hit.description);
    }
  } catch { /* try the next source */ }
  if (!text) {
    try {
      const res = await fetch('https://openlibrary.org/search.json?' + new URLSearchParams({ q: `${title} ${author}`, limit: '3', fields: 'key,title' }));
      const docs = res.ok ? ((await res.json()).docs || []) : [];
      const d = docs.find(x => norm(x.title) === t) || docs[0];
      if (d && /^\/works\/OL\d+W$/.test(d.key)) {
        const w = await fetch('https://openlibrary.org' + d.key + '.json');
        if (w.ok) { const j = await w.json(); text = plain(typeof j.description === 'string' ? j.description : (j.description && j.description.value) || ''); }
      }
    } catch { /* no summary */ }
  }
  if (text) { sumCache[id] = text; try { localStorage.setItem(SUM_KEY, JSON.stringify(sumCache)); } catch { /* storage full */ } }
  else misses.add(id);
  return text;
}
