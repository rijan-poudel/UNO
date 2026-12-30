// Static verification for the Capacitor native shells. Runs without Java/Xcode.
// Checks config, offline/socket origin policy, Android resources and iOS assets
// so broken native packaging fails before a device build does.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import config from '../capacitor.config';
import { isOriginAllowed } from '../server/originPolicy';
import { resolveSocketEndpoint } from '../lib/socketConnection';

const root = process.cwd();
const read = (relative: string) => readFileSync(join(root, relative), 'utf8');
const requireFile = (relative: string) => {
  const path = join(root, relative);
  assert.ok(existsSync(path) && statSync(path).isFile(), `Missing ${relative}`);
  return path;
};
const png = (relative: string) => {
  const buffer = readFileSync(requireFile(relative));
  assert.equal(
    buffer.subarray(1, 4).toString('ascii'),
    'PNG',
    `${relative} is not a PNG`,
  );
  return {
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
    colorType: buffer[25],
  };
};
const assertPng = (
  relative: string,
  width: number,
  height: number,
  opaque: boolean,
) => {
  const image = png(relative);
  assert.deepEqual(
    [image.width, image.height],
    [width, height],
    `${relative} expected ${width}x${height}, got ${image.width}x${image.height}`,
  );
  if (opaque)
    assert.equal(
      image.colorType,
      2,
      `${relative} must be opaque RGB (iOS rejects alpha in app icons)`,
    );
};

// ── Capacitor config ─────────────────────────────────────────────
assert.equal(config.appId, 'np.com.rijanpoudel.uno');
assert.equal(config.appName, 'UNO');
assert.equal(config.webDir, 'out');
assert.equal(config.backgroundColor?.toLowerCase(), '#154ab8');
assert.equal(config.zoomEnabled, false);
assert.equal(config.server?.url, undefined, 'Native shell must stay offline');
assert.equal(config.server?.iosScheme, 'capacitor');
assert.equal(config.server?.androidScheme, 'https');
assert.equal(config.plugins?.SplashScreen?.backgroundColor, '#154ab8');
assert.equal(config.plugins?.SplashScreen?.androidSplashResourceName, 'splash');
assert.equal(config.plugins?.StatusBar?.style, 'DARK');
assert.equal(config.plugins?.SystemBars?.insetsHandling, 'css');
assert.equal(config.plugins?.SystemBars?.initialViewportFitValueHint, 'cover');

// ── Socket endpoint & native origins ────────────────────────────
const nativeLocation = {
  protocol: 'capacitor:',
  hostname: 'localhost',
  port: '',
};
assert.equal(
  resolveSocketEndpoint(undefined, nativeLocation),
  'https://uno-411x.onrender.com/',
);
assert.equal(
  resolveSocketEndpoint('https://staging.example.com', nativeLocation),
  'https://staging.example.com/',
);
const sitePolicy = {
  configuredOrigins: ['https://uno-wheat-ten.vercel.app'],
  allowLocal: false,
};
for (const origin of [
  'capacitor://localhost',
  'ionic://localhost',
  'http://localhost',
  'https://localhost',
]) {
  assert.equal(
    isOriginAllowed(origin, sitePolicy),
    true,
    `${origin} should be allowed for native apps`,
  );
}
assert.equal(
  isOriginAllowed('https://uno-wheat-ten.vercel.app', sitePolicy),
  true,
);
assert.equal(isOriginAllowed('https://evil.example', sitePolicy), false);
assert.equal(isOriginAllowed('http://localhost:3004', sitePolicy), false);

// ── Android shell ────────────────────────────────────────────────
const appId = config.appId as string;
const gradle = read('android/app/build.gradle');
assert.match(gradle, new RegExp(`namespace\\s*=\\s*["']${appId}["']`));
assert.match(gradle, new RegExp(`applicationId\\s+["']${appId}["']`));
assert.match(gradle, /versionCode\s+\d+/);
assert.match(gradle, /versionName\s+["']\d/);
const variablesGradle = read('android/variables.gradle');
const minSdk = Number(variablesGradle.match(/minSdkVersion\s*=\s*(\d+)/)?.[1]);
const targetSdk = Number(
  variablesGradle.match(/targetSdkVersion\s*=\s*(\d+)/)?.[1],
);
assert.ok(minSdk >= 23, `Unexpected minSdkVersion ${minSdk}`);
assert.ok(targetSdk >= 35, `Unexpected targetSdkVersion ${targetSdk}`);
requireFile('android/gradlew');
requireFile('android/app/proguard-rules.pro');

const mainActivityPath = `android/app/src/main/java/${appId.split('.').join('/')}/MainActivity.java`;
const mainActivity = read(mainActivityPath);
assert.match(mainActivity, new RegExp(`package\\s+${appId};`));
assert.match(mainActivity, /extends\s+BridgeActivity/);
assert.match(mainActivity, /registerPlugin\(LocalLanPlugin\.class\)/);
requireFile(
  `android/app/src/main/java/${appId.split('.').join('/')}/LocalLanPlugin.java`,
);

const capacitorGradle = read('android/app/capacitor.build.gradle');
for (const plugin of [
  'capacitor-app',
  'capacitor-haptics',
  'capacitor-splash-screen',
  'capacitor-status-bar',
]) {
  assert.match(
    capacitorGradle,
    new RegExp(`project\\(':${plugin}'\\)`),
    `Android build is missing ${plugin}`,
  );
}

const manifest = read('android/app/src/main/AndroidManifest.xml');
const permissions = [
  ...manifest.matchAll(/<uses-permission[^>]*android:name="([^"]+)"/g),
].map((match) => match[1]);
assert.deepEqual(permissions, [
  'android.permission.INTERNET',
  'android.permission.ACCESS_WIFI_STATE',
  'android.permission.ACCESS_NETWORK_STATE',
  'android.permission.CHANGE_WIFI_MULTICAST_STATE',
]);
assert.match(manifest, /android:name="\.MainActivity"/);
assert.match(manifest, /android:exported="true"/);
assert.match(manifest, /android:launchMode="singleTask"/);
assert.match(manifest, /android:theme="@style\/AppTheme\.NoActionBarLaunch"/);
assert.match(
  manifest,
  /<data android:scheme="uno-lan"\s*\/>/,
  'Android manifest must register uno-lan:// deep link for camera QR joins',
);

const strings = read('android/app/src/main/res/values/strings.xml');
assert.match(strings, /<string name="app_name">UNO<\/string>/);
assert.match(
  strings,
  new RegExp(`<string name="package_name">${appId}</string>`),
);

const colors = read('android/app/src/main/res/values/colors.xml');
for (const name of [
  'colorPrimary',
  'splash_background',
  'ic_launcher_background',
]) {
  assert.match(
    colors,
    new RegExp(`<color name="${name}">#154AB8</color>`, 'i'),
    `colors.xml missing ${name}`,
  );
}
const styles = read('android/app/src/main/res/values/styles.xml');
assert.match(styles, /@color\/splash_background/);
assert.match(styles, /windowSplashScreenBackground/);
assert.match(styles, /windowSplashScreenAnimatedIcon/);
assert.match(styles, /postSplashScreenTheme/);
assert.match(styles, /@drawable\/splash/);

// Duplicate value resources break AAPT2 resource merging.
const resValues = join(root, 'android/app/src/main/res/values');
const seenResources = new Map<string, string>();
for (const file of readdirSync(resValues).filter((name) =>
  name.endsWith('.xml'),
)) {
  const text = readFileSync(join(resValues, file), 'utf8');
  for (const match of text.matchAll(
    /<(color|string|style|dimen|integer|bool)\s+name="([^"]+)"/g,
  )) {
    const key = `${match[1]}/${match[2]}`;
    assert.equal(
      seenResources.has(key),
      false,
      `Duplicate Android resource ${key} in ${seenResources.get(key)} and ${file}`,
    );
    seenResources.set(key, file);
  }
}

const adaptiveIcon = read(
  'android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml',
);
assert.match(adaptiveIcon, /@color\/ic_launcher_background/);
assert.match(adaptiveIcon, /@mipmap\/ic_launcher_foreground/);
for (const name of ['ic_launcher', 'ic_launcher_round']) {
  const v33 = read(`android/app/src/main/res/mipmap-anydpi-v33/${name}.xml`);
  assert.match(
    v33,
    /<monochrome android:drawable="@mipmap\/ic_launcher_foreground"\/>/,
  );
}

const densities: Record<string, number> = {
  mdpi: 48,
  hdpi: 72,
  xhdpi: 96,
  xxhdpi: 144,
  xxxhdpi: 192,
};
for (const [density, size] of Object.entries(densities)) {
  const base = `android/app/src/main/res/mipmap-${density}`;
  assertPng(`${base}/ic_launcher.png`, size, size, false);
  assertPng(`${base}/ic_launcher_round.png`, size, size, false);
  const foreground = (size * 108) / 48;
  assertPng(
    `${base}/ic_launcher_foreground.png`,
    foreground,
    foreground,
    false,
  );
}
assertPng('android/app/src/main/res/drawable/splash.png', 480, 320, true);
assertPng(
  'android/app/src/main/res/drawable-port-xxxhdpi/splash.png',
  1280,
  1920,
  true,
);
assertPng(
  'android/app/src/main/res/drawable-land-xxxhdpi/splash.png',
  1920,
  1280,
  true,
);

// ── iOS shell ────────────────────────────────────────────────────
const infoPlist = read('ios/App/App/Info.plist');
assert.match(
  infoPlist,
  /<key>CFBundleDisplayName<\/key>\s*<string>UNO<\/string>/,
);
assert.match(
  infoPlist,
  /<key>ITSAppUsesNonExemptEncryption<\/key>\s*<false\/>/,
);
assert.match(
  infoPlist,
  /<key>UILaunchStoryboardName<\/key>\s*<string>LaunchScreen<\/string>/,
);
assert.match(
  infoPlist,
  /<key>UIViewControllerBasedStatusBarAppearance<\/key>\s*<true\/>/,
);
assert.match(infoPlist, /<string>UIInterfaceOrientationPortrait<\/string>/);
assert.match(
  infoPlist,
  /<string>UIInterfaceOrientationLandscapeLeft<\/string>/,
);
assert.match(
  infoPlist,
  /<string>UIInterfaceOrientationLandscapeRight<\/string>/,
);
assert.doesNotMatch(
  infoPlist,
  /NSAppTransportSecurity/,
  'Release app must not relax ATS',
);
assert.match(
  infoPlist,
  /<key>NSLocalNetworkUsageDescription<\/key>/,
  'iOS Info.plist must explain local network access for hotspot play',
);
assert.match(
  infoPlist,
  /<key>NSBonjourServices<\/key>[\s\S]*?<string>_uno-local\._tcp<\/string>/,
  'iOS Info.plist must declare _uno-local._tcp Bonjour service',
);
assert.match(
  infoPlist,
  /<key>CFBundleURLSchemes<\/key>[\s\S]*?<string>uno-lan<\/string>/,
  'iOS Info.plist must register uno-lan:// URL scheme for camera QR joins',
);

const xcodeProject = read('ios/App/App.xcodeproj/project.pbxproj');
assert.ok(
  xcodeProject.includes(`PRODUCT_BUNDLE_IDENTIFIER = ${appId};`),
  'Xcode project bundle ID mismatch',
);
assert.match(xcodeProject, /IPHONEOS_DEPLOYMENT_TARGET = 15\./);
assert.match(xcodeProject, /ASSETCATALOG_COMPILER_APPICON_NAME = AppIcon;/);
assert.ok(
  xcodeProject.includes('LocalLanPlugin.swift'),
  'Xcode project must compile LocalLanPlugin.swift',
);
assert.ok(
  xcodeProject.includes('UnoBridgeViewController.swift'),
  'Xcode project must compile UnoBridgeViewController.swift',
);
requireFile('ios/App/App/AppDelegate.swift');
requireFile('ios/App/App/SceneDelegate.swift');
requireFile('ios/App/App/LocalLanPlugin.swift');
requireFile('ios/App/App/UnoBridgeViewController.swift');
assert.match(
  read('ios/App/App/SceneDelegate.swift'),
  /UnoBridgeViewController\(\)/,
  'SceneDelegate must instantiate UnoBridgeViewController to register LocalLanPlugin',
);
requireFile('ios/App/App/Base.lproj/Main.storyboard');

const launchStoryboard = read('ios/App/App/Base.lproj/LaunchScreen.storyboard');
assert.match(launchStoryboard, /image="Splash"/);
assert.match(
  launchStoryboard,
  /<color key="backgroundColor" red="0\.082352941176470587"/,
  'Launch screen must use branded blue instead of the system background',
);
assert.doesNotMatch(
  launchStoryboard,
  /<color key="backgroundColor" systemColor="systemBackgroundColor"\/>/,
  'Launch screen must not fall back to the system background',
);

const appIconContents = JSON.parse(
  read('ios/App/App/Assets.xcassets/AppIcon.appiconset/Contents.json'),
) as { images: { filename?: string; size?: string }[] };
assert.ok(appIconContents.images.length > 0);
for (const image of appIconContents.images) {
  assert.ok(image.filename, 'iOS app icon entry is missing a filename');
  assert.equal(image.size, '1024x1024');
  assertPng(
    `ios/App/App/Assets.xcassets/AppIcon.appiconset/${image.filename}`,
    1024,
    1024,
    true,
  );
}
const splashContents = JSON.parse(
  read('ios/App/App/Assets.xcassets/Splash.imageset/Contents.json'),
) as { images: { filename?: string }[] };
assert.ok(splashContents.images.length > 0);
for (const image of splashContents.images) {
  assert.ok(image.filename, 'iOS splash entry is missing a filename');
  assertPng(
    `ios/App/App/Assets.xcassets/Splash.imageset/${image.filename}`,
    2732,
    2732,
    true,
  );
}

const packageSwiftPath = 'ios/App/CapApp-SPM/Package.swift';
const packageSwift = read(packageSwiftPath);
for (const plugin of ['app', 'haptics', 'splash-screen', 'status-bar']) {
  const pluginPath = `../../../node_modules/@capacitor/${plugin}`;
  assert.ok(
    packageSwift.includes(pluginPath),
    `Package.swift missing @capacitor/${plugin}`,
  );
  assert.ok(
    existsSync(resolve(root, dirname(packageSwiftPath), pluginPath)),
    `Missing native package ${pluginPath}`,
  );
}

// ── Synced artifacts when a mobile build has run ─────────────────
for (const syncedConfigPath of [
  'android/app/src/main/assets/capacitor.config.json',
  'ios/App/App/capacitor.config.json',
]) {
  if (!existsSync(join(root, syncedConfigPath))) continue;
  const synced = JSON.parse(read(syncedConfigPath)) as {
    webDir?: string;
    server?: { url?: string };
  };
  assert.equal(synced.webDir, 'out');
  assert.equal(
    synced.server?.url,
    undefined,
    `${syncedConfigPath} must not point at a remote server`,
  );
}
if (existsSync(join(root, 'out/index.html'))) {
  assert.ok(
    read('out/index.html').includes('viewport-fit=cover'),
    'Static export is missing viewport-fit=cover',
  );
}

console.log(
  'Mobile checks passed: Capacitor config, offline socket, native origins, Android resources/icons, iOS assets/plist, and synced artifacts.',
);
