import { test, expect } from '@playwright/test';
import { authReply, mockWorkspaceAuth } from './fixtures/auth';

const id = (n: number) => `3333333${n}-3333-4333-8333-333333333333`;
const closure = (n: number, date: string, wardCode: string | null, wardName: string | null) => ({
  id: id(n), wardCode, wardName, date, effectiveFromUtc: `${date}T00:00:00Z`, reason: `Ngày nghỉ ${n}`,
  createdBy: id(9), createdAtUtc: '2026-11-01T01:00:00Z', cancelled: false, cancelledBy: null, cancelledAtUtc: null, cancellationReason: null,
});

test('Lịch ngày nghỉ: bản ghi cũ thiếu tên phường hiện tên tra từ danh mục, không hiện mã', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-18T02:00:00Z'));
  await mockWorkspaceAuth(page, ['MANAGER'], ['iam.profile.read', 'workflow.staffing.read', 'workflow.staffing.manage']);
  await page.route('**/api/v1/wards', route => authReply(route, { json: [{ id: id(7), code: 'PHUONG_BEN_NGHE', name: 'Phường Bến Nghé' }] }));
  await page.route('**/api/v1/staffing/**', route => new URL(route.request().url()).pathname.endsWith('/closures')
    ? authReply(route, { json: [
      closure(1, '2026-11-05', 'PHUONG_BEN_NGHE', null), // tạo trước 08/11: không có snapshot tên
      closure(2, '2026-12-03', 'PHUONG_BEN_NGHE', 'Phường Bến Nghé'),
      closure(3, '2026-11-20', null, null),
      closure(4, '2026-12-10', 'PHUONG_KHAC', null), // không có trong danh mục: giữ mã
    ] })
    : authReply(route, { json: [] }));
  await page.goto('/manager?section=closures');
  const cards = page.locator('.closure-card');
  await expect(cards).toHaveCount(4);
  await expect(cards.filter({ hasText: 'Ngày nghỉ 1' })).toContainText('Phường Bến Nghé');
  await expect(cards.filter({ hasText: 'Ngày nghỉ 1' })).not.toContainText('PHUONG_BEN_NGHE');
  await expect(cards.filter({ hasText: 'Ngày nghỉ 2' })).toContainText('Phường Bến Nghé');
  await expect(cards.filter({ hasText: 'Ngày nghỉ 3' })).toContainText('Toàn quốc');
  await expect(cards.filter({ hasText: 'Ngày nghỉ 4' })).toContainText('Phường PHUONG_KHAC');
});

test('IT Admin: tạo lịch nghỉ lễ cả năm — xem trước, đổi tùy chọn, thêm ngày còn thiếu; Manager không thấy nút', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-18T02:00:00Z'));
  await mockWorkspaceAuth(page, ['IT_ADMIN'], ['iam.profile.read', 'workflow.calendar.manage']);
  const previews: string[] = [];
  let syncBody: Record<string, unknown> | undefined;
  await page.route('**/api/v1/staffing/**', async route => {
    const url = new URL(route.request().url());
    if (route.request().method() === 'OPTIONS') return authReply(route, { status: 204 });
    if (url.pathname.endsWith('/closures/national/yearly/preview')) {
      previews.push(url.search);
      const year = Number(url.searchParams.get('year'));
      const substitute = url.searchParams.get('includeSubstituteDays') === 'true';
      const items = year === 2026
        ? [{ date: '2026-01-01', reason: 'Tết Dương lịch 2026', isSubstitute: false, alreadyExists: false, isPast: true },
          { date: '2026-09-02', reason: 'Ngày Quốc khánh 2026 (02/09)', isSubstitute: false, alreadyExists: true, isPast: true, existingReason: 'Quốc khánh' }]
        : [{ date: '2027-01-01', reason: 'Tết Dương lịch 2027', isSubstitute: false, alreadyExists: true, isPast: false, existingReason: 'Tết Dương lịch' },
          { date: '2027-04-30', reason: 'Ngày Giải phóng miền Nam 2027 (30/04)', isSubstitute: false, alreadyExists: false, isPast: false },
          { date: '2027-05-01', reason: 'Ngày Quốc tế Lao động 2027 (01/05)', isSubstitute: false, alreadyExists: false, isPast: false },
          ...(substitute ? [{ date: '2027-05-03', reason: 'Nghỉ bù Ngày Quốc tế Lao động 2027', isSubstitute: true, alreadyExists: false, isPast: false }] : [])];
      return authReply(route, { json: { year, newCount: items.filter(i => !i.alreadyExists && !i.isPast).length, existingCount: items.filter(i => i.alreadyExists).length, pastCount: items.filter(i => !i.alreadyExists && i.isPast).length, items } });
    }
    if (url.pathname.endsWith('/closures/national/yearly') && route.request().method() === 'POST') {
      syncBody = route.request().postDataJSON();
      return authReply(route, { json: { year: 2027, addedCount: 3, skippedExistingCount: 1, skippedPastCount: 0, rescheduledApplications: 2,
        addedClosures: [closure(5, '2027-04-30', null, null), closure(6, '2027-05-01', null, null), closure(7, '2027-05-03', null, null)] } });
    }
    if (url.pathname.endsWith('/closures')) return authReply(route, { json: [] });
    return authReply(route, { json: [] });
  });
  await page.goto('/admin?section=closures');
  await page.getByRole('button', { name: 'Tạo lịch nghỉ lễ cả năm', exact: true }).click({ timeout: 30000 });
  const dialog = page.getByRole('dialog', { name: 'Tạo lịch nghỉ lễ cả năm', exact: true });
  // Tháng 11: mặc định năm sau (2027). Năm 2026: mọi ngày đã có/đã qua → không có gì để thêm.
  const year = dialog.getByRole('combobox', { name: /^Năm/ });
  await expect(year).toHaveValue('2027');
  await expect(dialog).toContainText('3 ngày sẽ thêm');
  await year.selectOption('2026');
  await expect(dialog).toContainText('Không có ngày cần thêm');
  await expect(dialog.getByRole('button', { name: 'Thêm ngày lễ', exact: true })).toBeDisabled();
  await year.selectOption('2027');
  await expect(dialog).toContainText('3 ngày sẽ thêm');
  await expect(dialog.getByRole('row', { name: /01\/01\/2027/ })).toContainText('Đã có');
  await expect(dialog.getByRole('row', { name: /03\/05\/2027/ })).toContainText('Sẽ thêm');
  // Bỏ nghỉ bù → xem trước lại theo tùy chọn mới.
  await dialog.screenshot({ path: test.info().outputPath('yearly-holidays-dialog.png') });
  await dialog.getByLabel('Nghỉ bù khi ngày lễ trùng Thứ Bảy, Chủ nhật').uncheck();
  await expect(dialog).toContainText('2 ngày sẽ thêm');
  expect(previews.some(q => q.includes('year=2027') && q.includes('includeSubstituteDays=false'))).toBe(true);
  await dialog.getByLabel('Nghỉ bù khi ngày lễ trùng Thứ Bảy, Chủ nhật').check();
  await dialog.getByRole('button', { name: 'Thêm 3 ngày lễ', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(syncBody).toEqual({ year: 2027, includeSubstituteDays: true, nationalDayAdjacentBefore: false, useVietnamPreset: true });
  await expect(page.getByText('Đã thêm 3 ngày lễ năm 2027; 2 hồ sơ được cập nhật hạn tiền kiểm.')).toBeVisible();
  await expect(page.getByLabel('Từ ngày')).toHaveValue('01/01/2027');
  await expect(page.getByLabel('Đến ngày')).toHaveValue('31/12/2027');
});

test('Manager không thấy nút tạo lịch nghỉ lễ cả năm', async ({ page }) => {
  await mockWorkspaceAuth(page, ['MANAGER'], ['iam.profile.read', 'workflow.staffing.read', 'workflow.staffing.manage']);
  await page.route('**/api/v1/staffing/**', route => authReply(route, { json: [] }));
  await page.goto('/manager?section=closures');
  await expect(page.getByRole('button', { name: 'Thêm ngày nghỉ phường' })).toBeVisible({ timeout: 30000 });
  await expect(page.getByRole('button', { name: 'Tạo lịch nghỉ lễ cả năm' })).toHaveCount(0);
});
