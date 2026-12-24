import { test, expect, type Page } from '@playwright/test';
import { authReply, mockWorkspaceAuth } from './fixtures/auth';
import { mockCatalog } from './fixtures/procedures';

// Dữ liệu nhiều: 60 phường, 24 lĩnh vực, 120 thủ tục (API trả tối đa 50 thủ tục mỗi trang).
const pad = (n: number) => String(n).padStart(3, '0');
const wards = Array.from({ length: 60 }, (_, i) => ({ id: `aaaaaaaa-aaaa-4aaa-8aaa-${String(i).padStart(12, '0')}`, code: `WARD_${pad(i + 1)}`, name: `Phường ${pad(i + 1)}` }));
const categories = Array.from({ length: 24 }, (_, i) => ({ id: i + 1, categoryName: `Lĩnh vực ${pad(i + 1)}` }));
const procedures = Array.from({ length: 120 }, (_, i) => ({
  id: `bbbbbbbb-bbbb-4bbb-8bbb-${String(i).padStart(12, '0')}`, procedureCode: `TT-${pad(i + 1)}`, title: `Thủ tục ${pad(i + 1)}`, categoryName: 'Lĩnh vực 001',
  levelOfImplementation: 'Cấp Xã', feeSummary: null, processingTimeSummary: null, isActive: true, updatedAt: '2026-12-01T00:00:00Z',
}));
async function catalog(page: Page) {
  await mockCatalog(page);
  await page.route('**/api/v1/procedures/categories', route => authReply(route, { json: categories }));
  await page.route('**/api/v1/procedures?*', route => {
    const query = new URL(route.request().url()).searchParams;
    const number = Number(query.get('pageNumber') ?? 1), size = Number(query.get('pageSize') ?? 10);
    return authReply(route, { json: { items: procedures.slice((number - 1) * size, number * size), currentPage: number, pageSize: size, totalCount: 120, totalPages: Math.ceil(120 / size), hasPrevious: number > 1, hasNext: number * size < 120 } });
  });
}
const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(`${name}.png`) });

test('Trang chủ và trang thủ tục: nhiều lĩnh vực vẫn gọn', async ({ page }) => {
  await catalog(page);
  await page.goto('/');
  await expect(page.locator('.service-group')).toHaveCount(8);
  await page.getByRole('button', { name: 'Xem thêm 16 lĩnh vực', exact: true }).click();
  await expect(page.locator('.service-group')).toHaveCount(24);
  await page.goto('/thu-tuc');
  const list = page.locator('.procedures-filter-list');
  await expect(list.getByRole('button')).toHaveCount(25);
  expect((await list.boundingBox())!.height).toBeLessThanOrEqual(420);
  await shot(page, 'public');
});

test('Người dân lập hồ sơ chọn được thủ tục ngoài 50 thủ tục đầu', async ({ page }) => {
  await mockWorkspaceAuth(page, ['REGISTERED_CITIZEN']);
  await catalog(page);
  await page.route('**/api/v1/wards*', route => authReply(route, { json: wards }));
  await page.goto('/citizen?section=dossiers_draft');
  await page.getByRole('button', { name: 'Nộp hồ sơ mới', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('combobox', { name: /Thủ tục/ }).click();
  await dialog.getByRole('searchbox').fill('thu tuc 118');
  await expect(dialog.getByRole('listbox').getByRole('option')).toHaveCount(1);
  await shot(page, 'create');
});

test('Quản trị: 60 phường chia trang, chỉ đếm nhân sự của trang đang xem; chọn phường có ô tìm', async ({ page }) => {
  await mockWorkspaceAuth(page, ['IT_ADMIN'], ['iam.profile.read', 'iam.accounts.read', 'iam.accounts.manage', 'iam.wards.manage']);
  const counted = new Set<string>();
  await page.route('**/api/v1/accounts/wards', route => authReply(route, { json: wards }));
  await page.route('**/api/v1/admin/users?*', route => {
    const code = new URL(route.request().url()).searchParams.get('wardCode');
    if (code) counted.add(code);
    return authReply(route, { json: { items: [], page: 1, pageSize: 1, total: 3 } });
  });
  await page.goto('/admin?section=wards');
  const pager = page.getByRole('navigation', { name: 'Phân trang phường / xã' });
  await expect(pager).toContainText('1/6');
  await expect(page.getByText('nhân sự trực thuộc')).toHaveCount(10);
  expect(counted.size).toBe(10);
  await pager.getByRole('button', { name: 'Trang sau' }).click();
  await expect(page.getByText('WARD_011', { exact: true })).toBeVisible();
  await expect(page.getByText('nhân sự trực thuộc')).toHaveCount(10);
  await shot(page, 'wards');
});

test('Quản trị: đổi phường của cán bộ ngay trong bảng, có ô tìm', async ({ page }) => {
  await mockWorkspaceAuth(page, ['IT_ADMIN']);
  await page.route('**/api/v1/accounts/wards', route => authReply(route, { json: wards }));
  await page.goto('/admin');
  await page.locator('aside').getByRole('button', { name: 'Người dùng hệ thống' }).click();
  await page.getByRole('button', { name: 'Tạo tài khoản cán bộ' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Phường / Xã công tác *').click();
  await dialog.getByRole('searchbox').fill('phuong 045');
  await expect(dialog.getByRole('listbox').getByRole('option')).toHaveCount(1);
  await shot(page, 'staff');
  await dialog.getByRole('listbox').getByRole('option').click();
  await expect(dialog.getByLabel('Phường / Xã công tác *')).toHaveText('Phường 045');
});

test('Quản lý: lọc và phân công khi có nhiều lĩnh vực', async ({ page }) => {
  await mockWorkspaceAuth(page, ['MANAGER'], ['iam.profile.read', 'iam.accounts.read', 'iam.accounts.manage', 'iam.categories.assign']);
  await catalog(page);
  await page.route('**/api/v1/manager/officers?*', route => authReply(route, { json: { items: [{ id: wards[0].id, username: 'canbo', email: 'cb@example.test', fullName: 'Cán bộ kiểm thử', isActive: true, roles: ['FRONT_DESK_OFFICER'], wardCode: 'WARD_A', assignedCategories: [1, 2, 3] }], page: 1, pageSize: 20, total: 1 } }));
  await page.goto('/manager?section=profiles');
  await page.getByRole('combobox', { name: 'Lọc theo lĩnh vực phụ trách' }).click();
  await page.getByRole('searchbox', { name: /Tìm lĩnh vực/ }).fill('linh vuc 02');
  await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(6);
  // Khung bảng thấp không được cắt danh sách: lựa chọn cuối bấm được.
  const list = page.getByRole('listbox');
  const box = (await list.boundingBox())!;
  expect(await list.evaluate((el, [x, y]) => el.contains(document.elementFromPoint(x, y)), [box.x + 20, box.y + box.height - 12])).toBe(true);
  await shot(page, 'profiles');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Phân công lĩnh vực', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Đã chọn 3/24 lĩnh vực')).toBeVisible();
  await dialog.getByRole('searchbox', { name: 'Tìm lĩnh vực' }).fill('020');
  await dialog.getByRole('checkbox', { name: 'Lĩnh vực 020' }).check();
  await expect(dialog.getByText('Đã chọn 4/24 lĩnh vực')).toBeVisible();
  await dialog.getByRole('searchbox', { name: 'Tìm lĩnh vực' }).fill('');
  await shot(page, 'assign');
});

test('Cán bộ: lọc lĩnh vực và thủ tục có ô tìm; chọn phường trong khung hỏi đáp AI', async ({ page }) => {
  await mockWorkspaceAuth(page, ['FRONT_DESK_OFFICER'], ['iam.profile.read', 'workflow.queue.read']);
  await catalog(page);
  await page.route('**/api/v1/wards*', route => authReply(route, { json: wards }));
  await page.route('**/officer/applications?*', route => authReply(route, { json: { items: procedures.slice(0, 30).map(p => ({ id: p.id, procedureId: p.id, procedureTitle: p.title, status: 'SUBMITTED', createdAt: '2026-12-01T01:00:00Z' })), total: 30, page: 1, pageSize: 100 } }));
  await page.goto('/officer?tab=all');
  await page.getByRole('button', { name: 'Tất cả hồ sơ', exact: true }).first().click();
  await page.getByRole('combobox', { name: 'Lọc theo lĩnh vực' }).click();
  await page.getByRole('searchbox', { name: /Tìm lĩnh vực/ }).fill('024');
  await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(1);
  await shot(page, 'officer');
  await page.goto('/thu-tuc');
  await page.getByRole('button', { name: 'Mở trợ lý hỗ trợ thủ tục' }).click();
  await page.getByLabel('Phường/xã cần tư vấn').click();
  await page.getByRole('searchbox', { name: 'Tìm phường/xã…' }).fill('06');
  await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(2);
  await shot(page, 'chat');
  await page.getByRole('option', { name: 'Phường 060' }).click();
  await expect(page.getByLabel('Phường/xã cần tư vấn')).toHaveText('Phường 060');
});
