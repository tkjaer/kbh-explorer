import { expect, type Page } from '@playwright/test';

/** Keep tests hermetic and polite: no basemap tiles, no photo downloads from kbhbilleder.dk. */
export async function isolate(page: Page) {
  await page.route(/tiles\.openfreemap\.org/, (r) => r.abort());
  await page.route(/fylr\.kbhbilleder\.dk/, (r) =>
    r.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="500" height="350"><rect width="100%" height="100%" fill="#bbb"/></svg>',
    }),
  );
}

export async function loadSample(page: Page) {
  await isolate(page);
  await page.goto('./');
  await page.getByTestId('load-sample').click();
  await expect(page.getByTestId('stats')).toContainText('200 photos');
  await page.waitForFunction(
    () => {
      const m = (window as unknown as { __kbhxMap?: { getSource(id: string): unknown; loaded(): boolean } }).__kbhxMap;
      return !!m?.getSource('photos') && m.loaded();
    },
    null,
    { timeout: 20_000 },
  );
}

export const currentPhoto = (page: Page) =>
  page.evaluate(() => new URLSearchParams(location.hash.split('?')[1]).get('p'));
