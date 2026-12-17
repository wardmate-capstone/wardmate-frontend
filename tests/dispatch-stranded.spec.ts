import { test, expect, type Page } from '@playwright/test';
import { authReply, mockWorkspaceAuth } from './fixtures/auth';
import { mockCatalog } from './fixtures/procedures';
import { mockAnalytics } from './fixtures/analytics';

// ASSIGN-GAPS-1216: hồ sơ kẹt ở cán bộ không còn xử lý được. Mock HTTP, không gọi BE thật.
const guid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const OLD = guid(901), NEXT = guid(902);
const row = (n: number, extra: Record<string, unknown> = {}) => ({
  id: guid(n), applicationCode: `HS-KET-${n}`, procedureTitle: 'Đăng ký khai sinh', status: 'UNDER_REVIEW', officerId: OLD,
  officerName: 'Nguyễn Văn B', assignmentVersion: 3, dueAtUtc: '2026-12-18T09:30:00Z', reasons: ['ACCOUNT_INACTIVE'], ...extra,
});

async function open(page: Page, rows: () => unknown[], permissions = ['workflow.dispatch.read', 'workflow.dispatch.write']) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockWorkspaceAuth(page, ['MANAGER'], ['iam.profile.read', ...permissions]);
  await mockCatalog(page);
  await mockAnalytics(page);
  await page.route('**/api/v1/manager/applications?*', route => authReply(route, { json: { items: [], page: 1, pageSize: 10, total: 0 } }));
  await page.route('**/api/v1/manager/applications/stranded', route => authReply(route, { json: rows() }));
  await page.goto('/manager?section=dispatch');
}

test('Không có hồ sơ kẹt thì không hiện cảnh báo', async ({ page }) => {
  await open(page, () => []);
  await expect(page.getByRole('searchbox', { name: 'Tìm hồ sơ điều phối' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Hồ sơ bị kẹt' })).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('Gỡ hàng loạt: lý do 5–500 ký tự, báo hồ sơ bị bỏ qua và chuyển cán bộ', async ({ page }) => {
  // Hồ sơ 2 vừa chuyển sang DOCUMENTS_READY sau khi Quản lý mở bảng nên BE bỏ qua; hồ sơ 3 đã sẵn sàng từ đầu.
  const ready = row(3, { status: 'DOCUMENTS_READY' });
  let list: unknown[] = [row(1), row(2, { reasons: ['NOT_IN_WARD', 'APPROVED_LEAVE'] }), ready];
  await open(page, () => list);
  const bodies: unknown[] = [];
  let fail = true;
  await page.route('**/api/v1/manager/applications/stranded/release', route => {
    if (route.request().method() === 'OPTIONS') return authReply(route, { status: 204 });
    bodies.push(route.request().postDataJSON());
    if (fail) { fail = false; return authReply(route, { status: 503, json: { code: 'dispatch.dependency_unavailable' } }); }
    list = [row(2, { status: 'DOCUMENTS_READY' }), ready];
    return authReply(route, { json: { released: 1, items: [
      { applicationId: guid(1), released: true, skipped: null, status: 'SUBMITTED', assignmentVersion: 4 },
      { applicationId: guid(2), released: false, skipped: 'USE_TRANSFER', status: 'DOCUMENTS_READY', assignmentVersion: 3 },
    ] } });
  });
  await page.route(`**/api/v1/manager/applications/${guid(2)}/assignment-candidates`, route => authReply(route, { json: [
    { officerId: NEXT, fullName: 'Trần Thị C', eligible: true, activeApplicationCount: 0, blockingReasons: [] },
  ] }));
  const transfers: unknown[] = [];
  await page.route(`**/api/v1/manager/applications/${guid(2)}/assignments`, route => {
    if (route.request().method() === 'OPTIONS') return authReply(route, { status: 204 });
    transfers.push(route.request().postDataJSON());
    list = [ready];
    return authReply(route, { json: { id: guid(5), applicationId: guid(2), fromOfficerId: OLD, toOfficerId: NEXT, actorId: guid(6), version: 4, reason: 'Chuyển', createdAt: '2026-12-17T02:00:00Z', action: 'TRANSFER' } });
  });

  const card = page.getByRole('region', { name: 'Hồ sơ bị kẹt' });
  await expect(card).toContainText('3 hồ sơ đang gắn cán bộ không còn xử lý được');
  await card.getByRole('button', { name: 'Xem và xử lý' }).click();
  await expect(card.getByRole('row').filter({ hasText: 'HS-KET-1' })).toContainText('Tài khoản cán bộ đã bị khóa');
  await expect(card.getByRole('row').filter({ hasText: 'HS-KET-2' })).toContainText('Cán bộ đã chuyển khỏi phường');
  await expect(card.getByRole('button', { name: 'Gỡ về hàng chờ' })).toBeDisabled();
  await expect(card.getByRole('button', { name: 'Chuyển cán bộ' })).toHaveCount(3);
  await expect(card.getByRole('checkbox', { name: 'Chọn hồ sơ HS-KET-3' })).toBeDisabled();
  await expect(card.getByRole('row').filter({ hasText: 'HS-KET-3' })).toContainText('Chỉ chuyển được');
  await page.setViewportSize({ width: 390, height: 900 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.setViewportSize({ width: 1440, height: 900 });

  await card.getByRole('checkbox', { name: 'Chọn tất cả' }).check();
  await card.getByRole('button', { name: 'Gỡ về hàng chờ (2)' }).click();
  const dialog = page.getByRole('dialog', { name: 'Gỡ về hàng chờ' });
  await dialog.getByLabel('Lý do gỡ').fill('abc');
  await dialog.getByRole('button', { name: 'Gỡ hồ sơ' }).click();
  await expect(dialog.getByRole('alert')).toContainText('ít nhất 5 ký tự');
  expect(bodies).toHaveLength(0);

  // IAM lỗi: giữ lý do, gửi lại được ngay
  await dialog.getByLabel('Lý do gỡ').fill('Test gỡ hồ sơ kẹt');
  await dialog.getByRole('button', { name: 'Gỡ hồ sơ' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Không kiểm tra được tình trạng cán bộ');
  await dialog.getByRole('button', { name: 'Gỡ hồ sơ' }).click();
  await expect(dialog).toHaveCount(0);
  expect(bodies).toHaveLength(2);
  expect(bodies[1]).toEqual({ applicationIds: [guid(1), guid(2)], reason: 'Test gỡ hồ sơ kẹt' });

  const result = page.getByRole('status', { name: 'Kết quả gỡ hồ sơ' });
  await expect(result).toContainText('Đã gỡ 1 hồ sơ, bỏ qua 1');
  await expect(result).toContainText('cần chuyển cho cán bộ khác');
  await expect(card).toContainText('2 hồ sơ đang gắn');
  await result.getByRole('button', { name: 'Chuyển cán bộ' }).click();
  const modal = page.getByRole('dialog', { name: 'Chuyển cán bộ phụ trách' });
  await modal.getByRole('combobox').click();
  await modal.getByRole('option', { name: /Trần Thị C/ }).click();
  await modal.getByLabel('Lý do phân công').fill('Cán bộ cũ đã chuyển phường');
  await modal.getByRole('button', { name: 'Xác nhận' }).click();
  await expect(card).toContainText('1 hồ sơ đang gắn');
  expect(transfers[0]).toEqual({ officerId: NEXT, expectedAssignmentVersion: 3, reason: 'Cán bộ cũ đã chuyển phường' });
});

test('Quá 50 hồ sơ chỉ chọn được 50', async ({ page }) => {
  await open(page, () => Array.from({ length: 52 }, (_, i) => row(i + 1)));
  const card = page.getByRole('region', { name: 'Hồ sơ bị kẹt' });
  await card.getByRole('button', { name: 'Xem và xử lý' }).click();
  await card.getByRole('checkbox', { name: 'Chọn 50 hồ sơ đầu' }).check();
  await expect(card.getByRole('button', { name: 'Gỡ về hàng chờ (50)' })).toBeEnabled();
  await expect(card.getByRole('checkbox', { name: 'Chọn hồ sơ HS-KET-52' })).toBeDisabled();
});

test('Chỉ có quyền xem: thấy danh sách, không có ô chọn và nút gỡ', async ({ page }) => {
  await open(page, () => [row(1)], ['workflow.dispatch.read']);
  const card = page.getByRole('region', { name: 'Hồ sơ bị kẹt' });
  await card.getByRole('button', { name: 'Xem và xử lý' }).click();
  await expect(card.getByRole('row').filter({ hasText: 'HS-KET-1' })).toBeVisible();
  await expect(card.getByRole('checkbox')).toHaveCount(0);
  await expect(card.getByRole('button', { name: /Gỡ về hàng chờ/ })).toHaveCount(0);
});
