import { defineConfig, devices } from '@playwright/test';

const testPort = Number(process.env.PLAYWRIGHT_PORT ?? 5197);
const testUrl = `http://127.0.0.1:${testPort}`;

export default defineConfig({
  testDir: './tests',
  outputDir: './output/playwright/results',
  reporter: 'list',
  timeout: 60_000,
  expect: {
    timeout: 5_000,
  },
  use: {
    baseURL: testUrl,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: `npm run dev -- --port ${testPort} --strictPort`,
    url: testUrl,
    reuseExistingServer: false,
    timeout: 20_000,
  },
  projects: [
    {
      name: 'desktop-chrome',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 720 },
      },
    },
  ],
});
