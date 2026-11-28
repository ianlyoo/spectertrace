import { defineConfig } from '@playwright/test';

const PORT = 4173;

// One smoke test, run only through `npm run e2e:smoke` (never through `npm test`), in Chromium at two sizes.
export default defineConfig({
  testDir: 'e2e',
  testMatch: '*.spec.ts',
  outputDir: 'test-results/artifacts',
  reporter: [['list']],
  fullyParallel: false,
  workers: 1,
  use: { baseURL: `http://127.0.0.1:${PORT}`, browserName: 'chromium' },
  projects: [
    { name: 'desktop-1280x800', use: { viewport: { width: 1280, height: 800 } } },
    { name: 'phone-390x844', use: { viewport: { width: 390, height: 844 } } },
  ],
  webServer: { command: `node e2e/serve.mjs ${PORT}`, url: `http://127.0.0.1:${PORT}/wards/`, reuseExistingServer: false, timeout: 15_000 },
});
