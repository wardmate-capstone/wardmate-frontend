import { test, expect, type Page } from '@playwright/test';
import { mockWorkSchedules, scheduleIds as ids } from './fixtures/workSchedules';
import { authReply } from './fixtures/auth';

// Phường đông cán bộ: 120 người, API trả tối đa 100 người mỗi trang.
const people = Array.from({ length: 120 }, (_, i) => ({
  id: i === 0 ? ids.officer : `aaaaaaaa-aaaa-4aaa-8aaa-${String(i).padStart(12, '0')}`,
  username: `canbo${i + 1}`, email: `canbo${i + 1}@example.test`, isActive: true, wardCode: 'P01', roles: ['FRONT_DESK_OFFICER'], assignedCategories: [1],
  // Hai người cuối trùng tên, nằm ở trang 2 của danh bạ.
  fullName: i >= 118 ? 'Đặng Thị Đào' : `Nguyễn Văn ${String(i + 1).padStart(3, '0')}`,
}));
async function setup(page: Page) {
  await mockWorkSchedules(page, true);
  await page.route('**/api/v1/manager/officers?*', route => {
    const query = new URL(route.request().url()).searchParams;
    const number = Number(query.get('page') ?? 1), size = Number(query.get('pageSize') ?? 100);
    return authReply(route, { json: { items: people.slice((number - 1) * size, number * size), page: number, pageSize: size, total: people.length } });
  });
}
const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(`${name}.png`) });

for (const [name, width] of [['desktop', 1366], ['mobile', 390]] as const) {
  test(`Đông cán bộ: ô chọn tìm được không dấu, danh sách nằm gọn (${name})`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await setup(page);
    await page.goto('/manager?section=shifts&view=month');
    const picker = page.getByRole('combobox', { name: '1. Chọn cán bộ', exact: true });
    await picker.click();
    const list = page.getByRole('listbox');
    await expect(list.getByRole('option')).toHaveCount(120);
    expect((await list.boundingBox())!.height).toBeLessThanOrEqual(260);
    await shot(page, `month-${name}`);
    await page.getByRole('searchbox', { name: 'Tìm theo tên cán bộ…' }).fill('dang dao');
    await expect(list.getByRole('option')).toHaveCount(2);
    await expect(list.getByRole('option').last()).toContainText('canbo120');
    await list.getByRole('option').last().click();
    await expect(picker).toHaveAttribute('data-value', people[119].id);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

test('Đông cán bộ: xếp lịch hàng loạt tìm và chọn theo kết quả', async ({ page }) => {
  await setup(page);
  await page.goto('/manager?section=shifts&view=month');
  await page.getByRole('button', { name: 'Xếp lịch hàng loạt', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Xếp lịch hàng loạt', exact: true });
  await expect(dialog.getByText('Cán bộ áp dụng (120/120)')).toBeVisible();
  await dialog.getByRole('checkbox', { name: 'Chọn tất cả', exact: true }).uncheck();
  await dialog.getByRole('searchbox', { name: 'Tìm cán bộ áp dụng' }).fill('dao');
  await dialog.getByRole('checkbox', { name: 'Chọn tất cả kết quả tìm', exact: true }).check();
  await expect(dialog.getByText('Cán bộ áp dụng (2/120)')).toBeVisible();
  await shot(page, 'bulk');
  await dialog.getByRole('searchbox', { name: 'Tìm cán bộ áp dụng' }).fill('');
  await expect(dialog.getByText('Cán bộ áp dụng (2/120)')).toBeVisible();
});

test('Đông cán bộ: giờ làm hằng tuần, nghỉ phép, nghỉ theo ca và thống kê đều có ô tìm', async ({ page }) => {
  await setup(page);
  for (const [section, label] of [['leaves', 'leaves'], ['leaves&view=statistics', 'stats'], ['leaves&view=changes', 'changes']]) {
    await page.goto(`/manager?section=${section}`);
    await page.getByRole('combobox', { name: 'Cán bộ', exact: true }).click();
    await page.getByRole('searchbox', { name: 'Tìm theo tên cán bộ…' }).fill('van 007');
    await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(1);
    await shot(page, label);
    await page.getByRole('option', { name: 'Nguyễn Văn 007' }).click();
    await expect(page.getByRole('combobox', { name: 'Cán bộ', exact: true })).toHaveText('Nguyễn Văn 007');
  }
});

test('Đông cán bộ: lịch toàn phường chia 10 người mỗi trang, tìm không dấu', async ({ page }) => {
  await setup(page);
  await page.route('**/api/v1/staffing/ward-shifts?*', route => authReply(route, { json: [] }));
  await page.goto('/manager?section=shifts');
  const roster = page.getByRole('region', { name: 'Lịch làm việc toàn phường' });
  await expect(roster.getByRole('rowheader')).toHaveCount(10);
  const pager = roster.getByRole('navigation', { name: 'Phân trang cán bộ' });
  await expect(pager).toContainText('1/12');
  await pager.getByRole('button', { name: 'Trang sau' }).click();
  await expect(pager).toContainText('2/12');
  await shot(page, 'ward');
  await page.getByRole('searchbox', { name: 'Tìm cán bộ' }).fill('dang thi');
  await expect(roster.getByRole('rowheader')).toHaveCount(2);
  await expect(pager).toHaveCount(0);
});
