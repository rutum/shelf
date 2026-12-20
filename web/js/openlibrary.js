// Open Library search (free, no key). Only the search text is sent.
export async function searchBooks(q) {
  if (!q.trim()) return [];
  const url = 'https://openlibrary.org/search.json?' + new URLSearchParams({
    q, limit: '15', fields: 'title,author_name,cover_i,number_of_pages_median',
  });
  try {
    const res = await fetch(url);
    if (!res.ok) return [];
    const data = await res.json();
    return (data.docs || []).filter(d => d.title).map(d => ({
      title: d.title,
      author: (d.author_name && d.author_name[0]) || 'Unknown',
      coverURL: Number.isInteger(d.cover_i) ? `https://covers.openlibrary.org/b/id/${d.cover_i}-M.jpg` : null,
      pageCount: Number.isInteger(d.number_of_pages_median) ? d.number_of_pages_median : 0,
    }));
  } catch { return []; }
}

export async function lookupCover(title, author) {
  const results = await searchBooks(`${title} ${author}`);
  return results.find(r => r.coverURL) || null;
}
