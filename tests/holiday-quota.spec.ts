import { test, expect, type Locator, type Page, type Route } from '@playwright/test';
import { authReply, mockWorkspaceAuth } from './fixtures/auth';
import { addScheduledTestShift, mockWorkSchedules, scheduleIds as ids } from './fixtures/workSchedules';

/** Ô "Còn lại" của một kỳ trong bảng hạn mức ở hộp thoại nghỉ phép. */
const remainingCell = (scope: Locator, period: string) =>
  scope.getByRole('row').filter({ has: scope.page().getByRole('rowheader', { name: period, exact: true }) }).getByRole('cell').last();

// HOLIDAY-QUOTA-1211 — kiểm thử bằng HTTP mock (không gọi BE thật).
type Call = { method: string; path: string; query: string; body: unknown };
const policy = (year: number, wardCode: string | null, monthly: number, yearly: number) => ({ year, wardCode, maxMonthlyDays: monthly, maxYearlyDays: yearly, updatedBy: ids.manager, updatedByName: 'Người cập nhật', updatedAtUtc: '2026-11-01T01:00:00Z' });
const balance = (over: Record<string, unknown> = {}) => ({ year: 2026, month: 11, wardCode: 'P01', officerId: ids.officer, fullName: 'Cán bộ kiểm thử', isQuotaConfigured: true,
  maxMonthlyDays: 3, maxYearlyDays: 12, monthlyApprovedDays: 1, monthlyPendingDays: 0.5, monthlyRemainingDays: 1.5, yearlyApprovedDays: 5.5, yearlyPendingDays: 0.5, yearlyRemainingDays: 6, ...over });
const holiday = (isHoliday: boolean, queued: boolean) => ({ date: '2026-11-06', isHoliday, notificationQueued: queued, message: isHoliday ? 'Hôm nay (06/11/2026) là ngày nghỉ lễ: Ngày nghỉ thử nghiệm.' : null,
  closures: isHoliday ? [{ id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', wardCode: null, date: '2026-11-06', effectiveFromUtc: '2026-11-05T17:00:00Z', reason: 'Ngày nghỉ thử nghiệm', cancelled: false }] : [] });

async function record(route: Route, calls: Call[]) {
  const request = route.request(); const url = new URL(request.url());
  calls.push({ method: request.method(), path: url.pathname, query: url.search, body: request.method() === 'PUT' ? request.postDataJSON() : undefined });
}
async function mockToday(page: Page, isHoliday: boolean) {
  const calls: Call[] = [];
  await page.route(url => url.pathname.endsWith('/api/v1/staffing/closures/today'), async route => {
    if (route.request().method() === 'OPTIONS') return authReply(route, { status: 204 });
    await record(route, calls);
    return authReply(route, { json: holiday(isHoliday, calls.length === 1), headers: { 'cache-control': 'no-store' } });
  });
  return calls;
}

test('Ngày lễ: cán bộ thấy thông báo từ BE, F5 vẫn hiện dù notificationQueued=false, Đã hiểu thì ẩn cả phiên', async ({ page }) => {
  test.setTimeout(90_000);
  const state = await mockWorkSchedules(page);
  const calls = await mockToday(page, true);
  await page.goto('/officer?section=shifts&view=month');
  const banner = page.getByRole('region', { name: /Thông báo ngày nghỉ lễ hôm nay · 06\/11\/2026/ });
  await expect(banner).toContainText('Hôm nay (06/11/2026) là ngày nghỉ lễ: Ngày nghỉ thử nghiệm.', { timeout: 30_000 });
  await expect(banner).toContainText('Toàn quốc');
  expect(calls[0].query).toBe('?notifyInApp=true');
  await page.reload();
  await expect(banner).toBeVisible();
  expect(calls).toHaveLength(2);
  await banner.getByRole('button', { name: 'Đã hiểu', exact: true }).click();
  await expect(banner).toHaveCount(0);
  const loads = state.requests.length;
  await page.reload();
  await expect.poll(() => state.requests.length, { timeout: 30_000 }).toBeGreaterThan(loads);
  await expect(banner).toHaveCount(0);
  expect(calls).toHaveLength(2);
});

test('Nút xem lịch ngày nghỉ trong thông báo mở đúng lịch của cán bộ', async ({ page }) => {
  await mockWorkSchedules(page);
  await mockToday(page, true);
  await page.route('**/api/v1/staffing/closures/yearly?*', route => {
    if (route.request().method() === 'OPTIONS') return authReply(route, { status: 204 });
    return authReply(route, { json: { year: 2026, wardCode: 'P01', totalActive: 0, nationalCount: 0, wardCount: 0, items: [] } });
  });
  await page.goto('/officer?section=shifts&view=month');
  const notice = page.getByRole('region', { name: /Thông báo ngày nghỉ lễ hôm nay/ });
  await notice.getByRole('button', { name: 'Xem lịch ngày nghỉ' }).click();
  await expect(page).toHaveURL(/section=closures$/);
  const calendar = page.getByRole('region', { name: 'Lịch ngày nghỉ', exact: true });
  await expect(calendar.getByText('Chưa có ngày nghỉ trong năm 2026.')).toBeVisible();
});

test('Ngày làm việc bình thường: Manager không thấy thông báo; IT Admin không gọi API ngày lễ', async ({ page }) => {
  await mockWorkSchedules(page, true);
  const calls = await mockToday(page, false);
  await page.goto('/manager?section=shifts');
  await expect.poll(() => calls.length).toBe(1);
  await expect(page.getByRole('region', { name: /Thông báo ngày nghỉ lễ/ })).toHaveCount(0);

  const adminPage = await page.context().newPage();
  await mockWorkspaceAuth(adminPage, ['IT_ADMIN'], ['iam.profile.read', 'workflow.calendar.manage']);
  const adminCalls = await mockToday(adminPage, true);
  await adminPage.goto('/admin?section=leave-quotas');
  await expect(adminPage.getByRole('region', { name: 'Cấu hình hạn mức nghỉ phép' })).toBeVisible();
  await expect(adminPage.getByRole('heading', { name: 'Hạn mức nghỉ phép toàn hệ thống' })).toHaveCount(0);
  expect(adminCalls).toHaveLength(0);
});

test('IT Admin: năm chưa thiết lập (204), kiểm tra 0,5 / âm / tháng > năm, xác nhận và cảnh báo khi giảm', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-06T02:00:00Z'));
  await mockWorkspaceAuth(page, ['IT_ADMIN'], ['iam.profile.read', 'workflow.calendar.manage']);
  const calls: Call[] = [];
  let saved: ReturnType<typeof policy> | null = null;
  await page.route(url => url.pathname.endsWith('/api/v1/staffing/leave-quotas/global'), async route => {
    if (route.request().method() === 'OPTIONS') return authReply(route, { status: 204 });
    await record(route, calls);
    if (route.request().method() === 'PUT') { const b = route.request().postDataJSON(); saved = policy(b.year, null, b.maxMonthlyDays, b.maxYearlyDays); return authReply(route, { json: saved }); }
    return saved ? authReply(route, { json: saved }) : authReply(route, { status: 204 });
  });
  await page.goto('/admin?section=leave-quotas');
  await expect(page.getByText('Chưa thiết lập', { exact: true })).toBeVisible();
  const monthly = page.getByLabel('Số ngày nghỉ tối đa mỗi tháng');
  const yearly = page.getByLabel('Số ngày nghỉ tối đa mỗi năm');
  const submit = page.getByRole('button', { name: 'Thiết lập hạn mức', exact: true });
  for (const [m, y, message] of [['1.3', '12', 'Chỉ nhập số nguyên hoặc số lẻ 0,5'], ['-1', '12', 'Số ngày không được âm.'], ['5', '4', 'Hạn mức tháng không được lớn hơn hạn mức năm.']] as const) {
    await monthly.fill(m); await yearly.fill(y); await submit.click({ force: true });
    await expect(page.getByText(message)).toBeVisible();
  }
  expect(calls.filter(c => c.method === 'PUT')).toHaveLength(0);
  await monthly.fill('0.5'); await yearly.fill('0');
  await expect(page.getByText('Hạn mức tháng không được lớn hơn hạn mức năm.')).toBeVisible();
  await monthly.fill('3'); await yearly.fill('12');
  await submit.click();
  const confirm = page.getByRole('dialog', { name: 'Lưu hạn mức nghỉ phép năm 2026?' });
  await confirm.getByRole('button', { name: 'Xác nhận lưu', exact: true }).click();
  await expect(confirm).toHaveCount(0);
  expect(calls.find(c => c.method === 'PUT')?.body).toEqual({ year: 2026, maxMonthlyDays: 3, maxYearlyDays: 12 });
  await expect(page.getByText('Đã thiết lập', { exact: true })).toBeVisible();
  await monthly.fill('2.5');
  await page.getByRole('button', { name: 'Lưu thay đổi', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('Bạn đang giảm mức trần');
  await expect(page.getByRole('dialog')).toContainText('3 ngày → 2,5 ngày');
});

test('Manager: chưa có trần IT Admin thì khóa form; vượt trần bị chặn; bảng cán bộ hiện 0,5 ngày, tìm kiếm và cảnh báo hết hạn mức', async ({ page }) => {
  await mockWorkSchedules(page, true);
  const calls: Call[] = [];
  let global: ReturnType<typeof policy> | null = null;
  let ward: ReturnType<typeof policy> | null = null;
  await page.route(url => url.pathname.includes('/api/v1/staffing/leave-quotas/'), async route => {
    if (route.request().method() === 'OPTIONS') return authReply(route, { status: 204 });
    await record(route, calls);
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/ward') && route.request().method() === 'PUT') {
      const b = route.request().postDataJSON();
      if (b.monthlyDays > 2.5) return authReply(route, { status: 400, json: { title: 'Số ngày nghỉ/tháng của phường (3) không được vượt mức IT Admin quy định (2,5 ngày).', code: 'staffing.quota_exceeded_admin_limit' } });
      ward = policy(b.year, 'P01', b.monthlyDays, b.yearlyDays); return authReply(route, { json: ward });
    }
    if (path.endsWith('/ward')) {
      const effective = global ? { m: Math.min(global.maxMonthlyDays, ward?.maxMonthlyDays ?? Infinity), y: Math.min(global.maxYearlyDays, ward?.maxYearlyDays ?? Infinity) } : null;
      return authReply(route, { json: { year: 2026, month: 11, wardCode: 'P01', globalPolicy: global, wardPolicy: ward, effectiveMonthlyDays: effective?.m ?? null, effectiveYearlyDays: effective?.y ?? null,
        officers: [balance(), balance({ officerId: ids.officer2, fullName: 'Cán bộ thứ hai', monthlyApprovedDays: 2, monthlyPendingDays: 1, monthlyRemainingDays: 0 })] } });
    }
    if (path.endsWith('/my')) return authReply(route, { json: balance({ officerId: ids.manager, fullName: 'Quản lý' }) });
    return authReply(route, { status: 404, json: { code: 'mock.unhandled' } });
  });
  await page.goto('/manager?section=leaves&view=quotas');
  await expect(page.getByRole('button', { name: 'Hạn mức nghỉ phép', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('Chưa áp dụng hạn mức cho cán bộ.')).toBeVisible();
  await expect(page.getByLabel('Số ngày nghỉ tối đa mỗi tháng')).toHaveCount(0);

  global = policy(2026, null, 2.5, 10);
  await page.getByRole('button', { name: 'Làm mới hạn mức' }).first().click();
  const monthly = page.getByLabel('Số ngày nghỉ tối đa mỗi tháng');
  await monthly.fill('3'); await page.getByLabel('Số ngày nghỉ tối đa mỗi năm').fill('10');
  await page.getByRole('button', { name: 'Thiết lập hạn mức phường', exact: true }).click({ force: true });
  await expect(page.getByText('Không được vượt hạn mức toàn hệ thống (2,5 ngày/tháng).')).toBeVisible();
  expect(calls.filter(c => c.method === 'PUT')).toHaveLength(0);
  await monthly.fill('2.5');
  await page.getByRole('button', { name: 'Thiết lập hạn mức phường', exact: true }).click();
  await expect.poll(() => calls.find(c => c.method === 'PUT')?.body).toEqual({ year: 2026, monthlyDays: 2.5, yearlyDays: 10 });

  const table = page.getByRole('region', { name: /Bảng hạn mức nghỉ phép theo cán bộ/ });
  const second = table.getByRole('row', { name: /Cán bộ thứ hai/ });
  await expect(second).toContainText('Đã hết hạn mức');
  await expect(table.getByRole('row', { name: /Cán bộ kiểm thử/ })).toContainText('1,5');
  await page.getByRole('searchbox', { name: 'Tìm theo tên cán bộ' }).fill('thu hai');
  await expect(table.getByRole('row', { name: /Cán bộ kiểm thử/ })).toHaveCount(0);
  await expect(second).toBeVisible();
  expect(calls.some(c => c.path.endsWith('/ward') && c.query === '?year=2026&month=11')).toBe(true);
});

test('Cán bộ: trang nghỉ phép bỏ thẻ hạn mức, modal ước tính 0,5 ngày khi nghỉ 1 trong 2 ca, lỗi vượt hạn mức giữ dữ liệu đã nhập', async ({ page }) => {
  const state = await mockWorkSchedules(page);
  state.slots = [
    { shiftId: ids.shift, officerId: ids.officer, startsAt: '2026-11-09T00:30:00+00:00', endsAt: '2026-11-09T04:30:00+00:00', shiftVersion: 1 },
    { shiftId: ids.monthly, officerId: ids.officer, startsAt: '2026-11-09T06:00:00+00:00', endsAt: '2026-11-09T10:00:00+00:00', shiftVersion: 2 },
  ];
  const calls: Call[] = [];
  await page.route(url => url.pathname.endsWith('/api/v1/staffing/leave-quotas/my'), async route => {
    if (route.request().method() === 'OPTIONS') return authReply(route, { status: 204 });
    await record(route, calls);
    return authReply(route, { json: balance({ monthlyApprovedDays: 2, monthlyRemainingDays: 0.5, yearlyRemainingDays: 6 }) });
  });
  await page.route(url => url.pathname.endsWith('/api/v1/staffing/leave-drafts') , async route => {
    if (route.request().method() !== 'POST') return route.fallback();
    return authReply(route, { status: 400, json: { title: 'Tổng số ngày nghỉ tháng 11/2026 (2,5 ngày) vượt hạn mức tối đa (3 ngày/tháng).', code: 'leave.quota_exceeded', traceId: 'test-quota-trace' } });
  });
  await page.goto('/officer?section=leaves');
  await expect(page.getByRole('heading', { name: 'Nghỉ phép của tôi', exact: true })).toBeVisible({ timeout: 30000 });
  await expect(page.getByRole('region', { name: 'Hạn mức nghỉ phép của tôi' })).toHaveCount(0);
  expect(calls).toHaveLength(0);

  await page.getByRole('button', { name: 'Tạo đơn nghỉ phép' }).first().click();
  const form = page.getByRole('dialog', { name: 'Tạo đơn xin nghỉ', exact: true });
  await form.getByRole('radio', { name: 'Nghỉ theo ca', exact: true }).check();
  await form.getByLabel('Ngày nghỉ', { exact: true }).fill('2026-11-09');
  await form.getByRole('radio', { name: /Ca sáng/ }).check();
  const preview = form.getByRole('region', { name: 'Hạn mức nghỉ phép dự kiến' });
  await expect(preview).toContainText('Tính vào hạn mức: 0,5 ngày');
  await expect(remainingCell(preview, 'Tháng 11/2026')).toHaveText('0,5 ngày');
  expect(calls[0]?.query).toBe('?year=2026&month=11');

  await form.getByRole('radio', { name: 'Nghỉ 1 ngày', exact: true }).check();
  await form.getByLabel('Ngày nghỉ', { exact: true }).fill('2026-11-09');
  await expect(preview).toContainText('Tính vào hạn mức: 1 ngày');
  await expect(preview.getByRole('alert')).toContainText('Không đủ hạn mức do còn đơn đang chờ duyệt.');
  await form.getByLabel('Lý do nghỉ', { exact: true }).fill('Việc gia đình');
  await expect(form.getByRole('button', { name: 'Tạo nháp Word', exact: true })).toBeDisabled();
  await expect(preview.getByRole('alert')).toHaveText('Không đủ hạn mức do còn đơn đang chờ duyệt.');
  await expect(form.getByRole('alert')).toHaveCount(1);
  await expect(form).not.toContainText('test-quota-trace');
  await expect(form.getByLabel('Lý do nghỉ', { exact: true })).toHaveValue('Việc gia đình');
  await expect(form.getByLabel('Lý do nghỉ', { exact: true })).toBeEnabled();
  await expect(page.getByRole('dialog', { name: 'Nháp đơn xin nghỉ' })).toHaveCount(0);
  await form.getByLabel('Ngày nghỉ', { exact: true }).fill('2026-11-10');
  await expect(preview).not.toContainText(/Không đủ hạn mức/);
  await expect(form).not.toContainText('Tổng số ngày nghỉ tháng');
});

test('Tải lại hạn mức sau khi máy chủ từ chối, giữ nguyên ca và lý do', async ({ page }) => {
  const state = await mockWorkSchedules(page);
  let monthlyApprovedDays = 1;
  let rejected = false;
  await page.route('**/api/v1/staffing/leave-quotas/my?*', route =>
    authReply(route, { json: balance({ monthlyApprovedDays, monthlyRemainingDays: 2.5 - monthlyApprovedDays }) }));
  await page.route('**/api/v1/staffing/shift-change-requests', route => {
    if (route.request().method() !== 'POST' || rejected) return route.fallback();
    rejected = true;
    monthlyApprovedDays = 2.5;
    return authReply(route, { status: 400, json: { code: 'schedule.quota_exceeded', title: 'Tổng số ngày nghỉ tháng 11/2026 vượt hạn mức.', traceId: 'test-trace' } });
  });
  await page.goto('/officer?section=shifts&view=month');
  await page.getByRole('button', { name: /^Ngày 07\/11\/2026/ }).click();
  await page.getByRole('button', { name: 'Xin nghỉ theo ca', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Xin nghỉ theo ca', exact: true });
  const send = form.getByRole('button', { name: 'Gửi yêu cầu', exact: true });
  const reason = form.getByLabel('Lý do xin nghỉ');
  await reason.fill('Việc gia đình');
  await expect(remainingCell(form, 'Tháng 11/2026')).toHaveText('1,5 ngày');
  await send.click();
  await expect(form.getByRole('alert')).toHaveText('Không đủ hạn mức nghỉ phép trong tháng.');
  await expect(form).not.toContainText('test-trace');
  await form.getByRole('button', { name: 'Kiểm tra lại hạn mức' }).click();
  await expect(remainingCell(form, 'Tháng 11/2026')).toHaveText('0 ngày');
  await expect(send).toBeDisabled();
  monthlyApprovedDays = 1;
  await form.getByRole('button', { name: 'Kiểm tra lại hạn mức' }).click();
  await expect(send).toBeEnabled();
  await expect(reason).toHaveValue('Việc gia đình');
  await send.click();
  await expect(form).toHaveCount(0);
  expect(state.changes).toHaveLength(1);
});

for (const linkedStatus of ['CANCELLED', 'APPROVED'] as const) {
  test(`Hạn mức nghỉ ca chiều theo trạng thái đơn liên kết ${linkedStatus}`, async ({ page }) => {
    const state = await mockWorkSchedules(page);
    const morning = { id: ids.shift, officerId: ids.officer, wardCode: 'P01', startsAtUtc: '2026-11-09T00:30:00Z', endsAtUtc: '2026-11-09T04:30:00Z', cancelledAtUtc: '2026-11-06T02:00:00Z' };
    const afternoon = { shiftId: ids.monthly, officerId: ids.officer, startsAt: '2026-11-09T06:00:00Z', endsAt: '2026-11-09T10:00:00Z', shiftVersion: 2 };
    state.slots = [afternoon];
    state.submitted = true;
    state.status = linkedStatus;
    state.startsAtUtc = morning.startsAtUtc;
    state.endsAtUtc = morning.endsAtUtc;
    state.changes.push({ id: ids.change, shiftId: ids.shift, officerId: ids.officer, wardCode: 'P01', originalVersion: 1,
      originalStart: morning.startsAtUtc, originalEnd: morning.endsAtUtc, proposedStart: morning.startsAtUtc, proposedEnd: morning.endsAtUtc,
      reason: 'Nghỉ sáng', status: 'APPROVED', leaveId: ids.leave, decidedBy: null, decidedAtUtc: null, decisionReason: null });
    await page.route('**/api/v1/staffing/shifts?*', route => authReply(route, { json: [
      morning,
      { id: afternoon.shiftId, officerId: ids.officer, wardCode: 'P01', startsAtUtc: afternoon.startsAt, endsAtUtc: afternoon.endsAt, version: afternoon.shiftVersion },
    ] }));
    await page.route('**/api/v1/staffing/leave-quotas/my?*', route => authReply(route, { json: balance({ monthlyApprovedDays: 2.5, monthlyPendingDays: 0, monthlyRemainingDays: 0.5 }) }));
    const refusal = 'Tổng số ngày nghỉ tháng 11/2026 (5,5 ngày) vượt hạn mức tối đa (5 ngày/tháng).';
    const bodies: unknown[] = [];
    await page.route('**/api/v1/staffing/shift-change-requests', route => {
      if (route.request().method() !== 'POST') return route.fallback();
      bodies.push(route.request().postDataJSON());
      return linkedStatus === 'CANCELLED' ? authReply(route, { status: 400, json: { code: 'schedule.quota_exceeded', title: refusal } }) : route.fallback();
    });

    await page.goto('/officer?section=leaves');
    await page.getByRole('button', { name: 'Tạo đơn nghỉ phép' }).first().click({ timeout: 30000 });
    const form = page.getByRole('dialog', { name: 'Tạo đơn xin nghỉ', exact: true });
    await form.getByRole('radio', { name: 'Nghỉ theo ca', exact: true }).check();
    await form.getByLabel('Ngày nghỉ', { exact: true }).fill('2026-11-09');
    const picker = form.getByRole('radiogroup', { name: /Ca làm việc ngày/ });
    await expect(picker.getByRole('radio', { name: /Ca sáng/ })).toBeDisabled();
    await picker.getByRole('radio', { name: /Ca chiều/ }).check();
    const preview = form.getByRole('region', { name: 'Hạn mức nghỉ phép dự kiến' });
    await expect(preview).toContainText(`Tính vào hạn mức: ${linkedStatus === 'CANCELLED' ? '1 ngày' : '0,5 ngày'}`);
    await expect(remainingCell(preview, 'Tháng 11/2026')).toHaveText('0,5 ngày');
    if (linkedStatus === 'CANCELLED') await expect(preview).toContainText('Không đủ hạn mức nghỉ phép trong tháng.');
    else await expect(preview.getByRole('alert')).toHaveCount(0);
    await form.getByLabel('Lý do xin nghỉ').fill('Việc gia đình');
    if (linkedStatus === 'CANCELLED') {
      await expect(form.getByRole('button', { name: 'Gửi yêu cầu xin nghỉ', exact: true })).toBeDisabled();
      await expect(form.getByLabel('Lý do xin nghỉ')).toHaveValue('Việc gia đình');
      expect(bodies).toHaveLength(0);
    } else {
      await form.getByRole('button', { name: 'Gửi yêu cầu xin nghỉ', exact: true }).click();
      await expect(form).not.toBeVisible();
      expect(bodies).toEqual([{ shiftId: afternoon.shiftId, expectedVersion: afternoon.shiftVersion, reason: 'Việc gia đình' }]);
    }
  });
}

test('Quản lý vẫn duyệt được ca đang giữ 0,5 ngày nhưng chặn nếu phần đã duyệt dùng hết hạn mức', async ({ page }) => {
  const state = await mockWorkSchedules(page, true);
  const morning = { shiftId: ids.shift, officerId: ids.officer, startsAt: '2026-11-09T00:30:00Z', endsAt: '2026-11-09T04:30:00Z', shiftVersion: 1 };
  state.slots = [morning, { shiftId: ids.monthly, officerId: ids.officer, startsAt: '2026-11-09T06:00:00Z', endsAt: '2026-11-09T10:00:00Z', shiftVersion: 1 }];
  state.changes.push({ id: ids.change, shiftId: morning.shiftId, officerId: ids.officer, wardCode: 'P01', originalVersion: 1,
    originalStart: morning.startsAt, originalEnd: morning.endsAt, proposedStart: morning.startsAt, proposedEnd: morning.endsAt,
    reason: 'Nghỉ buổi sáng', status: 'PENDING', leaveId: null, decidedBy: null, decidedAtUtc: null, decisionReason: null });
  let approved = 4.5;
  await page.route('**/api/v1/staffing/leave-quotas/ward?*', route => authReply(route, { json: {
    year: 2026, month: 11, wardCode: 'P01', globalPolicy: null, wardPolicy: null, effectiveMonthlyDays: 5, effectiveYearlyDays: 12,
    officers: [balance({ maxMonthlyDays: 5, monthlyApprovedDays: approved, monthlyPendingDays: 0.5, monthlyRemainingDays: 0 })],
  } }));
  await page.goto('/manager?section=leaves&view=changes');
  await page.getByRole('button', { name: 'Chi tiết', exact: true }).click();
  await page.getByRole('dialog', { name: 'Chi tiết yêu cầu nghỉ theo ca', exact: true }).getByRole('button', { name: 'Duyệt yêu cầu nghỉ', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Duyệt yêu cầu nghỉ', exact: true });
  // Phần "chờ" 0,5 ngày là chính yêu cầu này, không phải đơn khác: hạn mức vẫn đủ để duyệt, chỉ hiện ghi chú.
  await expect(form.getByRole('definition').filter({ hasText: /^0,5 ngày$/ })).toBeVisible();
  await expect(form).toContainText('Ca làm sẽ được hủy sau khi đơn được duyệt.');
  await expect(form.getByRole('alert')).toHaveCount(0);
  await expect(form.getByRole('button', { name: 'Duyệt yêu cầu', exact: true })).toBeEnabled();
  await form.getByRole('button', { name: 'Đóng', exact: true }).click();
  approved = 5;
  await page.reload();
  await page.getByRole('button', { name: 'Chi tiết', exact: true }).click();
  await page.getByRole('dialog', { name: 'Chi tiết yêu cầu nghỉ theo ca', exact: true }).getByRole('button', { name: 'Duyệt yêu cầu nghỉ', exact: true }).click();
  await expect(form.getByRole('alert')).toContainText('Không đủ hạn mức nghỉ phép trong tháng.');
  await expect(form.getByRole('button', { name: 'Duyệt yêu cầu', exact: true })).toBeDisabled();
  expect(state.requests.some(request => request.method === 'POST' && request.path.endsWith('/decision'))).toBe(false);
});

const newYearClosure = {
  id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', wardCode: null, date: '2027-01-01',
  effectiveFromUtc: '2026-12-31T17:00:00Z', reason: 'Tết Dương lịch',
  createdBy: ids.manager, createdAtUtc: '2026-11-01T00:00:00Z',
  cancelled: false, cancelledBy: null, cancelledAtUtc: null, cancellationReason: null,
};

test('Chặn tạo đơn Word và đơn không Word khi chọn Tết Dương lịch 2027', async ({ page }) => {
  test.setTimeout(90000);
  const state = await mockWorkSchedules(page);
  addScheduledTestShift(state, '2027-01-02');
  state.wordRequired = false;
  await page.route('**/api/v1/staffing/closures?*', route => {
    if (route.request().method() === 'OPTIONS') return authReply(route, { status: 204 });
    const dates = new URL(route.request().url()).searchParams;
    const inRange = (dates.get('from') ?? '') <= newYearClosure.date && (dates.get('to') ?? '') >= newYearClosure.date;
    return authReply(route, { json: inRange ? [newYearClosure] : [] });
  });
  await page.goto('/officer?section=leaves');
  await page.getByRole('button', { name: 'Tạo đơn nghỉ phép' }).first().click();
  const form = page.getByRole('dialog', { name: 'Tạo đơn xin nghỉ', exact: true });
  const reason = form.getByLabel('Lý do nghỉ', { exact: true });
  const warning = form.getByText(/Ngày 01\/01\/2027 là ngày nghỉ/);
  await reason.fill('Việc gia đình');
  await form.getByLabel('Ngày nghỉ', { exact: true }).fill('2027-01-01');
  await expect(warning).toBeVisible();
  await expect(form.getByRole('button', { name: 'Tạo nháp Word', exact: true })).toBeDisabled();
  await form.getByRole('checkbox', { name: 'Soạn đơn Word trực tiếp' }).uncheck();
  const submit = form.getByRole('button', { name: 'Gửi đơn không kèm Word' });
  await expect(submit).toBeDisabled();
  await form.locator('form').evaluate((element: HTMLFormElement) => element.requestSubmit());
  await expect(reason).toBeEnabled();
  await expect(form.getByRole('region', { name: 'Hạn mức nghỉ phép dự kiến' })).toHaveCount(0);

  await form.getByRole('radio', { name: 'Nghỉ nhiều ngày', exact: true }).check();
  await form.getByLabel('Từ ngày', { exact: true }).fill('2026-12-31');
  await form.getByLabel('Đến ngày', { exact: true }).fill('2027-01-02');
  await expect(warning).toBeVisible();
  await expect(submit).toBeDisabled();
  expect(state.requests.filter(r => r.method === 'POST')).toHaveLength(0);
  await form.getByLabel('Từ ngày', { exact: true }).fill('2027-01-02');
  await expect(submit).toBeEnabled();
  await expect(reason).toHaveValue('Việc gia đình');
  await submit.click();
  await expect.poll(() => state.requests.filter(r => r.method === 'POST' && r.path.endsWith('/leaves'))).toHaveLength(1);
});

test('Giữ khóa tạo đơn khi lỗi tải lịch hoặc lịch có ngày nghỉ mới ngay lúc gửi', async ({ page }) => {
  test.setTimeout(90000);
  const state = await mockWorkSchedules(page);
  addScheduledTestShift(state, '2027-01-01');
  let calendar: 'error' | 'cancelled' | 'active' = 'error';
  await page.route('**/api/v1/staffing/closures?*', route => {
    if (route.request().method() === 'OPTIONS') return authReply(route, { status: 204 });
    const dates = new URL(route.request().url()).searchParams;
    if (dates.get('from') !== '2027-01-01') return authReply(route, { json: [] });
    if (calendar === 'error') return authReply(route, { status: 503, json: {} });
    return authReply(route, { json: [{ ...newYearClosure, cancelled: calendar === 'cancelled' }] });
  });
  await page.goto('/officer?section=leaves');
  await page.getByRole('button', { name: 'Tạo đơn nghỉ phép' }).first().click();
  const form = page.getByRole('dialog', { name: 'Tạo đơn xin nghỉ', exact: true });
  await form.getByLabel('Lý do nghỉ', { exact: true }).fill('Việc gia đình');
  await form.getByLabel('Ngày nghỉ', { exact: true }).fill('2027-01-01');
  const submit = form.getByRole('button', { name: 'Tạo nháp Word' });
  await expect(form.getByRole('alert')).toContainText('Chưa kiểm tra được lịch nghỉ.');
  await expect(submit).toBeDisabled();
  calendar = 'cancelled';
  await form.getByRole('button', { name: 'Thử lại', exact: true }).click();
  await expect(submit).toBeEnabled();

  calendar = 'active';
  await submit.click();
  await expect(form.getByRole('alert')).toContainText('Ngày 01/01/2027 là ngày nghỉ');
  await expect(submit).toBeDisabled();
  await expect(form.getByLabel('Lý do nghỉ', { exact: true })).toHaveValue('Việc gia đình');
  expect(state.requests.filter(r => r.method === 'POST')).toHaveLength(0);
});

test('Chặn ca qua nửa đêm giao ngày lễ và cho gửi ca kết thúc đúng nửa đêm', async ({ page }) => {
  test.setTimeout(90000);
  const state = await mockWorkSchedules(page);
  state.slots = [
    { shiftId: ids.shift, officerId: ids.officer, startsAt: '2026-12-31T13:00:00+00:00', endsAt: '2026-12-31T17:00:00+00:00', shiftVersion: 3 },
    { shiftId: ids.monthly, officerId: ids.officer, startsAt: '2026-12-31T15:00:00+00:00', endsAt: '2026-12-31T19:00:00+00:00', shiftVersion: 2 },
  ];
  await page.route('**/api/v1/staffing/closures?*', route => {
    if (route.request().method() === 'OPTIONS') return authReply(route, { status: 204 });
    const dates = new URL(route.request().url()).searchParams;
    return authReply(route, { json: dates.get('to') === '2027-01-01' ? [newYearClosure] : [] });
  });
  await page.goto('/officer?section=leaves');
  await page.getByRole('button', { name: 'Tạo đơn nghỉ phép' }).first().click();
  const form = page.getByRole('dialog', { name: 'Tạo đơn xin nghỉ', exact: true });
  await form.getByRole('radio', { name: 'Nghỉ theo ca', exact: true }).check();
  const day = form.getByLabel('Ngày nghỉ', { exact: true });
  await day.fill('2027-01-01');
  await expect(form.getByRole('alert')).toContainText('Ngày 01/01/2027 là ngày nghỉ');
  const submit = form.getByRole('button', { name: 'Gửi yêu cầu xin nghỉ' });
  await expect(submit).toBeDisabled();
  await day.fill('2026-12-31');
  await expect(form.getByRole('radio', { name: /Ca 2/ })).toBeDisabled();
  await expect(form.getByText(/Ngày 01\/01\/2027 là ngày nghỉ/)).toBeVisible();
  expect(state.requests.filter(r => r.method === 'POST')).toHaveLength(0);
  await form.getByRole('radio', { name: /Ca 1/ }).check();
  await form.getByLabel('Lý do xin nghỉ').fill('Việc gia đình');
  await submit.click();
  await expect.poll(() => state.requests.find(r => r.method === 'POST' && r.path.endsWith('/shift-change-requests'))?.body).toMatchObject({ shiftId: ids.shift });
});

test('Lịch tháng: tối đa 2 ca/ngày khi đặt giờ, conflict DAILY_SHIFT_LIMIT_EXCEEDED hiện đúng cán bộ và ngày', async ({ page }) => {
  const state = await mockWorkSchedules(page, true);
  await page.goto('/manager?section=shifts&view=month');
  await page.getByLabel('1. Chọn cán bộ').selectOption(ids.officer);
  await page.getByRole('button', { name: /^Ngày 10\/11\/2026/ }).click();
  const editor = page.getByRole('dialog', { name: 'Giờ làm ngày 10/11/2026' });
  await expect(editor.getByRole('button', { name: 'Thêm ca trong ngày' })).toBeDisabled();
  await expect(editor).toContainText('Đã đủ 2 ca');
  await editor.getByRole('button', { name: 'Áp dụng vào lịch' }).click();
  state.scheduleConflicts = [`DAILY_SHIFT_LIMIT_EXCEEDED:${ids.officer}:2026-11-10`];
  await page.getByRole('button', { name: 'Lưu bản nháp', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'tối đa 2 ca/ngày' }).first()).toContainText('Cán bộ Cán bộ kiểm thử: Ngày 10/11/2026 được xếp quá 2 ca làm việc');
});

test('Giờ tuần: dòng thứ 3 cùng cán bộ cùng ngày bị chặn trước khi gửi', async ({ page }) => {
  const state = await mockWorkSchedules(page, true);
  await page.goto('/manager?section=shifts&view=month');
  await page.getByRole('combobox', { name: '1. Chọn cán bộ', exact: true }).selectOption(ids.officer, { timeout: 30_000 });
  await page.getByText('Tiện ích xếp lịch', { exact: true }).click();
  await page.getByRole('button', { name: 'Thiết lập giờ tuần', exact: true }).click();
  const week = page.getByRole('dialog', { name: 'Giờ làm lặp lại hằng tuần', exact: true });
  for (let i = 0; i < 3; i++) {
    await week.getByRole('button', { name: 'Thêm giờ làm', exact: true }).click();
    await week.getByRole('combobox', { name: 'Cán bộ', exact: true }).nth(i).selectOption(ids.officer);
  }
  await expect(week.getByRole('alert').filter({ hasText: 'Mỗi cán bộ chỉ được tối đa 2 ca mỗi ngày' })).toContainText('Cán bộ kiểm thử');
  await week.getByRole('button', { name: 'Lưu thiết lập', exact: true }).click();
  await expect(week).toBeVisible();
  expect(state.requests.some(r => r.method === 'PUT' && r.path.includes('week'))).toBe(false);
});

test('Thống kê: approvedDays thập phân hiển thị 0,5 và 1,5, không làm tròn', async ({ page }) => {
  const state = await mockWorkSchedules(page, true);
  const totals = (days: number) => ({ totalRequests: 1, approvedRequests: 1, pendingRequests: 0, rejectedRequests: 0, cancelledRequests: 0, approvedDays: days, approvedHours: days * 8 });
  state.statistics = query => ({ json: { year: 2026, month: query.get('month') ? 11 : null, wardCode: 'P01', totals: totals(query.get('officerId') ? 0.5 : 1.5),
    byOfficer: [{ officerId: ids.officer, fullName: 'Cán bộ kiểm thử', ...totals(0.5) }, { officerId: ids.officer2, fullName: 'Cán bộ thứ hai', ...totals(1) }], monthlyBreakdown: [] } });
  await page.goto('/manager?section=leaves&view=statistics');
  const summary = page.getByRole('region', { name: 'Tổng hợp nghỉ phép tháng 11/2026' });
  await expect(summary.getByText('1,5', { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('table', { name: /Thống kê nghỉ phép theo cán bộ/ })).toHaveCount(0);
  await page.getByRole('combobox', { name: 'Cán bộ', exact: true }).selectOption(ids.officer);
  await expect(summary.getByText('0,5', { exact: true })).toBeVisible();
});

test('Tạo đơn qua hai năm dùng đúng số dư từng kỳ và phân biệt hết hạn mức tháng', async ({ page }) => {
  const state = await mockWorkSchedules(page);
  state.slots = [
    { shiftId: ids.shift, officerId: ids.officer, startsAt: '2026-12-31T00:30:00+00:00', endsAt: '2026-12-31T04:30:00+00:00', shiftVersion: 1 },
    { shiftId: ids.monthly, officerId: ids.officer, startsAt: '2027-01-01T00:30:00+00:00', endsAt: '2027-01-01T04:30:00+00:00', shiftVersion: 2 },
  ];
  const periods = new Set<string>();
  await page.route('**/api/v1/staffing/leave-quotas/my?*', route => {
    if (route.request().method() === 'OPTIONS') return authReply(route, { status: 204 });
    const query = new URL(route.request().url()).searchParams;
    const year = Number(query.get('year')), month = Number(query.get('month'));
    periods.add(year + '/' + month);
    return authReply(route, { json: balance({ year, month, monthlyApprovedDays: month === 11 ? 2.5 : 0.5, monthlyRemainingDays: month === 11 ? 0 : 2,
      yearlyApprovedDays: year === 2027 ? 11.5 : 5.5, yearlyRemainingDays: year === 2027 ? 0 : 6 }) });
  });
  await page.goto('/officer?section=leaves');
  await page.getByRole('button', { name: 'Tạo đơn nghỉ phép' }).first().click({ timeout: 30000 });
  const form = page.getByRole('dialog', { name: 'Tạo đơn xin nghỉ', exact: true });
  const preview = form.getByRole('region', { name: 'Hạn mức nghỉ phép dự kiến' });
  await form.getByRole('radio', { name: 'Nghỉ nhiều ngày', exact: true }).check();
  await form.getByLabel('Từ ngày', { exact: true }).fill('2026-12-31');
  await form.getByLabel('Đến ngày', { exact: true }).fill('2027-01-01');
  await expect(preview).toContainText('Tính vào hạn mức: 2 ngày');
  await expect(preview.getByRole('alert')).toHaveText('Không đủ hạn mức nghỉ phép trong năm.');
  expect(periods).toEqual(new Set(['2026/12', '2027/1']));
  await form.getByRole('radio', { name: 'Nghỉ 1 ngày', exact: true }).check();
  await form.getByLabel('Ngày nghỉ', { exact: true }).fill('2026-11-09');
  await expect(preview.getByRole('alert')).toHaveText('Ngày 09/11/2026 chưa có ca làm trong khoảng nghỉ.');
});
