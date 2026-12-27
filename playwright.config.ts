import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 60_000,
  expect: {
    timeout: 15_000,
  },
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://localhost:3004',
    viewport: { width: 1280, height: 720 },
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { browserName: 'chromium' },
    },
  ],
  // CI already runs a socket server for check:multiplayer; a second one on
  // :3001 fails with "already used", so reuse whatever is healthy.
  webServer: [
    {
      command: 'npx tsx server/socketServer.ts',
      url: 'http://localhost:3001/health',
      reuseExistingServer: true,
      timeout: 30_000,
      env: {
        ...process.env,
        PORT: '3001',
        UNO_ALLOW_LOCAL_CORS: 'true',
      },
    },
    {
      command: 'npx next start --port 3004',
      url: 'http://localhost:3004',
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
    },
  ],
});
