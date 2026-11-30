import { existsSync } from 'node:fs';
import { homedir } from 'node:os';

/**
 * Chromium executable for Playwright. Uses $CHROMIUM_PATH, else a locally cached headless shell if present,
 * else undefined (Playwright's own bundled browser, e.g. in CI after `npx playwright install chromium`).
 */
export function chromiumPath(): string | undefined {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  const local = `${homedir()}/Library/Caches/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
  return existsSync(local) ? local : undefined;
}
