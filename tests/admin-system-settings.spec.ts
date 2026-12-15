import { expect, test, type Page } from '@playwright/test';
import { mockSystemAdministration } from './fixtures/systemAdministration';

// SYS-SETTINGS-1212: màn "Cấu hình hệ thống" đọc toàn bộ danh mục khóa từ BE, chia 3 tab, sửa/về mặc định có lý do.
const SAVED = 'Đã lưu. Các dịch vụ áp dụng trong khoảng 30 giây.';
async function open(page: Page) {
  await page.goto('/admin');
  await page.locator('aside').getByRole('button', { name: 'Cấu hình hệ thống' }).click();
}
const writes = (state: Awaited<ReturnType<typeof mockSystemAdministration>>) => state.requests.filter(item => item.method === 'PUT' || item.method === 'POST');

test('three groups, edit a quota then reset it to default', async ({ page }) => {
  const state = await mockSystemAdministration(page);
  await open(page);
  for (const name of ['AI', 'Tiền kiểm và giờ làm', 'Hệ thống']) await expect(page.getByRole('tab', { name, exact: true })).toBeVisible();
  // Danh sách chỉ có tên, giá trị và nút; mô tả và lưu ý nằm trong hộp sửa.
  await expect(page.getByText('Tăng có thể vượt hạn mức miễn phí của Gemini.')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Sửa Độ dài tối đa câu trả lời AI' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Sửa Tổng lượt AI toàn hệ thống mỗi ngày' }).click();
  await expect(page.getByRole('dialog').getByText('Tăng có thể vượt hạn mức miễn phí của Gemini.')).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Hủy' }).click();
  await page.getByRole('button', { name: 'Sửa Lượt AI rà soát hồ sơ của người dân mỗi ngày' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Giá trị mới (lượt)').fill('1001');
  await dialog.getByLabel('Lý do').fill('ab');
  await dialog.getByRole('button', { name: 'Lưu thay đổi' }).click();
  await expect(dialog.getByText('Nhập số nguyên từ 0 đến 1.000.')).toBeVisible();
  await expect(dialog.getByText('Lý do cần ít nhất 3 ký tự.')).toBeVisible();
  expect(writes(state)).toHaveLength(0);
  await dialog.getByLabel('Giá trị mới (lượt)').fill('5');
  await dialog.getByLabel('Lý do').fill('  Tăng lượt cho đợt cao điểm  ');
  await dialog.getByRole('button', { name: 'Lưu thay đổi' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText(SAVED)).toBeVisible();
  expect(writes(state)[0]).toMatchObject({ method: 'PUT', body: { value: 5, expectedVersion: 0, reason: 'Tăng lượt cho đợt cao điểm' } });
  expect(writes(state)[0].path).toMatch(/\/settings\/ai\.dailyCitizenAssistPerUser$/);
  await expect(page.getByText('5 lượt', { exact: true })).toBeVisible();
  await expect(page.getByText('Đã sửa', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Về mặc định: Lượt AI rà soát hồ sơ của người dân mỗi ngày' }).click();
  await dialog.getByLabel('Lý do').fill('Hết đợt cao điểm');
  await dialog.getByRole('button', { name: 'Về mặc định' }).click();
  await expect(dialog).toHaveCount(0);
  expect(writes(state)[1]).toMatchObject({ method: 'POST', body: { expectedVersion: 1, reason: 'Hết đợt cao điểm' } });
  expect(writes(state)[1].path).toMatch(/\/settings\/ai\.dailyCitizenAssistPerUser\/reset$/);
  await expect(page.getByText('3 lượt', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Về mặc định: Lượt AI rà soát hồ sơ của người dân mỗi ngày' })).toHaveCount(0);
});

test('deadline tab converts hours, time and weekdays and checks start before end', async ({ page }) => {
  const state = await mockSystemAdministration(page);
  await open(page);
  await page.getByRole('tab', { name: 'Tiền kiểm và giờ làm' }).click();
  await expect(page.getByText('Chỉ áp dụng cho hồ sơ gửi sau khi lưu. Hồ sơ đang xử lý giữ hạn cũ.')).toBeVisible();
  await expect(page.getByText('45 giờ làm việc', { exact: true })).toBeVisible();
  await expect(page.getByText('Thứ Hai đến Thứ Sáu', { exact: true })).toBeVisible();
  const dialog = page.getByRole('dialog');

  await page.getByRole('button', { name: 'Sửa Thời hạn tiền kiểm' }).click();
  await dialog.getByLabel('Số giờ làm việc').fill('54,3');
  await dialog.getByLabel('Lý do').fill('Tăng hạn tiền kiểm');
  await dialog.getByRole('button', { name: 'Lưu thay đổi' }).click();
  await expect(dialog.getByText('Số giờ chỉ được lẻ 0,5 (ví dụ 45 hoặc 45,5).')).toBeVisible();
  await dialog.getByLabel('Số giờ làm việc').fill('54');
  await dialog.getByRole('button', { name: 'Lưu thay đổi' }).click();
  await expect(dialog).toHaveCount(0);
  expect(writes(state).at(-1)?.body).toMatchObject({ value: 3240 });

  await page.getByRole('button', { name: 'Sửa Giờ bắt đầu làm việc' }).click();
  await dialog.getByLabel('Giờ mới').fill('17:00');
  await dialog.getByLabel('Lý do').fill('Thử giờ sai');
  await dialog.getByRole('button', { name: 'Lưu thay đổi' }).click();
  await expect(dialog.getByText('Giờ bắt đầu phải trước giờ kết thúc (hiện là 16:30).')).toBeVisible();
  expect(writes(state)).toHaveLength(1);
  await dialog.getByRole('button', { name: 'Hủy' }).click();

  await page.getByRole('button', { name: 'Sửa Ngày làm việc trong tuần' }).click();
  for (const day of ['Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu']) await dialog.getByLabel(day).uncheck();
  await dialog.getByLabel('Lý do').fill('Làm thêm Thứ Bảy');
  await dialog.getByRole('button', { name: 'Lưu thay đổi' }).click();
  await expect(dialog.getByText('Chọn ít nhất một ngày làm việc.')).toBeVisible();
  for (const day of ['Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy']) await dialog.getByLabel(day).check();
  await dialog.getByRole('button', { name: 'Lưu thay đổi' }).click();
  await expect(dialog).toHaveCount(0);
  expect(writes(state).at(-1)?.body).toMatchObject({ value: 63 });
  await expect(page.getByText('Thứ Hai đến Thứ Bảy', { exact: true })).toBeVisible();
});

test('conflict reloads the row and keeps the dialog and draft open', async ({ page }) => {
  const state = await mockSystemAdministration(page); state.conflict = true;
  await open(page);
  await page.getByRole('tab', { name: 'Tiền kiểm và giờ làm' }).click();
  await page.getByRole('button', { name: 'Sửa Thời hạn tiền kiểm' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Số giờ làm việc').fill('54');
  await dialog.getByLabel('Lý do').fill('Nội dung nháp cần giữ');
  await dialog.getByRole('button', { name: 'Lưu thay đổi' }).click();
  await expect(dialog.getByText(/Cấu hình vừa được người khác sửa\. Đã tải giá trị mới nhất: 50 giờ làm việc/)).toBeVisible();
  await expect(dialog.getByLabel('Số giờ làm việc')).toHaveValue('54');
  await expect(dialog.getByLabel('Lý do')).toHaveValue('Nội dung nháp cần giữ');
  state.conflict = false;
  await dialog.getByRole('button', { name: 'Lưu thay đổi' }).click();
  await expect(dialog).toHaveCount(0);
  expect(writes(state).at(-1)?.body).toEqual({ value: 3240, expectedVersion: 1, reason: 'Nội dung nháp cần giữ' });
});

test('server 400 shows BE detail; Gemini default sends -1', async ({ page }) => {
  const state = await mockSystemAdministration(page); state.validationError = true;
  // Mục kỹ thuật bị ẩn khi ở mặc định, chỉ hiện khi đã bị đổi.
  state.settings = state.settings.map(item => item.key === 'ai.reviewTemperaturePercent' ? { ...item, version: 1, isDefault: false } : item);
  await open(page);
  await page.getByRole('button', { name: 'Sửa Độ ngẫu nhiên khi AI rà soát' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Độ ngẫu nhiên mới')).toHaveValue('0,2');
  await dialog.getByLabel('Dùng mặc định Gemini').check();
  await dialog.getByLabel('Lý do').fill('Dùng mặc định của Gemini');
  await dialog.getByRole('button', { name: 'Lưu thay đổi' }).click();
  await expect(dialog.getByText('Giờ bắt đầu làm việc phải nhỏ hơn giờ kết thúc.')).toBeVisible();
  state.validationError = false;
  await dialog.getByRole('button', { name: 'Lưu thay đổi' }).click();
  await expect(dialog).toHaveCount(0);
  expect(writes(state).at(-1)?.body).toMatchObject({ value: -1 });
  await expect(page.getByText('Mặc định của Gemini', { exact: true })).toBeVisible();
});

test('field conversions match the BE contract', async ({ page }) => {
  await mockSystemAdministration(page); await open(page);
  const result = await page.evaluate(async () => {
    const m = await import('/src/pages/admin/systemSettingFields.ts');
    const base = { version: 0, updatedBy: null, updatedAtUtc: null, isDefault: true, unit: null };
    const s = (key: string, min: number, max: number) => ({ ...base, key, value: 0, min, max });
    const parse = (key: string, min: number, max: number, draft: Partial<{ text: string; mask: number; flag: boolean }>) =>
      m.parseDraft(s(key, min, max), { text: '', mask: 0, flag: false, ...draft }, [{ ...s('deadline.dayEndMinute', 1, 1440), value: 990 }]).value ?? null;
    return {
      hours: ['45', '45,5', '1'].map(text => parse('deadline.workingMinutes', 60, 100000, { text })),
      time: parse('deadline.dayStartMinute', 0, 1439, { text: '07:30' }),
      lateStart: parse('deadline.dayStartMinute', 0, 1439, { text: '17:00' }),
      mask: parse('deadline.workingDaysMask', 1, 127, { mask: 1 | 64 }),
      toggle: [true, false].map(flag => parse('deadline.pauseOnRevision', 0, 1, { flag })),
      temperature: [parse('ai.reviewTemperaturePercent', -1, 200, { text: '0,25' }), parse('ai.reviewTemperaturePercent', -1, 200, { flag: true }), parse('ai.reviewTemperaturePercent', -1, 200, { text: '2,5' })],
      days: [31, 127, 1 | 4 | 64].map(m.weekdayText),
    };
  });
  expect(result).toEqual({
    hours: [2700, 2730, 60], time: 450, lateStart: null, mask: 65, toggle: [1, 0], temperature: [25, -1, null],
    days: ['Thứ Hai đến Thứ Sáu', 'Cả tuần', 'Thứ Hai, Thứ Tư, Chủ nhật'],
  });
});
