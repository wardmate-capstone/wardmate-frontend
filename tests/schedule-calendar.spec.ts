import { test, expect, type Locator, type Page } from '@playwright/test';
import { pickOfficer } from './fixtures/officerSelect';
import { mockWorkSchedules, scheduleIds as ids } from './fixtures/workSchedules';
import { authReply } from './fixtures/auth';

test.setTimeout(60000);
async function openCalendar(page: Page) {
  await page.goto('/manager?section=shifts&view=month');
  await pickOfficer(page.getByRole('combobox', { name: '1. Chọn cán bộ', exact: true }), 'Cán bộ kiểm thử');
  await expect(page.getByRole('button', { name: /^Ngày 07\/11\/2026/ })).toBeVisible({ timeout: 15000 });
}
/** Ngày trống mở sẵn hai ca mặc định (sáng/chiều); bỏ ca 2 khi bài kiểm tra chỉ cần một ca. */
async function oneRow(dialog: Locator) {
  if (await dialog.getByRole('button', { name: 'Bỏ ca 2', exact: true }).count()) await dialog.getByRole('button', { name: 'Bỏ ca 2', exact: true }).click();
  await expect(dialog.getByLabel('Từ giờ', { exact: true })).toHaveCount(1);
}
async function setHours(page: Page, date: string, start: string, end: string) {
  await page.getByRole('button', { name: new RegExp('^Ngày ' + date) }).click();
  const dialog = page.getByRole('dialog', { name: 'Giờ làm ngày ' + date, exact: true });
  await oneRow(dialog);
  await dialog.getByLabel('Từ giờ', { exact: true }).fill(start);
  await dialog.getByLabel('Đến giờ', { exact: true }).fill(end);
  await dialog.getByRole('button', { name: 'Áp dụng vào lịch', exact: true }).click();
  await expect(dialog).not.toBeVisible();
}
async function publishCalendar(page: Page) {
  await page.getByRole('button', { name: 'Xác nhận công bố lịch', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Công bố lịch tháng?', exact: true });
  await dialog.getByRole('checkbox', { name: 'Tôi đã kiểm tra giờ làm và các cán bộ có lịch thay đổi.' }).check();
  await dialog.getByRole('button', { name: 'Công bố lịch', exact: true }).click();
  return dialog;
}

type BulkRequest = {
  year: number; month: number; shifts: { start: string; end: string }[]; daysOfWeek: number[];
  applyToAllOfficers: boolean; officerIds: string[]; saveDraft: boolean;
  expectedVersion: number; baseFingerprint: string | null;
};

async function mockBulkAssign(page: Page) {
  const state = await mockWorkSchedules(page, true);
  const calls: BulkRequest[] = [];
  const behavior = { changeOnSave: false, unavailableOnSave: false, noSlots: false, conflictOnPreview: false };
  await page.route('**/api/v1/staffing/schedules/bulk-assign', async route => {
    if (route.request().method() === 'OPTIONS') return authReply(route, { status: 204 });
    const body = route.request().postDataJSON() as BulkRequest;
    calls.push(body);
    const month = body.year + '-' + String(body.month).padStart(2, '0') + '-01';
    const revision = (version: number, slots: typeof state.slots) => ({
      id: ids.monthly, month, status: 'DRAFT', version, baseFingerprint: state.fingerprint,
      actorId: ids.manager, reason: 'Xếp lịch hàng loạt', publishedAtUtc: null, slots,
    });
    if (body.saveDraft && behavior.changeOnSave) {
      behavior.changeOnSave = false;
      state.fingerprint = 'B'.repeat(64);
      state.draft = revision(4, state.slots);
      return authReply(route, { status: 409, json: { code: 'schedule.changed' } });
    }
    if (body.saveDraft && behavior.unavailableOnSave) {
      behavior.unavailableOnSave = false;
      return authReply(route, { status: 503, json: { code: 'schedule.iam_unavailable' } });
    }
    if (!body.saveDraft && behavior.conflictOnPreview) {
      return authReply(route, { status: 409, json: { code: 'schedule.conflicts', errors: ['SHIFT_OVERLAP'] } });
    }
    const officerIds = body.applyToAllOfficers ? [ids.officer, ids.officer2] : body.officerIds;
    const officerSummaries = officerIds.map(officerId => {
      const addedDays = behavior.noSlots ? 0 : body.month === 12 ? 3 : officerId === ids.officer ? 15 : 16;
      return { officerId, fullName: officerId === ids.officer ? 'Cán bộ kiểm thử' : 'Cán bộ thứ hai',
        addedDays, addedShifts: addedDays * 2, skippedDays: 0, statusText: addedDays ? 'Có thể xếp theo kết quả máy chủ' : 'Không thêm ca' };
    });
    const added = [
      { shiftId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', officerId: officerIds[0], startsAt: '2026-11-09T00:30:00+00:00', endsAt: '2026-11-09T04:30:00+00:00', shiftVersion: 0 },
      { shiftId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', officerId: officerIds[0], startsAt: '2026-11-09T06:00:00+00:00', endsAt: '2026-11-09T10:00:00+00:00', shiftVersion: 0 },
    ];
    const currentVersion = Number(state.draft?.version ?? 0);
    if (body.saveDraft) {
      expect(body.expectedVersion).toBe(currentVersion);
      expect(body.baseFingerprint).toBe(state.fingerprint);
      state.draft = revision(currentVersion + 1, [...state.slots, ...added]);
    }
    return authReply(route, { json: { month, baseFingerprint: state.fingerprint,
      currentDraftVersion: body.saveDraft ? currentVersion + 1 : currentVersion,
      totalAddedDays: officerSummaries.reduce((sum, officer) => sum + officer.addedDays, 0),
      totalAddedShifts: officerSummaries.reduce((sum, officer) => sum + officer.addedShifts, 0),
      officerSummaries, slots: body.saveDraft ? state.draft?.slots : [], closures: [], draft: body.saveDraft ? state.draft : null } });
  });
  return { state, calls, behavior };
}

async function openBulkDialog(page: Page) {
  await page.goto('/manager?section=shifts&view=month');
  await page.getByRole('button', { name: 'Xếp lịch hàng loạt', exact: true }).click({ timeout: 30000 });
  return page.getByRole('dialog', { name: 'Xếp lịch hàng loạt', exact: true });
}

test('Xếp lịch hàng loạt: cấu hình trong modal, preview theo API và lưu đúng bản nháp', async ({ page }) => {
  const { state, calls } = await mockBulkAssign(page);
  const dialog = await openBulkDialog(page);
  const save = dialog.getByRole('button', { name: 'Lưu bản nháp', exact: true });
  await expect(dialog).toContainText('31 ngày · 62 ca làm việc');
  expect(calls[0]).toEqual({ year: 2026, month: 11, shifts: [{ start: '07:30:00', end: '11:30:00' }, { start: '13:00:00', end: '17:00:00' }],
    daysOfWeek: [1, 2, 3, 4, 5], applyToAllOfficers: true, officerIds: [], saveDraft: false, expectedVersion: 0, baseFingerprint: null });
  await expect(dialog.getByRole('table')).toContainText('Có thể xếp theo kết quả máy chủ');

  await dialog.getByRole('button', { name: 'Sửa ngày, giờ', exact: true }).click();
  const editor = dialog.locator('#bulk-hours-editor');
  const apply = editor.getByRole('button', { name: 'Áp dụng', exact: true });
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(save).toBeInViewport();
  expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(save).toBeDisabled();
  const afternoon = editor.getByRole('group', { name: 'Ca chiều' });
  await afternoon.getByLabel('Bắt đầu').fill('11:00');
  await expect(editor.getByText('Hai ca không được chồng giờ.')).toBeVisible();
  await expect(apply).toBeDisabled();
  await afternoon.getByLabel('Bắt đầu').fill('12:00');
  await expect(editor.getByText('Tổng hai ca không được vượt quá 8 giờ.')).toBeVisible();
  await afternoon.getByLabel('Kết thúc').fill('11:45');
  await expect(editor.getByText('Giờ kết thúc phải sau giờ bắt đầu.')).toBeVisible();
  await editor.getByRole('button', { name: 'Khôi phục mặc định' }).click();
  await expect(afternoon.getByLabel('Bắt đầu')).toHaveValue('13:00');
  for (const day of ['Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu']) await editor.getByRole('button', { name: day, exact: true }).click();
  await expect(editor.getByText('Chọn ít nhất một ngày làm việc.')).toBeVisible();
  await expect(apply).toBeDisabled();
  await editor.getByRole('button', { name: 'Chủ nhật' }).click();
  await editor.getByRole('button', { name: 'Thứ Bảy' }).click();
  await afternoon.getByLabel('Bắt đầu').fill('13:30');
  await afternoon.getByLabel('Kết thúc').fill('17:30');
  expect(calls).toHaveLength(1);
  await expect(editor.getByRole('status')).toContainText('8 giờ / ngày');
  await apply.click();
  await expect(editor).toHaveCount(0);
  await expect.poll(() => calls.at(-1)).toMatchObject({ daysOfWeek: [6, 0], shifts: [{ start: '07:30:00', end: '11:30:00' }, { start: '13:30:00', end: '17:30:00' }], saveDraft: false });

  const officers = dialog.getByRole('group', { name: /Cán bộ áp dụng/ });
  await officers.getByLabel('Chọn tất cả').uncheck();
  await expect(dialog.getByText('Chọn ít nhất một cán bộ.')).toBeVisible();
  await expect(save).toBeDisabled();
  await officers.getByLabel('Cán bộ thứ hai').check();
  await expect(dialog).toContainText('16 ngày · 32 ca làm việc');
  await dialog.getByLabel('Tháng xếp lịch').selectOption('2026-12');
  await expect(dialog).toContainText('3 ngày · 6 ca làm việc');
  await dialog.getByLabel('Tháng xếp lịch').selectOption('2026-11');
  await expect(dialog).toContainText('16 ngày · 32 ca làm việc');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(save).toBeInViewport();
  expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  await save.dblclick();
  await expect(dialog).toHaveCount(0);
  expect(calls.filter(call => call.saveDraft)).toEqual([{ ...calls.at(-2), saveDraft: true, baseFingerprint: state.fingerprint }]);
  expect(calls.at(-1)).toMatchObject({ applyToAllOfficers: false, officerIds: [ids.officer2], expectedVersion: 0, daysOfWeek: [6, 0] });
  expect(state.requests.some(request => request.method === 'PUT' || request.path.endsWith('/publish'))).toBe(false);
  await expect(page.getByText('Đã lưu nháp 32 ca cho 1 cán bộ, tháng 11/2026.', { exact: false })).toBeVisible();
  await expect(page.getByRole('combobox', { name: '1. Chọn cán bộ', exact: true })).toHaveAttribute('data-value', ids.officer2);
  await expect(page.getByRole('button', { name: 'Ngày 09/11/2026, 2 ca', exact: true })).toBeVisible({ timeout: 15000 });
});

test('Xếp lịch hàng loạt: làm mới phiên bản khi 409 và chờ xác nhận lại sau lỗi 503', async ({ page }) => {
  const { behavior, calls } = await mockBulkAssign(page);
  behavior.changeOnSave = true;
  behavior.unavailableOnSave = true;
  const dialog = await openBulkDialog(page);
  const save = dialog.getByRole('button', { name: 'Lưu bản nháp', exact: true });
  await save.click();
  await expect(dialog.getByRole('alert')).toContainText('Lịch tháng vừa thay đổi');
  await expect(save).toBeEnabled();
  expect(calls.filter(call => call.saveDraft)).toHaveLength(1);
  expect(calls.at(-1)?.saveDraft).toBe(false);
  await save.click();
  await expect(dialog.getByRole('alert')).toContainText('Kết nối dịch vụ tạm thời gián đoạn');
  await expect(save).toBeDisabled();
  expect(calls.at(-1)).toMatchObject({ saveDraft: true, expectedVersion: 4, baseFingerprint: 'B'.repeat(64) });
  await dialog.getByRole('button', { name: 'Tải lại xem trước' }).click();
  await expect(save).toBeEnabled();
  expect(calls.filter(call => call.saveDraft)).toHaveLength(2);
  await save.click();
  await expect(dialog).toHaveCount(0);
  expect(calls.filter(call => call.saveDraft)).toHaveLength(3);
});

test('Xếp lịch hàng loạt: chặn kết quả rỗng và đưa về lịch tháng khi có xung đột', async ({ page }) => {
  const { state, calls, behavior } = await mockBulkAssign(page);
  behavior.noSlots = true;
  const dialog = await openBulkDialog(page);
  await expect(dialog).toContainText('Không có ngày trống phù hợp để thêm ca.');
  await expect(dialog.getByRole('button', { name: 'Lưu bản nháp' })).toBeDisabled();
  behavior.conflictOnPreview = true;
  await dialog.getByLabel('Tháng xếp lịch').selectOption('2026-12');
  await expect(dialog.getByRole('alert')).toContainText('Lịch tháng có ca xung đột.');
  await dialog.getByRole('button', { name: 'Mở lịch tháng để xử lý' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByLabel('Tháng làm việc')).toHaveValue('12');
  await expect.poll(() => state.requests.some(request => request.method === 'GET' && request.path.endsWith('/schedules/2026-12-01'))).toBe(true);
  expect(calls.some(call => call.saveDraft)).toBe(false);
});

test('Xếp lịch hàng loạt: bỏ preview đến muộn khi đổi tháng và chống gọi trùng cấu hình', async ({ page }) => {
  const { calls } = await mockBulkAssign(page);
  let releaseDecember: (() => void) | undefined;
  await page.route('**/api/v1/staffing/schedules/bulk-assign', async route => {
    if (route.request().method() === 'POST' && route.request().postDataJSON().month === 12) {
      await new Promise<void>(resolve => { releaseDecember = resolve; });
      const request = route.request().postDataJSON() as BulkRequest;
      const summary = { officerId: ids.officer, fullName: 'Cán bộ kiểm thử', addedDays: 3, addedShifts: 6, skippedDays: 0, statusText: 'Kết quả tháng trước' };
      await authReply(route, { json: { month: request.year + '-12-01', baseFingerprint: 'C'.repeat(64), currentDraftVersion: 9,
        totalAddedDays: 3, totalAddedShifts: 6, officerSummaries: [summary], slots: [], closures: [], draft: null } }).catch(() => undefined);
    } else await route.fallback();
  });
  const dialog = await openBulkDialog(page);
  const save = dialog.getByRole('button', { name: 'Lưu bản nháp' });
  await expect(dialog).toContainText('31 ngày · 62 ca làm việc');
  await dialog.getByLabel('Tháng xếp lịch').selectOption('2026-12');
  try {
    await expect.poll(() => Boolean(releaseDecember)).toBe(true);
    await expect(save).toBeDisabled();
    await expect(dialog).not.toContainText('31 ngày · 62 ca làm việc');
    await dialog.getByLabel('Tháng xếp lịch').selectOption('2026-11');
    const officers = dialog.getByRole('group', { name: /Cán bộ áp dụng/ });
    await officers.getByLabel('Chọn tất cả').uncheck();
    await officers.getByLabel('Cán bộ thứ hai').check();
    await expect(dialog).toContainText('16 ngày · 32 ca làm việc');
  } finally {
    releaseDecember?.();
  }
  await expect(save).toBeEnabled();
  await expect(dialog).not.toContainText('Kết quả tháng trước');
  expect(calls.filter(call => call.month === 11 && !call.applyToAllOfficers)).toHaveLength(1);
  expect(calls.at(-1)).toMatchObject({ month: 11, officerIds: [ids.officer2], saveDraft: false });
});

test('Chọn cán bộ trước tháng; sửa giờ và công bố giữ đủ lịch người khác', async ({ page }) => {
  const state = await mockWorkSchedules(page, true);
  const other = { ...state.slots[0], officerId: ids.officer2, shiftId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' };
  state.slots.push(other);
  await page.goto('/manager?section=shifts&view=month');
  await expect(page.getByRole('combobox', { name: 'Tháng làm việc', exact: true })).toBeDisabled();
  await expect(page.getByText('Chọn cán bộ để xếp lịch.', { exact: true })).toBeVisible();
  await pickOfficer(page.getByRole('combobox', { name: '1. Chọn cán bộ', exact: true }), 'Cán bộ kiểm thử');
  await expect(page.getByRole('button', { name: /^Ngày \d/ })).toHaveCount(30);
  await setHours(page, '07/11/2026', '09:00', '17:00');
  await expect(await publishCalendar(page)).not.toBeVisible();
  const save = state.requests.find(r => r.method === 'PUT' && r.path.endsWith('/draft'))!;
  expect((save.body as { slots: unknown[] }).slots).toHaveLength(2);
  expect((save.body as { slots: unknown[] }).slots).toContainEqual(other);
  expect(state.slots.find(s => s.officerId === ids.officer)?.startsAt).toBe('2026-11-07T02:00:00.000Z');
  expect(state.requests.find(r => r.path.endsWith('/publish'))?.body).toMatchObject({ allowClosure: false, revisionId: ids.monthly, expectedVersion: 1 });
});

test('Giờ sai, ca chồng nhau bị chặn; đổi cán bộ cảnh báo bỏ thay đổi', async ({ page }) => {
  const state = await mockWorkSchedules(page, true);
  await openCalendar(page);
  await page.getByRole('button', { name: /^Ngày 07\/11\/2026/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Giờ làm ngày 07/11/2026', exact: true });
  await dialog.getByLabel('Đến giờ', { exact: true }).fill('07:00');
  await dialog.getByRole('button', { name: 'Áp dụng vào lịch', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('kết thúc phải sau');
  await dialog.getByLabel('Đến giờ', { exact: true }).fill('16:00');
  await dialog.getByRole('button', { name: 'Thêm ca trong ngày', exact: true }).click();
  await dialog.getByLabel('Từ giờ', { exact: true }).nth(1).fill('15:00');
  await dialog.getByRole('button', { name: 'Áp dụng vào lịch', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('trùng giờ');
  await dialog.getByRole('button', { name: 'Bỏ ca 2', exact: true }).click();
  await dialog.getByRole('button', { name: 'Áp dụng vào lịch', exact: true }).click();
  await pickOfficer(page.getByRole('combobox', { name: '1. Chọn cán bộ', exact: true }), 'Cán bộ thứ hai');
  await expect(page.getByRole('dialog', { name: 'Bỏ thay đổi chưa lưu?', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Tiếp tục chỉnh sửa', exact: true }).click();
  await expect(page.getByRole('combobox', { name: '1. Chọn cán bộ', exact: true })).toHaveAttribute('data-value', ids.officer);
  expect(state.requests.some(r => r.method !== 'GET')).toBe(false);
});

test('Xung đột lưu: giữ giờ và không công bố, không tự gửi lại', async ({ page }) => {
  const state = await mockWorkSchedules(page, true); state.conflict = true;
  await openCalendar(page);
  await setHours(page, '07/11/2026', '09:00', '17:00');
  const dialog = await publishCalendar(page);
  await expect(dialog.getByRole('alert')).toContainText('Ca hoặc lịch đã thay đổi');
  await expect(dialog.getByRole('button', { name: 'Công bố lịch', exact: true })).toBeDisabled();
  expect(state.requests.filter(r => r.path.endsWith('/draft'))).toHaveLength(1);
  expect(state.requests.some(r => r.path.endsWith('/publish'))).toBe(false);
});

test('Đã lưu nhưng lỗi công bố: thử lại đúng revision và không lưu thêm bản', async ({ page }) => {
  const state = await mockWorkSchedules(page, true);
  let fail = true;
  await page.route('**/api/v1/staffing/schedules/*/publish', async route => {
    if (fail) return authReply(route, { status: 503, json: { code: 'schedule.unavailable' } });
    await route.fallback();
  });
  await openCalendar(page); await setHours(page, '07/11/2026', '09:00', '17:00');
  const dialog = await publishCalendar(page);
  await expect(dialog.getByRole('alert')).toBeVisible();
  await dialog.getByRole('button', { name: 'Quay lại lịch', exact: true }).click();
  fail = false;
  await page.getByRole('button', { name: 'Kiểm tra và thử công bố lại', exact: true }).click();
  await expect.poll(() => state.draft).toBeNull();
  expect(state.requests.filter(r => r.path.endsWith('/draft'))).toHaveLength(1);
  expect(state.requests.find(r => r.path.endsWith('/publish'))?.body).toMatchObject({ revisionId: ids.monthly, expectedVersion: 1 });
});

test('Bản soạn cũ yêu cầu xác nhận trước khi lập lại từ lịch chính thức', async ({ page }) => {
  const state = await mockWorkSchedules(page, true);
  state.draft = { id: ids.monthly, month: '2026-11-01', status: 'DRAFT', version: 4, baseFingerprint: 'B'.repeat(64), actorId: ids.manager, reason: 'Bản cũ', publishedAtUtc: null, slots: state.slots };
  await openCalendar(page);
  await expect(page.getByRole('button', { name: 'Xác nhận công bố lịch', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Bắt đầu lại từ lịch chính thức', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('kể cả của cán bộ khác');
  await page.getByRole('button', { name: 'Dùng lịch chính thức', exact: true }).click();
  await setHours(page, '07/11/2026', '09:00', '17:00');
  await expect(await publishCalendar(page)).not.toBeVisible();
  expect(state.requests.find(r => r.method === 'PUT' && r.path.endsWith('/draft'))?.body).toMatchObject({ expectedVersion: 4, baseFingerprint: state.fingerprint });
});

test('Tiện ích giờ tuần, sao chép và lịch sử vẫn dùng API, chưa ghi lịch khi xem trước', async ({ page }) => {
  const state = await mockWorkSchedules(page, true);
  await openCalendar(page); await page.getByText('Tiện ích xếp lịch', { exact: true }).click();
  await expect(page.getByRole('button', { name: 'Sao chép vào ngày trống', exact: true })).toBeDisabled();
  await page.getByRole('combobox', { name: 'Tháng nguồn', exact: true }).selectOption('11');
  await expect(page.getByText('Chọn tháng nguồn khác tháng đang xem.', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sao chép vào ngày trống', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Thiết lập giờ tuần', exact: true }).click();
  const week = page.getByRole('dialog', { name: 'Giờ làm lặp lại hằng tuần', exact: true });
  await week.getByRole('button', { name: 'Thêm giờ làm', exact: true }).click();
  await pickOfficer(week.getByRole('combobox', { name: 'Cán bộ', exact: true }), 'Cán bộ kiểm thử');
  await week.getByRole('button', { name: 'Lưu thiết lập', exact: true }).click();
  await expect(week).not.toBeVisible();
  await page.getByRole('combobox', { name: 'Tháng nguồn', exact: true }).selectOption('10');
  await page.getByRole('button', { name: 'Sao chép vào ngày trống', exact: true }).click();
  await expect.poll(() => state.requests.some(r => r.path.endsWith('/preview'))).toBe(true);
  expect(state.requests.find(r => r.path.endsWith('/preview'))?.query).toBe('?copyFrom=2026-10-01');
  expect(state.requests.some(r => r.path.endsWith('/draft') || r.path.endsWith('/publish'))).toBe(false);
  await expect(page.getByRole('status')).toContainText('Không có ngày trống phù hợp để điền.');
  const tools = page.getByText('Tiện ích xếp lịch', { exact: true }).locator('..');
  await tools.screenshot({ path: 'test-results/schedule-tools-desktop.png' });
  await page.setViewportSize({ width: 390, height: 1000 });
  await expect.poll(async () => (await tools.boundingBox())!.x).toBeLessThan(32);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await tools.screenshot({ path: 'test-results/schedule-tools-mobile.png' });
  await page.getByRole('button', { name: 'Lịch sử công bố', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Dữ liệu ban đầu', exact: true })).toBeVisible();
});

test('Điền lịch báo đúng số ngày, giữ ngày sửa tay và chưa lưu hoặc công bố', async ({ page }) => {
  const state = await mockWorkSchedules(page, true);
  await page.route('**/api/v1/staffing/schedules/*/preview*', route => authReply(route, { json: {
    month: '2026-11-01', baseFingerprint: state.fingerprint, conflicts: [], closures: [],
    slots: [8, 9].map(day => ({ ...state.slots[0], shiftId: `cccccccc-cccc-4ccc-8ccc-${String(day).padStart(12, '0')}`, startsAt: `2026-11-${String(day).padStart(2, '0')}T01:00:00Z`, endsAt: `2026-11-${String(day).padStart(2, '0')}T05:00:00Z` })),
  } }));
  await openCalendar(page);
  await setHours(page, '08/11/2026', '10:00', '18:00');
  await page.getByText('Tiện ích xếp lịch', { exact: true }).click();
  await page.getByRole('button', { name: 'Điền theo giờ tuần', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Đã điền giờ cho 1 ngày trống.');
  await expect(page.getByRole('button', { name: /^Ngày 08\/11\/2026/ })).toContainText('10:00');
  await expect(page.getByRole('button', { name: /^Ngày 09\/11\/2026/ })).toContainText('08:00');
  expect(state.requests.some(r => r.path.endsWith('/draft') || r.path.endsWith('/publish'))).toBe(false);
  expect(state.slots).toHaveLength(1);
});

test('Ngày lễ yêu cầu xác nhận ngoại lệ; nghỉ phép được duyệt chặn giờ trùng', async ({ page }) => {
  const state = await mockWorkSchedules(page, true);
  await page.route('**/api/v1/staffing/schedules/2026-11-01', route => authReply(route, { json: { month: '2026-11-01', slots: state.slots, baseFingerprint: state.fingerprint, draft: state.draft, leaves: [{ id: ids.leave, officerId: ids.officer, startsAtUtc: '2026-11-08T01:00:00Z', endsAtUtc: '2026-11-08T05:00:00Z' }], closures: [{ id: ids.leave, closureDate: '2026-11-07', wardCode: 'P01' }], confirmations: [] } }));
  await openCalendar(page);
  await page.getByRole('button', { name: /^Ngày 08\/11\/2026/ }).click();
  const hours = page.getByRole('dialog', { name: 'Giờ làm ngày 08/11/2026', exact: true });
  await hours.getByRole('button', { name: 'Áp dụng vào lịch', exact: true }).click();
  await expect(hours.getByRole('alert')).toContainText('nghỉ phép đã duyệt');
  await hours.getByRole('button', { name: 'Quay lại', exact: true }).click();
  await setHours(page, '07/11/2026', '09:00', '17:00');
  await page.getByRole('button', { name: 'Xác nhận công bố lịch', exact: true }).click();
  const confirm = page.getByRole('dialog', { name: 'Công bố lịch tháng?', exact: true });
  await confirm.getByRole('checkbox', { name: 'Tôi đã kiểm tra giờ làm và các cán bộ có lịch thay đổi.' }).check();
  await expect(confirm.getByRole('button', { name: 'Công bố lịch', exact: true })).toBeDisabled();
  await confirm.getByRole('checkbox', { name: 'Tôi xác nhận bố trí ca trong ngày nghỉ / lễ chung.' }).check();
  await confirm.getByRole('button', { name: 'Công bố lịch', exact: true }).click();
  await expect(confirm).not.toBeVisible();
  expect(state.requests.find(r => r.path.endsWith('/publish'))?.body).toMatchObject({ allowClosure: true });
});

test('Ca qua đêm hiển thị ngày sau và không tick nghỉ nhầm', async ({ page }) => {
  await mockWorkSchedules(page, true); await openCalendar(page);
  await page.getByRole('button', { name: /^Ngày 07\/11\/2026/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Giờ làm ngày 07/11/2026', exact: true });
  await oneRow(dialog);
  await dialog.getByLabel('Từ giờ', { exact: true }).fill('22:00');
  await dialog.getByLabel('Đến giờ', { exact: true }).fill('06:00');
  await dialog.getByLabel('Kết thúc ngày hôm sau', { exact: true }).check();
  await dialog.getByRole('button', { name: 'Áp dụng vào lịch', exact: true }).click();
  await page.getByRole('button', { name: /^Ngày 08\/11\/2026/ }).click();
  const next = page.getByRole('dialog', { name: 'Giờ làm ngày 08/11/2026', exact: true });
  await oneRow(next);
  await next.getByLabel('Từ giờ', { exact: true }).fill('05:00');
  await next.getByRole('button', { name: 'Áp dụng vào lịch', exact: true }).click();
  await expect(next.getByRole('alert')).toContainText('trùng giờ');
});

test('Bản soạn người khác được giữ và xuất hiện trong xác nhận; thay đổi đồng thời chặn trước PUT', async ({ page }) => {
  const state = await mockWorkSchedules(page, true);
  const pending = { ...state.slots[0], officerId: ids.officer2, shiftId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' };
  state.draft = { id: ids.monthly, month: '2026-11-01', status: 'DRAFT', version: 2, baseFingerprint: state.fingerprint, actorId: ids.manager, reason: 'Lịch đang soạn', publishedAtUtc: null, slots: [...state.slots, pending] };
  await openCalendar(page); await setHours(page, '07/11/2026', '09:00', '17:00');
  await page.getByRole('button', { name: 'Xác nhận công bố lịch', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Công bố lịch tháng?', exact: true });
  const secondOfficer = dialog.locator('details').filter({ has: page.locator('summary').filter({ hasText: 'Cán bộ thứ hai' }) });
  const officerSummary = secondOfficer.locator('summary');
  const changes = secondOfficer.getByRole('list', { includeHidden: true });
  await expect(officerSummary).toBeVisible();
  await expect(changes).toBeHidden();
  await officerSummary.press('Enter');
  await expect(changes.getByText('Giờ mới: 07/11/2026', { exact: false })).toBeVisible();
  await expect(dialog.locator('details[open]')).toHaveCount(1);
  await officerSummary.click();
  await expect(changes).toBeHidden();
  state.fingerprint = 'B'.repeat(64);
  await dialog.getByRole('checkbox', { name: 'Tôi đã kiểm tra giờ làm và các cán bộ có lịch thay đổi.' }).check();
  await dialog.getByRole('button', { name: 'Công bố lịch', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('Người khác vừa sửa lịch tháng này');
  expect(state.requests.some(r => r.method === 'PUT' || r.path.endsWith('/publish'))).toBe(false);
});

for (const width of [1440, 390, 360]) test(`Bảng đủ ngày, công bố nằm dưới lịch và không tràn ngang ${width}px`, async ({ page }, info) => {
  await mockWorkSchedules(page, true); await page.setViewportSize({ width, height: 1000 });
  await openCalendar(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const grid = await page.getByLabel('Bảng lịch tháng', { exact: true }).boundingBox();
  const publish = await page.getByRole('region', { name: 'Công bố lịch', exact: true }).boundingBox();
  expect(publish!.y).toBeGreaterThan(grid!.y + grid!.height);
  await page.screenshot({ path: info.outputPath(`calendar-${width}.png`), fullPage: true });
  await page.getByRole('combobox', { name: 'Năm làm việc', exact: true }).selectOption(String(new Date().getFullYear() + 1));
  await page.getByRole('combobox', { name: 'Tháng làm việc', exact: true }).selectOption('02');
  await expect(page.getByRole('button', { name: /^Ngày \d/ })).toHaveCount(new Date(Date.UTC(new Date().getFullYear() + 1, 2, 0)).getUTCDate());
  // Ô năm chỉ có năm trước, năm nay, năm sau (không sổ 100 năm).
  await expect(page.getByRole('combobox', { name: 'Năm làm việc', exact: true }).locator('option')).toHaveCount(3);
  await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('Lấy lịch mới sử dụng response mới thay vì giữ bản cache cũ', async ({ page }) => {
  const state = await mockWorkSchedules(page, true); await openCalendar(page);
  state.slots[0].startsAt = '2026-11-07T03:00:00Z';
  state.fingerprint = 'B'.repeat(64);
  await page.getByRole('button', { name: 'Lấy lịch mới', exact: true }).click();
  await expect(page.getByRole('button', { name: /^Ngày 07\/11\/2026/ })).toContainText('10:00');
});

test('Lỗi đọc lại nền không làm mất giờ đang chỉnh hoặc trạng thái lỗi công bố', async ({ page }) => {
  const state = await mockWorkSchedules(page, true);
  let offline = false;
  await page.route('**/api/v1/staffing/schedules/2026-11-01', async route => offline ? route.abort() : route.fallback());
  await openCalendar(page); await setHours(page, '07/11/2026', '09:00', '17:00');
  offline = true;
  const dialog = await publishCalendar(page);
  await expect(dialog.getByRole('alert')).toBeVisible();
  await dialog.getByRole('button', { name: 'Quay lại lịch', exact: true }).click();
  await expect(page.getByRole('button', { name: /^Ngày 07\/11\/2026/ })).toContainText('09:00');
  await expect(page.getByRole('button', { name: 'Xác nhận công bố lịch', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Lấy lịch mới', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Bỏ thay đổi chưa lưu?', exact: true })).toBeVisible();
  expect(state.requests.some(r => r.method === 'PUT' || r.path.endsWith('/publish'))).toBe(false);
});

test('Ca từ tháng trước hiển thị và chặn trùng, không bị đưa vào payload tháng này', async ({ page }) => {
  const state = await mockWorkSchedules(page, true);
  const prior = { id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', officerId: ids.officer, wardCode: 'P01', startsAtUtc: '2026-11-30T15:00:00Z', endsAtUtc: '2026-12-01T02:00:00Z', version: 2 };
  await page.route('**/api/v1/staffing/shifts?*', route => authReply(route, { json: [prior] }));
  await page.route('**/api/v1/staffing/schedules/2026-12-01', route => authReply(route, { json: { month: '2026-12-01', slots: [], baseFingerprint: state.fingerprint, draft: null, leaves: [], closures: [], confirmations: [] } }));
  await openCalendar(page);
  await page.getByRole('combobox', { name: 'Tháng làm việc', exact: true }).selectOption('12');
  await page.getByRole('button', { name: /^Ngày 01\/12\/2026/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Giờ làm ngày 01/12/2026', exact: true });
  await oneRow(dialog);
  await dialog.getByLabel('Từ giờ', { exact: true }).fill('08:00');
  await dialog.getByRole('button', { name: 'Áp dụng vào lịch', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('trùng giờ');
  await dialog.getByLabel('Từ giờ', { exact: true }).fill('10:00');
  await dialog.getByLabel('Đến giờ', { exact: true }).fill('18:00');
  await dialog.getByRole('button', { name: 'Áp dụng vào lịch', exact: true }).click();
  await page.getByRole('button', { name: 'Xác nhận công bố lịch', exact: true }).click();
  const confirm = page.getByRole('dialog', { name: 'Công bố lịch tháng?', exact: true });
  await confirm.locator('summary').click();
  await expect(confirm.getByText('Giờ mới: 01/12/2026', { exact: false })).toBeVisible();
  await expect(confirm).not.toContainText('30/11/2026');
  expect(state.requests.some(r => r.method === 'PUT')).toBe(false);
});

test('Lịch không cần xác nhận thì ẩn nút xác nhận', async ({ page }) => {
  const state = await mockWorkSchedules(page);
  await page.route('**/api/v1/staffing/schedules/2026-11-01', route => authReply(route, { json: { month: '2026-11-01', slots: state.slots, baseFingerprint: state.fingerprint, draft: null, leaves: [], closures: [], confirmationRequired: false, confirmations: [{ officerId: ids.officer, confirmedAtUtc: '2026-11-06T02:00:00Z', autoConfirmed: true }] } }));
  await page.goto('/officer?section=shifts');
  await expect(page.getByRole('button', { name: /^Ngày 07\/11\/2026/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Xác nhận đã xem lịch', exact: true })).toHaveCount(0);
  await expect(page.getByText('chưa xác nhận đã xem')).toHaveCount(0);
});

test('Frontdesk không xác nhận tháng chưa có ca', async ({ page }) => {
  const state = await mockWorkSchedules(page); state.slots = [];
  await page.goto('/officer?section=shifts');
  await expect(page.getByRole('button', { name: /^Ngày 07\/11\/2026/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Xác nhận đã xem lịch', exact: true })).toBeDisabled();
});

test('Công bố thành công nhưng tải lại lỗi vẫn cho phép lấy lịch mới', async ({ page }) => {
  const state = await mockWorkSchedules(page, true);
  let offline = false;
  await page.route('**/api/v1/staffing/schedules/2026-11-01', async route => offline ? route.abort() : route.fallback());
  await page.route('**/api/v1/staffing/schedules/2026-11-01/publish', route => {
    const revision = { ...state.draft!, version: Number(state.draft!.version) + 1, status: 'PUBLISHED', publishedAtUtc: '2026-11-06T02:00:00Z' };
    state.slots = state.draft!.slots as typeof state.slots; state.draft = null; offline = true;
    return authReply(route, { json: revision });
  });
  await openCalendar(page); await setHours(page, '07/11/2026', '09:00', '17:00');
  await expect(await publishCalendar(page)).not.toBeVisible();
  await expect(page.getByRole('button', { name: 'Lấy lịch mới', exact: true })).toBeEnabled();
  offline = false;
  await page.getByRole('button', { name: 'Lấy lịch mới', exact: true }).click();
  await expect(page.getByRole('button', { name: /^Ngày 07\/11\/2026/ })).toContainText('09:00');
});

test('Danh sách ca chọn cán bộ và tháng, không có lối tắt sửa/hủy ca chính thức', async ({ page }) => {
  const state = await mockWorkSchedules(page, true);
  state.slots.push({ ...state.slots[0], officerId: ids.officer2, shiftId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', startsAt: '2026-11-07T06:00:00Z', endsAt: '2026-11-07T09:00:00Z' });
  await page.goto('/manager?section=shifts&view=list');
  await expect(page.getByRole('combobox', { name: 'Tháng xem lịch', exact: true })).toBeDisabled();
  await pickOfficer(page.getByRole('combobox', { name: 'Cán bộ xem lịch', exact: true }), 'Cán bộ kiểm thử');
  await expect(page.getByRole('table')).toContainText('08:00–12:00');
  await expect(page.getByRole('table')).not.toContainText('13:00–16:00');
  await pickOfficer(page.getByRole('combobox', { name: 'Cán bộ xem lịch', exact: true }), 'Cán bộ thứ hai');
  await expect(page.getByRole('table')).toContainText('13:00–16:00');
  await expect(page.getByRole('table')).not.toContainText('08:00–12:00');
  await page.getByRole('combobox', { name: 'Tháng xem lịch', exact: true }).selectOption('12');
  await expect(page.getByRole('table')).toContainText('31/12/2026');
  await expect(page.getByRole('button', { name: 'Tạo ca làm', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Hủy ca', exact: true })).toHaveCount(0);
  expect(state.requests.some(r => r.path.endsWith('/schedules/2026-12-01'))).toBe(true);
});

for (const stage of ['draft', 'publish']) test(`Sửa và gửi lại được sau lỗi validation 400 ở bước ${stage}`, async ({ page }) => {
  const state = await mockWorkSchedules(page, true);
  let rejected = false;
  await page.route(`**/api/v1/staffing/schedules/2026-11-01/${stage}`, async route => {
    if (!rejected) {
      rejected = true;
      return authReply(route, { status: 400, json: { code: 'schedule.invalid_input', title: 'Kiểm tra ghi chú công bố.' } });
    }
    await route.fallback();
  });
  await openCalendar(page);
  await setHours(page, '07/11/2026', '09:00', '17:00');
  const dialog = await publishCalendar(page);
  await expect(dialog.getByRole('alert')).toBeVisible();
  await dialog.getByLabel('Ghi chú công bố').fill('Điều chỉnh ghi chú sau khi kiểm tra');
  await dialog.getByRole('button', { name: 'Công bố lịch', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  expect(state.requests.findLast(r => r.path.endsWith('/publish'))?.body).toMatchObject({ reason: 'Điều chỉnh ghi chú sau khi kiểm tra' });
});

test('Ca đầu tháng sau chặn ca qua đêm cuối tháng trước', async ({ page }) => {
  await mockWorkSchedules(page, true);
  await page.route('**/api/v1/staffing/shifts?*', route => authReply(route, { json: [{ id: ids.shift, officerId: ids.officer, wardCode: 'P01', startsAtUtc: '2026-12-01T01:00:00Z', endsAtUtc: '2026-12-01T05:00:00Z', version: 1 }] }));
  await openCalendar(page);
  await page.getByRole('button', { name: /^Ngày 30\/11\/2026/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Giờ làm ngày 30/11/2026', exact: true });
  await oneRow(dialog);
  await dialog.getByLabel('Từ giờ', { exact: true }).fill('22:00');
  await dialog.getByLabel('Đến giờ', { exact: true }).fill('09:00');
  await dialog.getByLabel('Kết thúc ngày hôm sau', { exact: true }).check();
  await dialog.getByRole('button', { name: 'Áp dụng vào lịch', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('trùng giờ');
});

test('Danh sách hiển thị ca qua đêm vào ngày hôm sau và ca từ tháng trước', async ({ page }) => {
  const state = await mockWorkSchedules(page, true);
  state.slots[0].startsAt = '2026-11-07T15:00:00Z';
  state.slots[0].endsAt = '2026-11-08T02:00:00Z';
  await page.route('**/api/v1/staffing/shifts?*', route => authReply(route, { json: [{ id: ids.monthly, officerId: ids.officer, wardCode: 'P01', startsAtUtc: '2026-10-31T15:00:00Z', endsAtUtc: '2026-11-01T02:00:00Z', version: 1 }] }));
  await page.goto('/manager?section=shifts&view=list');
  await pickOfficer(page.getByRole('combobox', { name: 'Cán bộ xem lịch', exact: true }), 'Cán bộ kiểm thử');
  await expect(page.getByRole('row').filter({ has: page.getByRole('cell', { name: '01/11/2026', exact: true }) })).toContainText('22:00–09:00 (từ 31/10/2026)');
  await expect(page.getByRole('row').filter({ has: page.getByRole('cell', { name: '08/11/2026', exact: true }) })).toContainText('22:00–09:00 (từ 07/11/2026)');
});


// WORK-HOURS-CLAIM-1216 (WF-WS-09): <= 8 giờ/ngày, <= 48 giờ/tuần.
test('Ngày không quá 8 giờ; một ca 4 giờ hợp lệ; bỏ hết ca là ngày nghỉ; ngày giữ nguyên không bị chặn', async ({ page }) => {
  const state = await mockWorkSchedules(page, true);
  await openCalendar(page);
  await page.getByRole('button', { name: /^Ngày 10\/11\/2026/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Giờ làm ngày 10/11/2026', exact: true });
  // Ngày trống mở sẵn ca sáng 07:30–11:30 và ca chiều 13:00–17:00 (8 giờ).
  for (const [i, [start, end]] of [['07:30', '11:30'], ['13:00', '17:00']].entries()) {
    await expect(dialog.getByLabel('Từ giờ', { exact: true }).nth(i)).toHaveValue(start);
    await expect(dialog.getByLabel('Đến giờ', { exact: true }).nth(i)).toHaveValue(end);
  }
  await expect(dialog.getByRole('region', { name: 'Tổng giờ làm' })).toContainText('8 giờ / tối đa 8 giờ');
  await oneRow(dialog);
  await dialog.getByLabel('Từ giờ', { exact: true }).fill('08:00');
  await dialog.getByLabel('Đến giờ', { exact: true }).fill('16:30');
  await expect(dialog.getByRole('region', { name: 'Tổng giờ làm' })).toContainText('8 giờ 30 phút / tối đa 8 giờ');
  await expect(dialog.getByRole('region', { name: 'Tổng giờ làm' })).toContainText('Vượt quá 8 giờ/ngày');
  await dialog.getByRole('button', { name: 'Áp dụng vào lịch', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('vượt quá 8 giờ');
  await dialog.getByLabel('Đến giờ', { exact: true }).fill('12:00');
  await expect(dialog.getByRole('region', { name: 'Tổng giờ làm' })).toContainText('4 giờ / tối đa 8 giờ');
  await dialog.getByRole('button', { name: 'Áp dụng vào lịch', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await page.getByRole('button', { name: /^Ngày 10\/11\/2026/ }).click();
  await dialog.getByRole('button', { name: 'Thêm ca trong ngày', exact: true }).click();
  await dialog.getByLabel('Từ giờ', { exact: true }).nth(1).fill('13:00');
  await dialog.getByLabel('Đến giờ', { exact: true }).nth(1).fill('17:00');
  await expect(dialog.getByRole('region', { name: 'Tổng giờ làm' })).toContainText('8 giờ / tối đa 8 giờ');
  await dialog.getByRole('button', { name: 'Áp dụng vào lịch', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  // Ngày 07/11 có ca chính thức 4 giờ: mở và áp dụng nguyên trạng không bị chặn bởi quy tắc 8 giờ.
  await page.getByRole('button', { name: /^Ngày 07\/11\/2026/ }).click();
  const unchanged = page.getByRole('dialog', { name: 'Giờ làm ngày 07/11/2026', exact: true });
  await unchanged.getByRole('button', { name: 'Áp dụng vào lịch', exact: true }).click();
  await expect(unchanged).not.toBeVisible();
  // Bỏ hết ca: lưu như ngày nghỉ.
  await page.getByRole('button', { name: /^Ngày 10\/11\/2026/ }).click();
  await dialog.getByRole('button', { name: 'Bỏ ca 2', exact: true }).click();
  await dialog.getByRole('button', { name: 'Bỏ ca 1', exact: true }).click();
  await expect(dialog).toContainText('ngày này được lưu như ngày nghỉ');
  await dialog.getByRole('button', { name: 'Áp dụng vào lịch', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  expect(state.requests.some(r => r.method !== 'GET')).toBe(false);
});

test('Tổng tuần tối đa 48 giờ: 49 giờ bị chặn, đúng 48 giờ hợp lệ', async ({ page }) => {
  const state = await mockWorkSchedules(page, true);
  // Thứ Hai 09/11–Thứ Sáu 13/11 mỗi ngày 8 giờ (08:00–16:00) = 40 giờ (lịch chính thức).
  state.slots = [9, 10, 11, 12, 13].map(day => ({ shiftId: `cccccccc-cccc-4ccc-8ccc-${String(day).padStart(12, '0')}`, officerId: ids.officer, startsAt: `2026-11-${String(day).padStart(2, "0")}T01:00:00.000Z`, endsAt: `2026-11-${String(day).padStart(2, "0")}T09:00:00.000Z`, shiftVersion: 1 }));
  await openCalendar(page);
  await page.getByRole('button', { name: /^Ngày 14\/11\/2026/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Giờ làm ngày 14/11/2026', exact: true });
  const totals = dialog.getByRole('region', { name: 'Tổng giờ làm' });
  // Ngày trống mở sẵn hai ca mặc định (8 giờ) → tuần đúng 48 giờ; thêm 1 giờ Chủ nhật 15/11 thành 49 giờ.
  await expect(totals).toContainText('Tuần 09/11/2026 – 15/11/2026');
  await expect(totals).toContainText('48 giờ / tối đa 48 giờ');
  await dialog.getByRole('button', { name: 'Áp dụng vào lịch', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await page.getByRole('button', { name: /^Ngày 15\/11\/2026/ }).click();
  const sunday = page.getByRole('dialog', { name: 'Giờ làm ngày 15/11/2026', exact: true });
  await oneRow(sunday);
  await sunday.getByLabel('Từ giờ', { exact: true }).fill('08:00');
  await sunday.getByLabel('Đến giờ', { exact: true }).fill('09:00');
  await expect(sunday.getByRole('region', { name: 'Tổng giờ làm' })).toContainText('49 giờ / tối đa 48 giờ');
  await expect(sunday.getByRole('region', { name: 'Tổng giờ làm' })).toContainText('Vượt quá 48 giờ/tuần');
  await sunday.getByRole('button', { name: 'Áp dụng vào lịch', exact: true }).click();
  await expect(sunday.getByRole('alert')).toContainText('tuần từ 09/11/2026 đến 15/11/2026 là 49 giờ, vượt quá 48 giờ');
});

test('Tuần giao thoa tính cả ca tháng bên cạnh', async ({ page }) => {
  await mockWorkSchedules(page, true);
  // 30/11 (Thứ Hai) thuộc tháng 11; 01–05/12 là tháng sau: 5 x 9 giờ = 45 giờ đọc từ /shifts.
  const shiftQueries: string[] = [];
  await page.route('**/api/v1/staffing/shifts?*', route => { shiftQueries.push(new URL(route.request().url()).search); return authReply(route, { json: [1, 2, 3, 4, 5].map(day => ({ id: `dddddddd-dddd-4ddd-8ddd-00000000000${day}`, officerId: ids.officer, wardCode: 'P01', startsAtUtc: `2026-12-0${day}T00:30:00Z`, endsAtUtc: `2026-12-0${day}T09:30:00Z`, version: 1 })) }); });
  await openCalendar(page);
  // Tải từ Thứ Hai 26/10 (00:00 giờ Việt Nam) đến hết tuần chứa 30/11.
  expect(shiftQueries[0]).toContain('from=2026-10-25T17:00:00.000Z');
  expect(shiftQueries[0]).toContain('to=2026-12-06T17:00:00.000Z');
  await page.getByRole('button', { name: /^Ngày 30\/11\/2026/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Giờ làm ngày 30/11/2026', exact: true });
  await expect(dialog.getByRole('region', { name: 'Tổng giờ làm' })).toContainText('Tuần 30/11/2026 – 06/12/2026');
  await expect(dialog.getByRole('region', { name: 'Tổng giờ làm' })).toContainText('53 giờ / tối đa 48 giờ');
  await dialog.getByRole('button', { name: 'Áp dụng vào lịch', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('tuần từ 30/11/2026 đến 06/12/2026');
});

test('409 vi phạm giờ khi công bố: giữ bản đang soạn, báo tên cán bộ/ngày/tuần, sửa và gửi lại được', async ({ page }) => {
  const state = await mockWorkSchedules(page, true);
  state.scheduleConflicts = [`DAILY_HOURS_EXCEEDED:${ids.officer}:2026-11-09`, `WEEKLY_HOURS_EXCEEDED:${ids.officer2}:2026-11-09`];
  await openCalendar(page);
  await setHours(page, '07/11/2026', '09:00', '17:00');
  const dialog = await publishCalendar(page);
  const alert = dialog.getByRole('alert');
  await expect(alert).toContainText('Cán bộ Cán bộ kiểm thử: Tổng giờ làm ngày 09/11/2026 vượt quá 8 giờ.');
  await expect(alert).toContainText('Cán bộ Cán bộ thứ hai: Tổng thời lượng làm việc trong tuần từ 09/11/2026 đến 15/11/2026 không được vượt quá 48 giờ.');
  await expect(alert).not.toContainText('Đọc lại dữ liệu trước khi thao tác tiếp');
  await expect(page.getByText('Đã lưu thay đổi.')).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Công bố lịch', exact: true })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Quay lại lịch', exact: true }).click();
  await expect(page.getByRole('button', { name: /^Ngày 07\/11\/2026/ })).toContainText('09:00');
  state.scheduleConflicts = [];
  await expect(await publishCalendar(page)).not.toBeVisible();
  expect(state.requests.filter(r => r.path.endsWith('/draft'))).toHaveLength(2);
  expect(state.slots.find(s => s.officerId === ids.officer)?.startsAt).toBe('2026-11-07T02:00:00.000Z');
});

test('Bản xem trước có vi phạm giờ hiển thị chi tiết thay vì điền lịch', async ({ page }) => {
  const state = await mockWorkSchedules(page, true);
  state.previewConflicts = [`DAILY_HOURS_EXCEEDED:${ids.officer}:2026-11-10`];
  await openCalendar(page);
  await page.getByText('Tiện ích xếp lịch', { exact: true }).click();
  await page.getByRole('button', { name: 'Điền theo giờ tuần', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'bản xem trước có xung đột' })).toContainText('Cán bộ Cán bộ kiểm thử: Tổng giờ làm ngày 10/11/2026 vượt quá 8 giờ.');
  expect(state.requests.some(r => r.method !== 'GET')).toBe(false);
});
