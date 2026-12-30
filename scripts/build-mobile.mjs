// Builds the offline Next.js static export and syncs it into the Capacitor shells.
// Native bundles always target the production socket unless overridden explicitly.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const DEFAULT_SOCKET_URL = 'https://uno-411x.onrender.com';
const DEFAULT_SITE_URL = 'https://uno-wheat-ten.vercel.app';

const env = {
  ...process.env,
  CAPACITOR_BUILD: '1',
  NEXT_PUBLIC_SOCKET_URL:
    process.env.NEXT_PUBLIC_SOCKET_URL?.trim() || DEFAULT_SOCKET_URL,
  NEXT_PUBLIC_SITE_URL:
    process.env.NEXT_PUBLIC_SITE_URL?.trim() || DEFAULT_SITE_URL,
};

function run(label, name, args) {
  process.stdout.write(`\n▶ ${label}\n`);
  const binary = join(
    process.cwd(),
    'node_modules',
    '.bin',
    process.platform === 'win32' ? `${name}.cmd` : name,
  );
  const result = spawnSync(binary, args, {
    env,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

run('Static export', 'next', ['build']);
run('Capacitor sync', 'cap', ['sync']);
run('Mobile shell checks', 'tsx', ['scripts/check-mobile.ts']);

const html = readFileSync('out/index.html', 'utf8');
if (!html.includes('viewport-fit=cover')) {
  console.error('out/index.html is missing viewport-fit=cover.');
  process.exit(1);
}
for (const configPath of [
  'android/app/src/main/assets/capacitor.config.json',
  'ios/App/App/capacitor.config.json',
]) {
  const config = JSON.parse(readFileSync(configPath, 'utf8'));
  if (config.webDir !== 'out' || config.server?.url) {
    console.error(`${configPath} must load bundled assets from out/.`);
    process.exit(1);
  }
}

console.log(`\n✓ Native bundle synced (socket: ${env.NEXT_PUBLIC_SOCKET_URL})`);
