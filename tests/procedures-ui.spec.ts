import { expect, test } from '@playwright/test';
import { mockCatalog } from './fixtures/procedures';
import { mockWorkspaceAuth } from './fixtures/auth';

test('lookup keeps readable cards and filters within public and citizen layouts', async ({ page }) => {
  await mockWorkspaceAuth(page, ['REGISTERED_CITIZEN']);
  await mockCatalog(page);
  for (const path of ['/thu-tuc', '/citizen?section=procedures']) {
    await page.goto(path);
    await expect(page.locator('.procedures-list > li')).toHaveCount(5);
    if (path.includes('citizen')) {
      await expect(page.locator('#citizen-main h1')).toHaveCount(1);
      await expect(page.locator('#citizen-main h1')).toHaveText('Tra cứu thủ tục');
    } else {
      await expect(page.getByRole('complementary', { name: 'Lọc theo lĩnh vực' }).getByRole('link', { name: 'Hướng dẫn chuẩn bị hồ sơ', includeHidden: true })).toHaveAttribute('href', '/huong-dan');
    }
    await expect(page.locator('.procedures-breadcrumb')).toHaveCount(0);
    await expect(page.locator('.procedures-hero-copy')).toHaveCount(0);
    for (const width of [1440, 768, 390, 360]) {
      await page.setViewportSize({ width, height: 900 });
      if (path.includes('citizen')) {
        await expect(page.locator('.admin-workspace')).toHaveCSS('margin-left', width >= 1024 ? '268px' : '0px');
      }
      await expect(page.getByLabel('Tên thủ tục hoặc nhu cầu của bạn')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      const card = page.locator('.procedure-result-row').first();
      if (path === '/thu-tuc') {
        await expect(card).toHaveCSS('border-top-left-radius', '10px');
        await expect(page.getByLabel('Tên thủ tục hoặc nhu cầu của bạn')).toHaveCSS('border-top-left-radius', '12px');
        // Thẻ 3 vùng: tên dùng hết bề ngang thẻ, "Xem hướng dẫn" nằm dưới tên ở góc phải
        const title = await card.locator('strong').boundingBox(); const action = await card.locator('.procedure-result-action').boundingBox(); const box = await card.boundingBox();
        expect(action!.y).toBeGreaterThanOrEqual(title!.y + title!.height);
        expect(box!.x + box!.width - (action!.x + action!.width)).toBeLessThanOrEqual(21);
        await expect(card.locator('strong')).toHaveCSS('text-overflow', 'clip');
        if (width >= 768) await expect(page.locator('.procedures-filter')).toHaveCSS('position', 'sticky');
      }
      await expect(card).toContainText('Mã: TEST-KS');
      await expect(card).toHaveAccessibleName('Xem Đăng ký khai sinh từ API');
      if (width === 1440 || width === 390) {
        await page.screenshot({ path: `test-results/procedures-${path.includes('citizen') ? 'citizen' : 'public'}-${width}.png`, fullPage: true, animations: 'disabled' });
      }
    }
  }
});

test('submit searches immediately, clear removes pending text and pagination keeps focus', async ({ page }) => {
  await mockCatalog(page);
  await page.goto('/thu-tuc?page=2');
  await expect(page.locator('.procedures-list > li')).toHaveCount(1);
  const search = page.getByLabel('Tên thủ tục hoặc nhu cầu của bạn');
  await search.fill('khai sinh');
  await search.press('Enter');
  await expect(page).toHaveURL(/q=khai\+sinh/);
  await expect(page).not.toHaveURL(/page=2/);
  await expect(page.locator('#procedures-results-title')).toBeFocused();
  await expect(page.locator('.procedures-list > li')).toHaveCount(5);
  await page.getByRole('button', { name: 'Trang sau', exact: true }).click();
  await expect(page.locator('.procedures-list > li')).toHaveCount(1);
  await expect(page.locator('#procedures-results-title')).toBeFocused();
  await search.fill('khai sinh đang nhập');
  await page.getByRole('button', { name: 'Xóa bộ lọc', exact: true }).click();
  await expect(search).toHaveValue('');
  await expect(page).toHaveURL('/thu-tuc');
  await expect(page.locator('.procedures-list > li')).toHaveCount(5);
  await page.getByRole('complementary', { name: 'Lọc theo lĩnh vực' }).getByRole('button', { name: 'Chứng thực', exact: true }).click();
  await expect(page.getByText('Chưa tìm thấy thủ tục phù hợp')).toBeVisible();
  await page.getByRole('button', { name: 'Xem tất cả thủ tục', exact: true }).click();
  await expect(page.locator('.procedures-list > li')).toHaveCount(5);
});

test('lookup sidebar sticks below the public header and paging keeps the results title visible', async ({ page }) => {
  await mockCatalog(page);
  for (const width of [1440, 900]) {
    await page.setViewportSize({ width, height: 700 });
    await page.goto('/thu-tuc');
    await expect(page.locator('.procedures-list > li')).toHaveCount(5);
    await page.getByRole('button', { name: 'Trang sau', exact: true }).click();
    await expect(page.locator('#procedures-results-title')).toBeFocused();
    await page.waitForTimeout(600);
    const tops = await page.evaluate(() => ({
      header: document.querySelector('header')!.getBoundingClientRect().bottom,
      title: document.querySelector('#procedures-results-title')!.getBoundingClientRect().top,
    }));
    expect(tops.title).toBeGreaterThanOrEqual(tops.header);
    await page.getByRole('button', { name: 'Trang trước', exact: true }).click();
    await page.mouse.wheel(0, 900); await page.waitForTimeout(400);
    const filter = await page.evaluate(() => ({
      header: document.querySelector('header')!.getBoundingClientRect().bottom,
      top: document.querySelector('.procedures-filter')!.getBoundingClientRect().top,
    }));
    expect(filter.top).toBeGreaterThanOrEqual(filter.header);
  }
});
