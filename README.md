# 🎬 Movie Countdown Widget

A native Android app with a real home screen widget that counts down to movie releases and TV episode air dates — powered by TMDB.

---

## 📱 What you get

- **Full Android app** (Capacitor + React/Vite web UI)
- **Real native home screen widget** that you long-press to add, just like in the screenshot
- Countdown updates every 10 seconds on the home screen
- TV widgets **auto-advance** to the next episode when one airs
- Movie/TV logo + backdrop from TMDB
- Built automatically by GitHub Actions → download the APK from Releases

---

## 🚀 How to get the APK from GitHub (no Android Studio needed)

### Step 1 — Fork / push this repo to GitHub

```bash
git init
git add .
git commit -m "initial"
git remote add origin https://github.com/YOUR_USERNAME/YOUR_REPO.git
git push -u origin main
```

### Step 2 — Enable GitHub Actions write permissions

Go to your repo on GitHub:
1. **Settings → Actions → General**
2. Under *Workflow permissions* → select **Read and write permissions**
3. Save

### Step 3 — Build and publish a versioned release

Push a semantic version tag to build the app and publish a GitHub Release:

```bash
git tag v1.0.0
git push origin v1.0.0
```

GitHub Actions checks the TypeScript, builds the web app and Android APK, and attaches these files to the release:
- `movie-countdown.apk` — installable, debug-signed Android APK for sideloading/testing (not a Play Store release)
- `movie-countdown-web.zip` — static web/PWA build
- `SHA256SUMS.txt` — checksums for both downloads

Watch the build at: `https://github.com/YOUR_USERNAME/YOUR_REPO/actions`. Pushes to `main`, pull requests, and manual workflow runs also build and retain downloadable CI artifacts without publishing a release.

### Step 4 — Download and install the APK

1. Go to your repo → **Releases** (right sidebar)
2. Download `movie-countdown.apk`
3. Transfer to your Android phone (AirDrop, Google Drive, USB, etc.)
4. On Android: **Settings → Security → Install unknown apps** → allow your browser/Files app
5. Open the APK and tap Install

### Step 5 — Add the widget to your home screen

1. Open the **Movie Countdown** app
2. Enter your TMDB API key
3. Search for a movie or TV show and create a widget
4. Go back to your home screen
5. **Long-press** an empty area → tap **Widgets**
6. Find **Movie Countdown** and drag it to your home screen
7. The widget will show your countdown and update live 🎉

---

## 🔑 TMDB API Key

Get a free key at [themoviedb.org/settings/api](https://www.themoviedb.org/settings/api)

---

## 🛠 Building locally (needs Android Studio)

```bash
npm install
npm run build:mobile       # Build web assets
npx cap sync android       # Sync to Android project
npx cap open android       # Open in Android Studio
# Then Run → ▶ in Android Studio
```

---

## 📁 Project structure

```
├── src/                   # React + TypeScript web app
│   ├── App.tsx            # Main app UI
│   ├── tmdb.ts            # TMDB API client
│   └── widgetBridge.ts    # Native widget refresh bridge
├── android/               # Native Android project (Capacitor)
│   └── app/src/main/
│       ├── java/com/moviecountdown/widget/
│       │   ├── MainActivity.java
│       │   ├── WidgetRefreshPlugin.kt
│       │   └── widget/
│       │       ├── CountdownWidget.kt   # AppWidgetProvider
│       │       ├── WidgetData.kt        # Data models
│       │       └── BootReceiver.kt      # Restores alarm on reboot
│       └── res/
│           ├── layout/countdown_widget.xml
│           ├── xml/countdown_widget_info.xml
│           └── drawable/widget_*.xml
├── .github/workflows/deploy.yml   # GitHub Actions → APK builder
├── capacitor.config.ts
└── vite.mobile.config.ts
```

---

## 🔄 How the widget data flows

```
User creates widget in app
        ↓
Saved to localStorage (web) + Capacitor Preferences (native SharedPreferences)
        ↓
notifyWidgetRefresh() calls native WidgetRefreshPlugin
        ↓
CountdownWidget.kt reads SharedPreferences
        ↓
RemoteViews updated → Home screen widget redraws
        ↓
AlarmManager repeats every 10 seconds
```

---

*This product uses the TMDB API but is not endorsed or certified by TMDB.*
