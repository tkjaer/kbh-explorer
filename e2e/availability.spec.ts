import { expect, test, type Page } from '@playwright/test';
import type { CatalogFile, PhotoRecord } from '../src/data/types.ts';
import { currentPhoto, loadSample } from './helpers.ts';

/**
 * The committed sample only has free-licensed photos. Turn a few records into other licence types on the fly
 * (no protected metadata is committed), or drop the full-resolution info to mimic an older catalog.
 */
async function patchSample(page: Page, patch: (records: PhotoRecord[]) => void) {
  await page.route(/\/sample\.json$/, async (route) => {
    const res = await route.fetch();
    const file = (await res.json()) as CatalogFile;
    patch(file.records);
    await route.fulfill({ response: res, json: file });
  });
}

async function open(page: Page, id: string) {
  await page.keyboard.press('Escape');
  await page.evaluate((p) => (location.hash = `#/?p=${encodeURIComponent(p)}`), id);
  await expect.poll(() => currentPhoto(page)).toBe(id);
  await page.keyboard.press(' ');
  await expect(page.getByTestId('lightbox')).toBeVisible();
}

const assetUrl = (id: string) => `https://kbhbilleder.dk/${id.replace('-', '/')}`;

test('large view says what kbhbilleder.dk offers: free download, order, non-commercial', async ({ page }) => {
  const ids = { free: '', protected: '', nc: '' };
  let size = { w: 0, h: 0 };
  await patchSample(page, (records) => {
    const free = records.find((r) => r.license === 'CC-BY' && r.image.full)!;
    const [prot, nc] = records.filter((r) => r !== free).slice(0, 2);
    Object.assign(prot, { license: 'Beskyttet af ophavsret', copyright: 'VISDA' });
    prot.image = { ...prot.image, large: 'huge_watermark', full: undefined };
    nc.license = 'CC-BY-NC-SA';
    Object.assign(ids, { free: free.id, protected: prot.id, nc: nc.id });
    size = free.image.full!;
  });
  await loadSample(page);

  await open(page, ids.free);
  const note = page.getByTestId('availability');
  await expect(note).toHaveAttribute('data-kind', 'download');
  const dl = note.getByRole('link', { name: /Free download in full resolution/ });
  await expect(dl).toContainText(`(${size.w} × ${size.h})`);
  await expect(dl).toHaveAttribute('href', assetUrl(ids.free));
  await expect(note).not.toContainText('reduced');
  const freeCard = page.locator(`[data-id="${ids.free}"]`);
  await expect(freeCard.getByTestId('download-badge')).toHaveAttribute(
    'title',
    `Free full-resolution download (${size.w} × ${size.h}) on kbhbilleder.dk`,
  );

  await open(page, ids.protected);
  await expect(note).toHaveAttribute('data-kind', 'order');
  await expect(note).toContainText('Download not available. Higher resolution can be ordered from the archive.');
  await expect(note.getByRole('link', { name: /Order images/ })).toHaveAttribute(
    'href',
    'https://kbhbilleder.dk/bestil-billeder',
  );
  await expect(note.getByRole('link', { name: /Photo page/ })).toHaveAttribute('href', assetUrl(ids.protected));
  await expect(page.locator(`[data-id="${ids.protected}"]`).getByTestId('download-badge')).toHaveCount(0);

  await open(page, ids.nc);
  await expect(note).toHaveAttribute('data-kind', 'download');
  await expect(note).toContainText('Non-commercial use only');
  await expect(page.locator(`[data-id="${ids.nc}"]`).getByTestId('download-badge')).toHaveAttribute(
    'title',
    /non-commercial use only/,
  );
});

test('an older catalog without full-resolution info suggests re-importing', async ({ page }) => {
  await patchSample(page, (records) => records.forEach((r) => delete r.image.full));
  await loadSample(page);
  await expect.poll(() => currentPhoto(page)).not.toBeNull();
  await page.keyboard.press(' ');
  const note = page.getByTestId('availability');
  await expect(note).toHaveAttribute('data-kind', 'download');
  await expect(note).toContainText('Free download on kbhbilleder.dk');
  await expect(note).toContainText('This view is reduced.');
  await note.getByRole('link', { name: /Re-import the catalog/ }).click();
  await expect(page.getByTestId('lightbox')).toBeHidden();
  expect(new URL(page.url()).hash).toBe('#/import');
});
