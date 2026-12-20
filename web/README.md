# Shelf (web)

Track books you have read and want to read. Works offline in the browser; optional family sharing through Firebase (free Spark plan).

## Run locally
    python3 -m http.server 8080 --bind 127.0.0.1
Open http://127.0.0.1:8080. Books are stored in the browser (localStorage).

## Turn on family sharing (one time)
1. Go to console.firebase.google.com with a personal Google account and create a project (skip Analytics).
2. Build > Authentication > Get started > enable **Email/Password**.
3. Build > Firestore Database > Create database (production mode, any US region).
4. Firestore > Rules: paste the contents of `firestore.rules` and Publish.
5. Project settings > Your apps > Web (</>) > register. Copy the config values into `js/firebase-config.js`.
6. Authentication > Settings > Authorized domains: add the domain you host on (for example `yourname.github.io`).
7. After the three family members have signed up, Authentication > Settings > User actions: untick "Enable create (sign-up)" so no one else can register.

## Host it free (needed so family can open it)
Option A, GitHub Pages: push this folder to a repo on a personal GitHub account, Settings > Pages > deploy from main. 
Option B, Firebase Hosting: `npm i -g firebase-tools && firebase login && firebase init hosting` (public dir `.`, no rewrites), then `firebase deploy`.
The site is public code with no secrets; access to data is enforced by `firestore.rules`.

## Install on iPhone
Open the site in Safari > Share > Add to Home Screen.

## What is shared
Title, author, shelf, rating, progress and cover, only with the emails you add, and only after they sign up and verify the same email. Notes never leave the device.

Hosted on Netlify from this repo (base directory `web`).

Repository is public; the site deploys from the web folder.

## Better book search with Google Books (optional)
Open Library and Apple Books miss niche and self-published titles. Google Books finds many more, but it needs a key.
1. In the same Google Cloud project, enable **Books API**: https://console.cloud.google.com/apis/library/books.googleapis.com
2. Credentials > Create credentials > **API key**. Click **Restrict key**: Application restrictions = **Websites** with your site address (for example `https://shelf-bookkeeper.netlify.app/*`), API restrictions = **Books API**.
3. Paste the key into `googleBooksKey` in `js/google-config.js` and push. The key is visible in the page, which is why the two restrictions matter.

## Google Drive backup (optional, one tap)
Saves one file, `Shelf-Backup.json`, to the user's own Google Drive. The app asks only for the `drive.file` permission, so it can see no other file.
1. console.cloud.google.com: choose the same project as Firebase (`shelf-c6480`).
2. APIs & Services > Library > enable **Google Drive API**.
3. APIs & Services > OAuth consent screen (Google Auth platform): User type **External**, app name Shelf, your email as support and developer contact. Add the scope `.../auth/drive.file`. While the app is in **Testing**, add each person who will use Drive backup under **Test users**.
4. Credentials > Create credentials > **OAuth client ID** > type **Web application**. Authorized JavaScript origins: your site (for example `https://shelf-bookkeeper.netlify.app`) and `http://localhost:8080` for local use. No redirect URI is needed.
5. Paste the client ID into `js/google-config.js` and push. Settings then shows **Back up to Google Drive** and **Restore from Google Drive**, and the Library shows a reminder when the last backup is over 7 days old.
Google shows an "unverified app" notice in Testing mode. Tap Continue. The sign-in popup needs a tap each time, so backups are one tap, not silent.

## Photo recognition (optional)

The "Scan a photo" button calls a Netlify Function (`netlify/functions/identify.mjs`) that asks Google Gemini to read book covers in a photo. Set these in Netlify > Site configuration > Environment variables, then redeploy:

- `GEMINI_API_KEY`: a Google AI Studio API key (aistudio.google.com/apikey; never commit it). Optional `GEMINI_MODEL` (default `gemini-2.5-flash`).
- `ALLOWED_EMAILS`: comma separated emails allowed to use it (must be verified Firebase accounts). Empty means nobody.
