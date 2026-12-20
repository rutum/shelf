// One-tap Google Drive backup. Uses Google Identity Services with the drive.file scope, so the
// app can only touch the single backup file it creates, never the rest of the user's Drive.
import { googleClientId } from './google-config.js';

export const enabled = Boolean(googleClientId);
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const NAME = 'Shelf-Backup.json';
const API = 'https://www.googleapis.com';
let gis;

function loadGIS() {
  gis ||= new Promise((resolve, reject) => {
    if (window.google && window.google.accounts && window.google.accounts.oauth2) return resolve();
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.onload = resolve;
    s.onerror = () => { gis = null; reject(new Error('Could not load Google sign-in.')); };
    document.head.append(s);
  });
  return gis;
}
/** Call early (for example when Settings opens) so the sign-in popup is not delayed by a download. */
export function preload() { if (enabled) loadGIS().catch(() => {}); }

function accessToken() {
  return loadGIS().then(() => new Promise((resolve, reject) => {
    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: googleClientId,
      scope: SCOPE,
      callback: r => (r.error ? reject(new Error(r.error_description || r.error)) : resolve(r.access_token)),
      error_callback: e => reject(new Error(e.type === 'popup_closed' ? 'Google sign-in was closed.' : (e.message || e.type || 'Google sign-in failed.'))),
    });
    client.requestAccessToken();
  }));
}

async function api(token, path, init = {}) {
  const res = await fetch(API + path, { ...init, headers: { Authorization: `Bearer ${token}`, ...(init.headers || {}) } });
  if (!res.ok) throw new Error(`Google Drive said ${res.status}.`);
  return res;
}

async function findFile(token) {
  const q = encodeURIComponent(`name='${NAME}' and trashed=false`);
  const res = await api(token, `/drive/v3/files?q=${q}&fields=files(id,modifiedTime)&pageSize=1`);
  return (await res.json()).files[0] || null;
}

/** Saves the backup text to Drive, replacing the previous backup file (Drive keeps its version history). */
export async function backup(text) {
  const token = await accessToken();
  const file = await findFile(token);
  if (file) {
    await api(token, `/upload/drive/v3/files/${file.id}?uploadType=media`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: text });
  } else {
    const boundary = 'shelf' + Math.random().toString(36).slice(2);
    const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n` +
      JSON.stringify({ name: NAME, mimeType: 'application/json' }) +
      `\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${text}\r\n--${boundary}--`;
    await api(token, '/upload/drive/v3/files?uploadType=multipart', {
      method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body });
  }
  localStorage.setItem('shelf.driveLast', String(Date.now()));
}

/** Returns the backup text from Drive, or null if no backup exists yet. */
export async function restore() {
  const token = await accessToken();
  const file = await findFile(token);
  if (!file) return null;
  return (await api(token, `/drive/v3/files/${file.id}?alt=media`)).text();
}

export const lastBackup = () => Number(localStorage.getItem('shelf.driveLast')) || 0;
