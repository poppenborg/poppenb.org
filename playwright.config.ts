import { defineConfig, devices } from '@playwright/test';

/**
 * One test file per area of .claude/SPEC.md. Two projects:
 *  - "site":     the production build of the real content (src/content/).
 *                This is what deploys, so every spec requirement is checked here.
 *  - "fixtures": the same build plus src/fixtures/, for machinery that only
 *                shows with content (published posts, project pages, the hook).
 *  - "modes":    the real content built with SITE_MODE=locked and =closed.
 * scripts/test-server.mjs builds each one and serves it with `astro preview`.
 */
export default defineConfig({
  testDir: 'tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: [['list'], ['html', { open: 'never' }]],
  timeout: 60_000,
  use: {
    ...devices['Desktop Chrome'],
    trace: 'off',
  },
  webServer: {
    command: 'node scripts/test-server.mjs',
    url: 'http://localhost:4330/',
    reuseExistingServer: false,
    timeout: 240_000,
    stdout: 'pipe',
  },
  projects: [
    {
      name: 'site',
      testIgnore: /\.(fixtures|modes)\.spec\.ts$/,
      use: { baseURL: 'http://localhost:4330' },
    },
    {
      name: 'fixtures',
      testMatch: /\.fixtures\.spec\.ts$/,
      use: { baseURL: 'http://localhost:4331' },
    },
    // The on-demand lock (SPEC.md "Site modes"): builds on :4332 (locked) and :4333 (closed).
    {
      name: 'modes',
      testMatch: /\.modes\.spec\.ts$/,
    },
  ],
});
