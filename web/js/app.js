import { h, clear, coverEl, stars, sheet, safeCover } from './ui.js';
import * as store from './store.js';
import { searchBooks, lookupCover, lookupSummary, cachedSummary, RETRY } from './openlibrary.js';
import * as family from './family.js';
import * as gdrive from './gdrive.js';

const root = document.getElementById('app');
const tabsEl = document.getElementById('tabs');
const APP_VERSION = 55;   // bumped with sw.js each release, shown in Settings so a stale copy is easy to spot
const TABS = [['library', 'Library', '📚'], ['friends', 'Friends', '👥'], ['stats', 'Stats', '📊'], ['settings', 'Settings', '⚙️']];
const SHORT = { 'Reading': 'Reading', 'Want to Read': 'To Read', 'Finished': 'Finished', 'Abandoned': 'Abandoned', 'Wishlist': 'Wishlist' };

// Appends to the page; flattens arrays and skips null/false so conditional sections never print as text.
let target = root;
const add = (...kids) => target.append(...kids.flat(Infinity).filter(k => k != null && k !== false));

let tab = 'library', shelf = 'Reading', query = '', tagFilter = null;
const fam = { user: null, msg: '', prof: null, members: [], busy: false };

function go(t) { tab = t; render(); if (t === 'friends') loadMembers(); }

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
  ({ library: renderLibrary, friends: renderFriends, stats: renderStats, settings: renderSettings })[tab]();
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

// A <label> forwards taps to its first control, so on iPhone every tap on a row of buttons (stars, tag chips)
// hit the first one. Only wrap a field in a label when it holds a single control.
function field(label, input) {
  const controls = input && input.querySelectorAll ? input.querySelectorAll('button,input,select,textarea').length : 1;
  return h(controls > 1 ? 'div' : 'label', null, h('div', { class: 'note', style: 'margin:0 0 4px' }, label), input);
}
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
  const note = h('div', { class: 'note', style: 'margin:4px 0 0' }, 'Pick a photo of the cover from your device, or paste an image link.');
  const photo = h('input', { type: 'file', accept: 'image/*', style: 'display:none', onchange: async e => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    try {
      const bmp = await createImageBitmap(f);
      const k = Math.min(1, 400 / Math.max(bmp.width, bmp.height));
      const c = document.createElement('canvas');
      c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      const url = c.toDataURL('image/jpeg', 0.8);
      if (!safeCover(url)) throw new Error('That photo is too large.');
      input.value = ''; note.textContent = 'Cover photo saved.'; onValid(url);
    } catch (err) { note.textContent = 'Could not use that photo: ' + err.message; }
  } });
  const input = h('input', { type: 'url', placeholder: 'https://m.media-amazon.com/images/...', value: current && !current.startsWith('data:') ? current : '',
    onchange: e => {
      const v = e.target.value.trim();
      if (!v) { note.textContent = ''; return onValid(null); }
      const ok = safeCover(v);
      if (ok) { note.textContent = 'Cover link accepted.'; onValid(ok); }
      else note.textContent = 'That address is not allowed. Use an image address from Amazon, Open Library, Apple Books or Google Books, or choose a photo instead.';
    } });
  return field('Cover (optional)', h('div', null, h('button', { type: 'button', class: 'btn alt', onclick: () => photo.click() }, 'Choose a cover photo'), photo, input, note));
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
    drawExtra();
    body.append(h('div', { class: 'form' }, h('div', null, q, h('button', { class: 'btn alt', style: 'margin-top:8px', onclick: search }, 'Search')), status, results,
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
// Books whose saved cover address no longer loads. They count as "no cover" for the next lookup.
const brokenCovers = new Map();
let brokenTimer;
window.addEventListener('shelf-cover-broken', e => {
  if (!e.detail || !e.detail.id || !navigator.onLine) return;
  brokenCovers.set(e.detail.id, e.detail.url);
  clearTimeout(brokenTimer);
  brokenTimer = setTimeout(fillMissingCovers, 2500);
});
/** Looks up covers for books that have none, four at a time. Returns { found, left } for the Settings button. */
async function fillMissingCovers({ limit = 100000, force = false, onProgress } = {}) {
  if (fillingCovers) return null;
  fillingCovers = true;
  let found = 0, done = 0, stop = false, toast = null;
  try {
    // Books with no cover found are retried after a day, so a launch does not repeat every failed search.
    let tried = {};
    try { tried = JSON.parse(localStorage.getItem('shelf.coverTried')) || {}; } catch { /* start fresh */ }
    const retryAfter = 86400000;   // a book with no cover found is tried again after a day
    const missing = b => !b.coverURL || !safeCover(b.coverURL) || (brokenCovers.has(b.id) && brokenCovers.get(b.id) === b.coverURL);
    const all = store.getBooks().filter(b => missing(b) && (force || Date.now() - (tried[b.id] || 0) > retryAfter));
    const todo = all.slice(0, limit);
    toast = all.length > 3 ? h('div', { class: 'toast' }, `Finding covers: 0 of ${all.length}`) : null;
    if (toast) document.body.append(toast);
    const progress = (d, f, t) => { if (toast) toast.textContent = `Finding covers: ${d} of ${t}`; if (onProgress) onProgress(d, f, t); };
    const worker = async () => {
      while (!stop && todo.length) {
        const b = todo.shift();
        let r;
        try { r = await lookupCover(b.title, b.author, true, b.coverURL ? [b.coverURL] : []); }
        catch { stop = true; break; }   // no connection to the catalogs: stop and retry next time, without marking books as tried
        if (r === RETRY) { /* Apple is rate limiting: look again later, do not mark as tried */ }
        else if (r) { store.updateBook(b.id, { coverURL: r.coverURL, pageCount: b.pageCount || r.pageCount }); brokenCovers.delete(b.id); found++; }
        else { tried[b.id] = Date.now(); localStorage.setItem('shelf.coverTried', JSON.stringify(tried)); }
        done++;
        progress(done, found, all.length);
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    return { found, left: store.getBooks().filter(b => !b.coverURL).length, offline: stop };
  } finally { if (toast) toast.remove(); fillingCovers = false; }
}

async function fetchCover(book) {
  const r = await lookupCover(book.title, book.author);
  if (r) store.updateBook(book.id, { coverURL: r.coverURL, pageCount: book.pageCount || r.pageCount });
  return !!r;
}

/** Find cover / Find a different cover. Shows what is happening, and skips the cover the book already has. */
function coverFinder(b, onDone) {
  const status = h('div', { class: 'note', style: 'margin:4px 0 0' });
  const btn = h('button', { type: 'button', class: 'btn alt' }, b.coverURL ? 'Find a different cover' : 'Find cover');
  btn.onclick = async () => {
    const label = btn.textContent;
    btn.disabled = true; btn.textContent = 'Looking...'; status.textContent = 'Searching Apple Books, Open Library and Amazon...';
    let r = null, failed = false;
    try { r = await lookupCover(b.title, b.author, true, b.coverURL ? [b.coverURL] : []); } catch { failed = true; }
    btn.disabled = false; btn.textContent = label;
    if (r === RETRY) status.textContent = 'Apple Books is limiting searches right now. Wait a minute and try again.';
    else if (r) { store.updateBook(b.id, { coverURL: r.coverURL, pageCount: b.pageCount || r.pageCount }); status.textContent = 'Cover updated.'; onDone(); }
    else status.textContent = failed ? 'Could not reach the book catalogs. Check your connection and try again.'
      : (b.coverURL ? 'No other cover found. Use "Choose a cover photo" to pick one yourself.' : 'No cover found. Use "Choose a cover photo" to pick one yourself.');
  };
  return h('div', null, btn, status);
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

const coverFiles = new Map();
/** Downloads the cover ahead of time, so Share opens instantly (phones only allow sharing right after a tap). */
function coverFile(b) {
  const url = safeCover(b.coverURL);
  if (!url) return Promise.resolve(null);
  if (!coverFiles.has(url)) coverFiles.set(url, fetch(url).then(async res => {
    const blob = await res.blob();
    if (!res.ok || !/^image\//.test(blob.type)) return null;
    return new File([blob], 'cover.' + blob.type.split('/')[1].replace('jpeg', 'jpg'), { type: blob.type });
  }).catch(() => null));   // a cover host that blocks downloads: share the text without the image
  return coverFiles.get(url);
}

/** Opens the phone's share sheet (WhatsApp, Mail, Messages...) with the cover and a short message. Notes are never included. */
async function shareBook(b) {
  const rated = b.status === 'Finished' && b.rating > 0 ? ` I rated it ${b.rating}/5.` : '';
  const link = 'https://www.amazon.com/s?k=' + encodeURIComponent(`${b.title} ${b.author}`.trim());
  const blurb = cachedSummary(b.id).split('\n')[0].slice(0, 300);
  const text = `📚 I recommend "${b.title}"${b.author ? ' by ' + b.author : ''}.${rated}${blurb ? '\n\n' + blurb : ''}\n\n${link}`;
  const data = { title: b.title, text };
  const file = await coverFile(b);
  if (file && navigator.canShare && navigator.canShare({ files: [file] })) data.files = [file];
  if (navigator.share) {
    try { await navigator.share(data); } catch (e) { if (e && e.name !== 'AbortError') alert('Could not open sharing: ' + e.message); }
    return;
  }
  try { await navigator.clipboard.writeText(text); alert('Sharing is not available in this browser. The message was copied, so you can paste it anywhere.'); }
  catch { prompt('Copy this message:', text); }
}

/** Book summary, looked up when the book is opened. Shown as plain text only. */
function summaryBox(b) {
  coverFile(b);
  const wrap = h('div');
  const text = h('div', { class: 'note', style: 'margin:12px 16px 4px;padding:12px 14px;background:var(--card);border-radius:12px;white-space:pre-line;line-height:1.5;font-size:15px;color:var(--text)' });
  const editBtn = h('button', { class: 'linkbtn', style: 'margin:0 16px 8px' }, 'Edit summary');
  const show = () => {
    const mine = (store.getBook(b.id) || b).summary;
    if (mine) { text.textContent = mine; return; }
    const cached = cachedSummary(b.id);
    if (cached) { text.textContent = cached; return; }
    text.textContent = 'Looking for a summary...';
    lookupSummary(b.id, b.title, b.author).then(t => { text.textContent = t || 'No summary found for this book. Tap Edit summary to add your own.'; })
      .catch(() => { text.textContent = 'No summary found for this book. Tap Edit summary to add your own.'; });
  };
  editBtn.onclick = () => {
    const cur = (store.getBook(b.id) || b).summary || cachedSummary(b.id) || '';
    const ta = h('textarea', { style: 'min-height:120px;margin:12px 16px 4px;width:calc(100% - 32px)', placeholder: 'Paste or write a summary' });
    ta.value = cur;
    const save = h('button', { class: 'btn', style: 'margin:0 16px 8px;width:calc(100% - 32px)', onclick: () => {
      store.updateBook(b.id, { summary: ta.value.trim().slice(0, 3000) });
      clear(wrap); wrap.append(text, editBtn); show();
    } }, 'Save summary');
    clear(wrap); wrap.append(ta, save);
  };
  wrap.append(text, editBtn);
  show();
  return wrap;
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
        summaryBox(b),
        h('div', { class: 'form' },
          field('Shelf', statusSelect(b.status, v => { store.setStatus(id, v); draw(); })),
          b.status === 'Finished' ? field('Finished on', h('input', { type: 'date', value: b.dateFinished || '', onchange: e => store.updateBook(id, { dateFinished: e.target.value || null }) })) : null,
          b.status === 'Reading' && b.pageCount ? field('Progress', h('div', null,
            h('input', { type: 'range', min: '0', max: String(b.pageCount), value: b.currentPage, style: 'width:100%',
              oninput: e => { page.textContent = `Page ${e.target.value} of ${b.pageCount}`; },
              onchange: e => store.updateBook(id, { currentPage: Number(e.target.value) }) }), page)) : null,
          b.status === 'Finished' ? field('Rating', starPicker(b.rating, v => store.updateBook(id, { rating: v }))) : null,
          field('Tags', tagEditor(b)),
          field('Notes (private, never shared)', h('textarea', { oninput: e => store.updateBook(id, { notes: e.target.value }) }, b.notes)),
          h('button', { class: 'btn', onclick: () => shareBook(b) }, 'Share'),
          coverFinder(b, draw),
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
      summaryBox(b),
      h('div', { class: 'form' },
        field('Recommended by', h('input', { type: 'text', value: b.recommendedBy || '', onchange: e => store.updateBook(id, { recommendedBy: e.target.value.trim() }) })),
        field('Tags', tagEditor(b)),
        field('Note', h('textarea', { oninput: e => store.updateBook(id, { notes: e.target.value }) }, b.notes)),
        coverFinder(b, () => { close(); openWish(id); }),
        coverLinkField(b.coverURL, v => { store.updateBook(id, { coverURL: v }); }),
        h('button', { class: 'btn alt', onclick: () => shareBook(b) }, 'Share'),
        h('button', { class: 'btn', onclick: () => move('Want to Read') }, 'Move to Want to Read'),
        h('button', { class: 'btn alt', onclick: () => move('Reading') }, 'Start reading now'),
        h('button', { class: 'btn danger', onclick: () => { if (confirm('Remove from wishlist?')) { store.deleteBook(id); close(); } } }, 'Remove from wishlist')));
    const ta = body.querySelector('textarea'); if (ta) ta.value = b.notes;
  });
}

/* ---------- Stats ---------- */

function openPeriod(title, inPeriod, byMonth) {
  sheet(title, (body) => {
    const draw = () => {
      clear(body);
      const list = store.getBooks().filter(b => b.status === 'Finished' && inPeriod(b))
        .sort((a, b) => String(a.dateFinished || '').localeCompare(String(b.dateFinished || '')) || a.title.localeCompare(b.title));
      body.append(h('p', { class: 'note', style: 'margin:0 0 8px' }, `${list.length} ${list.length === 1 ? 'book' : 'books'}. Change a date if it is wrong: the book moves to the right ${byMonth ? 'year and month' : 'year'}.`));
      let last = -1;
      for (const b of list) {
        const m = new Date(b.dateFinished || b.dateAdded).getMonth();
        if (byMonth && m !== last) { last = m; body.append(h('h2', { style: 'margin:14px 0 4px' }, new Date(2000, m).toLocaleString(undefined, { month: 'long' }))); }
        body.append(h('div', { class: 'yb' },
          h('button', { class: 'ybt', onclick: () => openDetail(b.id) }, h('b', null, b.title), h('span', null, b.author)),
          h('input', { type: 'date', value: b.dateFinished || '', onchange: e => { store.updateBook(b.id, { dateFinished: e.target.value || null }); draw(); } })));
      }
    };
    draw();
  });
}
const openYear = (year, dateOf) => openPeriod(`Books read in ${year}`, b => dateOf(b).getFullYear() === year, true);
const openMonth = (year, m, dateOf) => openPeriod(`Books read in ${new Date(year, m).toLocaleString(undefined, { month: 'long' })} ${year}`,
  b => { const d = dateOf(b); return d.getFullYear() === year && d.getMonth() === m; }, false);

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
  const perYear = new Map();
  fin.forEach(b => { const y = dateOf(b).getFullYear(); if (y) perYear.set(y, (perYear.get(y) || 0) + 1); });
  const years = [...perYear.keys()].sort((a, b) => b - a);
  const yMax = Math.max(1, ...perYear.values());
  add(h('h1', null, 'Stats'),
    h('div', { class: 'tiles' }, tile(thisYear.length, `Read in ${year}`), tile(fin.length, 'Read all time'),
      tile(fin.reduce((s, b) => s + (b.pageCount || 0), 0).toLocaleString(), 'Pages read'), tile(avg, 'Average rating'),
      tile(store.getBooks().filter(b => b.status === 'Abandoned').length, 'Abandoned'), tile(store.getBooks().filter(b => b.status === 'Reading').length, 'Reading now')),
    h('h2', null, 'Books read per year'),
    h('div', { class: 'years' }, years.length ? years.map(y => h('button', { class: 'yrow', onclick: () => openYear(y, dateOf) }, h('span', null, String(y)),
      h('div', { class: 'ybar' }, h('i', { style: `width:${(100 * perYear.get(y)) / yMax}%` })), h('b', null, String(perYear.get(y))))) : h('p', { class: 'muted' }, 'No finished books yet.')),
    h('h2', null, `Books finished per month, ${year} (tap a month)`),
    h('div', { class: 'chart' }, months.map((n, m) => h('button', { class: 'mcol', onclick: () => openMonth(year, m, dateOf) }, n || '', h('i', { style: `height:${(100 * n) / max}%` }),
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

/* ---------- Sharing shelves with chosen people ---------- */

const sharedBooks = () => store.getBooks().filter(b => b.status !== store.WISHLIST);
let pubTimer, pubSig = '';
function schedulePublish(delay = 3000) {
  clearTimeout(pubTimer);
  if (!family.enabled || !fam.user || !fam.prof || !fam.prof.sharingOn) return;
  pubTimer = setTimeout(() => saveSharing(false), delay);
}

async function saveSharing(rerender = true) {
  const p = fam.prof;
  if (!fam.user || !p) return;
  const fin = sharedBooks();
  const sig = JSON.stringify([p.name, p.sharedWith, p.sharingOn, fin.map(b => [b.id, b.status, b.rating, b.coverURL, b.dateFinished])]);
  if (sig === pubSig) return;
  try { await family.publish(fam.user.uid, p, fin); pubSig = sig; fam.msg = ''; }
  catch (e) { fam.msg = 'Could not update sharing: ' + errText(e); if (tab === 'settings') render(); }
}

/** A friend may already have a cover (for example one they added by hand) for a book that has none here. */
function fillCoversFromFriends() {
  // Match on the short title (before a colon or bracket) and the author's last name, so small differences
  // between two people's copies (a subtitle, "Last, First", initials) still find the same book.
  const short = t => String(t || '').toLowerCase().split(/[:(\[]/)[0].replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const last = a => { const w = String(a || '').toLowerCase().replace(/[^a-z, ]+/g, ' ').trim(); return w.includes(',') ? w.split(',')[0].trim().split(' ').pop() : w.split(/\s+/).pop() || ''; };
  const byBoth = new Map(), byTitle = new Map();
  for (const m of fam.members) for (const b of m.books) {
    if (!b.coverURL || !safeCover(b.coverURL)) continue;
    byBoth.set(short(b.title) + '|' + last(b.author), b);
    byTitle.set(short(b.title), byTitle.has(short(b.title)) ? null : b);   // null when two different books share a title
  }
  for (const b of store.getBooks()) {
    if (b.coverURL) continue;
    const f = byBoth.get(short(b.title) + '|' + last(b.author)) || byTitle.get(short(b.title));
    if (f) store.updateBook(b.id, { coverURL: f.coverURL, pageCount: b.pageCount || f.pageCount || 0 });
  }
}

async function loadMembers() {
  if (!fam.user || !fam.user.emailVerified || fam.busy) return;
  const redraw = () => { if (tab === 'settings' || tab === 'friends') { const y = window.scrollY; render(); window.scrollTo(0, y); } };
  fam.busy = true; redraw();
  try { fam.members = await family.loadFamily(fam.user.email.toLowerCase()); fam.msg = ''; }
  catch (e) { fam.msg = 'Could not load shared lists: ' + (e.message || errText(e)); }
  fillCoversFromFriends();
  fam.busy = false; fam.updated = new Date();
  redraw();
}

let friendShelf = 'Reading', friendPick = null;
const friendCovers = new Map();   // book id -> cover address found here (or '' when none exists)

/** A "Summary" toggle for a friend's book: looks the description up when first opened, then shows it as plain text. */
function summaryToggle(b) {
  const id = store.keyFor(b.title, b.author || '');
  const box = h('div', { class: 'note', style: 'display:none;margin:6px 0 0;padding:10px 12px;background:var(--card);border-radius:10px;white-space:pre-line;line-height:1.45;font-size:14px;color:var(--text)' });
  let loaded = false;
  const btn = h('button', { class: 'linkbtn', style: 'display:inline;width:auto;padding:4px 0;text-align:left' }, 'Show summary');
  btn.onclick = () => {
    const open = box.style.display === 'none';
    box.style.display = open ? '' : 'none';
    btn.textContent = open ? 'Hide summary' : 'Show summary';
    if (open && !loaded) {
      loaded = true;
      const mine = (store.getBook(id) || {}).summary || cachedSummary(id);
      if (mine) { box.textContent = mine; return; }
      box.textContent = 'Looking for a summary...';
      lookupSummary(id, b.title, b.author || '').then(t => { box.textContent = t || 'No summary found for this book.'; })
        .catch(() => { box.textContent = 'No summary found for this book.'; });
    }
  };
  return h('div', null, btn, box);
}

/** One friend's shelves, shown inline: a shelf switcher and their books, each with an "Add to my list" menu. */
function friendShelves(m) {
  const list = h('div');
  const draw = () => {
    clear(list);
    const books = m.books.filter(b => b.status === friendShelf)
      .sort((a, b) => String(b.dateFinished || '').localeCompare(String(a.dateFinished || '')) || a.title.localeCompare(b.title));
    if (m.error) list.append(h('div', { class: 'msg' }, 'Could not load this list. ' + m.error));
    else if (!books.length) list.append(h('div', { class: 'empty' }, 'Nothing here yet.'));
    list.append(h('div', { class: 'list' }, books.map(b => {
      const mine = store.findBook(b.title, b.author);
      const add = h('select', { 'aria-label': 'Add to my list', onchange: e => {
        const status = e.target.value;
        if (!status) return;
        store.addBook({ title: b.title, author: b.author || '', status, pageCount: b.pageCount || 0, coverURL: b.coverURL || null, tags: [],
          recommendedBy: status === store.WISHLIST ? m.name : '', rating: 0, dateFinished: status === 'Finished' ? new Date().toISOString().slice(0, 10) : null });
        draw();
      } }, h('option', { value: '' }, 'Add to my list...'),
        h('option', { value: store.WISHLIST }, 'Wishlist'), h('option', { value: 'Want to Read' }, 'To Read'),
        h('option', { value: 'Reading' }, 'Reading'), h('option', { value: 'Finished' }, 'Finished'), h('option', { value: 'Abandoned' }, 'Abandoned'));
      return h('div', { class: 'row' }, coverEl(b),
        h('div', { class: 'grow' }, h('div', null, b.title), h('div', { class: 'note', style: 'margin:0' }, b.author),
          friendShelf === 'Finished' && b.rating ? h('div', { class: 'star' }, stars(Math.min(5, b.rating))) : null,
          summaryToggle(b),
          mine ? h('div', null, h('div', { class: 'note', style: 'margin:4px 0 2px' }, 'In your list. Change it if you picked the wrong shelf:'),
            h('select', { 'aria-label': 'Change shelf', onchange: e => {
              const v = e.target.value;
              if (v === '__remove') store.deleteBook(mine.id); else store.setStatus(mine.id, v);
              draw();
            } },
              [[store.WISHLIST, 'Wishlist'], ['Want to Read', 'To Read'], ['Reading', 'Reading'], ['Finished', 'Finished'], ['Abandoned', 'Abandoned']]
                .map(([v, l]) => h('option', { value: v, selected: v === mine.status }, l)),
              h('option', { value: '__remove' }, 'Remove from my list'))) : add));
    })));
  };
  const seg = h('div', { class: 'seg' }, store.STATUSES.map(s => h('button', { class: s === friendShelf ? 'on' : '', onclick: e => {
    friendShelf = s; [...seg.children].forEach(c => c.className = ''); e.currentTarget.className = 'on'; draw(); findFriendCovers(); } }, `${SHORT[s]} (${m.books.filter(b => b.status === s).length})`)));
  // A friend's book may have no cover on their side: look one up here, so it shows on this screen.
  let finding = false;
  const findFriendCovers = async () => {
    if (finding) return;
    finding = true;
    try {
      for (const b of m.books) {
        if (b.coverURL && safeCover(b.coverURL)) continue;
        if (!friendCovers.has(b.id)) {
          let r = null;
          try { r = await lookupCover(b.title, b.author || '', true); } catch { break; }
          if (r === RETRY) continue;   // Apple is rate limiting: try again next time
          friendCovers.set(b.id, r ? r.coverURL : '');
        }
        const u = friendCovers.get(b.id);
        if (u) { b.coverURL = u; draw(); }
      }
    } finally { finding = false; }
  };
  for (const b of m.books) if (!b.coverURL && friendCovers.get(b.id)) b.coverURL = friendCovers.get(b.id);
  draw();
  findFriendCovers();
  return [seg, list];
}

function renderFriends() {
  add(h('h1', null, 'Friends'));
  if (!family.enabled || !fam.user) {
    add(h('div', { class: 'note' }, 'Sign in to see the shelves your friends share with you.'),
      h('div', { class: 'form' }, h('button', { class: 'btn', onclick: () => { localStorage.removeItem('shelf.guest'); render(); } }, 'Sign in')));
    return;
  }
  if (!fam.user.emailVerified) {
    add(h('div', { class: 'msg' }, `To see lists shared with you, check ${fam.user.email} for a verification email, tap the link, then press the button below.`),
      h('div', { class: 'form' },
        h('button', { class: 'btn', onclick: async () => { try { fam.user = await family.refreshUser(); fam.msg = ''; } catch (e) { fam.msg = errText(e); } render(); if (fam.user && fam.user.emailVerified) loadMembers(); } }, 'I have verified my email'),
        h('button', { class: 'btn alt', onclick: async () => { try { await family.resendVerification(); fam.msg = 'Email sent.'; } catch (e) { fam.msg = errText(e); } render(); } }, 'Resend email')),
      fam.msg ? h('div', { class: 'msg' }, fam.msg) : null);
    return;
  }
  if (fam.msg) add(h('div', { class: 'msg' }, fam.msg));
  if (!fam.members.length) {
    add(h('div', { class: 'empty' }, fam.busy ? 'Loading...' : 'No one has shared their shelves with you yet. Ask a friend to add your email under Settings, Share my shelves.'),
      h('div', { class: 'form' }, h('button', { class: 'btn alt', onclick: loadMembers }, 'Refresh')));
    return;
  }
  const m = fam.members.find(x => x.uid === friendPick) || fam.members[0];
  friendPick = m.uid;
  add(h('div', { class: 'tagrow' }, fam.members.map(x => h('button', { class: 'tagchip' + (x.uid === m.uid ? ' on' : ''), onclick: () => { friendPick = x.uid; render(); } }, x.name))),
    friendShelves(m),
    h('div', { class: 'form' }, h('button', { class: 'btn alt', disabled: fam.busy, onclick: loadMembers }, fam.busy ? 'Refreshing...' : 'Refresh'),
      fam.updated ? h('div', { class: 'note', style: 'margin:0;text-align:center' }, `Updated at ${fam.updated.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}: ${fam.members.length} friend${fam.members.length === 1 ? '' : 's'}, ${m.books.length} books from ${m.name}.`) : null));
}

function sharingSection() {
  if (!family.enabled || !fam.user) return null;
  const p = fam.prof;
  if (!p) return [h('h2', null, 'Share my shelves'), h('div', { class: 'note' }, 'Loading...')];
  const name = h('input', { type: 'text', placeholder: 'Your name (shown to them)', value: p.name,
    onchange: e => { p.name = e.target.value.trim().slice(0, 60); saveSharing(false); } });
  const email = h('input', { type: 'email', placeholder: "Their email address" });
  const chips = h('div', { class: 'chips' });
  const drawChips = () => { clear(chips); for (const e of p.sharedWith) chips.append(h('span', { class: 'chip' }, e, ' ',
    h('button', { 'aria-label': 'Remove ' + e, onclick: () => { p.sharedWith = p.sharedWith.filter(x => x !== e); saveSharing(false); drawChips(); } }, '✕'))); };
  drawChips();
  const mine = [
    h('h2', null, 'Share my shelves'),
    h('div', { class: 'form' }, name,
      h('label', null, h('input', { type: 'checkbox', checked: p.sharingOn, onchange: e => { p.sharingOn = e.target.checked; saveSharing(false); } }), ' Let the people below see my shelves'),
      h('div', { style: 'display:flex;gap:8px' }, email, h('button', { class: 'btn', onclick: () => {
        const v = email.value.trim().toLowerCase();
        if (/^\S+@\S+\.\S+$/.test(v) && !p.sharedWith.includes(v) && p.sharedWith.length < 10) { p.sharedWith.push(v); email.value = ''; drawChips(); saveSharing(false); }
      } }, 'Add'))), chips,
    h('div', { class: 'note' }, 'They see the title, author, cover and rating of books on your Reading, To Read, Finished and Abandoned shelves, and can add any of them to their own list. Your wishlist, tags and notes stay private. To see each other\'s shelves, you each add the other\'s email, and each of you signs in with that email address.'),
    fam.msg ? h('div', { class: 'msg' }, fam.msg) : null,
  ];
  return mine;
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
  const csv = h('input', { type: 'file', accept: '.csv,text/csv', style: 'display:none', onchange: async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try { const r = store.importGoodreads(await f.text()); say(`Imported ${r.added} book${r.added === 1 ? '' : 's'} from Goodreads${r.skipped ? `, skipped ${r.skipped} already in your library` : ''}. Finding covers...`); fillMissingCovers(); }
    catch (err) { say('Import failed: ' + err.message); }
  } });
  add(h('h1', null, 'Settings'),
    h('h2', null, 'Backup'),
    h('div', { class: 'form' },
      h('button', { class: 'btn', onclick: () => {
        const a = h('a', { href: URL.createObjectURL(new Blob([store.exportJSON()], { type: 'application/json' })), download: `Shelf-Backup-${new Date().toISOString().slice(0, 10)}.json` });
        document.body.append(a); a.click(); a.remove(); say('Backup downloaded. Save it to iCloud Drive, Google Drive or Dropbox from the Files app.');
      } }, 'Back up library'),
      h('button', { class: 'btn alt', onclick: () => file.click() }, 'Restore from backup'), file,
      h('button', { class: 'btn alt', onclick: () => csv.click() }, 'Import from Goodreads (CSV)'), csv,
      h('button', { class: 'btn alt', onclick: async () => {
        const n = store.getBooks().filter(b => !b.coverURL || !safeCover(b.coverURL) || brokenCovers.get(b.id) === b.coverURL).length;
        if (!n) return say('Every book already has a cover that loads.');
        say(`Finding covers for ${n} book${n === 1 ? '' : 's'}. Keep this page open...`);
        const r = await fillMissingCovers({ limit: 100000, force: true, onProgress: (d, f, t) => say(`Checked ${d} of ${t} books, found ${f} covers. Keep this page open...`) });
        if (!r) return say('Already looking for covers. Give it a minute.');
        say(r.offline ? `Stopped: could not reach the book catalogs. Found ${r.found}. Try again on a good connection.` : `Done. Found ${r.found} covers. ${r.left} book${r.left === 1 ? '' : 's'} still without one: use Choose a cover photo on those.`);
      } }, 'Find missing covers')),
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
    h('div', { class: 'note' }, `Your ${store.getBooks().length} books are stored in this browser, and sync to your other devices when you sign in. Clearing Safari website data deletes them, so back up now and then.`), msg,
    sharingSection(),
    family.enabled ? [h('h2', null, 'Account and sync'), fam.user ? h('div', { class: 'form' },
      h('div', { class: 'note', style: 'margin:0' }, `Signed in as ${fam.user.email}`),
      h('div', { class: 'note', style: 'margin:0', id: 'syncline' }, sync.text || 'Sync starting...'),
      h('button', { class: 'btn alt', onclick: () => { store.markAllDirty(); pushNow(); } }, 'Sync now'),
      h('button', { class: 'btn alt', onclick: () => family.signOutUser() }, 'Sign out')) :
      h('div', { class: 'form' }, h('div', { class: 'note', style: 'margin:0' }, 'Not signed in. Your books are saved on this device only.'),
        h('button', { class: 'btn', onclick: () => { localStorage.removeItem('shelf.guest'); render(); } }, 'Sign in to sync'))] : null,
    h('div', { class: 'note', style: 'text-align:center' }, `Shelf version ${APP_VERSION}`),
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
        if (!sync.coversQueued) { sync.coversQueued = true; setTimeout(fillMissingCovers, 1500); }   // once the synced books have arrived
        if (sync.first) { sync.first = false; store.markNewerAsDirty(docs); }
        pushNow();
        if (!sync.pushing) setSync('Synced at ' + clock());
      },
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

/* ---------- Boot ---------- */

store.onChange(() => { if (tab === 'library') { const y = window.scrollY; render(); window.scrollTo(0, y); } else if (tab === 'stats') render(); schedulePublish(); schedulePush(); });
render();
setTimeout(fillMissingCovers, 3000); // covers for books added without one (restore, sync)
if (family.enabled) {
  family.onAuth(u => {
    fam.ready = true; fam.user = u; fam.msg = '';
    if (u) { localStorage.removeItem('shelf.guest'); beginSync(u); } else endSync();
    if (u) {
      family.getProfile(u.uid).then(p => { fam.prof = p; schedulePublish(2000); if (tab === 'settings') render(); }).catch(e => { fam.msg = 'Could not load sharing settings: ' + errText(e); });
      loadMembers();
    } else { fam.prof = null; fam.members = []; pubSig = ''; }
    render();
  }).catch(() => { fam.ready = true; fam.msg = 'Could not reach the sign-in service. Check your connection.'; render(); });
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
