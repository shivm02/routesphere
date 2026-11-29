import { test, expect } from '@playwright/test';

test.describe('RouteSphere End-to-End Journeys', () => {
  test('Customer tracks seeded shipment with sanitized location', async ({ page }) => {
    await page.goto('http://localhost:3000/track');
    await page.fill('input[placeholder*="Tracking"]', 'RS-2026-0001');
    await page.click('button:has-text("Track")');
    await expect(page.locator('text=RS-2026-0001')).toBeVisible();
    await expect(page.locator('text=Coordinates generalized')).toBeVisible();
  });
  test('Dispatcher signs in and views live corridor map', async ({ page }) => {
    await page.goto('http://localhost:3000/login');
    await page.click('button:has-text("Dispatcher")');
    await page.waitForURL('**/dispatcher');
    await expect(page.locator('text=Bay Area Freight Corridor')).toBeVisible();
  });
});
