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
