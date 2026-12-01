import { expect, test, type Page } from '@playwright/test';
import { currentPhoto, loadSample } from './helpers.ts';

const stage = (page: Page) => page.getByTestId('zoom-stage');
const scale = (page: Page) => stage(page).getAttribute('data-scale').then(Number);
const transform = (page: Page) => page.getByTestId('zoom-img').evaluate((el) => (el as HTMLElement).style.transform);

async function openLightbox(page: Page) {
  await loadSample(page);
  await expect.poll(() => currentPhoto(page)).not.toBeNull();
  await page.keyboard.press(' ');
  await expect(page.getByTestId('lightbox')).toBeVisible();
  await expect(stage(page)).toHaveAttribute('data-level', 'large');
  await expect(stage(page)).toHaveAttribute('data-scale', '1.00');
}

test('click to zoom loads full resolution; drag pans; Esc resets, then closes', async ({ page }) => {
  const versions: string[] = [];
  page.on('request', (r) => r.url().includes('/file_version/name/') && versions.push(r.url().split('/name/')[1]));
  await openLightbox(page);
  expect(versions).not.toContain('full');

  const img = (await page.getByTestId('zoom-img').boundingBox())!;
  await page.mouse.click(img.x + img.width * 0.3, img.y + img.height * 0.3);
  await expect(stage(page)).toHaveAttribute('data-scale', '3.00');
  await expect(stage(page)).toHaveAttribute('data-level', 'full');
  expect(versions).toContain('full');
  await expect(page.getByTestId('zoom-info')).toContainText('full resolution');

  const before = await transform(page);
  const box = (await stage(page).boundingBox())!;
  const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx - 120, cy - 60, { steps: 5 });
  await page.mouse.up();
  await expect.poll(() => transform(page)).not.toBe(before);
  // A drag is not a click: still zoomed, still open.
  expect(await scale(page)).toBe(3);

  await page.keyboard.press('Escape');
  await expect(stage(page)).toHaveAttribute('data-scale', '1.00');
  await expect(page.getByTestId('lightbox')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('lightbox')).toBeHidden();
});

test('keyboard and wheel zoom; arrows pan while zoomed and navigate otherwise', async ({ page }) => {
  await openLightbox(page);
  const photo = await currentPhoto(page);

  await page.keyboard.press('+');
  await expect.poll(() => scale(page)).toBeGreaterThan(1.5);
  const before = await transform(page);
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => transform(page)).not.toBe(before);
  expect(await currentPhoto(page)).toBe(photo);
  await page.keyboard.press('-');
  await expect(stage(page)).toHaveAttribute('data-scale', '1.00');
  await page.keyboard.press('+');
  await page.keyboard.press('0');
  await expect(stage(page)).toHaveAttribute('data-scale', '1.00');

  // j moves to the next photo, which starts unzoomed.
  await page.keyboard.press('+');
  await page.keyboard.press('j');
  await expect.poll(() => currentPhoto(page)).not.toBe(photo);
  await expect(stage(page)).toHaveAttribute('data-scale', '1.00');
  const next = await currentPhoto(page);
  await page.keyboard.press('ArrowLeft');
  await expect.poll(() => currentPhoto(page)).toBe(photo);

  const box = (await stage(page).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, -300);
  await expect.poll(() => scale(page)).toBeGreaterThan(1.2);
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
  await expect(stage(page)).toHaveAttribute('data-scale', '1.00');
  expect(next).not.toBe(photo);

  // Clicking beside the unzoomed photo closes the large view.
  await page.mouse.click(box.x + 3, box.y + 3);
  await expect(page.getByTestId('lightbox')).toBeHidden();
});
