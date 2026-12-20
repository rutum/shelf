import { h, clear, coverEl, stars, sheet, safeCover } from './ui.js';
import * as store from './store.js';
import { searchBooks, lookupCover } from './openlibrary.js';
import * as family from './family.js';
import * as gdrive from './gdrive.js';

const root = document.getElementById('app');
const tabsEl = document.getElementById('tabs');
const TABS = [['library', 'Library', '📚'], ['stats', 'Stats', '📊'], ['settings', 'Settings', '⚙️']];
const SHORT = { 'Reading': 'Reading', 'Want to Read': 'To Read', 'Finished': 'Finished', 'Wishlist': 'Wishlist' };

// Appends to the page; flattens arrays and skips null/false so conditional sections never print as text.
let target = root;
const add = (...kids) => target.append(...kids.flat(Infinity).filter(k => k != null && k !== false));

let tab = 'library', shelf = 'Reading', query = '', tagFilter = null;
const fam = { user: null, members: [], msg: '', busy: false };
const prof = (() => {
  try { return { name: '', sharedWith: [], sharingOn: false, updatedAt: 0, ...JSON.parse(localStorage.getItem('shelf.family')) }; }
  catch { return { name: '', sharedWith: [], sharingOn: false, updatedAt: 0 }; }
})();
const storeProf = () => localStorage.setItem('shelf.family', JSON.stringify(prof));
const saveProf = () => { prof.updatedAt = Date.now(); storeProf(); scheduleProfilePush(); };

function go(t) { tab = t; render(); }

function renderTabs() {
  clear(tabsEl);
  for (const [id, label, icon] of TABS) {
    tabsEl.append(h('button', { class: id === tab ? 'on' : '', onclick: () => go(id) }, h('span', null, icon), label));
  }
}

const isGuest = () => localStorage.getItem('shelf.guest') === '1';

function render() {
  // With Firebase configured, the app opens on a login page until someone is signed in.
  if (family.enabled && !isGuest() && !fam.user) {
    tabsEl.style.display = 'none';
    clear(root);
    if (fam.ready) renderLogin();
    else add(h('div', { class: 'login' }, h('img', { src: 'icon-192.png', alt: '', class: 'logo' }), h('h1', null, 'Shelf'), h('div', { class: 'note', style: 'text-align:center' }, 'Loading...')));
    return;
  }
  tabsEl.style.display = '';
  renderTabs();
  clear(root);
  ({ library: renderLibrary, stats: renderStats, settings: renderSettings })[tab]();
  window.scrollTo(0, 0);
}

/* ---------- Library ---------- */

const SEGMENTS = [...store.STATUSES, store.WISHLIST];

function bookCard(b) {
  return h('button', { class: 'card', onclick: () => openDetail(b.id) },
    coverEl(b),
    b.status === 'Reading' && b.pageCount ? h('div', { class: 'bar' }, h('i', { style: `width:${Math.min(100, 100 * b.currentPage / b.pageCount)}%` })) : null,
    b.status === 'Finished' && b.rating ? h('div', { class: 'star' }, '★'.repeat(b.rating)) : null,
    h('div', { class: 't' }, b.title), h('div', { class: 'a' }, b.author));
}

function wishRow(b) {
  return h('div', { class: 'row' },
    h('button', { class: 'row', style: 'border:0;padding:0;flex:1;min-width:0', onclick: () => openWish(b.id) },
      coverEl(b),
      h('div', { class: 'grow' }, h('div', null, b.title), h('div', { class: 'note', style: 'margin:0' }, b.author),
        b.recommendedBy ? h('div', { class: 'note', style: 'margin:2px 0 0' }, 'Recommended by ' + b.recommendedBy) : null)),
    h('button', { class: 'btn alt', style: 'padding:6px 10px;font-size:13px;flex:none', onclick: () => store.setStatus(b.id, 'Want to Read') }, 'To library'));
}

function renderLibrary() {
  const grid = h('div', { class: 'grid' });
  const seg = h('div', { class: 'seg' });
  const tagRow = h('div', { class: 'tagrow' });
  const fill = () => {
    clear(seg); clear(grid); clear(tagRow);
    const all = store.getBooks();
    const wishing = shelf === store.WISHLIST;
    grid.className = wishing ? 'list' : 'grid';
    for (const s of SEGMENTS) {
      seg.append(h('button', { class: s === shelf ? 'on' : '', onclick: () => { shelf = s; fill(); } },
        `${SHORT[s]} (${all.filter(b => b.status === s).length})`));
    }
    const tags = store.allTags(b => b.status === shelf);
    if (tagFilter && !tags.some(([t]) => t === tagFilter)) tagFilter = null;
    if (tags.length) {
      tagRow.append(h('button', { class: 'tagchip' + (tagFilter ? '' : ' on'), onclick: () => { tagFilter = null; fill(); } }, 'All tags'));
      for (const [t, n] of tags) tagRow.append(h('button', { class: 'tagchip' + (tagFilter === t ? ' on' : ''), onclick: () => { tagFilter = tagFilter === t ? null : t; fill(); } }, `${t} (${n})`));
    }
    const q = query.trim().toLowerCase();
    const hit = b => b.title.toLowerCase().includes(q) || b.author.toLowerCase().includes(q) ||
      (b.recommendedBy || '').toLowerCase().includes(q) || (b.tags || []).some(t => t.includes(q));
    if (q) {
      // Searching looks across every shelf, so a title is found wherever it is.
      grid.className = '';
      const hits = all.filter(hit);
      if (!hits.length) grid.append(h('div', { class: 'empty' }, `No books match "${query.trim()}".`));
      for (const s of SEGMENTS) {
        const part = hits.filter(b => b.status === s);
        if (!part.length) continue;
        const isWish = s === store.WISHLIST;
        const box = h('div', { class: isWish ? 'list' : 'grid' });
        for (const b of part) box.append(isWish ? wishRow(b) : bookCard(b));
        grid.append(h('h2', { style: 'margin:14px 16px 6px;font-size:15px' }, `${SHORT[s]} (${part.length})`), box);
      }
      return;
    }
    const shown = all.filter(b => b.status === shelf && (!tagFilter || (b.tags || []).includes(tagFilter)));
    if (!shown.length) grid.append(h('div', { class: 'empty', style: 'grid-column:1/-1' },
      wishing ? 'Your wishlist is empty. Tap + to save a book you spot or hear about.' : 'No books here yet. Tap + to add one.'));
    for (const b of shown) grid.append(wishing ? wishRow(b) : bookCard(b));
  };
  add(h('h1', null, 'Library'), ...[driveBanner()].filter(Boolean),
    h('div', { class: 'pad' }, h('input', { type: 'search', placeholder: 'Search all books by title, author or tag', value: query,
      oninput: e => { query = e.target.value; fill(); } })),
    seg, tagRow, grid,
    h('button', { class: 'fab', 'aria-label': 'Add book', onclick: () => openAdd(shelf === store.WISHLIST ? { wishlist: true } : {}) }, '+'));
  fill();
}

function ago(ms) {
  const d = Math.floor((Date.now() - ms) / 86400000);
  return d <= 0 ? 'today' : d === 1 ? '1 day ago' : `${d} days ago`;
}

/** Reminder to back up to Google Drive when the last backup is over 7 days old (one tap to do it). */
function driveBanner() {
  if (!gdrive.enabled || !store.getBooks().length) return null;
  const last = gdrive.lastBackup();
  const snooze = Number(localStorage.getItem('shelf.driveSnooze')) || 0;
  if ((last && Date.now() - last < 7 * 86400000) || Date.now() < snooze) return null;
  const box = h('div', { class: 'msg' },
    last ? `Your last Google Drive backup was ${ago(last)}. ` : 'You have not backed up to Google Drive yet. ',
    h('button', { class: 'linkbtn', style: 'display:inline;width:auto;padding:0 6px', onclick: async () => {
      try { await gdrive.backup(store.exportJSON()); box.remove(); } catch (e) { box.textContent = 'Backup failed: ' + e.message; }
    } }, 'Back up now'),
    h('button', { class: 'linkbtn', style: 'display:inline;width:auto;padding:0 6px;color:var(--muted)', onclick: () => {
      localStorage.setItem('shelf.driveSnooze', String(Date.now() + 86400000)); box.remove();
    } }, 'Later'));
  return box;
}

function field(label, input) { return h('label', null, h('div', { class: 'note', style: 'margin:0 0 4px' }, label), input); }
function statusSelect(value, onchange) {
  return h('select', { onchange: e => onchange(e.target.value) },
    store.STATUSES.map(s => h('option', { value: s, selected: s === value }, s)));
}
function starPicker(value, onpick) {
  const box = h('div', { class: 'stars' });
  const draw = v => { clear(box); for (let i = 1; i <= 5; i++) box.append(h('button', { type: 'button', 'aria-label': `${i} stars`, onclick: () => { v = v === i ? 0 : i; onpick(v); draw(v); } }, i <= v ? '★' : '☆')); };
  draw(value);
  return box;
}

/** Reads a pasted Amazon product link: the title words in the address and the product code (ASIN). No network. */
function parseAmazon(text) {
  let u;
  try { u = new URL(String(text).trim()); } catch { return null; }
  if (!/(^|\.)amazon\.[a-z.]+$/.test(u.hostname)) return null;
  const parts = u.pathname.split('/').filter(Boolean);
  const i = parts.findIndex(p => p === 'dp' || p === 'product');
  const asin = i >= 0 && /^[A-Z0-9]{10}$/.test(parts[i + 1] || '') ? parts[i + 1] : null;
  let slug = i > 0 && parts[i - 1] !== 'gp' ? parts[i - 1] : '';
  try { slug = decodeURIComponent(slug); } catch { /* keep as is */ }
  return { asin, title: slug.replace(/-/g, ' ').trim() };
}

/** A field to paste a cover image address (Amazon, Open Library, Apple or Google Books images). */
function coverLinkField(current, onValid) {
  const note = h('div', { class: 'note', style: 'margin:4px 0 0' }, 'On Amazon, press and hold the cover, then Copy Image Address.');
  const input = h('input', { type: 'url', placeholder: 'https://m.media-amazon.com/images/...', value: current || '',
    onchange: e => {
      const v = e.target.value.trim();
      if (!v) { note.textContent = ''; return onValid(null); }
      const ok = safeCover(v);
      if (ok) { note.textContent = 'Cover link accepted.'; onValid(ok); }
      else note.textContent = 'That address is not allowed. Use an image address from Amazon, Open Library, Apple Books or Google Books.';
    } });
  return field('Cover image link (optional)', h('div', null, input, note));
}

/** Shrinks a photo to a JPEG (max 1280px) and returns base64 without the prefix. */
async function photoToBase64(file) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 1280 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.8).split(',')[1];
}

async function identifyPhoto(file) {
  const token = await family.idToken();
  if (!token) throw new Error('Sign in to use photo recognition.');
  const res = await fetch('/.netlify/functions/identify', {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
    body: JSON.stringify({ image: await photoToBase64(file) }) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(res.status === 401 ? 'Photo recognition is not enabled for this account.' : (j.error || 'Photo recognition failed.'));
  return j.books || [];
}

function openAdd(opts = {}) {
  const wish = !!opts.wishlist;
  sheet(wish ? 'Add to Wishlist' : 'Add Book', (body, close) => {
    const recBy = h('input', { type: 'text', placeholder: 'A friend, a podcast, a shelf in a shop...' });
    const wishNote = h('textarea', { placeholder: 'Why you want it (optional)', style: 'min-height:70px' });
    const d = { title: '', author: '', pageCount: '', coverURL: null, status: wish ? store.WISHLIST : shelf, rating: 0, dateFinished: new Date().toISOString().slice(0, 10) };
    const results = h('div', { class: 'list', style: 'display:none' });
    const q = h('input', { type: 'search', placeholder: 'Search by title or author' });
    const title = h('input', { type: 'text', placeholder: 'Title' });
    const author = h('input', { type: 'text', placeholder: 'Author' });
    const pages = h('input', { type: 'number', min: '0', placeholder: 'Pages' });
    const amazonNote = h('div', { class: 'note', style: 'margin:4px 0 0' });
    const amazonIn = h('input', { type: 'url', placeholder: 'https://www.amazon.com/.../dp/...',
      oninput: () => {
        const info = parseAmazon(amazonIn.value);
        if (!amazonIn.value.trim()) { d.amazonCover = null; amazonNote.textContent = ''; return; }
        if (!info) { amazonNote.textContent = 'Paste the full product address from Amazon. Short amzn.to links cannot be read.'; return; }
        if (info.title && !title.value.trim()) title.value = info.title;
        d.amazonCover = info.asin ? `https://m.media-amazon.com/images/P/${info.asin}.01._SCLZZZZZZZ_.jpg` : null;
        amazonNote.textContent = 'Filled in the title from the link. Check the title and add the author. If the cover is missing, paste a cover image link below.';
      } });
    const tagsIn = h('input', { type: 'text', placeholder: 'fantasy, book club, borrowed', list: 'taglist', autocapitalize: 'none' });
    const tagList = h('datalist', { id: 'taglist' }, store.allTags().map(([t]) => h('option', { value: t })));
    const extra = h('div', { class: 'form', style: 'padding:0' });
    const drawExtra = () => {
      clear(extra);
      if (d.status === 'Finished') extra.append(
        field('Finished on', h('input', { type: 'date', value: d.dateFinished, onchange: e => { d.dateFinished = e.target.value; } })),
        field('Rating', starPicker(d.rating, v => { d.rating = v; })));
    };
    const status = h('div', { class: 'note' });
    const search = async () => {
      status.textContent = 'Searching...';
      let found = [];
      try {
        found = await searchBooks(q.value);
        status.textContent = found.length ? '' : 'No matches. Try fewer words, or type the details below.';
      } catch (e) {
        status.textContent = 'Search could not connect. Check your internet connection (or a content filter), or type the details below.';
      }
      clear(results);
      results.style.display = found.length ? '' : 'none';
      for (const r of found) results.append(h('button', { class: 'row', onclick: () => {
        Object.assign(d, { coverURL: r.coverURL, pageCount: r.pageCount });
        title.value = r.title; author.value = r.author; pages.value = r.pageCount || '';
        clear(results); results.style.display = 'none';
      } }, coverEl({ title: r.title, coverURL: r.coverURL }),
        h('div', { class: 'grow' }, h('div', null, r.title), h('div', { class: 'note', style: 'margin:0' }, r.author))));
    };
    q.addEventListener('keydown', e => { if (e.key === 'Enter') search(); });
    const pick = async (r) => {
      title.value = r.title; author.value = r.author; pages.value = '';
      clear(results); results.style.display = 'none';
      status.textContent = 'Looking up cover...';
      q.value = (r.title + ' ' + r.author).trim();
      try {
        const found = await searchBooks(q.value);
        const m = found[0];
        if (m) { Object.assign(d, { coverURL: m.coverURL, pageCount: m.pageCount }); pages.value = m.pageCount || ''; }
        status.textContent = m ? 'Filled in from the photo and catalog. Check the details.' : 'Filled in from the photo. No catalog match for the cover.';
      } catch { status.textContent = 'Filled in from the photo.'; }
    };
    const photoIn = h('input', { type: 'file', accept: 'image/*', style: 'display:none', onchange: async e => {
      const file = e.target.files[0]; e.target.value = '';
      if (!file) return;
      status.textContent = 'Reading the photo...';
      try {
        const books = await identifyPhoto(file);
        if (!books.length) { status.textContent = 'No book found in the photo. Try a closer, brighter shot of the cover.'; return; }
        status.textContent = books.length > 1 ? 'Tap a book to fill in the form.' : '';
        clear(results); results.style.display = '';
        if (wish && books.length > 1) results.append(h('button', { class: 'row', onclick: () => {
          let n = 0;
          for (const b of books) if (!store.findBook(b.title, b.author)) { const nb = store.addBook({ title: b.title, author: b.author, status: store.WISHLIST, tags: [], pageCount: 0, coverURL: null, rating: 0, dateFinished: null }); fetchCover(nb); n++; }
          close(); alert(`Added ${n} to your wishlist.`);
        } }, h('div', { class: 'grow' }, `Add all ${books.length} to Wishlist`)));
        for (const b of books) results.append(h('button', { class: 'row', onclick: () => pick(b) },
          h('div', { class: 'grow' }, h('div', null, b.title), h('div', { class: 'note', style: 'margin:0' }, b.author))));
        if (books.length === 1) pick(books[0]);
      } catch (err) { status.textContent = err.message; }
    } });
    drawExtra();
    body.append(h('div', { class: 'form' }, h('div', null, q, h('button', { class: 'btn alt', style: 'margin-top:8px', onclick: search }, 'Search'),
      family.enabled ? h('button', { class: 'btn alt', style: 'margin:8px 0 0 8px', onclick: () => photoIn.click() }, 'Scan a photo') : null, photoIn), status, results,
      field('Amazon link (optional)', h('div', null, amazonIn, amazonNote)),
      field('Title', title), field('Author', author), field('Pages', pages),
      coverLinkField('', v => { d.coverLink = v; }),
      field('Tags (separate with commas)', h('div', null, tagsIn, tagList)),
      wish ? field('Recommended by (optional)', recBy) : null,
      wish ? field('Note (optional)', wishNote) : null,
      wish ? null : field('Shelf', statusSelect(d.status, v => { d.status = v; drawExtra(); })), extra,
      h('button', { class: 'btn', onclick: () => {
        if (!title.value.trim()) { title.focus(); return; }
        const dup = store.findBook(title.value.trim(), author.value.trim());
        if (dup) { alert(dup.status === store.WISHLIST ? 'That book is already on your wishlist.' : `That book is already in your library (${dup.status}).`); return; }
        const book = store.addBook({ recommendedBy: wish ? recBy.value.trim() : '', notes: wish ? wishNote.value.trim() : '', title: title.value.trim(), author: author.value.trim(), pageCount: Number(pages.value) || 0,
          coverURL: d.coverLink || d.coverURL || d.amazonCover || null, tags: store.parseTags(tagsIn.value), status: d.status, rating: d.status === 'Finished' ? d.rating : 0,
          dateFinished: d.status === 'Finished' ? d.dateFinished : null });
        if (!book.coverURL) fetchCover(book);
        close();
      } }, 'Save')));
  });
}

let fillingCovers = false;
/** Looks up covers one at a time for books that have none (for example after a restore). */
async function fillMissingCovers() {
  if (fillingCovers) return;
  fillingCovers = true;
  try {
    const todo = store.getBooks().filter(b => !b.coverURL && !b.deleted).slice(0, 80);
    for (const b of todo) {
      const r = await lookupCover(b.title, b.author).catch(() => null);
      if (r) store.updateBook(b.id, { coverURL: r.coverURL, pageCount: b.pageCount || r.pageCount });
      await new Promise(res => setTimeout(res, 400));
    }
  } finally { fillingCovers = false; }
}

async function fetchCover(book) {
  const r = await lookupCover(book.title, book.author);
  if (r) store.updateBook(book.id, { coverURL: r.coverURL, pageCount: book.pageCount || r.pageCount });
}

function tagEditor(b) {
  const cur = () => (store.getBook(b.id) || {}).tags || [];
  const chips = h('div', { class: 'chips', style: 'padding:0 0 6px' });
  const input = h('input', { type: 'text', placeholder: 'Add a tag, then press Enter', list: 'taglist', autocapitalize: 'none', enterkeyhint: 'done' });
  const list = h('datalist', { id: 'taglist' }, store.allTags().map(([t]) => h('option', { value: t })));
  const draw = () => {
    clear(chips);
    for (const t of cur()) chips.append(h('span', { class: 'chip' }, t, ' ',
      h('button', { 'aria-label': 'Remove tag ' + t, onclick: () => { store.setTags(b.id, cur().filter(x => x !== t)); draw(); } }, '✕')));
  };
  const addTag = () => {
    const more = store.parseTags(input.value);
    if (more.length) { store.setTags(b.id, [...cur(), ...more]); input.value = ''; draw(); }
  };
  input.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addTag(); } });
  input.addEventListener('blur', addTag);
  draw();
  return h('div', null, chips, input, list);
}

/** Opens WhatsApp with a ready message. The person picks who gets it inside WhatsApp. Notes are never included. */
function shareOnWhatsApp(b) {
  const rated = b.status === 'Finished' && b.rating > 0 ? ` I rated it ${b.rating}/5.` : '';
  const link = 'https://www.amazon.com/s?k=' + encodeURIComponent(`${b.title} ${b.author}`.trim());
  const text = `📚 I recommend "${b.title}"${b.author ? ' by ' + b.author : ''}.${rated}\n${link}`;
  window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank', 'noopener');
}

function openDetail(id) {
  sheet('Book', (body, close) => {
    const draw = () => {
      const b = store.getBook(id);
      if (!b) return close();
      clear(body);
      const page = h('div', { class: 'note', style: 'margin:0' }, `Page ${b.currentPage} of ${b.pageCount}`);
      body.append(
        h('div', { class: 'top' }, coverEl(b), h('div', null, h('h1', { style: 'margin:0 0 6px;font-size:20px' }, b.title),
          h('div', { class: 'note', style: 'margin:0' }, b.author), b.pageCount ? h('div', { class: 'note', style: 'margin:6px 0 0' }, `${b.pageCount} pages`) : null)),
        h('div', { class: 'form' },
          field('Shelf', statusSelect(b.status, v => { store.setStatus(id, v); draw(); })),
          b.status === 'Finished' ? field('Finished on', h('input', { type: 'date', value: b.dateFinished || '', onchange: e => store.updateBook(id, { dateFinished: e.target.value || null }) })) : null,
          b.status === 'Reading' && b.pageCount ? field('Progress', h('div', null,
            h('input', { type: 'range', min: '0', max: String(b.pageCount), value: b.currentPage, style: 'width:100%',
              oninput: e => { page.textContent = `Page ${e.target.value} of ${b.pageCount}`; },
              onchange: e => store.updateBook(id, { currentPage: Number(e.target.value) }) }), page)) : null,
          b.status === 'Finished' ? field('Rating', starPicker(b.rating, v => store.updateBook(id, { rating: v }))) : null,
          field('Tags', tagEditor(b)),
          family.enabled && fam.user ? h('div', null, h('label', null, h('input', { type: 'checkbox', checked: !!b.shared, onchange: e => { store.updateBook(id, { shared: e.target.checked }); draw(); } }), ' Share this book with family'),
            b.shared && (!prof.sharingOn || !prof.sharedWith.length) ? h('div', { class: 'note', style: 'margin:4px 0 0' }, 'No one can see it yet. In Settings, under Family sharing, turn on sharing and add family emails.') : null) : null,
          field('Notes (private, never shared)', h('textarea', { oninput: e => store.updateBook(id, { notes: e.target.value }) }, b.notes)),
          h('button', { class: 'btn', onclick: () => shareOnWhatsApp(b) }, 'Share on WhatsApp'),
          !b.coverURL ? h('button', { class: 'btn alt', onclick: async () => { await fetchCover(b); draw(); } }, 'Find cover') : null,
          coverLinkField(b.coverURL, v => { store.updateBook(id, { coverURL: v }); }),
          h('button', { class: 'btn danger', onclick: () => { if (confirm('Delete this book?')) { store.deleteBook(id); close(); } } }, 'Delete book')));
      const ta = body.querySelector('textarea'); if (ta) ta.value = b.notes;
    };
    draw();
  });
}

/* ---------- Wishlist ---------- */

function openWish(id) {
  sheet('Wishlist', (body, close) => {
    const b = store.getBook(id);
    if (!b) return close();
    const move = (status) => { store.setStatus(id, status); close(); };
    body.append(
      h('div', { class: 'top' }, coverEl(b), h('div', null, h('h1', { style: 'margin:0 0 6px;font-size:20px' }, b.title),
        h('div', { class: 'note', style: 'margin:0' }, b.author), b.pageCount ? h('div', { class: 'note', style: 'margin:6px 0 0' }, `${b.pageCount} pages`) : null)),
      h('div', { class: 'form' },
        field('Recommended by', h('input', { type: 'text', value: b.recommendedBy || '', onchange: e => store.updateBook(id, { recommendedBy: e.target.value.trim() }) })),
        field('Tags', tagEditor(b)),
        field('Note', h('textarea', { oninput: e => store.updateBook(id, { notes: e.target.value }) }, b.notes)),
        !b.coverURL ? h('button', { class: 'btn alt', onclick: async () => { await fetchCover(b); close(); openWish(id); } }, 'Find cover') : null,
        coverLinkField(b.coverURL, v => { store.updateBook(id, { coverURL: v }); }),
        h('button', { class: 'btn alt', onclick: () => shareOnWhatsApp(b) }, 'Share on WhatsApp'),
        h('button', { class: 'btn', onclick: () => move('Want to Read') }, 'Move to Want to Read'),
        h('button', { class: 'btn alt', onclick: () => move('Reading') }, 'Start reading now'),
        h('button', { class: 'btn danger', onclick: () => { if (confirm('Remove from wishlist?')) { store.deleteBook(id); close(); } } }, 'Remove from wishlist')));
    const ta = body.querySelector('textarea'); if (ta) ta.value = b.notes;
  });
}

/* ---------- Stats ---------- */

function renderStats() {
  const year = new Date().getFullYear();
  const fin = store.getBooks().filter(b => b.status === 'Finished');
  const dateOf = b => new Date(b.dateFinished || b.dateAdded);
  const thisYear = fin.filter(b => dateOf(b).getFullYear() === year);
  const rated = fin.filter(b => b.rating > 0);
  const avg = rated.length ? (rated.reduce((s, b) => s + b.rating, 0) / rated.length).toFixed(1) : '-';
  const months = Array.from({ length: 12 }, (_, m) => thisYear.filter(b => dateOf(b).getMonth() === m).length);
  const max = Math.max(1, ...months);
  const tile = (v, l) => h('div', { class: 'tile' }, h('b', null, v), h('span', null, l));
  add(h('h1', null, 'Stats'),
    h('div', { class: 'tiles' }, tile(thisYear.length, `Read in ${year}`), tile(fin.length, 'Read all time'),
      tile(fin.reduce((s, b) => s + (b.pageCount || 0), 0).toLocaleString(), 'Pages read'), tile(avg, 'Average rating')),
    h('h2', null, `Books finished per month, ${year}`),
    h('div', { class: 'chart' }, months.map((n, m) => h('div', null, n || '', h('i', { style: `height:${(100 * n) / max}%` }),
      new Date(year, m).toLocaleString(undefined, { month: 'narrow' })))));
}

/* ---------- Family ---------- */

const AUTH_MSG = {
  'invalid-credential': 'That email and password do not match.', 'wrong-password': 'That email and password do not match.',
  'user-not-found': 'No account with that email. Tap Create account.', 'invalid-email': 'Enter a valid email address.',
  'email-already-in-use': 'An account with that email exists. Tap Sign in.', 'weak-password': 'Use a password of at least 8 characters.',
  'too-many-requests': 'Too many tries. Wait a few minutes and try again.', 'network-request-failed': 'No connection. Check your internet and try again.',
  'operation-not-allowed': 'Email sign-in is turned off in Firebase.', 'missing-password': 'Enter your password.',
};
const authMsg = e => { const c = e && e.code ? e.code.replace('auth/', '') : ''; return AUTH_MSG[c] || errText(e); };

function renderLogin() {
  const email = h('input', { type: 'email', placeholder: 'Email', autocomplete: 'email', autocapitalize: 'none' });
  const pw = h('input', { type: 'password', placeholder: 'Password (8+ characters)', autocomplete: 'current-password' });
  const msg = h('div', { class: 'msg', style: 'display:none' });
  const say = t => { msg.textContent = t; msg.style.display = t ? '' : 'none'; };
  const run = (fn, needPw = true) => async () => {
    const e = email.value.trim().toLowerCase();
    if (!e) return say('Enter your email.');
    if (needPw && pw.value.length < 8) return say('Password must be at least 8 characters.');
    say(''); busy(true);
    try { localStorage.removeItem('shelf.guest'); await fn(e, pw.value); }
    catch (err) { say(authMsg(err)); busy(false); }
  };
  const buttons = [];
  const busy = on => buttons.forEach(b => { b.disabled = on; });
  const signInBtn = h('button', { class: 'btn', onclick: run(family.signIn) }, 'Sign in');
  const signUpBtn = h('button', { class: 'btn alt', onclick: run(family.signUp) }, 'Create account');
  buttons.push(signInBtn, signUpBtn);
  pw.addEventListener('keydown', ev => { if (ev.key === 'Enter') signInBtn.click(); });
  add(h('div', { class: 'login' },
    h('img', { src: 'icon-192.png', alt: '', class: 'logo' }), h('h1', null, 'Shelf'),
    h('div', { class: 'note', style: 'text-align:center' }, 'Sign in to keep your books in sync on every device.'),
    h('div', { class: 'form', style: 'padding:12px 0' }, email, pw, signInBtn, signUpBtn),
    msg,
    h('div', { style: 'text-align:center' },
      h('button', { class: 'linkbtn', onclick: async () => {
        const e = email.value.trim().toLowerCase();
        if (!e) return say('Enter your email above first, then tap Forgot password.');
        try { await family.resetPassword(e); say('If an account exists for that email, a reset link is on its way.'); } catch (err) { say(authMsg(err)); }
      } }, 'Forgot password?'),
      h('button', { class: 'linkbtn', onclick: () => { localStorage.setItem('shelf.guest', '1'); render(); } }, 'Continue without an account (this device only)'))));
  if (fam.msg) say(fam.msg);
}

const errText = e => (e && e.code ? e.code.replace('auth/', '').replace(/-/g, ' ') : (e && e.message) || 'Something went wrong');

/** Family sharing controls, shown inside Settings. */
function familySection() {
  const box = h('div');
  const prev = target;
  target = box;
  try { renderFamily(); } finally { target = prev; }
  return [h('h2', null, 'Family sharing'), box];
}

function renderFamily() {
  if (!family.enabled) {
    add(h('div', { class: 'msg' }, 'Family sharing is not set up yet. Your books work fully on this device. To turn on sharing, create a free Firebase project and paste its settings into js/firebase-config.js (steps are in README.md).'));
    return;
  }
  if (!fam.user) {
    add(h('div', { class: 'note' }, 'Sign in to share books with family.'),
      h('div', { class: 'form' }, h('button', { class: 'btn', onclick: () => { localStorage.removeItem('shelf.guest'); render(); } }, 'Sign in')));
    return;
  }
  if (!fam.user.emailVerified) {
    add(h('div', { class: 'msg' }, `Your books are already syncing. To share with family, check ${fam.user.email} for a verification email, tap the link, then come back and press the button below.`),
      h('div', { class: 'form' },
        h('button', { class: 'btn', onclick: async () => { try { fam.user = await family.refreshUser(); fam.msg = ''; } catch (e) { fam.msg = errText(e); } render(); if (fam.user && fam.user.emailVerified) loadMembers(); } }, 'I have verified my email'),
        h('button', { class: 'btn alt', onclick: async () => { try { await family.resendVerification(); fam.msg = 'Email sent.'; } catch (e) { fam.msg = errText(e); } render(); } }, 'Resend email')),
      fam.msg ? h('div', { class: 'msg' }, fam.msg) : null);
    return;
  }
  const name = h('input', { type: 'text', placeholder: 'Your name (shown to family)', value: prof.name,
    onchange: e => { prof.name = e.target.value.trim(); saveProf(); schedulePublish(); } });
  const email = h('input', { type: 'email', placeholder: "Family member's email" });
  const chips = h('div', { class: 'chips' });
  const drawChips = () => { clear(chips); for (const e of prof.sharedWith) chips.append(h('span', { class: 'chip' }, e, ' ', h('button', { 'aria-label': 'Remove', onclick: () => { prof.sharedWith = prof.sharedWith.filter(x => x !== e); saveProf(); drawChips(); schedulePublish(); } }, '✕'))); };
  drawChips();
  add(
    h('h2', null, 'Share books with family'),
    h('div', { class: 'form' }, name,
      h('label', null, h('input', { type: 'checkbox', checked: prof.sharingOn, onchange: e => { prof.sharingOn = e.target.checked; saveProf(); schedulePublish(0); } }), ' Let the people below see the books I choose'),
      h('div', { style: 'display:flex;gap:8px' }, email, h('button', { class: 'btn', onclick: () => {
        const v = email.value.trim().toLowerCase();
        if (/^\S+@\S+\.\S+$/.test(v) && !prof.sharedWith.includes(v) && prof.sharedWith.length < 10) { prof.sharedWith.push(v); saveProf(); email.value = ''; drawChips(); schedulePublish(); }
      } }, 'Add'))), chips,
    h('div', { class: 'note' }, 'Open a book and turn on Share this book with family. They see only those books: title, author, shelf, rating and progress. Tags and notes stay private. They must sign up with the same email address.'),
    h('div', { class: 'form', style: 'grid-template-columns:1fr 1fr' },
      h('button', { class: 'btn alt', onclick: () => { if (confirm('Share all your books with family?')) store.setAllShared(true); } }, 'Share all books'),
      h('button', { class: 'btn alt', onclick: () => store.setAllShared(false) }, 'Stop sharing all')),
    fam.msg ? h('div', { class: 'msg' }, fam.msg) : null,
    h('h2', null, 'Shared with me'),
    fam.members.length ? h('div', { class: 'list' }, fam.members.map(m => h('button', { class: 'row', onclick: () => openMember(m) },
      h('div', { class: 'grow' }, h('div', null, m.name), h('div', { class: 'note', style: 'margin:0' }, `${m.books.length} books`))))) :
      h('div', { class: 'note' }, fam.busy ? 'Loading...' : 'No one has shared books with you yet.'),
    h('div', { class: 'form' }, h('button', { class: 'btn alt', onclick: loadMembers }, 'Refresh')));
}

function openMember(m) {
  sheet(m.name, body => {
    for (const s of store.STATUSES) {
      const items = m.books.filter(b => b.status === s);
      if (!items.length) continue;
      body.append(h('h2', null, `${s} (${items.length})`), h('div', { class: 'list' }, items.map(b => h('div', { class: 'row' }, coverEl(b),
        h('div', { class: 'grow' }, h('div', null, b.title), h('div', { class: 'note', style: 'margin:0' }, b.author),
          s === 'Reading' && b.pageCount ? h('div', { class: 'bar' }, h('i', { style: `width:${Math.min(100, 100 * b.currentPage / b.pageCount)}%` })) : null,
          s === 'Finished' && b.rating ? h('div', { class: 'star' }, stars(Math.min(5, b.rating))) : null)))));
    }
    if (!m.books.length) body.append(h('div', { class: 'empty' }, 'No books shared yet.'));
  });
}

async function loadMembers() {
  if (!fam.user || !fam.user.emailVerified) return;
  fam.busy = true; if (tab === 'settings') render();
  try { fam.members = await family.loadFamily(fam.user.email.toLowerCase()); fam.msg = ''; }
  catch (e) { fam.msg = 'Could not load family lists: ' + errText(e); }
  fam.busy = false; if (tab === 'settings') render();
}

let pubTimer;
function schedulePublish(delay = 3000) {
  clearTimeout(pubTimer);
  if (!family.enabled || !prof.sharingOn || !prof.name || !fam.user || !fam.user.emailVerified) return;
  pubTimer = setTimeout(async () => {
    try { await family.publish(prof, store.getBooks().filter(b => b.shared && b.status !== store.WISHLIST)); fam.msg = ''; }
    catch (e) { fam.msg = 'Could not update your shared list: ' + errText(e); if (tab === 'settings') render(); }
  }, delay);
}

/* ---------- Settings ---------- */

function renderSettings() {
  gdrive.preload();
  const msg = h('div', { class: 'msg', style: 'display:none' });
  const say = t => { msg.textContent = t; msg.style.display = ''; };
  const file = h('input', { type: 'file', accept: 'application/json,.json', style: 'display:none', onchange: async e => {
    const f = e.target.files[0]; if (!f) return;
    try { const n = store.importJSON(await f.text()); say(`Restored ${n} book${n === 1 ? '' : 's'}. Finding covers...`); fillMissingCovers(); } catch (err) { say('Restore failed: ' + err.message); }
  } });
  add(h('h1', null, 'Settings'),
    h('h2', null, 'Backup'),
    h('div', { class: 'form' },
      h('button', { class: 'btn', onclick: () => {
        const a = h('a', { href: URL.createObjectURL(new Blob([store.exportJSON()], { type: 'application/json' })), download: `Shelf-Backup-${new Date().toISOString().slice(0, 10)}.json` });
        document.body.append(a); a.click(); a.remove(); say('Backup downloaded. Save it to iCloud Drive, Google Drive or Dropbox from the Files app.');
      } }, 'Back up library'),
      h('button', { class: 'btn alt', onclick: () => file.click() }, 'Restore from backup'), file),
    gdrive.enabled ? [h('h2', null, 'Google Drive'), h('div', { class: 'form' },
      h('button', { class: 'btn', onclick: async () => {
        try { say('Backing up...'); await gdrive.backup(store.exportJSON()); say('Backed up to Google Drive just now.'); } catch (err) { say('Drive backup failed: ' + err.message); }
      } }, 'Back up to Google Drive'),
      h('button', { class: 'btn alt', onclick: async () => {
        try { say('Looking for your backup...'); const t = await gdrive.restore(); if (t === null) return say('No backup found in Google Drive yet.');
          const n = store.importJSON(t); say(`Restored ${n} book${n === 1 ? '' : 's'} from Google Drive.`); fillMissingCovers(); } catch (err) { say('Drive restore failed: ' + err.message); }
      } }, 'Restore from Google Drive'),
      h('div', { class: 'note', style: 'margin:0' }, gdrive.lastBackup() ? `Last Drive backup: ${ago(gdrive.lastBackup())}.` : 'No Drive backup yet. Shelf saves one file named Shelf-Backup.json and can see nothing else in your Drive.'))] :
      [h('h2', null, 'Google Drive'), h('div', { class: 'note' }, 'Drive backup is not set up yet. See README.md (Google Drive backup) to turn it on.')],
    h('div', { class: 'note' }, `Your ${store.getBooks().length} books are stored only in this browser unless you turn on family sharing. Clearing Safari website data deletes them, so back up now and then.`), msg,
    familySection(),
    family.enabled ? [h('h2', null, 'Account and sync'), fam.user ? h('div', { class: 'form' },
      h('div', { class: 'note', style: 'margin:0' }, `Signed in as ${fam.user.email}`),
      h('div', { class: 'note', style: 'margin:0', id: 'syncline' }, sync.text || 'Sync starting...'),
      h('button', { class: 'btn alt', onclick: () => { store.markAllDirty(); pushNow(); } }, 'Sync now'),
      h('button', { class: 'btn alt', onclick: () => family.signOutUser() }, 'Sign out')) :
      h('div', { class: 'form' }, h('div', { class: 'note', style: 'margin:0' }, 'Not signed in. Your books are saved on this device only.'),
        h('button', { class: 'btn', onclick: () => { localStorage.removeItem('shelf.guest'); render(); } }, 'Sign in to sync'))] : null,
    h('h2', null, 'Install on iPhone'),
    h('div', { class: 'note' }, 'Open this page in Safari, tap the Share button, then Add to Home Screen. Shelf then opens full screen like an app.'));
}

/* ---------- Sync (own library across devices) ---------- */

const sync = { text: '', uid: null, first: true, timer: null, profTimer: null };
const clock = () => new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
function setSync(t) {
  sync.text = t;
  const el = document.getElementById('syncline');
  if (el) el.textContent = t || 'Sync starting...';
  else if (tab === 'settings') render();
}

async function beginSync(u) {
  const last = localStorage.getItem('shelf.syncUid');
  if (last && last !== u.uid && store.getBooks().length &&
      !confirm('This device has books from a different account. OK adds them to this account. Cancel removes them from this device.')) {
    store.clearAll();
  }
  localStorage.setItem('shelf.syncUid', u.uid);
  sync.uid = u.uid; sync.first = true;
  setSync('Syncing...');
  try {
    await family.startSync(u.uid, {
      onBooks: docs => {
        store.applyRemote(docs);
        if (sync.first) { sync.first = false; store.markNewerAsDirty(docs); }
        pushNow();
        if (!sync.pushing) setSync('Synced at ' + clock());
      },
      onProfile: applyProfile,
      onError: e => setSync('Sync problem: ' + errText(e)),
    });
  } catch (e) { setSync('Sync problem: ' + errText(e)); }
}

function endSync() { family.stopSync(); sync.uid = null; clearTimeout(sync.timer); setSync(''); }

function schedulePush(delay = 1500) {
  clearTimeout(sync.timer);
  if (sync.uid) sync.timer = setTimeout(pushNow, delay);
}

async function pushNow() {
  if (!sync.uid || sync.pushing) return;
  const batch = store.takeDirty();
  if (!batch.length) return;
  sync.pushing = true;
  try { await family.pushBooks(sync.uid, batch); setSync('Synced at ' + clock()); }
  catch (e) { store.requeue(batch); setSync('Sync problem: ' + errText(e)); }
  sync.pushing = false;
}

function applyProfile(d) {
  if (!d || (d.profileUpdatedAt || 0) < (prof.updatedAt || 0)) {          // this device is newer: send it up
    if (prof.updatedAt) scheduleProfilePush(0);
    return;
  }
  if ((d.profileUpdatedAt || 0) > (prof.updatedAt || 0)) {                 // cloud is newer: take it
    prof.name = d.name || '';
    prof.sharedWith = Array.isArray(d.sharedWith) ? d.sharedWith : [];
    prof.sharingOn = !!d.sharingOn;
    prof.updatedAt = d.profileUpdatedAt;
    storeProf();
    if (tab === 'settings') render();
    schedulePublish();
  }
}

function scheduleProfilePush(delay = 800) {
  clearTimeout(sync.profTimer);
  if (!sync.uid) return;
  sync.profTimer = setTimeout(() => family.saveProfile(sync.uid, prof).catch(e => setSync('Sync problem: ' + errText(e))), delay);
}

/* ---------- Boot ---------- */

store.onChange(() => { if (tab === 'library') { const y = window.scrollY; render(); window.scrollTo(0, y); } else if (tab === 'stats') render(); schedulePublish(); schedulePush(); });
render();
setTimeout(fillMissingCovers, 3000); // covers for books added without one (restore, sync)
if (family.enabled) {
  family.onAuth(u => {
    fam.ready = true; fam.user = u; fam.msg = '';
    if (u) { localStorage.removeItem('shelf.guest'); beginSync(u); } else endSync();
    if (u && u.emailVerified) { loadMembers(); schedulePublish(1000); }
    render();
  }).catch(() => { fam.ready = true; fam.msg = 'Could not reach the sign-in service. Check your connection.'; render(); });
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
