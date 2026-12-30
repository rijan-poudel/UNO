# Mobile Release Guide

UNO ships as two Capacitor 8 shells (Android and iOS) around a fully offline Next.js static export in `out/`. The web deployment on Vercel still uses the normal server build; only `CAPACITOR_BUILD=1` switches Next.js to static export.

- **App ID / Bundle ID**: `np.com.rijanpoudel.uno`
- **App name**: UNO
- **Web assets**: `out/` copied into `android/app/src/main/assets/public` and `ios/App/App/public` by `npx cap sync`
- **Production socket**: `https://uno-411x.onrender.com` (baked into release bundles; override with `NEXT_PUBLIC_SOCKET_URL` for staging)
- **Native plugins**: `@capacitor/app`, `@capacitor/haptics`, `@capacitor/splash-screen`, `@capacitor/status-bar`

## Prerequisites

- Node.js 22+ (`node -v`)
- **Android**: Android Studio with JDK 21, Android SDK Platform 36, and Build-Tools 36.0.0 (`compileSdk` / `targetSdk` 36, `minSdk` 24). Gradle wrapper is 8.14.3 and Android Gradle Plugin 8.13.0.
- **iOS**: macOS with Xcode 16+ and an Apple Developer team. Deployment target is iOS 15.0. iOS uses Swift Package Manager (`ios/App/CapApp-SPM/Package.swift`); CocoaPods is not required.

## Build & Sync

```bash
npm install
npm run mobile:build
```

`npm run mobile:build` runs `scripts/build-mobile.mjs`, which:

1. Runs `next build` with `CAPACITOR_BUILD=1`, `NEXT_PUBLIC_SOCKET_URL=https://uno-411x.onrender.com`, and `NEXT_PUBLIC_SITE_URL=https://uno-wheat-ten.vercel.app`.
2. Runs `npx cap sync` to copy `out/` into both native shells and refresh plugin registrations.
3. Runs `npm run check:mobile` (see below) and verifies `out/index.html` keeps `viewport-fit=cover`.

Run the static shell audit on its own at any time:

```bash
npm run check:mobile
```

It checks the Capacitor config, offline socket/origin policy, Android manifest/values/icons (including duplicate resource detection), iOS assets/plist/Package.swift, and synced artifacts when present. It needs no Java or Xcode.

Override staging endpoints when needed:

```bash
NEXT_PUBLIC_SOCKET_URL=https://staging-socket.example.com npm run mobile:build
```

Open the native IDEs after a fresh sync:

```bash
npm run mobile:android   # mobile:build, then npx cap open android
npm run mobile:ios       # mobile:build, then npx cap open ios
```

Re-run `npm run mobile:build` after every web change before rebuilding a native binary.

## Physical-Device Runs

### Android

1. Enable USB debugging on the device and connect it.
2. Run `npm run mobile:android`, let Gradle sync finish, pick the device, and press **Run**.
3. Or build/install from the terminal:

   ```bash
   cd android
   ./gradlew installDebug
   ```

   `android/local.properties` must contain your SDK path (Android Studio writes it automatically on first open).

### iOS

1. Run `npm run mobile:ios` to open `ios/App/App.xcodeproj`.
2. Select the `App` target → **Signing & Capabilities** → choose your Apple Developer team. Change the bundle ID only if you do not own `np.com.rijanpoudel.uno`.
3. Choose a connected device and press **Run**. On first install, trust the developer certificate on the device under **Settings → General → VPN & Device Management**.

### Device checklist (both platforms)

- Cold launch shows the blue `#154ab8` splash and never flashes white.
- Status bar overlays the blue stage with light icons; notch and home indicator do not clip the home screen, setup screens, arena header, or hand.
- **Airplane mode**: local play with bots, rules setup, audio, settings, and saved games all work with no network.
- **Online play**: create/join a room reaches the production socket and connects (see server origin update below).
- **Haptics**: light tap on card select, medium on normal card play, heavy on Draw Two / Wild Draw Four / UNO, notification success on win and error on loss. Haptics respect reduced motion.
- **Touch**: fast card taps do not select page text or show a callout; drag-to-play still works; input fields still allow text selection; no rubber-band scroll on the arena.
- **Orientation**: rotate during a game; the phone-portrait handoff prompt appears on small portrait screens and the game survives landscape ↔ portrait.
- **Android back**: closes an open dialog or popover first, then cancels in-game card targeting/inspection, and otherwise exits the app.

## Android Release Bundle (`.aab`)

1. Bump `versionCode` and `versionName` in `android/app/build.gradle`.
2. Create a release keystore once and store it outside the repository:

   ```bash
   keytool -genkeypair -v \
     -keystore ~/keys/uno-release.keystore \
     -alias uno \
     -keyalg RSA -keysize 2048 -validity 10000
   ```

3. Create `android/keystore.properties` (gitignored):

   ```properties
   storeFile=/Users/you/keys/uno-release.keystore
   storePassword=your-store-password
   keyAlias=uno
   keyPassword=your-key-password
   ```

4. Add release signing to `android/app/build.gradle`:

   ```gradle
   def keystoreProperties = new Properties()
   def keystorePropertiesFile = rootProject.file('keystore.properties')
   if (keystorePropertiesFile.exists()) {
       keystoreProperties.load(new FileInputStream(keystorePropertiesFile))
   }

   android {
       signingConfigs {
           release {
               storeFile file(keystoreProperties['storeFile'])
               storePassword keystoreProperties['storePassword']
               keyAlias keystoreProperties['keyAlias']
               keyPassword keystoreProperties['keyPassword']
           }
       }
       buildTypes {
           release {
               signingConfig signingConfigs.release
               minifyEnabled false
               proguardFiles getDefaultProguardFile('proguard-android.txt'), 'proguard-rules.pro'
           }
       }
   }
   ```

5. Run `npm run mobile:build`, then:

   ```bash
   cd android
   ./gradlew bundleRelease
   ```

6. Upload `android/app/build/outputs/bundle/release/app-release.aab` to Google Play Console (internal testing first, then production). Alternatively use **Build → Generate Signed App Bundle / APK** in Android Studio.

Current manifest audit: `android/app/src/main/AndroidManifest.xml` requests only `INTERNET`; `VIBRATE` is merged from the Haptics plugin. The app is `singleTask` with launch theme `AppTheme.NoActionBarLaunch` using `@color/splash_background` (`#154AB8`). No cleartext traffic is allowed or needed.

## iOS Archive & TestFlight

1. Run `npm run mobile:build` so `ios/App/App/public` contains the latest export.
2. Open `ios/App/App.xcodeproj`, select **Any iOS Device (arm64)**.
3. Bump **Marketing Version** and **Build** in the target's General tab (or `MARKETING_VERSION` / `CURRENT_PROJECT_VERSION` in `project.pbxproj`).
4. **Product → Archive**. In the Organizer, validate the archive, then **Distribute App → App Store Connect → Upload**.
5. In App Store Connect, attach the build to a TestFlight group, complete export compliance (the app already declares `ITSAppUsesNonExemptEncryption = false`), and submit for review once TestFlight testing passes.

Current Info.plist audit: portrait and both landscape orientations are declared for iPhone (all four for iPad), `DisplayName` is `UNO`, `ITSAppUsesNonExemptEncryption` is `false`, and `UIViewControllerBasedStatusBarAppearance` is `true` so the StatusBar plugin can set light content. The launch storyboard uses the bundled blue splash image on `#154AB8`. No camera, photo library, or notification permissions are requested.

## Server Origin Updates

Native WebViews load the bundled app from Capacitor origins, which the socket server treats as the local app and always allows:

- iOS: `capacitor://localhost`
- Android: `https://localhost`
- Also accepted: `ionic://localhost`, `http://localhost`

`server/originPolicy.ts` matches these exactly when `UNO_CORS_ORIGINS` is set. Because production runs the socket server on Render (`https://uno-411x.onrender.com`), **deploy the updated server code before submitting the apps**:

```sh
# Render environment (existing variable)
UNO_CORS_ORIGINS=https://uno-wheat-ten.vercel.app
```

No Capacitor origins need to be added to `UNO_CORS_ORIGINS`; they are allowed unconditionally. Localhost/LAN browser previews stay gated by `UNO_ALLOW_LOCAL_CORS=true` / development mode. After deploying, verify with the web app and a physical native build that room create/join and reconnect succeed; Socket.IO WebSocket upgrades carry the same origin header and are gated by `allowRequest` in `server/socketServer.ts`.

The mobile bundle is fully offline for solo play: there is no `server.url`, and all JS, CSS, fonts, audio, and artwork load from the bundled `out/` directory. Online rooms require network access to the Render socket host above.

## Asset Provenance

Native icons and splash images were generated from `app/icon.svg` / `public/icons/icon-512.png` at brand blue `#154ab8`:

- iOS: opaque 1024×1024 `AppIcon-512@2x.png`, 2732×2732 splash set in `ios/App/App/Assets.xcassets`
- Android: legacy, round, and adaptive foreground launcher icons for `mdpi`–`xxxhdpi`, plus Android 13+ themed monochrome layers (`mipmap-anydpi-v33`) and density-specific portrait/landscape splash drawables in `android/app/src/main/res`
