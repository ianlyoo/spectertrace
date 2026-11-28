import { defineConfig } from '@playwright/test';

const PORT = 4173;

// One smoke test, run only through `npm run e2e:smoke` (never through `npm test`), in Chromium at five sizes.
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
    // The demo sizes (11.16). 1536x864 at device scale 1.25 is a 1920x1080 screen at 125 % zoom.
    { name: 'fullhd-1920x1080', use: { viewport: { width: 1920, height: 1080 } } },
    { name: 'zoom125-1536x864', use: { viewport: { width: 1536, height: 864 }, deviceScaleFactor: 1.25 } },
    { name: 'qhd-2560x1440', use: { viewport: { width: 2560, height: 1440 } } },
  ],
  webServer: { command: `node e2e/serve.mjs ${PORT}`, url: `http://127.0.0.1:${PORT}/wards/`, reuseExistingServer: false, timeout: 15_000 },
});
