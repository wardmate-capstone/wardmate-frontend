import { test, expect, type Page, type Route } from '@playwright/test';
import { authReply, mockWorkspaceAuth } from './fixtures/auth';
import { mockWorkSchedules } from './fixtures/workSchedules';

// Mock HTTP theo hợp đồng BE CalendarClosuresController/CalendarContracts.cs; không gọi BE thật.
const id = (n: number) => `33333333-3333-4333-8333-${String(n).padStart(12, '0')}`;
const closure = (n: number, date: string, wardCode: string | null, wardName: string | null, extra: Record<string, unknown> = {}) => ({
  id: id(n), wardCode, wardName, date, effectiveFromUtc: `${date}T00:00:00Z`, reason: `Ngày nghỉ ${n}`,
  createdBy: id(900), createdAtUtc: '2026-11-01T01:00:00Z', cancelled: false, cancelledBy: null, cancelledAtUtc: null, cancellationReason: null, ...extra,
});
const yearly = (year: number, items: ReturnType<typeof closure>[]) => {
  const active = items.filter(i => !i.cancelled);
  return { year, wardCode: null, totalActive: active.length, nationalCount: active.filter(i => i.wardCode === null).length, wardCount: active.filter(i => i.wardCode !== null).length, items };
};
type PreviewItem = { date: string; reason: string; isSubstitute: boolean; alreadyExists: boolean; isPast: boolean; existingReason?: string };
const previewOf = (year: number, items: PreviewItem[]) => ({
  year, items,
  newCount: items.filter(i => !i.alreadyExists && !i.isPast).length,
  existingCount: items.filter(i => i.alreadyExists).length,
  pastCount: items.filter(i => !i.alreadyExists && i.isPast).length,
});

/** Bộ định tuyến mock cho /api/v1/staffing/closures*. */
async function mockCalendar(page: Page, handlers: {
  yearly?: (year: number, url: URL) => unknown; range?: (url: URL) => unknown;
  preview?: (url: URL) => unknown | Promise<unknown>; sync?: (route: Route) => Promise<void>;
}) {
  const calls = { yearly: [] as string[], range: [] as string[], preview: [] as string[], sync: [] as unknown[] };
  await page.route('**/api/v1/staffing/**', async route => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    if (method === 'OPTIONS') return authReply(route, { status: 204 });
    if (url.pathname.endsWith('/closures/yearly')) {
      calls.yearly.push(url.search);
      return authReply(route, { json: handlers.yearly?.(Number(url.searchParams.get('year')), url) ?? yearly(Number(url.searchParams.get('year')), []) });
    }
    if (url.pathname.endsWith('/closures/national/yearly/preview')) {
      calls.preview.push(url.search);
      return authReply(route, { json: await handlers.preview?.(url) });
    }
    if (url.pathname.endsWith('/closures/national/yearly') && method === 'POST') {
      calls.sync.push(route.request().postDataJSON());
      return handlers.sync!(route);
    }
    if (url.pathname.endsWith('/closures')) {
      calls.range.push(url.search);
      return authReply(route, { json: handlers.range?.(url) ?? [] });
    }
    return authReply(route, { json: [] });
  });
  return calls;
}

// SCHEDULE-GAPS-1216 (WF-WS-15)
test('Manager: thêm ngày nghỉ báo số ca bị hủy, hủy ngày nghỉ báo số ca khôi phục', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-18T02:00:00Z'));
  await mockWorkspaceAuth(page, ['MANAGER'], ['iam.profile.read', 'workflow.staffing.read', 'workflow.staffing.manage']);
  const items: ReturnType<typeof closure>[] = [];
  await mockCalendar(page, { yearly: year => yearly(year, items) });
  const added = closure(1, '2026-12-03', 'P01', 'Phường 1');
  await page.route('**/api/v1/staffing/closures', route => {
    if (route.request().method() !== 'POST') return route.fallback();
    items.push(added);
    return authReply(route, { json: { closure: added, rescheduledApplications: 2, cancelledShifts: 5, restoredShifts: 0 } });
  });
  await page.route('**/api/v1/staffing/closures/*/cancel', route => {
    if (route.request().method() !== 'POST') return route.fallback();
    return authReply(route, { json: { closure: { ...added, cancelled: true }, rescheduledApplications: 0, cancelledShifts: 0, restoredShifts: 4 } });
  });
  await page.goto('/manager?section=closures');
  await page.getByRole('button', { name: 'Thêm ngày nghỉ phường' }).click({ timeout: 30000 });
  const form = page.getByRole('dialog', { name: 'Thêm ngày nghỉ phường' });
  await form.getByLabel(/Ngày nghỉ/).fill('2026-12-03');
  await form.getByLabel(/Lý do nghỉ/).fill('Bảo trì trụ sở');
  await form.getByRole('button', { name: 'Thêm ngày nghỉ', exact: true }).click();
  await expect(page.getByText('đã hủy 5 ca trong ngày này', { exact: false })).toBeVisible();
  await page.locator('tr.closure-row').getByRole('button', { name: /Hủy/ }).first().click();
  const cancel = page.getByRole('dialog', { name: 'Hủy ngày nghỉ' });
  await cancel.getByLabel(/Lý do hủy/).fill('Khai báo nhầm');
  await cancel.getByRole('button', { name: 'Xác nhận hủy' }).click();
  await expect(page.getByText('đã khôi phục 4 ca', { exact: false })).toBeVisible();
});

test('Manager: bảng lịch theo năm, bản ghi cũ thiếu tên phường hiện tên tra từ danh mục, không hiện mã', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-18T02:00:00Z'));
  await mockWorkspaceAuth(page, ['MANAGER'], ['iam.profile.read', 'workflow.staffing.read', 'workflow.staffing.manage']);
  await page.route('**/api/v1/wards*', route => authReply(route, { json: [{ id: id(7), code: 'PHUONG_BEN_NGHE', name: 'Phường Bến Nghé' }] }));
  const calls = await mockCalendar(page, { yearly: year => yearly(year, [
    closure(1, '2026-11-05', 'PHUONG_BEN_NGHE', null), // tạo trước 08/11: không có snapshot tên
    closure(2, '2026-12-03', 'PHUONG_BEN_NGHE', 'Phường Bến Nghé'),
    closure(3, '2026-11-20', null, null),
    closure(4, '2026-12-10', 'PHUONG_KHAC', null), // không có trong danh mục: giữ mã
  ]) });
  await page.goto('/manager?section=closures');
  const rows = page.locator('tr.closure-row');
  await expect(rows).toHaveCount(4, { timeout: 30000 });
  expect(calls.yearly[0]).toContain('year=2026');
  expect(calls.yearly[0]).toContain('includeCancelled=true');
  // Sắp xếp theo ngày.
  await expect(rows.nth(0)).toContainText('05/11/2026');
  await expect(rows.nth(3)).toContainText('10/12/2026');
  await expect(rows.filter({ hasText: 'Ngày nghỉ 1' })).toContainText('Phường Bến Nghé');
  await expect(rows.filter({ hasText: 'Ngày nghỉ 1' })).not.toContainText('PHUONG_BEN_NGHE');
  await expect(rows.filter({ hasText: 'Ngày nghỉ 2' })).toContainText('Phường Bến Nghé');
  await expect(rows.filter({ hasText: 'Ngày nghỉ 3' })).toContainText('Toàn quốc');
  await expect(rows.filter({ hasText: 'Ngày nghỉ 4' })).toContainText('Phường PHUONG_KHAC');
  await expect(rows.filter({ hasText: 'Ngày nghỉ 1' })).toContainText('Thứ Năm');
  await expect(page.getByRole('button', { name: 'Thêm ngày nghỉ phường' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Tạo lịch nghỉ lễ cả năm' })).toHaveCount(0);
});

test('IT Admin: thống kê, lọc trạng thái, tìm kiếm không dấu, phân trang trên toàn bộ năm; khoảng ngày gọi API khoảng ngày', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-18T02:00:00Z'));
  await mockWorkspaceAuth(page, ['IT_ADMIN'], ['iam.profile.read', 'workflow.calendar.manage']);
  // 14 ngày đã qua + Quốc khánh (đã qua) + 2 ngày sắp tới + 1 ngày đã hủy = 18 dòng (> 15/trang).
  const items = [
    ...Array.from({ length: 14 }, (_, i) => closure(10 + i, `2026-0${1 + Math.floor(i / 4)}-${String(10 + (i % 4)).padStart(2, '0')}`, null, null)),
    { ...closure(30, '2026-09-02', null, null), reason: 'Ngày Quốc khánh 2026 (02/09)' },
    closure(31, '2026-11-18', null, null),
    closure(32, '2026-12-31', null, null),
    closure(33, '2026-12-24', null, null, { cancelled: true, cancelledBy: id(901), cancelledAtUtc: '2026-11-02T01:00:00Z', cancellationReason: 'Không áp dụng' }),
  ];
  const calls = await mockCalendar(page, { yearly: year => yearly(year, year === 2026 ? items : []), range: () => [closure(40, '2027-03-10', null, null)] });
  await page.goto('/admin?section=closures');
  const stats = page.getByRole('group', { name: /Thống kê ngày nghỉ năm 2026/ });
  await expect(stats.getByRole('button', { name: /Tổng ngày nghỉ/ })).toContainText('17', { timeout: 30000 });
  await expect(stats.getByRole('button', { name: /Sắp tới/ })).toContainText('2');
  await expect(stats.getByRole('button', { name: /Đã qua/ })).toContainText('15');
  await expect(stats.getByRole('button', { name: /Đã hủy/ })).toContainText('1');
  const rows = page.locator('tr.closure-row');
  await expect(rows).toHaveCount(15);
  await expect(page.getByRole('navigation', { name: 'Phân trang lịch ngày nghỉ' })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('closures-list-1366.png'), fullPage: true });

  // Hôm nay hiện "Hôm nay", không có nút Hủy (chỉ hủy được ngày chưa bắt đầu); ngày sắp tới có nút Hủy.
  await stats.getByRole('button', { name: /Sắp tới/ }).click();
  await expect(rows).toHaveCount(2);
  await expect(rows.filter({ hasText: '18/11/2026' })).toContainText('Hôm nay');
  await expect(rows.filter({ hasText: '18/11/2026' }).getByRole('button', { name: /^Hủy/ })).toHaveCount(0);
  await expect(rows.filter({ hasText: '31/12/2026' }).getByRole('button', { name: 'Hủy ngày nghỉ 31/12/2026' })).toBeVisible();

  await stats.getByRole('button', { name: /Đã hủy/ }).click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Lý do hủy: Không áp dụng');
  await rows.first().getByRole('button', { name: 'Chi tiết' }).click();
  await expect(page.locator('#closure-detail-' + id(33))).toContainText('Người hủy');

  // Tìm không dấu trên toàn bộ năm (kể cả dòng ở trang 2) và thống kê theo kết quả tìm.
  await page.getByLabel('Trạng thái').selectOption('all');
  await page.getByRole('searchbox', { name: 'Tìm theo tên ngày nghỉ' }).fill('quoc khanh');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('02/09/2026');
  await expect(stats.getByRole('button', { name: /Tổng ngày nghỉ/ })).toContainText('1');
  await page.getByRole('searchbox', { name: 'Tìm theo tên ngày nghỉ' }).fill('khong co ngay nay');
  await expect(page.getByText('Không có ngày nghỉ khớp bộ lọc.')).toBeVisible();
  await page.getByRole('searchbox', { name: 'Tìm theo tên ngày nghỉ' }).fill('');

  // Đổi năm → gọi lại API năm; khoảng ngày tùy chỉnh → GET /closures?from&to.
  await page.getByLabel('Thời gian').selectOption('2027');
  await expect(page.getByText('Chưa có ngày nghỉ trong năm 2027.')).toBeVisible();
  expect(calls.yearly.some(q => q.includes('year=2027'))).toBe(true);
  await page.getByLabel('Thời gian').selectOption('range');
  await expect(rows).toHaveCount(1);
  expect(calls.range.at(-1)).toContain('from=2027-01-01');
  expect(calls.range.at(-1)).toContain('to=2027-12-31');
  for (const width of [1366, 390]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});

const preview2027 = (substitute: boolean): PreviewItem[] => [
  { date: '2027-01-01', reason: 'Tết Dương lịch 2027', isSubstitute: false, alreadyExists: true, isPast: false, existingReason: 'Tết Dương lịch' },
  { date: '2027-04-30', reason: 'Ngày Giải phóng miền Nam 2027 (30/04)', isSubstitute: false, alreadyExists: false, isPast: false },
  { date: '2027-05-01', reason: 'Ngày Quốc tế Lao động 2027 (01/05)', isSubstitute: false, alreadyExists: false, isPast: false },
  ...(substitute ? [{ date: '2027-05-03', reason: 'Nghỉ bù Ngày Quốc tế Lao động 2027', isSubstitute: true, alreadyExists: false, isPast: false }] : []),
];
const preview2026: PreviewItem[] = [
  { date: '2026-01-01', reason: 'Tết Dương lịch 2026', isSubstitute: false, alreadyExists: false, isPast: true },
  { date: '2026-09-02', reason: 'Ngày Quốc khánh 2026 (02/09)', isSubstitute: false, alreadyExists: true, isPast: true, existingReason: 'Quốc khánh' },
];

test('IT Admin: tạo lịch nghỉ lễ cả năm — tab Cần thêm, nghỉ bù, cảnh báo ngày từng hủy, chặn bấm trùng, làm mới danh sách theo năm vừa tạo', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-18T02:00:00Z'));
  await mockWorkspaceAuth(page, ['IT_ADMIN'], ['iam.profile.read', 'workflow.calendar.manage']);
  let added = false;
  const calls = await mockCalendar(page, {
    yearly: year => yearly(year, year === 2027
      ? [closure(1, '2027-01-01', null, null), closure(2, '2027-05-03', null, null, { cancelled: true, cancelledBy: id(901), cancelledAtUtc: '2026-11-02T01:00:00Z', cancellationReason: 'Đổi lịch' }),
        ...(added ? [closure(5, '2027-04-30', null, null), closure(6, '2027-05-01', null, null), closure(7, '2027-05-03', null, null)] : [])]
      : []),
    preview: url => {
      const year = Number(url.searchParams.get('year'));
      return previewOf(year, year === 2026 ? preview2026 : preview2027(url.searchParams.get('includeSubstituteDays') === 'true'));
    },
    sync: async route => {
      await new Promise(r => setTimeout(r, 400)); // đủ lâu để thử bấm lần hai
      added = true;
      return authReply(route, { json: { year: 2027, addedCount: 3, skippedExistingCount: 1, skippedPastCount: 0, rescheduledApplications: 2,
        addedClosures: [closure(5, '2027-04-30', null, null), closure(6, '2027-05-01', null, null), closure(7, '2027-05-03', null, null)] } });
    },
  });
  await page.goto('/admin?section=closures');
  await page.getByRole('button', { name: 'Tạo lịch nghỉ lễ cả năm', exact: true }).click({ timeout: 30000 });
  const dialog = page.getByRole('dialog', { name: 'Tạo lịch nghỉ lễ cả năm', exact: true });
  // Tháng 11: mặc định năm sau (2027); mặc định tab "Cần thêm" không có ngày đã có.
  const year = dialog.getByLabel('Năm áp dụng');
  await expect(year).toHaveValue('2027');
  await expect(dialog.getByRole('tab', { name: /Cần thêm/ })).toHaveAttribute('aria-selected', 'true');
  const confirm = dialog.getByRole('button', { name: 'Xác nhận thêm', exact: true });
  await expect(confirm).toBeEnabled();
  const panel = dialog.getByRole('tabpanel');
  await expect(panel.getByRole('row')).toHaveCount(4); // tiêu đề + 3 ngày
  await expect(panel).not.toContainText('01/01/2027');
  await expect(panel.getByRole('row', { name: /03\/05\/2027/ })).toContainText('Nghỉ bù');
  await expect(panel.getByRole('row', { name: /03\/05\/2027/ })).toContainText('Từng bị hủy, sẽ được thêm lại');
  await expect(dialog.getByRole('note').filter({ hasText: 'ngày từng bị hủy sẽ được thêm lại' })).toContainText('03/05/2027');
  await dialog.getByRole('tab', { name: /Đã có/ }).click();
  await expect(panel.getByRole('row', { name: /01\/01\/2027/ })).toContainText('Đã có');
  await expect(panel.getByRole('row', { name: /01\/01\/2027/ })).toContainText('Đang lưu với tên: Tết Dương lịch');
  await dialog.getByRole('tab', { name: /Cần thêm/ }).click();

  // Năm 2026: mọi ngày đã có/đã qua → không có gì để thêm, nút xác nhận khóa; có tab "Đã qua".
  await year.selectOption('2026');
  await expect(dialog.getByRole('tab', { name: /Đã qua/ })).toBeVisible();
  await expect(dialog.getByRole('tab', { name: /Tất cả/ })).toHaveAttribute('aria-selected', 'true');
  await expect(panel.getByRole('row')).toHaveCount(preview2026.length + 1);
  await expect(dialog.getByText('Không còn ngày lễ cần thêm', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Xác nhận thêm', exact: true })).toBeDisabled();
  await year.selectOption('2027');

  // Bỏ nghỉ bù → xem trước lại theo tùy chọn mới, số ngày trong tab đổi theo.
  await dialog.getByLabel('Nghỉ bù khi ngày lễ trùng cuối tuần').uncheck();
  await expect(dialog.getByRole('button', { name: 'Xác nhận thêm', exact: true })).toBeEnabled();
  await expect(dialog.getByRole('tab', { name: /Cần thêm/ })).toContainText('2');
  expect(calls.preview.some(q => q.includes('year=2027') && q.includes('includeSubstituteDays=false'))).toBe(true);
  await dialog.getByLabel('Nghỉ bù khi ngày lễ trùng cuối tuần').check();
  for (const width of [1366, 390]) {
    await page.setViewportSize({ width, height: width > 1000 ? 768 : 844 });
    await expect(confirm).toBeInViewport();
    const box = await dialog.boundingBox();
    expect(box!.width).toBeLessThanOrEqual(width);
    if (width > 1000) expect(box!.width).toBeLessThanOrEqual(672);
    await page.screenshot({ path: test.info().outputPath(`yearly-holidays-dialog-${width}.png`) });
  }
  await page.setViewportSize({ width: 1366, height: 768 });

  // Bấm hai lần liên tiếp chỉ gửi một yêu cầu.
  await confirm.click();
  await confirm.click({ force: true }).catch(() => undefined);
  await expect(dialog).toHaveCount(0);
  expect(calls.sync).toEqual([{ year: 2027, includeSubstituteDays: true, nationalDayAdjacentBefore: false, useVietnamPreset: true }]);
  await expect(page.getByText('Đã thêm 3 ngày lễ năm 2027; 2 hồ sơ được cập nhật hạn tiền kiểm.')).toBeVisible();
  // Danh sách chuyển sang năm vừa tạo và tải lại.
  await expect(page.getByLabel('Thời gian')).toHaveValue('2027');
  await expect(page.locator('tr.closure-row').filter({ hasText: '30/04/2027' })).toHaveCount(1);
});

test('IT Admin: lỗi khi tạo lịch giữ cấu hình, đọc lại xem trước; kết quả khác bản xem trước được báo đúng', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-18T02:00:00Z'));
  await mockWorkspaceAuth(page, ['IT_ADMIN'], ['iam.profile.read', 'workflow.calendar.manage']);
  let attempt = 0;
  const calls = await mockCalendar(page, {
    preview: url => previewOf(2027, preview2027(url.searchParams.get('includeSubstituteDays') === 'true')),
    sync: async route => {
      attempt += 1;
      if (attempt === 1) return authReply(route, { status: 400, json: { title: 'Chỉ được đồng bộ lịch nghỉ cho năm 2026 hoặc 2027.', code: 'staffing.invalid_date' } });
      if (attempt === 2) return authReply(route, { status: 503, json: {} });
      // Ngày 30/04 đã được thêm tay sau lúc xem trước: BE bỏ qua ngày đó.
      return authReply(route, { json: { year: 2027, addedCount: 1, skippedExistingCount: 2, skippedPastCount: 0, rescheduledApplications: 0, addedClosures: [closure(6, '2027-05-01', null, null)] } });
    },
  });
  await page.goto('/admin?section=closures');
  await page.getByRole('button', { name: 'Tạo lịch nghỉ lễ cả năm', exact: true }).click({ timeout: 30000 });
  const dialog = page.getByRole('dialog', { name: 'Tạo lịch nghỉ lễ cả năm', exact: true });
  await dialog.getByLabel('Nghỉ bù khi ngày lễ trùng cuối tuần').uncheck();
  const confirm = dialog.getByRole('button', { name: 'Xác nhận thêm', exact: true });
  await confirm.click();
  await expect(dialog.getByRole('alert')).toContainText('Chỉ được đồng bộ lịch nghỉ cho năm 2026 hoặc 2027.');
  await expect(dialog.getByLabel('Nghỉ bù khi ngày lễ trùng cuối tuần')).not.toBeChecked();

  const previewsBefore = calls.preview.length;
  await confirm.click();
  await expect(dialog.getByRole('alert')).toContainText('lịch có thể đã được lưu');
  await expect.poll(() => calls.preview.length).toBeGreaterThan(previewsBefore);
  await expect(dialog.getByLabel('Năm áp dụng')).toHaveValue('2027');

  await confirm.click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText('Đã thêm 1 ngày lễ năm 2027; 0 hồ sơ được cập nhật hạn tiền kiểm.')).toBeVisible();
  await expect(page.getByText('dự kiến thêm 2 ngày, thực tế thêm 1 ngày (bỏ qua 2 ngày đã có, 0 ngày đã qua)')).toBeVisible();
  expect(calls.sync).toHaveLength(3);
});

test('IT Admin: xem trước lỗi hoặc đang tải thì không cho xác nhận', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-18T02:00:00Z'));
  await mockWorkspaceAuth(page, ['IT_ADMIN'], ['iam.profile.read', 'workflow.calendar.manage']);
  let fail = true;
  let release: (() => void) | undefined;
  await page.route('**/api/v1/staffing/closures/national/yearly/preview*', async route => {
    if (fail) return authReply(route, { status: 500, json: {} });
    await new Promise<void>(r => { release = r; });
    return authReply(route, { json: previewOf(2027, preview2027(true)) });
  });
  await page.route(url => url.pathname.endsWith('/closures/yearly'), route => authReply(route, { json: yearly(Number(new URL(route.request().url()).searchParams.get('year')), []) }));
  await page.goto('/admin?section=closures');
  await page.getByRole('button', { name: 'Tạo lịch nghỉ lễ cả năm', exact: true }).click({ timeout: 30000 });
  const dialog = page.getByRole('dialog', { name: 'Tạo lịch nghỉ lễ cả năm', exact: true });
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(dialog.getByRole('button', { name: /^Xác nhận thêm/ })).toBeDisabled();
  fail = false;
  await dialog.getByRole('button', { name: /Thử lại/ }).click();
  await expect(dialog.getByText('Đang tải ngày lễ năm 2027…')).toBeVisible();
  await expect(dialog.getByRole('button', { name: /^Xác nhận thêm/ })).toBeDisabled();
  await expect.poll(() => Boolean(release)).toBe(true);
  release?.();
  await expect(dialog.getByRole('button', { name: 'Xác nhận thêm', exact: true })).toBeEnabled();
});

test('Quản lý ẩn thanh thông báo ngang và mở lịch, hồ sơ từ menu', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-18T02:00:00Z'));
  await mockWorkspaceAuth(page, ['MANAGER'], ['iam.profile.read', 'workflow.staffing.read', 'workflow.assign.manage', 'workflow.dispatch.read', 'workflow.queue.read']);
  await page.route('**/api/v1/users/me', route => authReply(route, { json: { id: id(901), username: 'manager.test', email: 'test@example.test', roles: ['MANAGER'], permissions: ['iam.profile.read', 'workflow.staffing.read', 'workflow.assign.manage', 'workflow.dispatch.read', 'workflow.queue.read'], wardId: id(5) } }));
  await page.route('**/api/v1/manager/applications/assignment-summary', route => authReply(route, { json: { overdue: 3, unassignedSubmitted: 4, officers: [] } }));
  const calls = await mockCalendar(page, {
    yearly: year => yearly(year, [closure(1, '2026-11-20', null, null, { reason: 'Ngày nghỉ hiệu lực' })]),
    range: () => [closure(1, '2026-11-20', null, null, { reason: 'Ngày nghỉ hiệu lực' })],
  });
  await page.setViewportSize({ width: 1240, height: 850 });
  await page.goto('/manager?section=closures');
  const ticker = page.getByRole('navigation', { name: 'Thông báo nghiệp vụ' });
  await expect(page.getByRole('row', { name: /Ngày nghỉ hiệu lực/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Điều phối hồ sơ', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Giám sát hồ sơ', exact: true }).click();
  await expect(page).toHaveURL(/section=applications/);
  const overdue = page.getByRole('button', { name: /Quá hạn tiền kiểm/ });
  await overdue.click();
  await expect(overdue).toHaveAttribute('aria-pressed', 'true');
  const bell = page.getByRole('banner').getByRole('button', { name: /^Thông báo/ });
  for (const width of [1240, 768, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(ticker).toHaveCount(0);
    await expect(bell).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  expect(calls.range).toHaveLength(0);
});

test('Cán bộ mở lịch ngày nghỉ chỉ đọc từ menu và đường dẫn trực tiếp', async ({ page }) => {
  await mockWorkSchedules(page);
  await page.clock.setFixedTime(new Date('2026-12-14T02:00:00Z'));
  await page.setViewportSize({ width: 1280, height: 850 });
  const yearlyRequests: string[] = [];
  let rangeRequests = 0;
  await page.route('**/api/v1/staffing/closures/yearly*', route => {
    if (route.request().method() === 'OPTIONS') return authReply(route, { status: 204 });
    const params = new URL(route.request().url()).searchParams;
    yearlyRequests.push(params.toString());
    const year = Number(params.get('year'));
    return authReply(route, { json: {
      ...yearly(year, year === 2026
        ? [closure(21, '2026-12-24', 'P01', 'Phường Bến Nghé', { reason: 'Ngày nghỉ của phường' })]
        : [closure(22, '2027-01-01', null, null, { reason: 'Tết Dương lịch 2027' })]),
      wardCode: 'P01',
    } });
  });
  await page.route('**/api/v1/staffing/closures?*', route => {
    if (route.request().method() === 'OPTIONS') return authReply(route, { status: 204 });
    rangeRequests++;
    return authReply(route, { json: [] });
  });
  await page.goto('/officer');
  const menu = page.getByRole('button', { name: 'Lịch ngày nghỉ', exact: true });
  await menu.click();
  await expect(page).toHaveURL(/section=closures/, { timeout: 30000 });
  await expect(page.getByRole('heading', { name: 'Lịch ngày nghỉ', exact: true })).toBeVisible();
  const calendar = page.getByRole('region', { name: 'Lịch ngày nghỉ', exact: true });
  await expect(calendar.getByRole('row', { name: /Ngày nghỉ của phường/ })).toContainText('Phường Bến Nghé');
  await expect(calendar.getByRole('button', { name: /Thêm ngày|Hủy ngày nghỉ/ })).toHaveCount(0);
  await expect.poll(() => yearlyRequests).toContain('year=2026&includeCancelled=true');
  await calendar.getByRole('combobox', { name: 'Thời gian' }).selectOption('2027');
  await expect(calendar.getByRole('row', { name: /Tết Dương lịch 2027/ })).toContainText('Toàn quốc');
  await expect.poll(() => yearlyRequests).toContain('year=2027&includeCancelled=true');
  await page.reload();
  await expect(page).toHaveURL(/section=closures/);
  await expect(calendar).toBeVisible();
  const ticker = page.getByRole('navigation', { name: 'Thông báo nghiệp vụ' });
  const bell = page.getByRole('banner').getByRole('button', { name: /^Thông báo/ });
  for (const width of [1280, 768, 390]) {
    await page.setViewportSize({ width, height: 850 });
    await expect(ticker).toHaveCount(0);
    await expect(bell).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  expect(rangeRequests).toBe(0);
  await page.getByRole('button', { name: 'Mở menu điều hướng cán bộ' }).click();
  await expect(menu).toBeVisible();
});
