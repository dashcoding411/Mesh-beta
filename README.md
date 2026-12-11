# Mesh

A social app for photos, text posts, short and long video, communities,
events, sourced news and messaging. Ads are labelled and never target what people do;
no third-party tracking without consent.

React 19, Vite, Tailwind CSS, and Firebase (Auth, Firestore, Hosting, App
Check). There is no application server: the client talks to Firestore
directly and `firestore.rules` is the enforcement layer for every write and
read. Firestore runs in `australia-southeast1`.

## Getting started

Requires Node 20.19 or newer (22 in CI and `.nvmrc`).

```bash
npm install
npm run dev          # http://localhost:5173
```

| Command | |
| --- | --- |
| `npm run dev` | Dev server with HMR |
| `npm run dev:local` | The same, on Firebase's emulators instead of the real project (docs/architecture.md, Testing locally) |
| `npm test` | Vitest (`npm run test:watch` to watch) |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript (strict for `.ts` / `.tsx` files) |
| `npm run build` | Production build to `dist/`, then prerenders the policy pages and `sitemap.xml` |
| `npm run check` | Lint, typecheck, test and build; run before deploying |
| `node scripts/preview-prod.mjs` | Serves `dist/` on :4174 with the production headers (CSP etc.) |
| `node scripts/rules-slur-regex.mjs` | Regenerates the `hateFree()` patterns in `firestore.rules` |

CI (`.github/workflows/ci.yml`) runs lint, typecheck, tests and build on push and PR.

## Configuration

Optional settings go in `.env.local` (git-ignored).

| Variable | Purpose |
| --- | --- |
| `VITE_ICE_SERVERS` | TURN relay for calls: the provider's ICE servers array as one-line JSON. Required for calls on mobile data (CGNAT). |
| `VITE_TURN_URLS`, `VITE_TURN_USERNAME`, `VITE_TURN_CREDENTIAL` | Alternative: static TURN credentials. |
| `VITE_TURN_API_URL` | Alternative: an endpoint returning ICE servers. Its host must be allowed in the CSP (`firebase.json`). |
| `VITE_GIPHY_API_KEY` | Enables GIFs. |
| `VITE_STORAGE=on` | Use Cloud Storage for uploads and enable video. Requires the Blaze plan and deployed `storage.rules`. |
| `VITE_MEDIA_API` | The Cloudflare media Worker's URL (see below). Enables video without Cloud Storage. |
| `VITE_APPLE_SIGNIN=on` | Show Apple sign-in once it's configured in Firebase. |
| `VITE_APPCHECK_DEBUG_TOKEN` | App Check debug token for local development. Keep it out of builds. |
| `VITE_APPCHECK_SITE_KEY`, `VITE_APPCHECK_PROVIDER` | Override the App Check key/provider in `src/firebase.js`. |

### Video on Cloudflare (free tier)

Until Cloud Storage is on, videos and their poster frames can go to a
Cloudflare Worker backed by R2 (`cloudflare/media`). R2's free tier is 10 GB
with no charge for viewing; the Worker free tier is 100,000 requests a day.
The Worker checks the uploader's Firebase ID token, stores files under their
uid, caps files at 100 MB and 60 per person, and lets only the owner delete.

1. Make a free Cloudflare account and turn on R2 in the dashboard (Cloudflare
   asks for a card; nothing is charged within the free tier).
2. `npx wrangler@4 login`
3. `npx wrangler@4 r2 bucket create mesh-media --location oc`
4. `npm run media:deploy`, and note the `https://mesh-media.<you>.workers.dev` URL.
5. Put that URL in `VITE_MEDIA_API` (`.env`, committed: it is not a secret), in `MEDIA_HOST` in
   `firestore.rules` (dots escaped as `[.]`), and in the CSP's `connect-src`,
   `img-src` and `media-src` in `firebase.json`. Then deploy rules and hosting.

Anyone with a video's link can watch it, as with Storage download URLs. Admins
removing a post doesn't remove the file from R2.

TURN credentials are embedded in the client bundle by design; scope them in
the provider's dashboard. Never put a provider's account secret key here.

## Project layout

```
src/
  main.jsx              entry: mounts the app (index.html loads it)
  boot.js               tiny classic script inlined into the HTML, runs before first paint
  firebase.js           Firebase app, App Check, Auth, Firestore; lazy Storage
  app/                  the shell around every page
    App.jsx             session, layout and overlays
    PageContent.jsx     which page an address shows
    pages.js            every page, loaded on demand (code splitting + preloading)
    pageMeta.js         page titles, account-only pages, Brick mode sections
    shell/              sidebar, bottom bar, header, drawer, shell context
  features/             one folder per part of Mesh, holding its screens and
                        the logic only it uses: ads, auth, brick, circles,
                        composer, feed, flicks, gatherings, help, messages,
                        moderation, news, notifications, onboarding, people,
                        posts, profile, rolls, search, settings, stories
  components/           components shared by several features
    ui/                 design-system primitives (Button, Dialog, Tabs, …)
  data/                 Firestore access by domain; index.js re-exports it all
  lib/                  logic shared across features and the data layer
    camera/             camera, film look (digicam), flash timing, QR
    hooks/              shared React hooks
    safety/             content filter, fake-crowd checks, image checks, age rules
  legal/                policy documents as data
  __tests__/            unit and contract tests
scripts/                build and maintenance scripts
cloudflare/             Workers: media (R2), edge (link previews, SEO), push
firestore.rules         security rules
docs/architecture.md    design notes per subsystem
```

Conventions:

- **Imports.** `@/` is `src/` (set in `vite.config.js`; `jsconfig.json` tells
  editors). Files in the same folder import each other with `./`; anything
  else uses `@/`, so moving a file never means counting `../`.
- **Where things go.** A screen or helper used by one feature lives in that
  feature's folder. Used by several, it moves up to `components/` (UI) or
  `lib/` (logic). The data layer only imports from `lib/`, never from
  features.
- **Files.** Components are `PascalCase.jsx`; hooks are `useThing.js` (or
  `.jsx` if they return elements); everything else is `camelCase.js`. JSX
  only appears in `.jsx` / `.tsx` files.
- **TypeScript, adopted gradually.** New files, and files being reworked,
  are TypeScript (`.ts` / `.tsx`) and checked strictly by `npm run typecheck`
  (in CI too). The core is converted so far: routing, ranking, formatting,
  validation, interests, drafts, saved copies, the upload queue, page
  loading and the camera's stamp and flash timing. The remaining `.js` files
  are read for their types but not checked (`checkJs: false` in
  `tsconfig.json`), so converting one is a rename plus types.

## Architecture

- **Rules are authoritative.** Every invariant the UI relies on (ownership,
  denormalised names and photos, counters, rate limits, visibility, brick mode
  locks) is enforced in `firestore.rules`. Client checks exist for UX only.
- **Contract tests** (`src/__tests__/contracts.test.js`) fail when shared
  lists or shapes drift between the client and the rules.
- **List queries** must be provable by the rules statically, so post queries
  always constrain `visibility` or `authorId`.
- **Visitors** can browse public content without an account. The `guest()`
  branches in the rules define what they can read.
- **No backend** means some features are intentionally absent (push
  notifications, server-side search, ML moderation). See the limitations
  section in `docs/architecture.md`.

See [docs/architecture.md](docs/architecture.md) for the data model and each
subsystem.

## Deployment

```bash
npm run check
npx firebase-tools deploy --only firestore:rules,firestore:indexes,hosting --project mesh-a293c
```

- Deploy rules and hosting together when both change; the rules validate what
  the client writes.
- New composite indexes take a few minutes to build. Deploy indexes before
  shipping a client that depends on them.
- Always pass `--project mesh-a293c`. The CLI's default project for this
  directory may point elsewhere.
- A file under `/assets/` that doesn't exist is a 404 that's never cached
  (the `!/assets/**` rewrite, `public/404.html` and its `no-store` header in
  `firebase.json`). Before 12 November 2026 it got `index.html` with the
  one-year cache header, and Cloudflare kept that HTML under the script's
  name. If a cache in front of the site ever holds something wrong under the
  current file names, `MESH_SALT=2 npm run build` gives every file a new
  name; deploy that.
- The same code builds to the same file names, so a rebuild can be compared
  with the live site at any time. Check the live files after deploying.

The site's address is `https://joinmesh.social` (Firebase Hosting custom
domain; `mesh-a293c.web.app` still serves the same site). The canonical link,
share previews and sitemap use it (`index.html`, `scripts/prerender.mjs`,
`public/robots.txt`). In-app links use the address the visitor is on. The
domain must also be listed in Firebase Auth's authorized domains and on the
App Check reCAPTCHA key. Google's account picker shows the Auth domain
(`mesh-a293c.firebaseapp.com`). To show joinmesh.social, add
`https://joinmesh.social/__/auth/handler` as an authorized redirect URI on the
project's OAuth web client in Google Cloud, then switch `AUTH_DOMAIN` in
`src/firebase.js`.

Cloud Storage requires the Blaze plan. Until it's enabled, photos are stored
inline in Firestore (`media/{id}`) and video uploads are disabled. After
enabling Blaze, deploy `storage.rules` and build with `VITE_STORAGE=on`.

## iPhone app

The app (`ios/`) is the same web app in a native shell, built with
[Capacitor](https://capacitorjs.com). It needs Xcode (Mac App Store), and an
Apple Developer Program membership to install on phones through TestFlight or
publish to the App Store.

```sh
npm run app:sync   # build the web app and copy it into the iOS project
npm run app:open   # open it in Xcode, then Run (simulator or a plugged-in iPhone)
npm run app:assets # re-render the icon and launch screen from scripts/app-icon.html
```

Run `app:sync` after every web change; the app ships its own copy of the web
code, so updates reach phones through the App Store, not by deploying Hosting.

App-specific behaviour lives in `src/lib/native.js` (status bar, launch
screen, haptics, sign-in) and `ios/App/App/MeshSignIn.swift`. The app is
the website with a few differences:

- Google sign-in runs in iOS's sign-in sheet, since Google won't sign anyone
  in inside an app's web view. Its client belongs to the Firebase iOS app
  "Mesh iOS" (bundle ID `com.meshsocial.app`).
- Sign in with Apple is built but off (`APPLE_IN_APP` in `src/lib/native.js`).
  It needs an Apple Developer Program membership: add the Sign in with Apple
  capability in Xcode, enable the Apple provider in Firebase Authentication,
  then turn it on. The App Store requires it whenever Google is offered, so do
  this before the first upload.
- Phone sign-in, App Check (reCAPTCHA), Google ads (AdSense isn't allowed in
  apps) and web push are left out. Shared links and email links use
  joinmesh.social, not the app's own address.

## Administration

Admins are documents in `admins/{uid}`, created in the Firebase console. Admins
get the moderation queue (Settings → Moderation), news review, and can add
news writers.

App Check tokens are sent on every request but enforcement is not yet enabled;
see `COMPLIANCE.md`.
