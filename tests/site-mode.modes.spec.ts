/**
 * SPEC.md "Site modes": the on-demand lock. scripts/test-server.mjs builds the
 * real content twice more, as the deploy would with SITE_MODE=locked and
 * SITE_MODE=closed, and serves them on :4332 and :4333.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { TEST_PASSWORD } from './support/modes.mjs';
import { parseSiteMode } from '../src/lib/site-mode.mjs';
import { builtPages, published, siteText } from './support/site';

const LOCKED = 'http://localhost:4332';
const CLOSED = 'http://localhost:4333';
const PUBLIC = ['/imprint/', '/privacy/'];

const pagesIn = (dir: string) =>
  readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.html'))
    .map((f) => '/' + f.replace(/\\/g, '/').replace(/(^|\/)index\.html$/, '$1'))
    .sort();
const html = (dir: string, path: string) =>
  readFileSync(join(dir, path.endsWith('.html') ? path : join(path, 'index.html')), 'utf8');

/** Words from content that must never appear in a locked or closed page's HTML. */
function secrets(): string[] {
  const out = published('projects', 'site').flatMap((p) => [p.data.title, p.data.summary]);
  const hook = siteText('home', 'site')?.data.hook;
  if (hook) out.push(hook);
  return out.filter(Boolean);
}

async function unlock(page: Page, remember: boolean) {
  await page.getByLabel('Password').fill(TEST_PASSWORD);
  if (remember) await page.getByLabel(/remember me/i).check();
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.locator('#gate-form')).toHaveCount(0);
}

test.describe('locked', () => {
  test('every page except imprint and privacy is encrypted, and nothing from content leaks', () => {
    const pages = pagesIn('dist-locked');
    expect(pages).toEqual(builtPages('site'));
    for (const path of pages) {
      const page = html('dist-locked', path);
      if (PUBLIC.includes(path)) {
        expect(page, path).not.toContain('staticryptEncryptedMsg');
        continue;
      }
      expect(page, path).toContain('staticryptEncryptedMsgUniqueVariableName');
      expect(page, path).toContain('content="noindex"');
      for (const s of secrets()) expect(page, `${path} leaks "${s}"`).not.toContain(s);
    }
  });

  test('the feed and the gate template are not published', () => {
    expect(existsSync('dist-locked/rss.xml')).toBe(false);
    expect(existsSync('dist-locked/site-gate')).toBe(false);
  });

  test('a wrong password shows an error, the right one shows the page', async ({ page }) => {
    await page.goto(LOCKED + '/projects/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('This site is locked.');
    await page.getByLabel('Password').fill('not-the-password');
    await page.getByRole('button', { name: 'Unlock' }).click();
    await expect(page.getByRole('alert')).toHaveText(/didn't work/);
    await unlock(page, false);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Projects');
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
  });

  test('without "Remember me" the next page asks again; with it, it opens directly', async ({ page }) => {
    await page.goto(LOCKED + '/');
    await unlock(page, false);
    await page.goto(LOCKED + '/projects/');
    await expect(page.getByLabel('Password')).toBeVisible();
    await unlock(page, true);
    await page.goto(LOCKED + '/');
    await expect(page.locator('.site-header nav')).toBeVisible();
    await expect(page.locator('#gate-form')).toHaveCount(0);
  });

  test('imprint and privacy open without a password', async ({ page }) => {
    for (const path of PUBLIC) {
      await page.goto(LOCKED + path);
      await expect(page.locator('#gate-form'), path).toHaveCount(0);
      await expect(page.locator('main h1'), path).toBeVisible();
    }
  });

  test('the password page fits 375 px and passes axe', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 375, height: 800 } });
    const page = await context.newPage();
    await page.goto(LOCKED + '/');
    await expect(page.getByLabel('Password')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
    expect(violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
    await context.close();
  });
});

test.describe('closed', () => {
  test('only the notice, imprint and privacy are published', () => {
    expect(pagesIn('dist-closed')).toEqual(['/404.html', '/', '/imprint/', '/privacy/'].sort());
    expect(existsSync('dist-closed/rss.xml')).toBe(false);
    for (const path of ['/', '/404.html']) {
      for (const s of secrets()) expect(html('dist-closed', path), `${path} leaks "${s}"`).not.toContain(s);
    }
  });

  test('every old address shows the closed notice', async ({ page }) => {
    for (const path of builtPages('site').filter((p) => !PUBLIC.includes(p))) {
      await page.goto(CLOSED + path);
      await expect(page.getByRole('heading', { level: 1 }), path).toHaveText(/out of print/i);
    }
  });

  test('the notice fits 375 px and passes axe', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 375, height: 800 } });
    const page = await context.newPage();
    await page.goto(CLOSED + '/');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
    expect(violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
    await context.close();
  });
});

test.describe('switch', () => {
  test('SITE_MODE accepts open, locked and closed (default open) and rejects anything else', () => {
    expect(parseSiteMode(undefined)).toBe('open');
    expect(parseSiteMode(' Locked ')).toBe('locked');
    expect(parseSiteMode('closed')).toBe('closed');
    expect(() => parseSiteMode('lockd')).toThrow(/SITE_MODE/);
  });

  test('locked mode without a strong enough password fails and changes nothing', () => {
    const before = pagesIn('dist');
    for (const password of ['', 'short']) {
      const run = spawnSync('node', ['scripts/site-mode.mjs'], {
        env: { ...process.env, SITE_MODE: 'locked', SITE_PASSWORD: password, OUT_DIR: 'dist' },
        encoding: 'utf8',
      });
      expect(run.status).not.toBe(0);
      expect(run.stderr).toMatch(/SITE_PASSWORD/);
    }
    expect(pagesIn('dist')).toEqual(before);
    expect(html('dist', '/')).not.toContain('staticrypt');
  });

  test('the deploy reads SITE_MODE from a repository variable and SITE_PASSWORD from a secret', () => {
    const wf = readFileSync('.github/workflows/deploy.yml', 'utf8');
    expect(wf).toMatch(/SITE_MODE:\s*\$\{\{\s*vars\.SITE_MODE \|\| 'open'\s*\}\}/);
    expect(wf).toMatch(/SITE_PASSWORD:\s*\$\{\{\s*secrets\.SITE_PASSWORD\s*\}\}/);
    expect(wf).toMatch(/npm run build[\s\S]*node scripts\/site-mode\.mjs[\s\S]*upload-pages-artifact/);
    expect(wf).toContain('workflow_dispatch');
  });
});
