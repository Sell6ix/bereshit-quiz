import { defineConfig } from '@playwright/test';

const PORT = 4173;

/**
 * Plays a whole game in real browsers against the built app.
 * Run `npm run build` first. Locally you can point at an installed Chrome with PW_CHROME=/path/to/chrome.
 */
export default defineConfig({
  testDir: 'e2e',
  timeout: 240_000,
  fullyParallel: false,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    launchOptions: process.env.PW_CHROME ? { executablePath: process.env.PW_CHROME } : {},
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'node server/dist/server/src/index.js',
    url: `http://localhost:${PORT}/healthz`,
    // DEV_LOGIN: name-only teacher login (never in production); no DATABASE_URL → in-memory PGlite
    env: { PORT: String(PORT), DEV_LOGIN: '1' },
    reuseExistingServer: !process.env.CI,
  },
});
