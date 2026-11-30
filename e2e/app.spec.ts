import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { currentPhoto, isolate, loadSample } from './helpers.ts';

test('welcome → sample → feed, map and seen progress', async ({ page }) => {
  await loadSample(page);
  await expect(page.getByTestId('feed').locator('article').first()).toBeVisible();
  await expect(page.locator('.count')).toContainText('on map');
  // The first card dwells in view for >1.5 s → counted as seen.
  await expect(page.getByTestId('progress')).not.toContainText('Seen 0 of', { timeout: 6000 });
  await expect(page.locator('article.seen').first()).toBeVisible();
});

test('keyboard navigation, star, lightbox and URL state', async ({ page }) => {
  await loadSample(page);
  await expect.poll(() => currentPhoto(page)).not.toBeNull();
  const first = await currentPhoto(page);
  await page.keyboard.press('j');
  await page.keyboard.press('j');
  await expect.poll(() => currentPhoto(page)).not.toBe(first);
  const second = await currentPhoto(page);
  await page.keyboard.press('k');
  await expect.poll(() => currentPhoto(page)).not.toBe(second);
  await page.keyboard.press('j');
  await expect.poll(() => currentPhoto(page)).toBe(second);

  await page.keyboard.press('s');
  await expect(page.locator('article.current .star')).toHaveAttribute('aria-pressed', 'true');

  await page.keyboard.press(' ');
  const lb = page.getByTestId('lightbox');
  await expect(lb).toBeVisible();
  await expect(lb.getByTestId('source-link')).toHaveAttribute('href', /^https:\/\/kbhbilleder\.dk\/[a-z]+\/\d+$/);
  await expect(lb.getByTestId('credit')).toContainText(/Fotograf/);
  await page.keyboard.press('Escape');
  await expect(lb).toBeHidden();

  // Filters land in the URL; reloading restores filters, photo and star.
  await page.keyboard.press('u');
  await expect(page).toHaveURL(/unseen=1/);
  await page.keyboard.press('u');
  await page.getByTestId('search').fill('Nyhavn');
  await expect(page).toHaveURL(/q=Nyhavn/);
  await page.getByTestId('search').fill('');
  await expect(page).not.toHaveURL(/q=/);
  await page.getByTestId('sort').selectOption('year-desc');
  await expect(page).toHaveURL(/sort=year-desc/);
  await page.waitForTimeout(500);
  const cur = await currentPhoto(page);
  const url = page.url();
  await page.reload();
  await expect(page.getByTestId('stats')).toContainText('200 photos');
  expect(page.url()).toBe(url);
  await expect(page.getByTestId('sort')).toHaveValue('year-desc');
  await expect(page.locator('article.current')).toHaveAttribute('data-id', cur!);
  // The star survived the reload (IndexedDB).
  await page.getByText('Starred only').click();
  await expect(page.getByTestId('stats')).toContainText('1 photo');
  await expect(page.locator('article').first()).toHaveAttribute('data-id', second!);
});

test('starred-only and free-license filters', async ({ page }) => {
  await loadSample(page);
  await page.keyboard.press('s');
  await page.getByText('Starred only').click();
  await expect(page.getByTestId('stats')).toContainText('1 photo');
  await page.getByText('Starred only').click();
  await page.getByRole('button', { name: 'Free to use' }).click();
  await expect(page).toHaveURL(/lic=/);
  await expect(page.getByTestId('stats')).toContainText('200 photos');
});

test('hovering a map point shows a preview; clicking selects it', async ({ page }) => {
  await loadSample(page);
  // Wait until the map has settled (it pans to the current photo) and a point is rendered well inside it.
  const handle = await page.waitForFunction(
    () => {
      type M = {
        queryRenderedFeatures(o: unknown): { id: number; geometry: { coordinates: [number, number] } }[];
        project(c: [number, number]): { x: number; y: number };
        getContainer(): HTMLElement;
        isMoving(): boolean;
      };
      const m = (window as unknown as { __kbhxMap: M }).__kbhxMap;
      if (m.isMoving()) return null;
      const r = m.getContainer().getBoundingClientRect();
      for (const f of m.queryRenderedFeatures({ layers: ['photos'] })) {
        const p = m.project(f.geometry.coordinates);
        if (p.x > 60 && p.y > 60 && p.x < r.width - 60 && p.y < r.height - 60)
          return { x: r.left + p.x, y: r.top + p.y };
      }
      return null;
    },
    null,
    { timeout: 15_000 },
  );
  const pt = (await handle.jsonValue())!;
  await page.mouse.move(pt.x, pt.y);
  const tip = page.getByTestId('map-tooltip');
  await expect(tip).toBeVisible();
  const title = (await tip.locator('.tip-title').textContent())!.trim();
  await page.mouse.click(pt.x, pt.y);
  await expect(page.locator('article.current h3')).toHaveText(title);
});

test('export and re-import user data', async ({ page, browser }) => {
  await loadSample(page);
  await page.keyboard.press('s');
  await page.keyboard.press('x');
  await page.keyboard.press('s');
  await page.getByRole('link', { name: 'Import & data' }).click();
  await expect(page.getByTestId('userdata-info')).toContainText('2 starred');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-user').click()]);
  const path = (await dl.path())!;
  const data = JSON.parse(readFileSync(path, 'utf8'));
  expect(data.format).toBe('kbh-explorer-userdata');
  expect(data.stars).toHaveLength(2);

  const ctx = await browser.newContext();
  const fresh = await ctx.newPage();
  await isolate(fresh);
  await fresh.goto('./#/import');
  await expect(fresh.getByTestId('userdata-info')).toContainText('0 starred');
  await fresh.getByTestId('import-user').setInputFiles(path);
  await expect(fresh.getByTestId('user-msg')).toContainText('2 starred');
  await expect(fresh.getByTestId('userdata-info')).toContainText('2 starred');
  await ctx.close();
});

test('catalog file import and bookmarklet link', async ({ page }) => {
  await isolate(page);
  await page.goto('./#/import');
  await expect(page.getByTestId('catalog-info')).toContainText('No catalog');
  const href = await page.getByTestId('bookmarklet').getAttribute('href');
  expect(href).toMatch(/^javascript:/);
  expect(href).toContain('http://localhost:4173/kbh-explorer/');
  await page.getByTestId('catalog-file').setInputFiles('public/sample.json');
  await expect(page.getByTestId('catalog-msg')).toContainText('Imported 200 photos');
  await expect(page.getByTestId('catalog-info')).toContainText('200 photos');
  const res = await page.request.get('bookmarklet.js');
  expect(res.ok()).toBe(true);
});
