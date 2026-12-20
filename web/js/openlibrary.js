// Book search from two free sources, merged: Apple Books (clean titles and covers) and
// Open Library (huge catalog, page counts). Only the search text is sent.
const norm = s => (s || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

async function fromApple(q) {
  try {
    const res = await fetch('https://itunes.apple.com/search?' + new URLSearchParams({ term: q, entity: 'ebook', limit: '15' }));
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
export async function searchBooks(q) {
  if (!q.trim()) return [];
  const [apple, ol] = await Promise.all([fromApple(q), fromOpenLibrary(q)]);
  if (apple === null && ol === null) throw new Error('Could not reach the book search services.');
  const out = [];
  const seen = new Map();
  for (const r of [...(apple || []), ...(ol || [])]) {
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
  return out.slice(0, 25);
}

export async function lookupCover(title, author) {
  let results = [];
  try { results = await searchBooks(`${title} ${author}`); } catch { return null; }
  const t = norm(title);
  return results.find(r => r.coverURL && norm(r.title) === t) || results.find(r => r.coverURL) || null;
}
