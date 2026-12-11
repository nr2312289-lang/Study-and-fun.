# Stick Duel

A fast 2-player local 2D stick man fighting game built with plain HTML, CSS, and JavaScript. Play in landscape mode on a phone (simultaneous multi-touch buttons) or computer (keyboard), install it as a Progressive Web App (PWA), or package it into an Android APK with Capacitor.

## Controls

Fighters automatically turn to face each other and walk closer on their own.

| Player | Jump | Punch (Dash-Strike) |
| --- | --- | --- |
| **Player 1 (Blue)** | `W` or bottom-left **Jump** | `S` or bottom-left **Punch** |
| **Player 2 (Red)** | `↑` or bottom-right **Jump** | `↓` or bottom-right **Punch** |

- `P` or `Esc` — Pause / Resume
- `M` — Mute / Unmute sound
- `Enter` or `Space` — Start / Rematch

Each punch deals **10 damage** with knockback and a short cooldown. First to drain the opponent from 100 HP to 0 wins the round (best of 3).

## Project Files

- `index.html`, `styles.css`, `game.js` — Standalone game source (no backend or API keys).
- `public/manifest.webmanifest`, `public/sw.js`, `public/*.png`, `public/icon.svg` — PWA install metadata, offline service worker, and icons.
- `capacitor.config.json` — Capacitor Android configuration (`com.stickduel.game`, `webDir: "dist"`).
- `scripts/build.mjs` — Copies all web and PWA assets into `dist/`.
- `.github/workflows/build-apk.yml` — Automated Android debug APK build workflow.

## Run Locally

```bash
npm install
npm run dev
```

Open the local URL shown in your terminal. To build the plain static folder into `dist/`:

```bash
npm run build
```

You can serve `dist/` with any static server (for example `npx vite preview`).

## Deploy to the Web

Because `dist/` contains plain static files with relative asset paths, you can deploy it anywhere over HTTPS (HTTPS enables PWA installation and offline caching):

### Option 1: GitHub Pages
1. Push this repository to GitHub.
2. Run `npm run build` and deploy the contents of `dist/` (or publish `dist/` via a GitHub Pages workflow / Netlify).

### Option 2: Netlify or Vercel
1. Connect your GitHub repository.
2. Set **Build command** to `npm run build`.
3. Set **Publish / Output directory** to `dist`.
4. Deploy. Open the live URL on your phone in landscape and use the **Install app** button (or **Share → Add to Home Screen** on iOS Safari).

## Download the Android APK (GitHub Actions)

Every push to GitHub automatically runs `.github/workflows/build-apk.yml`, which sets up Node 20 and Java 17, runs `npm install`, builds `dist/`, adds and syncs Capacitor Android (locked to landscape), compiles `assembleDebug`, and uploads the APK.

1. Push this repository to GitHub.
2. Open your repository on GitHub and click the **Actions** tab.
3. Select the latest **Build Android Debug APK** workflow run.
4. Wait for the green checkmark, then scroll down to the **Artifacts** section.
5. Click **app-debug** to download the ZIP file, and unzip it to find `app-debug.apk`.
6. Copy `app-debug.apk` to your Android phone, open it, and allow installing apps from that source if prompted.

## Build the APK Locally (Optional)

Requires Node.js 20+, Java 17, and the Android SDK:

```bash
npm install
npm run build
npx cap add android
npx cap sync android
cd android
./gradlew assembleDebug
```

The APK will be written to `android/app/build/outputs/apk/debug/app-debug.apk`.
