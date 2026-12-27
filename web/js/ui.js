// DOM helpers. Untrusted text (titles, names, errors) is only ever added as text nodes,
// never as markup, so it cannot inject HTML or script.
export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === false || v == null) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked') el.checked = !!v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

export function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); }

// Only known cover hosts are ever loaded, whatever a shared record claims.
// (Open Library covers redirect to archive.org; Apple book covers live on mzstatic.com.)
const COVER_HOSTS = [/^([a-z0-9-]+\.)*media-amazon\.com$/, /^([a-z0-9-]+\.)*ssl-images-amazon\.com$/, /^books\.google\.com$/, /^covers\.openlibrary\.org$/, /^([a-z0-9-]+\.)*archive\.org$/, /^([a-z0-9-]+\.)*mzstatic\.com$/];
export function safeCover(u) {
  if (!u) return null;
  // A cover photo the user chose from their own device, shrunk to a small JPEG by the app.
  if (/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(u) && u.length < 150000) return u;
  try {
    const x = new URL(u);
    return x.protocol === 'https:' && COVER_HOSTS.some(r => r.test(x.hostname)) ? x.href : null;
  } catch { return null; }
}

export function coverEl(b) {
  const wrap = h('div', { class: 'cover' });
  const placeholder = () => { clear(wrap); wrap.append(h('div', { class: 'ph' }, b.title || '')); };
  // Apple covers are saved at 400x600 (about 70 KB). 300x450 looks the same on a phone and is about half the download.
  const src = (c => c && c.replace(/\/400x600bb\.jpg$/, '/300x450bb.jpg'))(safeCover(b.coverURL));
  // A cover address that no longer loads is reported, so the app can look for a working one.
  const broken = () => { placeholder(); window.dispatchEvent(new CustomEvent('shelf-cover-broken', { detail: { id: b.id, url: src } })); };
  if (src) wrap.append(h('img', { src, alt: '', loading: 'lazy', onerror: broken }));
  else { placeholder(); if (b.coverURL) window.dispatchEvent(new CustomEvent('shelf-cover-broken', { detail: { id: b.id, url: b.coverURL } })); }   // an address the app will not load
  return wrap;
}

export const stars = n => '★'.repeat(n) + '☆'.repeat(5 - n);

export function sheet(title, build) {
  const bg = h('div', { class: 'sheet-bg' });
  const body = h('div');
  const close = () => { bg.remove(); document.body.style.overflow = ''; };
  const box = h('div', { class: 'sheet' },
    h('header', null, h('b', null, title)),
    h('div', { class: 'sheet-body' }, body),
    h('footer', null, h('button', { onclick: close }, 'Done')));
  bg.append(box);
  bg.addEventListener('click', e => { if (e.target === bg) close(); });
  document.body.append(bg);
  document.body.style.overflow = 'hidden';
  build(body, close);
  return close;
}
