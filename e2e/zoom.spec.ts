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
  // A mouse wheel zooms around the cursor.
  await page.mouse.wheel(0, -300);
  await expect.poll(() => scale(page)).toBeGreaterThan(1.5);
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
  await expect(stage(page)).toHaveAttribute('data-scale', '1.00');
  expect(next).not.toBe(photo);

  // Clicking beside the unzoomed photo closes the large view.
  await page.mouse.click(box.x + 3, box.y + 3);
  await expect(page.getByTestId('lightbox')).toBeHidden();
});

/** Dispatch synthetic wheel events on the stage centre, `gap` ms apart (like a trackpad gesture). */
type Wheel = { deltaX?: number; deltaY?: number; deltaMode?: number; ctrlKey?: boolean };
async function wheel(page: Page, events: Wheel[], gap = 16) {
  await stage(page).evaluate(
    async (el, { events, gap }) => {
      const r = el.getBoundingClientRect();
      const [clientX, clientY] = [r.left + r.width / 2, r.top + r.height / 2];
      for (const e of events) {
        el.dispatchEvent(new WheelEvent('wheel', { clientX, clientY, bubbles: true, cancelable: true, ...e }));
        await new Promise((ok) => setTimeout(ok, gap));
      }
    },
    { events, gap },
  );
}
const translate = async (page: Page) => (await transform(page)).match(/-?[\d.]+/g)!.map(Number) as [number, number];
const times = <T>(n: number, x: T) => Array.from({ length: n }, () => x);

test('trackpad: pinch zooms, two-finger scroll pans, sideways swipe steps once', async ({ page }) => {
  await openLightbox(page);
  const photo = await currentPhoto(page);
  const toggle = page.getByTestId('wheel-mode');

  // Two-finger scroll on an unzoomed photo does nothing. The first event is ambiguous (an integral 20 px);
  // the frame-rate follow-ups reveal a trackpad.
  await wheel(page, [{ deltaY: 20 }, ...times(9, { deltaY: 3 })]);
  await page.waitForTimeout(100);
  expect(await scale(page)).toBe(1);
  expect(await currentPhoto(page)).toBe(photo);
  await expect(toggle).toHaveText('Scroll: auto (trackpad)');

  // Pinch out: many small ctrl + wheel deltas.
  await wheel(page, times(20, { deltaY: -8, ctrlKey: true }));
  await expect.poll(() => scale(page)).toBeGreaterThan(3);
  const zoomedScale = await scale(page);

  // Two-finger scroll pans in the scroll direction without changing the zoom.
  const [x0, y0] = await translate(page);
  await wheel(page, [{ deltaX: 30, deltaY: 20 }]);
  const [x1, y1] = await translate(page);
  expect(x1).toBeCloseTo(x0 - 30);
  expect(y1).toBeCloseTo(y0 - 20);
  // Panning is clamped to the image edges.
  await wheel(page, times(5, { deltaX: -5000, deltaY: -5000 }));
  expect(await translate(page)).toEqual([0, 0]);
  expect(await scale(page)).toBe(zoomedScale);
  expect(await currentPhoto(page)).toBe(photo);

  // Pinch back in until unzoomed.
  await wheel(page, times(60, { deltaY: 10, ctrlKey: true }));
  await expect(stage(page)).toHaveAttribute('data-scale', '1.00');
  await page.waitForTimeout(400);

  // Horizontal swipe (fingers left, deltaX > 0) steps to the next photo exactly once, despite momentum.
  await wheel(page, [...times(8, { deltaX: 25 }), ...times(60, { deltaX: 4 })]);
  await expect.poll(() => currentPhoto(page)).not.toBe(photo);
  const next = await currentPhoto(page);
  await page.waitForTimeout(400);
  expect(await currentPhoto(page)).toBe(next);
  // A swipe the other way goes back.
  await wheel(page, times(8, { deltaX: -25 }));
  await expect.poll(() => currentPhoto(page)).toBe(photo);
});

test('mouse wheel zooms; the scroll toggle switches it to panning and is remembered', async ({ page }) => {
  await openLightbox(page);
  const toggle = page.getByTestId('wheel-mode');
  await expect(toggle).toHaveText('Scroll: auto');
  const box = (await stage(page).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);

  // A lone mouse notch of an ambiguous size (40 px) is held briefly, then zooms as a mouse wheel.
  await wheel(page, [{ deltaY: -40 }]);
  await expect.poll(() => scale(page)).toBeGreaterThan(1.05);
  await expect(toggle).toHaveText('Scroll: auto (mouse)');
  // Firefox-style line deltas are a mouse wheel too.
  const s1 = await scale(page);
  await wheel(page, [{ deltaY: -3, deltaMode: 1 }]);
  await expect.poll(() => scale(page)).toBeGreaterThan(s1);

  // Cycle auto → zoom → pan with the toggle (mouse, then keyboard).
  await toggle.click();
  await expect(toggle).toHaveAttribute('data-mode', 'zoom');
  await expect(toggle).toHaveText('Scroll: zoom');
  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(toggle).toHaveAttribute('data-mode', 'pan');
  await expect(toggle).toHaveAttribute('title', /moves the zoomed photo/);

  // In pan mode the mouse wheel pans (lines converted to 16 px) and Ctrl + wheel still zooms.
  await page.keyboard.press('+');
  await page.keyboard.press('+');
  await page.waitForTimeout(400);
  const s2 = await scale(page);
  const [, y0] = await translate(page);
  await page.waitForTimeout(250);
  await wheel(page, [{ deltaY: 1, deltaMode: 1 }]);
  expect((await translate(page))[1]).toBeCloseTo(y0 - 16);
  expect(await scale(page)).toBe(s2);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -100);
  await page.keyboard.up('Control');
  await expect.poll(() => scale(page)).toBeGreaterThan(s2);

  // The choice is a user setting: it survives a reload.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.reload();
  await expect(page.getByTestId('stats')).toContainText('200 photos');
  await page.keyboard.press(' ');
  await expect(page.getByTestId('wheel-mode')).toHaveAttribute('data-mode', 'pan');
});
