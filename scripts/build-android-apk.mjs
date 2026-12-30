// Builds and signs the Android release APK for direct sideload distribution.
// Keeps the APK separate from the Vercel web deployment.
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
} from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const androidDir = join(root, 'android');
const propertiesFile = join(androidDir, 'keystore.properties');

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    stdio: 'inherit',
    cwd: root,
    ...options,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

function findJavaHome() {
  const candidates = [
    process.env.JAVA_HOME,
    '/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home',
    '/opt/homebrew/opt/openjdk@21',
    '/usr/local/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home',
    '/Applications/Android Studio.app/Contents/jbr/Contents/Home',
    '/opt/homebrew/opt/openjdk/libexec/openjdk.jdk/Contents/Home',
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (
      existsSync(
        join(
          candidate,
          'bin',
          process.platform === 'win32' ? 'java.exe' : 'java',
        ),
      )
    ) {
      return candidate;
    }
  }
  return undefined;
}

if (!existsSync(propertiesFile)) {
  console.error(
    'Missing android/keystore.properties. Create a release keystore and configure it first (see MOBILE_RELEASE.md).',
  );
  process.exit(1);
}

const javaHome = findJavaHome();
if (!javaHome) {
  console.error(
    'Missing JDK 21+. Set JAVA_HOME or install Android Studio (bundled JBR works).',
  );
  process.exit(1);
}

run('node', ['scripts/build-mobile.mjs']);

run(
  process.platform === 'win32' ? 'gradlew.bat' : './gradlew',
  ['assembleRelease'],
  {
    cwd: androidDir,
    env: { ...process.env, JAVA_HOME: javaHome },
  },
);

const gradle = readFileSync(join(androidDir, 'app', 'build.gradle'), 'utf8');
const versionName = gradle.match(/versionName\s+["']([^"']+)["']/)?.[1];
if (!versionName) {
  console.error('Could not read versionName from android/app/build.gradle.');
  process.exit(1);
}

const source = join(
  androidDir,
  'app',
  'build',
  'outputs',
  'apk',
  'release',
  'app-release.apk',
);
if (!existsSync(source)) {
  console.error(`Expected APK not found: ${source}`);
  process.exit(1);
}

const outputDir = join(root, 'release', 'android');
mkdirSync(outputDir, { recursive: true });
const output = join(outputDir, `UNO-${versionName}.apk`);
copyFileSync(source, output);

const sizeMb = (statSync(output).size / (1024 * 1024)).toFixed(1);
console.log(`\n✓ Signed release APK written to ${output} (${sizeMb} MB)`);
