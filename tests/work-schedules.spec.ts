import { test, expect, type Page } from '@playwright/test';
import { pickOfficer } from './fixtures/officerSelect';
import JSZip from 'jszip';
import { addScheduledTestShift, mockWorkSchedules, scheduleIds as ids } from './fixtures/workSchedules';
import { authReply } from './fixtures/auth';

test.setTimeout(90000);
test('Nghỉ phép có nút tạo đơn rõ ràng từ cả hai danh sách và hướng dẫn khi trống', async ({ page }) => {
  const state = await mockWorkSchedules(page);
  await page.goto('/officer?section=leaves');
  await expect(page.getByRole('button', { name: 'Đơn đang soạn', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('Chưa có đơn đang soạn', { exact: true })).toBeVisible();
  const create = page.locator('main header').getByRole('button', { name: 'Tạo đơn nghỉ phép', exact: true });
  const emptyCreate = page.getByRole('region', { name: 'Danh sách đơn nghỉ phép' }).getByRole('button', { name: 'Tạo đơn nghỉ phép', exact: true });
  await expect(create).toBeEnabled();
  await emptyCreate.click();
  const form = page.getByRole('dialog', { name: 'Tạo đơn xin nghỉ', exact: true });
  await expect(form).toBeVisible();
  await form.getByRole('button', { name: 'Đóng hộp thoại', exact: true }).click();
  await page.screenshot({ path: 'test-results/officer-leaves-desktop.png', fullPage: true });
  await page.getByRole('button', { name: 'Đơn đã gửi', exact: true }).click();
  await expect(page.getByText('Chưa có đơn đã gửi', { exact: true })).toBeVisible();
  await create.click();
  await expect(form).toBeVisible();
  expect(state.requests.some(r => r.method === 'POST')).toBe(false);
  await form.getByRole('button', { name: 'Đóng hộp thoại', exact: true }).click();
  state.draftCreated = true;
  const refresh = page.getByRole('button', { name: 'Tải lại danh sách', exact: true });
  await refresh.click();
  const drafts = page.getByRole('region', { name: 'Bảng đơn đang soạn' });
  await expect(drafts.getByRole('button', { name: 'Tiếp tục soạn đơn' })).toBeVisible();
  const description = page.getByRole('heading', { name: 'Nghỉ phép của tôi', exact: true });
  for (const width of [1920, 1440, 1366, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    if (width < 1024) await expect.poll(async () => (await page.getByRole('main').boundingBox())?.x ?? width).toBeLessThanOrEqual(1);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await expect.poll(() => drafts.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await expect(drafts.getByRole('button', { name: 'Tiếp tục soạn đơn' })).toBeInViewport({ ratio: 1 });
    await expect(create).toBeVisible();
    if (width >= 768) {
      await expect.poll(async () => {
        const [intro, action] = await Promise.all([description.boundingBox(), create.boundingBox()]);
        return Boolean(intro && action && action.y < intro.y + intro.height && action.x > intro.x);
      }).toBe(true);
    }
  }
  await page.screenshot({ path: 'test-results/officer-leaves-mobile.png', fullPage: true });
  state.submitted = true;
  await page.getByRole('button', { name: 'Đơn đã gửi', exact: true }).click();
  await refresh.click();
  const sent = page.getByRole('region', { name: 'Bảng đơn đã gửi' });
  await expect(sent.getByText('Chờ duyệt', { exact: true })).toBeVisible();
  await expect.poll(() => sent.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await sent.getByRole('button', { name: 'Xem chi tiết' }).click();
  const detail = page.getByRole('dialog', { name: 'Chi tiết nghỉ phép', exact: true });
  await expect(detail).toContainText(state.reason);
  await expect(detail.getByRole('button', { name: 'Duyệt', exact: true })).toHaveCount(0);
  await detail.getByRole('button', { name: 'Hủy đơn', exact: true }).click();
  const cancel = page.getByRole('dialog', { name: 'Hủy đơn nghỉ phép?', exact: true });
  expect(state.status).toBe('PENDING');
  await cancel.getByLabel('Lý do hủy đơn').fill('Không còn nhu cầu nghỉ');
  await cancel.getByRole('button', { name: 'Xác nhận hủy đơn' }).click();
  await expect.poll(() => state.status).toBe('CANCELLED');
  await expect(detail.getByText('Đã hủy', { exact: true }).first()).toBeVisible();
  await expect(detail.getByRole('button', { name: 'Hủy đơn', exact: true })).toHaveCount(0);
});

test('Danh sách nháp phân biệt đang tải, lỗi và trống khi thử lại', async ({ page }) => {
  await mockWorkSchedules(page);
  let releaseRequest!: () => void;
  const pending = new Promise<void>(resolve => { releaseRequest = resolve; });
  await page.route('**/api/v1/staffing/leave-drafts?*', async route => {
    await pending;
    await route.abort();
  }, { times: 1 });
  await page.goto('/officer?section=leaves');
  const card = page.getByRole('region', { name: 'Danh sách đơn nghỉ phép' });
  const empty = card.getByText('Chưa có đơn đang soạn', { exact: true });
  try {
    await expect(card.getByRole('status').filter({ hasText: 'Đang tải dữ liệu' })).toBeVisible();
    await expect(empty).toHaveCount(0);
  } finally {
    releaseRequest();
  }
  await expect(card.getByRole('alert')).toBeVisible();
  await expect(empty).toHaveCount(0);
  await card.getByRole('button', { name: /Thử lại/ }).click();
  await expect(empty).toBeVisible();
});

async function createDraft(page: Page, submit = true) {
  await page.goto('/officer?section=leaves');
  await page.locator('main header').getByRole('button', { name: 'Tạo đơn nghỉ phép', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Tạo đơn xin nghỉ', exact: true });
  await form.getByLabel('Ngày nghỉ', { exact: true }).fill('2026-11-07');
  await form.getByLabel('Lý do nghỉ').fill('Nghỉ giải quyết việc gia đình');
  if (submit) await form.getByRole('button', { name: 'Tạo nháp Word', exact: true }).click();
}

test('Quản lý tải lên mẫu Word cho phường, áp dụng mẫu mới và tải được bản lưu', async ({ page }) => {
  const state = await mockWorkSchedules(page, true);
  await page.goto('/manager?section=leaves');
  await page.getByRole('button', { name: 'Mẫu đơn nghỉ phép', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Mẫu đơn nghỉ phép' });
  const file = dialog.getByLabel('Tệp mẫu Word');
  const submit = dialog.getByRole('button', { name: 'Tải lên và áp dụng' });
  const posts = () => state.requests.filter(request => request.method === 'POST' && request.path.endsWith('/leave-templates'));
  await expect(dialog.getByText('Mẫu theo cấu hình')).toBeVisible();

  await file.setInputFiles({ name: 'mau.pdf', mimeType: 'application/pdf', buffer: Buffer.from('PDF') });
  await expect(dialog.getByRole('alert')).toContainText('đuôi .docx');
  await file.setInputFiles({ name: 'rong.docx', mimeType: 'application/octet-stream', buffer: Buffer.alloc(0) });
  await expect(dialog.getByRole('alert')).toContainText('Tệp đang trống');
  await file.setInputFiles({ name: 'qua-lon.docx', mimeType: 'application/octet-stream', buffer: Buffer.alloc(10 * 1024 * 1024 + 1) });
  await expect(dialog.getByRole('alert')).toContainText('vượt quá dung lượng');
  await expect(submit).toBeDisabled();
  expect(posts()).toHaveLength(0);

  const select = (name: string) => file.setInputFiles({ name, mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: state.templateBytes });
  state.templateUploadStatus = 415;
  await select('bi-tu-choi.docx');
  await submit.click();
  await expect(dialog.getByRole('alert')).toContainText('Tệp Word không mở được');
  expect(state.templateHistory).toHaveLength(0);

  state.templateUploadStatus = 200;
  await select('mau-cu.docx');
  await submit.click();
  await expect(dialog.getByRole('region', { name: 'Mẫu hiện hành của phường' })).toContainText('mau-cu.docx');
  await select('mau-moi.DOCX');
  await submit.click();
  await expect(dialog.getByRole('region', { name: 'Mẫu hiện hành của phường' })).toContainText('mau-moi.DOCX');
  const old = dialog.getByRole('listitem').filter({ hasText: 'mau-cu.docx' });
  await expect(old).toContainText('Đã lưu trữ');
  await expect(dialog.getByRole('listitem').first()).toContainText('Đang áp dụng');
  const [download] = await Promise.all([page.waitForEvent('download'), old.getByRole('button', { name: 'Tải mau-cu.docx' }).click()]);
  expect(download.suggestedFilename()).toBe('mau-cu.docx');
  expect(posts()).toHaveLength(3);
});

test('Quản lý thấy trạng thái chưa có mẫu và vẫn có thể chọn tệp', async ({ page }) => {
  const state = await mockWorkSchedules(page, true);
  state.templateConfigured = false;
  await page.goto('/manager?section=leaves');
  await page.getByRole('button', { name: 'Mẫu đơn nghỉ phép', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Mẫu đơn nghỉ phép' });
  await expect(dialog.getByText('Phường chưa có mẫu đơn nghỉ phép để sử dụng.')).toBeVisible();
  await expect(dialog.getByLabel('Tệp mẫu Word')).toBeEnabled();
  await expect(dialog.getByRole('button', { name: 'Tải mẫu hiện hành' })).toHaveCount(0);
});

test('Cán bộ giữ nội dung khi mẫu đổi trước lúc tạo nháp rồi dùng mẫu hiện hành', async ({ page }) => {
  const state = await mockWorkSchedules(page);
  state.templateConflictOnce = true;
  await createDraft(page);
  const dialog = page.getByRole('dialog', { name: 'Tạo đơn xin nghỉ' });
  await expect(dialog.getByText(/Mẫu Word vừa thay đổi/)).toBeVisible();
  await expect(dialog.getByLabel('Lý do nghỉ')).toHaveValue('Nghỉ giải quyết việc gia đình');
  await expect(page.getByRole('button', { name: 'Mẫu đơn nghỉ phép', exact: true })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Tạo nháp Word', exact: true }).click();
  await expect.poll(() => state.draftCreated).toBe(true);
  const requests = state.requests.filter(request => request.method === 'POST' && request.path.endsWith('/leave-drafts'));
  expect(requests).toHaveLength(2);
  expect(requests[1].key).not.toBe(requests[0].key);
  expect(requests[1].body).toMatchObject({ reason: 'Nghỉ giải quyết việc gia đình', templateVersionId: expect.not.stringMatching(ids.template) });
});

async function openEditor(page: Page) {
  await page.getByRole('button', { name: /^(Mở trình soạn thảo Word|Mở lại đơn Word)$/ }).click();
  const editor = page.getByRole('dialog', { name: 'Đơn xin nghỉ', exact: true });
  await expect(editor.getByRole('button', { name: 'Lưu nháp Word', exact: true })).toBeEnabled({ timeout: 45000 });
  return editor;
}

test('Tạo đơn theo ngày: đổi chế độ, xem số ngày tính phép, đặt lại và gửi đúng giờ Việt Nam', async ({ page }) => {
  const state = await mockWorkSchedules(page);
  addScheduledTestShift(state, '2026-11-08');
  await createDraft(page, false);
  const form = page.getByRole('dialog', { name: 'Tạo đơn xin nghỉ', exact: true });
  await expect(form.getByRole('region', { name: 'Hạn mức nghỉ phép dự kiến' })).toBeVisible();
  await expect(form.locator('input[type="time"]')).toHaveCount(0);
  await form.getByRole('radio', { name: 'Nghỉ nhiều ngày', exact: true }).check();
  await form.getByLabel('Đến ngày', { exact: true }).fill('2026-11-06');
  await form.getByRole('button', { name: 'Tạo nháp Word', exact: true }).click();
  await expect(form.getByRole('alert')).toContainText('Thời gian kết thúc phải sau');
  expect(state.requests.some(r => r.method === 'POST')).toBe(false);
  await form.getByRole('button', { name: 'Đặt lại', exact: true }).click();
  await expect(form.getByRole('radio', { name: 'Nghỉ 1 ngày', exact: true })).toBeChecked();
  await expect(form.getByLabel('Ngày nghỉ', { exact: true })).toHaveValue('');
  await expect(form.getByLabel('Lý do nghỉ', { exact: true })).toHaveValue('');
  await form.getByRole('radio', { name: 'Nghỉ nhiều ngày', exact: true }).check();
  await form.getByLabel('Từ ngày', { exact: true }).fill('2026-11-07');
  await form.getByLabel('Đến ngày', { exact: true }).fill('2026-11-08');
  await form.getByLabel('Lý do nghỉ', { exact: true }).fill('Nghỉ giải quyết công việc cá nhân');
  await expect(form.getByRole('region', { name: 'Hạn mức nghỉ phép dự kiến' })).toBeVisible();
  await form.locator('form').evaluate(element => { element.parentElement!.scrollTop = 0; });
  await form.screenshot({ path: 'test-results/create-leave-dates-desktop.png' });
  await page.setViewportSize({ width: 390, height: 1000 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await form.screenshot({ path: 'test-results/create-leave-dates-mobile.png' });
  await form.getByRole('button', { name: 'Tạo nháp Word', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Nháp đơn xin nghỉ', exact: true })).toBeVisible();
  expect(state.requests.find(r => r.method === 'POST' && r.path.endsWith('/leave-drafts'))?.body).toMatchObject({ startsAt: '2026-11-06T17:00:00.000Z', endsAt: '2026-11-08T17:00:00.000Z' });
});

test('Word thật: tạo/sửa metadata, giữ nội dung khi upload lỗi, lưu và nộp đúng revision', async ({ page }) => {
  const state = await mockWorkSchedules(page);
  addScheduledTestShift(state, '2026-11-08');
  await createDraft(page);
  const wizard = page.getByRole('dialog', { name: 'Nháp đơn xin nghỉ', exact: true });
  await expect(wizard).toBeVisible();
  const toasts = page.locator('[data-sonner-toast]');
  await expect(toasts.getByText('Đã tạo nháp Word.', { exact: true })).toHaveCount(1);
  await expect(toasts.getByText('Đã gửi yêu cầu nghỉ phép.', { exact: true })).toHaveCount(0);
  // Nháp mới có thông tin hợp lệ: mở thẳng bước 2; chỉ một nút chính, chưa có nút nộp.
  await expect(wizard.getByRole('region', { name: 'Bước 2: Soạn đơn Word', exact: true })).toBeVisible();
  await expect(wizard.getByText('Bước 2/3')).toBeVisible();
  await expect(wizard.getByRole('button', { name: 'Nộp cho quản lý', exact: true })).toHaveCount(0);
  await expect(wizard.getByRole('button', { name: 'Tiếp tục', exact: true })).toBeDisabled();
  await expect(wizard.getByRole('button', { name: /Bước 3: Kiểm tra và nộp/ })).toBeDisabled();
  await wizard.getByRole('button', { name: 'Quay lại', exact: true }).click();
  const edit = wizard.getByRole('region', { name: 'Bước 1: Thông tin nghỉ', exact: true });
  await expect(wizard.getByRole('region', { name: 'Bước 2: Soạn đơn Word', exact: true })).toHaveCount(0);
  // Không đổi gì: Lưu và tiếp tục không gọi API.
  await wizard.getByRole('button', { name: 'Lưu và tiếp tục', exact: true }).click();
  await expect(wizard.getByRole('region', { name: 'Bước 2: Soạn đơn Word', exact: true })).toBeVisible();
  expect(state.requests.filter(r => r.method === 'PATCH')).toHaveLength(0);
  await wizard.getByRole('button', { name: 'Quay lại', exact: true }).click();
  await edit.getByRole('radio', { name: 'Theo giờ cụ thể', exact: true }).check();
  await edit.getByLabel('Bắt đầu nghỉ (giờ Việt Nam)').fill('2026-11-08T08:00');
  await edit.getByLabel('Kết thúc nghỉ (giờ Việt Nam)').fill('2026-11-08T12:00');
  await edit.getByLabel('Lý do nghỉ').fill('Nghỉ ca sáng để giải quyết việc gia đình');
  await expect(wizard.getByRole('button', { name: /Bước 2: Soạn đơn Word/ })).toBeDisabled();
  await wizard.getByRole('button', { name: 'Lưu và tiếp tục', exact: true }).click();
  await expect(wizard.getByRole('region', { name: 'Bước 2: Soạn đơn Word', exact: true })).toBeVisible();
  expect(state.requests.filter(r => r.method === 'PATCH')).toHaveLength(1);
  expect(state.startsAtUtc).toBe('2026-11-08T01:00:00.000Z');
  expect(state.endsAtUtc).toBe('2026-11-08T05:00:00.000Z');
  await expect(wizard.getByRole('region', { name: 'Tài liệu Word' })).toContainText('Cần lưu lại Word');
  const editor = await openEditor(page);
  await editor.getByRole('textbox', { name: 'Nội dung tài liệu' }).click({ position: { x: 180, y: 150 } });
  await page.keyboard.press('Control+End'); await page.keyboard.type(' NOI DUNG DON NGHI RIENG');
  state.uploadFail = true;
  await editor.getByRole('button', { name: 'Lưu và đóng', exact: true }).click();
  await expect(editor.getByRole('alert')).toContainText('Chưa đọc hoặc lưu được Word');
  await expect(editor).toBeVisible();
  expect(state.submitted).toBe(false);
  await expect(editor.getByText('Có thay đổi chưa lưu')).toBeVisible();
  state.uploadFail = false;
  await editor.getByRole('button', { name: 'Lưu nháp Word', exact: true }).click();
  await expect(editor.getByText('Đã lưu nháp, chưa nộp')).toBeVisible();
  await editor.getByRole('textbox', { name: 'Nội dung tài liệu' }).click({ position: { x: 180, y: 150 } });
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' BAN CUOI');
  await editor.getByRole('button', { name: 'Lưu và đóng', exact: true }).click();
  await expect(editor).not.toBeVisible();
  expect(state.submitted).toBe(false);
  await expect(wizard.getByRole('region', { name: 'Tài liệu Word' })).toContainText('Đã lưu');
  await wizard.getByRole('button', { name: 'Tiếp tục', exact: true }).click();
  const review = wizard.getByRole('region', { name: 'Bước 3: Kiểm tra và nộp', exact: true });
  await expect(review).toContainText('Nghỉ theo giờ');
  await expect(review).toContainText('08/11/2026, 08:00 – 12:00');
  await expect(wizard.getByRole('button', { name: /Bước 2: Soạn đơn Word \(đã xong\)/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Nộp cho quản lý', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Nộp cho quản lý', exact: true }).dblclick();
  await expect(page.getByRole('dialog', { name: 'Chi tiết nghỉ phép', exact: true })).toBeVisible();
  await expect(toasts.getByText('Đã gửi yêu cầu nghỉ phép.', { exact: true })).toHaveCount(1);
  await expect(toasts.getByText('Đã lưu thay đổi.', { exact: true })).toHaveCount(0);
  await expect.poll(() => state.submitted).toBe(true);
  const uploaded = await JSZip.loadAsync(state.submittedBytes!);
  expect(await uploaded.file('word/document.xml')!.async('string')).toContain('NOI DUNG DON NGHI RIENG');
  expect(await uploaded.file('word/document.xml')!.async('string')).toContain('BAN CUOI');
  expect(state.requests.filter(r => r.path.endsWith('/submit'))).toHaveLength(1);
  const sent = state.requests.find(r => r.path.endsWith('/submit'))!;
  expect(sent.key).toMatch(/^[a-f\d-]{36}$/);
  expect(sent.body).toEqual({ expectedVersion: state.version, documentRevisionId: state.documentRevisionId, metadataVersion: state.metadataVersion });
  expect(state.requests.some(r => r.method === 'POST' && r.path === '/api/v1/staffing/leaves')).toBe(false);
  await page.getByRole('region', { name: 'Tài liệu đơn' }).getByRole('button', { name: 'Xem đơn', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Đơn nghỉ đã nộp — chỉ xem', exact: true }).getByRole('button', { name: 'Tải về (Word)', exact: true })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Lưu nháp Word', exact: true })).toHaveCount(0);
});

test('Mất response tạo nháp: gửi lại cùng key và body, không tạo nháp thứ hai', async ({ page }) => {
  const state = await mockWorkSchedules(page); state.createTimeout = true;
  await createDraft(page);
  const form = page.getByRole('dialog', { name: 'Tạo đơn xin nghỉ', exact: true });
  await expect(form.getByLabel('Lý do nghỉ')).toBeDisabled();
  await form.getByRole('button', { name: 'Gửi lại cùng yêu cầu', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Nháp đơn xin nghỉ', exact: true })).toBeVisible();
  const calls = state.requests.filter(r => r.method === 'POST' && r.path.endsWith('/leave-drafts'));
  expect(calls).toHaveLength(2); expect(calls[0].key).toBe(calls[1].key); expect(calls[0].body).toEqual(calls[1].body);
  expect(calls[0].body).toMatchObject({ startsAt: '2026-11-06T17:00:00.000Z', endsAt: '2026-11-07T17:00:00.000Z' });
});

test('Nháp sửa ngày trực tiếp: hướng dẫn theo bước, chặn bỏ thay đổi và không tràn mobile', async ({ page }) => {
  await mockWorkSchedules(page);
  await createDraft(page);
  const draft = page.getByRole('dialog', { name: 'Nháp đơn xin nghỉ', exact: true });
  await draft.getByRole('button', { name: /Bước 1: Thông tin nghỉ/ }).click();
  const info = draft.getByRole('region', { name: 'Bước 1: Thông tin nghỉ' });
  // Nghỉ trọn ngày 07/11 (lưu 07/11 00:00 → 08/11 00:00) hiển thị đúng một ngày, không lệch ngày.
  await expect(info.getByLabel('Từ ngày', { exact: true })).toHaveValue('07/11/2026');
  await expect(info.getByLabel('Đến ngày', { exact: true })).toHaveValue('07/11/2026');
  await expect(info.getByText(/Tổng thời gian:/)).toContainText('Tổng thời gian: 1 ngày lịch');
  await info.getByLabel('Đến ngày', { exact: true }).fill('2026-11-08');
  await expect(info.getByText(/Tổng thời gian:/)).toContainText('Tổng thời gian: 2 ngày lịch');
  await expect(draft.getByRole('button', { name: /Bước 2: Soạn đơn Word/ })).toBeDisabled();
  await expect(draft.getByRole('button', { name: 'Nộp cho quản lý' })).toHaveCount(0);
  await draft.getByRole('button', { name: 'Đóng hộp thoại', exact: true }).click();
  const warning = page.getByRole('dialog', { name: 'Bỏ thay đổi chưa lưu?', exact: true });
  await expect(warning).toBeVisible();
  await warning.getByRole('button', { name: 'Tiếp tục chỉnh sửa' }).click();
  await expect(info.getByLabel('Đến ngày', { exact: true })).toHaveValue('08/11/2026');
  await page.screenshot({ path: 'test-results/leave-draft-steps-desktop.png' });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(draft.getByLabel('Từ ngày', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/leave-draft-steps-mobile.png' });
});

test('Word bắt buộc thiếu mẫu: chặn tạo và không chuyển sang nộp văn bản', async ({ page }) => {
  const state = await mockWorkSchedules(page); state.templateConfigured = false;
  await createDraft(page, false);
  await expect(page.getByText('Chưa có mẫu đơn Word. Vui lòng liên hệ quản trị viên.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Tạo nháp Word', exact: true })).toBeDisabled();
  expect(state.requests.filter(r => r.method === 'POST')).toHaveLength(0);
});

test('Nháp lưu trên server mở lại được, xem mẫu chung và xóa có xác nhận', async ({ page }) => {
  const state = await mockWorkSchedules(page); state.draftCreated = true;
  await page.goto('/officer?section=leaves');
  await page.getByRole('button', { name: 'Xem mẫu đơn nghỉ phép', exact: true }).click();
  const template = page.getByRole('dialog', { name: 'Mẫu đơn nghỉ phép đang áp dụng', exact: true });
  await expect(template.getByRole('button', { name: 'Tải về (Word)', exact: true })).toBeEnabled({ timeout: 45000 });
  await template.getByRole('button', { name: 'Đóng hộp thoại', exact: true }).click();
  await page.getByRole('button', { name: 'Tiếp tục soạn đơn', exact: true }).click();
  await page.getByRole('button', { name: 'Xóa nháp', exact: true }).click();
  await page.getByRole('dialog', { name: 'Xóa nháp đơn nghỉ?', exact: true }).getByRole('button', { name: 'Xóa nháp', exact: true }).click();
  await expect.poll(() => state.deleted).toBe(true);
  expect(state.requests.find(r => r.method === 'DELETE')?.path).toContain(ids.draft);
});

test('Chính sách cho phép đơn không Word: chỉ gửi sau khi đọc lại capability', async ({ page }) => {
  const state = await mockWorkSchedules(page); state.wordRequired = false;
  await createDraft(page, false);
  const form = page.getByRole('dialog', { name: 'Tạo đơn xin nghỉ', exact: true });
  await form.getByRole('checkbox', { name: 'Soạn đơn Word trực tiếp' }).uncheck();
  await form.getByRole('button', { name: 'Gửi đơn không kèm Word', exact: true }).click();
  await expect.poll(() => state.submitted).toBe(true);
  expect(state.requests.filter(r => r.method === 'GET' && r.path.endsWith('/capabilities')).length).toBeGreaterThanOrEqual(2);
  expect(state.requests.filter(r => r.method === 'POST' && r.path.endsWith('/leaves'))).toHaveLength(1);
});

const pendingShiftLeave = (state: Awaited<ReturnType<typeof mockWorkSchedules>>, extra: Record<string, unknown> = {}) => ({ id: ids.change, shiftId: ids.shift, officerId: ids.officer, wardCode: 'P01', originalStart: state.slots[0].startsAt, originalEnd: state.slots[0].endsAt, originalVersion: 3, proposedStart: state.slots[0].startsAt, proposedEnd: state.slots[0].endsAt, reason: 'Có việc gia đình buổi sáng', status: 'PENDING', createdAtUtc: '2026-11-06T01:00:00Z', leaveId: null, decidedBy: null, decidedAtUtc: null, decisionReason: null, ...extra });

test('Manager duyệt yêu cầu nghỉ theo ca: xác nhận, đúng ID, ca bị hủy và ghi nhận nghỉ phép', async ({ page }) => {
  const state = await mockWorkSchedules(page, true);
  state.changes.push(pendingShiftLeave(state));
  await page.goto('/manager?section=leaves&view=changes');
  await expect(page.getByRole('button', { name: 'Yêu cầu nghỉ theo ca', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const row = page.getByRole('row', { includeHidden: true }).filter({ hasText: '07/11/2026' });
  await expect(row).toContainText('Cán bộ kiểm thử');
  await expect(row).toContainText('08:00–12:00');
  await expect(page.getByRole('columnheader', { name: 'Số giờ nghỉ', includeHidden: true })).toHaveCount(0);
  await expect(row).not.toContainText('đề xuất');
  await row.getByRole('button', { name: 'Chi tiết', exact: true }).click();
  const detail = page.getByRole('dialog', { name: 'Chi tiết yêu cầu nghỉ theo ca', exact: true });
  await expect(detail.getByRole('button', { name: 'Hủy yêu cầu', exact: true })).toHaveCount(0);
  await detail.getByRole('button', { name: 'Duyệt yêu cầu nghỉ', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Duyệt yêu cầu nghỉ', exact: true });
  await expect(form).toContainText('Ca làm sẽ được hủy sau khi đơn được duyệt.');
  await form.getByLabel('Lý do duyệt').fill('Đồng ý cho nghỉ');
  await form.getByRole('button', { name: 'Duyệt yêu cầu', exact: true }).click();
  await expect(form).not.toBeVisible();
  const requests = state.requests.filter(r => r.method === 'POST');
  expect(requests.map(r => r.path)).toEqual([expect.stringMatching(new RegExp(`/shift-change-requests/${ids.change}/decision$`))]);
  expect(requests[0].body).toEqual({ decision: 'APPROVED', reason: 'Đồng ý cho nghỉ' });
  await expect(row).toContainText('Đã duyệt');
  await expect(detail).toContainText('nghỉ phép đã được ghi nhận');
  await expect(detail.getByRole('button', { name: 'Duyệt yêu cầu nghỉ', exact: true })).toHaveCount(0);
  await detail.getByRole('button', { name: 'Xem đơn nghỉ', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Chi tiết nghỉ phép', exact: true })).toBeVisible();
  expect(state.slots.some(s => s.shiftId === ids.shift)).toBe(false);
});

test('Manager từ chối yêu cầu nghỉ theo ca; bộ lọc trạng thái gửi đúng tham số và về trang 1', async ({ page }) => {
  const state = await mockWorkSchedules(page, true);
  state.changes.push(pendingShiftLeave(state));
  await page.goto('/manager?section=shifts&view=changes');
  await expect(page).toHaveURL(/\?section=leaves&view=changes$/);
  await page.getByRole('button', { name: 'Chi tiết', exact: true }).click();
  const detail = page.getByRole('dialog', { name: 'Chi tiết yêu cầu nghỉ theo ca', exact: true });
  await detail.getByRole('button', { name: 'Từ chối', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Từ chối yêu cầu nghỉ', exact: true });
  await form.getByLabel('Lý do từ chối').fill('Thiếu người trực');
  await form.getByRole('button', { name: 'Từ chối yêu cầu', exact: true }).click();
  await expect(form).not.toBeVisible();
  expect(state.requests.find(r => r.path.endsWith('/decision'))?.body).toEqual({ decision: 'REJECTED', reason: 'Thiếu người trực' });
  await expect(detail.getByText('Ca làm việc được giữ nguyên.')).toBeVisible();
  await detail.getByRole('button', { name: 'Đóng', exact: true }).click();
  expect(state.slots.some(s => s.shiftId === ids.shift)).toBe(true);
  await page.getByRole('combobox', { name: 'Trạng thái yêu cầu', exact: true }).selectOption('CANCELLED');
  await expect(page.getByText('Không có yêu cầu nghỉ theo ca ở trạng thái "Đã hủy".')).toBeVisible();
  expect(state.requests.findLast(r => r.path.endsWith('/shift-change-requests'))?.query).toBe('?page=1&pageSize=100&status=CANCELLED');
  await page.getByRole('combobox', { name: 'Trạng thái yêu cầu', exact: true }).selectOption('');
  // Quay lại "Tất cả": dùng lại kết quả đã tải (không tham số status) và hiện lại yêu cầu.
  await expect(page.getByRole('row').filter({ hasText: '07/11/2026' })).toContainText('Đã từ chối');
  expect(state.requests.filter(r => r.path.endsWith('/shift-change-requests')).some(r => r.query === '?page=1&pageSize=100')).toBe(true);
  await page.getByRole('button', { name: 'Lịch ca làm', exact: true }).click();
  await expect(page).toHaveURL(/\?section=shifts$/);
  const scheduleTabs = page.getByRole('group', { name: 'Chế độ lịch làm việc' });
  await expect(scheduleTabs.getByRole('button')).toHaveText(['Lịch toàn phường', 'Sắp xếp lịch tháng', 'Danh sách ca']);
});

test('Detail trả sai ID không được mở thao tác quyết định', async ({ page }) => {
  const state = await mockWorkSchedules(page, true); state.submitted = true;
  await page.route(`**/api/v1/staffing/leaves/${ids.leave}`, route => authReply(route, { json: { leave: { id: ids.draft, officerId: ids.officer, wardCode: 'P01', startsAtUtc: state.startsAtUtc, endsAtUtc: state.endsAtUtc, reason: state.reason, status: 'PENDING', version: 0 }, hasSubmittedDocx: false, submittedRevisionId: null, sha256: null } }));
  await page.goto('/manager?section=leaves');
  await page.getByRole('button', { name: 'Chi tiết', exact: true }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('Phản hồi không khớp');
  await expect(page.getByRole('button', { name: 'Duyệt', exact: true })).toHaveCount(0);
});

test('Frontdesk xin nghỉ theo ca chỉ với lý do và version ca thật, rồi tự hủy khi đang chờ duyệt', async ({ page }) => {
  const state = await mockWorkSchedules(page);
  state.wordRequired = true; // Không chặn luồng xin nghỉ theo ca (chỉ áp dụng cho đơn nghỉ phép thường).
  await page.goto('/officer?section=shifts&view=month');
  await page.getByRole('button', { name: 'Xác nhận đã xem lịch', exact: true }).click();
  await expect.poll(() => state.requests.some(r => r.path.endsWith('/confirm'))).toBe(true);
  expect(state.requests.find(r => r.path.endsWith('/confirm'))?.body).toEqual({ fingerprint: state.fingerprint });
  await expect(page.getByRole('button', { name: 'Xác nhận đã xem lịch', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: /^Ngày 07\/11\/2026/ }).click();
  await expect(page.getByRole('button', { name: 'Đề nghị đổi giờ ca', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Xin nghỉ theo ca', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Xin nghỉ theo ca', exact: true });
  await expect(dialog.locator('input[type="time"], input[type="date"], input[type="datetime-local"], input[type="file"]')).toHaveCount(0);
  await expect(dialog).toContainText('07/11/2026');
  await expect(dialog).toContainText('08:00');
  await expect(dialog).toContainText('12:00');
  await expect(dialog).not.toContainText('4 giờ');
  await expect(dialog).toContainText('Ca làm sẽ được hủy sau khi đơn được duyệt.');
  await dialog.getByLabel('Lý do xin nghỉ').fill('   ');
  await dialog.getByRole('button', { name: 'Gửi yêu cầu', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('Vui lòng nhập thông tin.');
  expect(state.requests.filter(r => r.method === 'POST' && r.path.endsWith('/shift-change-requests'))).toHaveLength(0);
  await dialog.getByLabel('Lý do xin nghỉ').fill('Có việc gia đình');
  await dialog.getByRole('button', { name: 'Gửi yêu cầu', exact: true }).dblclick();
  await expect(dialog).not.toBeVisible();
  const posts = state.requests.filter(r => r.method === 'POST' && r.path.endsWith('/shift-change-requests'));
  expect(posts).toHaveLength(1);
  expect(posts[0].body).toEqual({ shiftId: ids.shift, expectedVersion: 3, reason: 'Có việc gia đình' });
  expect(state.requests.some(r => r.path.endsWith('/capabilities'))).toBe(false);

  await expect(page.getByRole('button', { name: 'Yêu cầu nghỉ theo ca', exact: true })).toHaveCount(0);
  await page.goto('/officer?section=leaves');
  await page.getByRole('button', { name: 'Yêu cầu nghỉ theo ca', exact: true }).click();
  const card = page.getByRole('row').filter({ hasText: '07/11/2026' });
  await expect(card).toContainText('Có việc gia đình');
  await expect(card).toContainText('Chờ duyệt');
  await card.getByRole('button', { name: 'Chi tiết', exact: true }).click();
  const detail = page.getByRole('dialog', { name: 'Chi tiết yêu cầu nghỉ theo ca', exact: true });
  await expect(detail).toContainText('06/11/2026');
  await expect(detail.getByRole('button', { name: 'Duyệt yêu cầu nghỉ', exact: true })).toHaveCount(0);
  await detail.getByRole('button', { name: 'Hủy yêu cầu', exact: true }).click();
  const cancel = page.getByRole('dialog', { name: 'Hủy yêu cầu nghỉ theo ca', exact: true });
  await expect(cancel).toContainText('Ca làm việc được giữ nguyên.');
  await cancel.getByLabel('Lý do hủy').fill('Không còn nhu cầu xin nghỉ');
  await cancel.getByRole('button', { name: 'Hủy yêu cầu', exact: true }).click();
  await expect(cancel).not.toBeVisible();
  expect(state.requests.find(r => r.path.endsWith('/decision'))?.body).toEqual({ decision: 'CANCELLED', reason: 'Không còn nhu cầu xin nghỉ' });
  await expect(detail).toContainText('Đã hủy');
  await expect(detail.getByRole('button', { name: 'Hủy yêu cầu', exact: true })).toHaveCount(0);
  await expect(detail).toContainText('Ca làm việc được giữ nguyên.');
  await detail.getByRole('button', { name: 'Đóng', exact: true }).click();
  await expect(card).toContainText('Đã hủy');
  expect(state.slots.some(s => s.shiftId === ids.shift)).toBe(true);
});

test('Xin nghỉ theo ca bị 409 schedule.changed: giữ lý do, làm mới dữ liệu và không tự gửi lại', async ({ page }) => {
  const state = await mockWorkSchedules(page);
  await page.goto('/officer?section=shifts&view=month');
  await page.getByRole('button', { name: /^Ngày 07\/11\/2026/ }).click();
  await page.getByRole('button', { name: 'Xin nghỉ theo ca', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Xin nghỉ theo ca', exact: true });
  await dialog.getByLabel('Lý do xin nghỉ').fill('Có việc gia đình');
  const monthReads = state.requests.filter(r => /\/schedules\/2026-11-01$/.test(r.path)).length;
  const send = dialog.getByRole('button', { name: 'Gửi yêu cầu', exact: true });
  await expect(send).toBeEnabled();
  state.changes.push(pendingShiftLeave(state));
  await send.click();
  await expect(dialog.getByRole('alert')).toContainText('Đơn hoặc ca làm đã thay đổi');
  await expect(dialog.getByLabel('Lý do xin nghỉ')).toHaveValue('Có việc gia đình');
  await expect(dialog.getByRole('button', { name: 'Gửi yêu cầu', exact: true })).toBeDisabled();
  await expect.poll(() => state.requests.filter(r => /\/schedules\/2026-11-01$/.test(r.path)).length).toBeGreaterThan(monthReads);
  expect(state.requests.filter(r => r.method === 'POST' && r.path.endsWith('/shift-change-requests'))).toHaveLength(1);
});

test('Cả hai lối xin nghỉ theo ca phát hiện yêu cầu trùng nằm ở trang sau', async ({ page }) => {
  const state = await mockWorkSchedules(page);
  const unrelated = pendingShiftLeave(state, { id: ids.draft, shiftId: ids.monthly });
  await page.route('**/api/v1/staffing/shift-change-requests?*', route => {
    const pageNumber = Number(new URL(route.request().url()).searchParams.get('page'));
    return authReply(route, { json: { items: pageNumber === 1 ? [unrelated] : [pendingShiftLeave(state)], page: pageNumber, pageSize: 1, total: 2 } });
  });
  await page.goto('/officer?section=shifts&view=month');
  await page.getByRole('button', { name: /^Ngày 07\/11\/2026/ }).click();
  await page.getByRole('button', { name: 'Xin nghỉ theo ca', exact: true }).click();
  const direct = page.getByRole('dialog', { name: 'Xin nghỉ theo ca', exact: true });
  await expect(direct.getByRole('alert')).toHaveText('Ca này đã có yêu cầu đang chờ duyệt.');
  await expect(direct.getByRole('button', { name: 'Gửi yêu cầu', exact: true })).toBeDisabled();
  await page.goto('/officer?section=leaves');
  await page.locator('main header').getByRole('button', { name: 'Tạo đơn nghỉ phép' }).click();
  const picker = page.getByRole('dialog', { name: 'Tạo đơn xin nghỉ' });
  await picker.getByRole('radio', { name: 'Nghỉ theo ca', exact: true }).check();
  await picker.getByLabel('Ngày nghỉ', { exact: true }).fill('2026-11-07');
  await expect(picker.getByRole('radio', { name: /Đã có yêu cầu đang chờ duyệt/ })).toBeDisabled();
  expect(state.requests.filter(r => r.method === 'POST' && r.path.endsWith('/shift-change-requests'))).toHaveLength(0);
});

test('Lịch đang mở cập nhật nghỉ phép khi API trả cùng phiên bản lịch', async ({ page }) => {
  const state = await mockWorkSchedules(page);
  let approved = false;
  await page.route('**/api/v1/staffing/schedules/2026-11-01', route => authReply(route, { json: {
    month: '2026-11-01', slots: state.slots, baseFingerprint: state.fingerprint, draft: null, closures: [],
    confirmations: [{ officerId: ids.officer, confirmedAtUtc: null }],
    leaves: approved ? [leaveForStatistics(1, state.startsAtUtc, state.endsAtUtc)] : [],
  } }));
  await page.goto('/officer?section=shifts&view=month');
  const day = page.getByRole('button', { name: /^Ngày 07\/11\/2026/ });
  await expect(day).toBeVisible();
  await expect(page.getByText('Có nghỉ phép', { exact: true })).toHaveCount(0);
  await day.click();
  await page.getByRole('button', { name: 'Xin nghỉ theo ca', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Xin nghỉ theo ca', exact: true });
  await form.getByLabel('Lý do xin nghỉ').fill('Việc gia đình');
  approved = true;
  await form.getByRole('button', { name: 'Gửi yêu cầu', exact: true }).click();
  await expect(form).toHaveCount(0);
  await expect(page.getByText('Có nghỉ phép', { exact: true })).toBeVisible();
});

test('Cán bộ không thấy nút hủy với yêu cầu đã xử lý hoặc của người khác', async ({ page }) => {
  const state = await mockWorkSchedules(page);
  state.changes.push(pendingShiftLeave(state, { status: 'APPROVED', leaveId: ids.leave, decisionReason: 'Đồng ý', decidedAtUtc: '2026-11-06T01:30:00Z' }));
  state.changes.push(pendingShiftLeave(state, { id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', officerId: ids.officer2, createdAtUtc: null }));
  await page.goto('/officer?section=shifts&view=changes');
  await expect(page).toHaveURL(/\?section=leaves&view=changes$/);
  const rows = page.getByRole('region', { name: 'Danh sách yêu cầu nghỉ theo ca' }).locator('tbody tr');
  await expect(rows).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'Hủy yêu cầu', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Duyệt yêu cầu nghỉ', exact: true })).toHaveCount(0);
  await rows.nth(1).getByRole('button', { name: 'Chi tiết', exact: true }).click();
  const detail = page.getByRole('dialog', { name: 'Chi tiết yêu cầu nghỉ theo ca', exact: true });
  await expect(detail).not.toContainText('Gửi lúc');
  await expect(detail.getByRole('button', { name: 'Hủy yêu cầu', exact: true })).toHaveCount(0);
});

test('Yêu cầu theo ca ngày 22/12 hiển thị đơn liên kết đã hủy sau khi làm mới', async ({ page }) => {
  const state = await mockWorkSchedules(page, true);
  const originalStart = '2026-12-22T00:30:00Z';
  const originalEnd = '2026-12-22T04:30:00Z';
  state.changes.push(pendingShiftLeave(state, { originalStart, originalEnd, status: 'APPROVED', leaveId: ids.leave, decisionReason: 'Đồng ý cho nghỉ' }));
  state.startsAtUtc = originalStart;
  state.endsAtUtc = originalEnd;
  state.status = 'APPROVED';
  await page.goto('/manager?section=leaves&view=changes');
  const row = page.getByRole('row').filter({ hasText: '22/12/2026' });
  await expect(row).toContainText('07:30–11:30');
  await expect(row.getByText('Đã duyệt', { exact: true })).toBeVisible();

  state.status = 'CANCELLED';
  await page.getByRole('button', { name: 'Làm mới yêu cầu nghỉ theo ca' }).click();
  await expect(row.getByText('Đơn nghỉ đã hủy', { exact: true })).toBeVisible();
  await row.getByRole('button', { name: 'Chi tiết', exact: true }).click();
  const detail = page.getByRole('dialog', { name: 'Chi tiết yêu cầu nghỉ theo ca', exact: true });
  await expect(detail).toContainText('Đơn nghỉ liên kết đã hủy, không tính vào hạn mức.');
  await expect(detail).not.toContainText('nghỉ phép đã được ghi nhận');
  await expect(detail.getByRole('button', { name: /Hủy yêu cầu|Duyệt yêu cầu nghỉ/ })).toHaveCount(0);
  await detail.getByRole('button', { name: 'Đóng', exact: true }).click();

  await page.route(`**/api/v1/staffing/leaves/${ids.leave}`, route => authReply(route, { status: 404, json: { code: 'staffing.not_found' } }));
  await page.getByRole('button', { name: 'Làm mới yêu cầu nghỉ theo ca' }).click();
  await expect(row.getByText('Chưa xác minh đơn nghỉ', { exact: true })).toBeVisible();
  await row.getByRole('button', { name: 'Chi tiết', exact: true }).click();
  await expect(detail).not.toContainText('nghỉ phép đã được ghi nhận');
});

test('Xác nhận đã xem ẩn sau tải lại, hiện lại khi lịch cá nhân thay đổi', async ({ page }) => {
  const state = await mockWorkSchedules(page);
  await page.goto('/officer?section=shifts&view=month');
  const confirm = page.getByRole('button', { name: 'Xác nhận đã xem lịch', exact: true });
  await confirm.click();
  await expect(confirm).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('button', { name: /^Ngày 07\/11\/2026/ })).toBeVisible();
  await expect(confirm).toHaveCount(0);
  state.fingerprint = 'B'.repeat(64);
  state.slots[0].startsAt = '2026-11-07T02:00:00Z';
  await page.evaluate(async () => {
    const { queryClient } = await import('/src/lib/queryClient.ts');
    await queryClient.invalidateQueries({ queryKey: ['staffing'] });
  });
  await expect(page.getByRole('button', { name: /^Ngày 07\/11\/2026/ })).toContainText('09:00');
  await expect(confirm).toBeVisible();
  await confirm.click();
  await expect(confirm).toHaveCount(0);
  expect(state.requests.filter(r => r.path.endsWith('/confirm')).map(r => r.body)).toEqual([
    { fingerprint: 'A'.repeat(64) }, { fingerprint: 'B'.repeat(64) },
  ]);
});

test('Xác nhận đã xem thất bại vẫn giữ nút để kiểm tra lại lịch', async ({ page }) => {
  const state = await mockWorkSchedules(page); state.conflict = true;
  await page.goto('/officer?section=shifts&view=month');
  const confirm = page.getByRole('button', { name: 'Xác nhận đã xem lịch', exact: true });
  await confirm.click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(confirm).toBeVisible();
  expect(Object.keys(state.receipts)).toHaveLength(0);
  expect(state.requests.filter(r => r.path.endsWith('/confirm'))).toHaveLength(1);
});

test('Manager đọc detail mới nhất, ca ảnh hưởng và quyết định nghỉ', async ({ page }) => {
  const state = await mockWorkSchedules(page, true); state.submitted = true;
  await page.goto('/manager?section=leaves');
  await expect(page.getByRole('rowheader', { name: 'Cán bộ kiểm thử', exact: true })).toBeVisible();
  await expect(page.getByRole('rowheader', { name: ids.officer, exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Chi tiết', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Ca bị ảnh hưởng', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Hồ sơ cần bàn giao', exact: true })).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Chi tiết nghỉ phép', exact: true })).toContainText('Cán bộ kiểm thử');
  await page.getByRole('button', { name: 'Duyệt', exact: true }).click();
  const decide = page.getByRole('dialog', { name: 'Duyệt đơn nghỉ phép', exact: true });
  await decide.getByLabel('Lý do quyết định').fill('Đồng ý theo kế hoạch nhân sự');
  await decide.getByRole('button', { name: 'Xác nhận duyệt', exact: true }).click();
  await expect.poll(() => state.status).toBe('APPROVED');
  expect(state.requests.filter(r => r.path === `/api/v1/staffing/leaves/${ids.leave}` && r.method === 'GET').length).toBeGreaterThanOrEqual(2);
  expect(state.requests.some(r => /assignments/.test(r.path) && r.method === 'POST')).toBe(false);
});

test('Tên cán bộ tải lỗi có thể thử lại, không hiển thị GUID thay tên', async ({ page }) => {
  const state = await mockWorkSchedules(page, true); state.submitted = true;
  let fail = true;
  await page.route('**/api/v1/manager/officers?*', async route => {
    if (fail) return authReply(route, { status: 503, json: { title: 'Danh sách nhân sự chưa sẵn sàng.' } });
    return route.fallback();
  });
  await page.goto('/manager?section=leaves');
  await expect(page.getByText('Chưa tải được tên cán bộ. Bấm Làm mới để thử lại.', { exact: true })).toBeVisible();
  await expect(page.getByRole('rowheader', { name: 'Chưa tìm thấy tên cán bộ', exact: true })).toBeVisible();
  await expect(page.getByRole('rowheader', { name: ids.officer, exact: true })).toHaveCount(0);
  fail = false;
  await page.getByRole('button', { name: 'Làm mới', exact: true }).click();
  await expect(page.getByRole('rowheader', { name: 'Cán bộ kiểm thử', exact: true })).toBeVisible();
});

test('Thông báo staffing mở đúng danh sách; lịch Frontdesk có tab Lịch tháng và Danh sách ca như Manager', async ({ page }) => {
  await mockWorkSchedules(page);
  await page.goto('/officer?section=shifts&view=month');
  await expect(page.getByRole('button', { name: /^Ngày 07\/11\/2026/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Mẫu lịch tuần', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Công bố nháp', exact: true })).toHaveCount(0);
  const modes = page.getByRole('group', { name: 'Chế độ lịch làm việc' });
  await expect(modes.getByRole('button', { name: 'Lịch tháng', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(modes.getByRole('button', { name: 'Lịch toàn phường', exact: true })).toHaveCount(0);
  await page.goto('/officer?section=shifts&view=list');
  await expect(page.getByRole('button', { name: 'Danh sách ca', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('region', { name: 'Danh sách ca trong tháng' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Yêu cầu nghỉ theo ca', exact: true })).toHaveCount(0);
  await page.goto('/officer?section=leaves&view=changes');
  await expect(page.getByRole('button', { name: 'Yêu cầu nghỉ theo ca', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Lịch ca làm', exact: true }).click();
  await expect(page).toHaveURL(/\?section=shifts$/);
  await expect(page.getByRole('button', { name: /^Ngày 07\/11\/2026/ })).toBeVisible();
  const urls = await page.evaluate(async () => {
    // Exercise the same resolver used by the bell and toast, with the actual v3 payload shape.
    const { resolveNotificationUrl } = await import('/src/lib/api/notifications.ts');
    const common = { type: 'SYSTEM_ALERT', title: 'Cập nhật lịch và nghỉ phép', actionUrl: null, applicationId: null };
    return [resolveNotificationUrl({ ...common, content: 'Có đơn nghỉ mới cần xem xét.' }, ['MANAGER']), resolveNotificationUrl({ ...common, content: 'Đề nghị đổi giờ ca đã có kết quả.' }, ['FRONT_DESK_OFFICER']), resolveNotificationUrl({ ...common, content: 'Lịch trực của bạn đã thay đổi.' }, ['FRONT_DESK_OFFICER']),
      resolveNotificationUrl({ ...common, content: 'Có đơn xin nghỉ theo ca cần xem xét.' }, ['MANAGER']), resolveNotificationUrl({ ...common, content: 'Đơn xin nghỉ theo ca đã có kết quả.' }, ['FRONT_DESK_OFFICER'])];
  });
  expect(urls).toEqual(['/manager?section=leaves', '/officer?section=leaves&view=changes', '/officer?section=shifts&view=month', '/manager?section=leaves&view=changes', '/officer?section=leaves&view=changes']);
});

test('Quản lý: Duyệt nghỉ phép mở yêu cầu nghỉ theo ca từ tab sau hạn mức', async ({ page }) => {
  const state = await mockWorkSchedules(page, true);
  state.changes.push(pendingShiftLeave(state), ...Array.from({ length: 11 }, (_, i) => pendingShiftLeave(state, {
    id: `eeeeeeee-eeee-4eee-8eee-${i.toString().padStart(12, '0')}`, status: 'REJECTED',
    officerId: i === 0 ? ids.officer2 : ids.officer, createdAtUtc: '2026-11-06T02:00:00Z',
  })));
  await page.goto('/manager?section=leaves');
  const tabs = page.getByRole('group', { name: 'Chế độ nghỉ phép' });
  await expect(tabs.getByRole('button')).toHaveText(['Đơn nghỉ phép', 'Thống kê nghỉ phép', 'Hạn mức nghỉ phép', 'Yêu cầu nghỉ theo ca']);
  await expect(tabs.getByRole('button', { name: 'Đơn nghỉ phép', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => state.requests.some(request => request.path.endsWith('/leaves'))).toBe(true);
  expect(state.requests.some(request => request.path.endsWith('/shift-change-requests'))).toBe(false);
  await page.setViewportSize({ width: 390, height: 900 });
  const changes = tabs.getByRole('button', { name: 'Yêu cầu nghỉ theo ca', exact: true });
  await changes.click();
  await expect(changes).toHaveAttribute('aria-pressed', 'true');
  const rows = page.getByRole('table', { name: 'Yêu cầu nghỉ theo ca của cán bộ' }).locator('tbody tr');
  await expect(rows).toHaveCount(10);
  await expect(rows.first()).toContainText('Chờ duyệt');
  await page.getByRole('button', { name: 'Trang sau' }).click();
  await expect(rows).toHaveCount(2);
  await page.getByRole('searchbox', { name: 'Tìm theo tên cán bộ' }).fill('thu hai');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Cán bộ thứ hai');
  await page.getByLabel('Từ ngày', { exact: true }).fill('2026-11-08');
  await expect(rows).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('Đơn ngoài phạm vi: lỗi 403 không mở Word, tác động hoặc quyết định', async ({ page }) => {
  const state = await mockWorkSchedules(page, true); state.submitted = true;
  await page.route(`**/api/v1/staffing/leaves/${ids.leave}`, route => authReply(route, { status: 403, json: { code: 'staffing.forbidden' } }));
  await page.goto('/manager?section=leaves');
  await page.getByRole('button', { name: 'Chi tiết', exact: true }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('Bạn không có quyền');
  await expect(page.getByRole('button', { name: 'Duyệt', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Xem đơn', exact: true })).toHaveCount(0);
  expect(state.requests.some(r => r.path.endsWith('/shift-impact'))).toBe(false);
});

test('Manager lọc bảng đơn theo tên và trạng thái, ưu tiên đang chờ và phân trang 10 đơn', async ({ page }) => {
  await mockWorkSchedules(page, true);
  await page.route('**/api/v1/staffing/leaves?*', route => authReply(route, { json: Array.from({ length: 12 }, (_, index) => ({
    id: `eeeeeeee-eeee-4eee-8eee-${String(index).padStart(12, '0')}`,
    officerId: index === 10 ? ids.officer2 : ids.officer, wardCode: 'P01', status: index >= 10 ? 'PENDING' : 'APPROVED',
    startsAtUtc: '2026-11-23T00:30:00Z', endsAtUtc: '2026-11-23T04:30:00Z', reason: `Lý do ${index}`,
    version: 1, createdAtUtc: `2026-11-${String(index + 10).padStart(2, '0')}T00:00:00Z`,
  })) }));
  await page.goto('/manager?section=leaves');
  const rows = page.getByRole('table', { name: 'Đơn nghỉ phép của cán bộ' }).locator('tbody tr');
  await expect(rows).toHaveCount(10);
  await expect(rows.first()).toContainText('Lý do 11');
  await expect(rows.nth(1)).toContainText('Lý do 10');
  await page.getByRole('button', { name: 'Trang sau' }).click();
  await expect(rows).toHaveCount(2);
  await page.getByRole('searchbox', { name: 'Tìm theo tên cán bộ' }).fill('can bo thu hai');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Cán bộ thứ hai');
  await page.getByRole('combobox', { name: 'Trạng thái đơn' }).selectOption('APPROVED');
  await expect(page.getByText('Không có đơn khớp bộ lọc.')).toBeVisible();
});

const statTotals = (n: number) => ({ totalRequests: n, approvedRequests: n, pendingRequests: 0, rejectedRequests: 0, cancelledRequests: 0, approvedDays: n, approvedHours: n * 4.5 });
const yearlyStatistics = (query: URLSearchParams) => ({ json: {
  year: Number(query.get('year')), month: query.get('month') ? Number(query.get('month')) : null, wardCode: 'P01', totals: statTotals(3),
  byOfficer: [{ officerId: ids.officer, fullName: 'Cán bộ kiểm thử', ...statTotals(2) }, { officerId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', fullName: null, ...statTotals(1) }],
  monthlyBreakdown: query.get('month') ? [] : Array.from({ length: 12 }, (_, i) => ({ month: 12 - i, ...statTotals(i === 0 ? 3 : 0) })),
} });

test('Thống kê nghỉ phép Manager: cả năm có biểu đồ 12 tháng, theo tháng không có biểu đồ, lọc cán bộ', async ({ page }) => {
  const state = await mockWorkSchedules(page, true);
  state.statistics = yearlyStatistics;
  await page.route('**/api/v1/staffing/leaves?*', route => authReply(route, {
    json: [leaveForStatistics(1, '2026-11-09T00:30:00Z', '2026-11-09T04:30:00Z')],
  }));
  await page.goto('/manager?section=leaves&view=statistics');
  await expect(page.getByRole('button', { name: 'Thống kê nghỉ phép', exact: true })).toHaveAttribute('aria-pressed', 'true', { timeout: 15000 });
  const stats = () => state.requests.filter(r => r.path.endsWith('/leaves/statistics')).map(r => r.query);
  await expect.poll(stats).toContain('?year=2026&month=11');
  const summary = page.getByRole('region', { name: 'Tổng hợp nghỉ phép tháng 11/2026' });
  await expect(summary.getByText('Ngày nghỉ đã duyệt', { exact: true })).toBeVisible();
  await expect(summary.getByText('Giờ nghỉ đã duyệt', { exact: true })).toHaveCount(0);
  await expect(summary.getByText('Đang chờ duyệt', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('img', { name: /Biểu đồ cột/ })).toHaveCount(0);
  await expect(page.getByRole('table', { name: /Thống kê nghỉ phép theo cán bộ/ })).toHaveCount(0);
  const table = page.getByRole('table', { name: 'Danh sách ngày nghỉ' });
  await expect(table.getByRole('columnheader', { name: 'Cán bộ', exact: true })).toBeVisible();
  await expect(table).toContainText('Cán bộ kiểm thử');
  await page.getByRole('combobox', { name: 'Kỳ thống kê', exact: true }).selectOption('');
  await expect.poll(stats).toContain('?year=2026');
  await expect(page.getByRole('img', { name: /Biểu đồ cột ngày nghỉ đã duyệt từ tháng 1 đến tháng 12 năm 2026/ })).toBeVisible();
  await page.getByText('Xem bảng dữ liệu').click();
  const monthly = page.getByRole('table', { name: 'Thống kê nghỉ phép theo tháng năm 2026' });
  await expect(monthly.getByRole('row')).toHaveCount(13);
  await expect(monthly.getByRole('row').nth(1)).toContainText('Tháng 1');
  await pickOfficer(page.getByRole('combobox', { name: 'Cán bộ', exact: true }), 'Cán bộ thứ hai');
  await expect.poll(stats).toContain(`?year=2026&officerId=${ids.officer2}`);
  await expect(page.getByRole('table', { name: /theo cán bộ/ })).toHaveCount(0);
  expect(stats().some(q => /month=(0|null|all)|officerId=&|month=&/.test(q))).toBe(false);
});

test('Thống kê nghỉ phép cán bộ: không có chọn cán bộ, không gửi officerId; lỗi 503 không hiện số 0', async ({ page }) => {
  const state = await mockWorkSchedules(page);
  let unavailable = true;
  state.statistics = query => unavailable ? { status: 503, json: { code: 'staffing.iam_unavailable', title: 'IAM' } } : yearlyStatistics(query);
  await page.route('**/api/v1/staffing/leaves?*', route => {
    const from = new URL(route.request().url()).searchParams.get('from')!;
    const year = from.startsWith('2024') || from.startsWith('2025') ? '2025' : '2026';
    return authReply(route, { json: [leaveForStatistics(1, `${year}-11-09T00:30:00Z`, `${year}-11-09T04:30:00Z`)] });
  });
  await page.goto('/officer?section=leaves&view=statistics');
  const sidebar = page.getByRole('complementary', { name: 'Thanh điều hướng Cán bộ Một cửa' });
  const statsItem = sidebar.getByRole('button', { name: 'Thống kê nghỉ phép', exact: true });
  await expect(statsItem).toHaveAttribute('aria-current', 'page');
  await expect(sidebar.getByRole('button', { name: 'Lịch ngày nghỉ', exact: true }).locator('xpath=following-sibling::*[1]')).toHaveText('Thống kê nghỉ phép');
  await expect(page.getByRole('heading', { name: 'Thống kê nghỉ phép', level: 1 })).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('Tạm thời không thể tải dữ liệu cán bộ. Vui lòng thử lại.', { timeout: 15000 });
  await expect(page.getByText('Tổng số yêu cầu', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('combobox', { name: 'Cán bộ', exact: true })).toHaveCount(0);
  unavailable = false;
  await page.getByRole('button', { name: /Thử lại/ }).click();
  const summary = page.getByRole('region', { name: 'Tổng hợp nghỉ phép tháng 11/2026' });
  for (const label of ['Đơn đã duyệt', 'Ngày nghỉ đã duyệt']) {
    await expect(summary.getByText(label, { exact: true })).toBeVisible();
  }
  for (const label of ['Tổng số yêu cầu', 'Đang chờ duyệt', 'Đã từ chối', 'Đã hủy']) {
    await expect(summary.getByText(label, { exact: true })).toHaveCount(0);
  }
  const days = page.getByRole('region', { name: 'Danh sách ngày nghỉ' });
  await expect(days.getByRole('table', { name: 'Danh sách ngày nghỉ' }).locator('tbody tr')).toContainText('09/11/2026');
  await expect(days.getByRole('heading', { name: 'Danh sách ngày nghỉ' }).locator('..')).toHaveClass('sr-only');
  await expect(days.getByText('1 ngày nghỉ', { exact: true })).toHaveCount(0);
  await expect(days.getByText('Chi tiết nghỉ phép đã duyệt trong tháng 11/2026.', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('table', { name: /theo cán bộ/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Tạo đơn nghỉ phép', exact: true })).toHaveCount(0);
  await expect(page.getByRole('img', { name: /Biểu đồ cột/ })).toHaveCount(0);
  await page.getByRole('combobox', { name: 'Kỳ thống kê' }).selectOption('');
  await expect(page.getByRole('img', { name: /Biểu đồ cột/ })).toBeVisible();
  await page.getByRole('combobox', { name: 'Năm', exact: true }).selectOption('2025');
  await expect(page.getByRole('img', { name: /Biểu đồ cột.*năm 2025/ })).toBeVisible();
  await page.setViewportSize({ width: 320, height: 900 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(state.requests.filter(r => r.path.endsWith('/leaves/statistics')).every(r => !r.query.includes('officerId'))).toBe(true);
  const openSidebar = page.getByRole('button', { name: 'Mở menu điều hướng cán bộ' });
  await openSidebar.click();
  await sidebar.getByRole('button', { name: 'Nghỉ phép cá nhân', exact: true }).click();
  await expect(page).toHaveURL(/\?section=leaves$/);
  await expect(page.locator('main header').getByRole('button', { name: 'Tạo đơn nghỉ phép', exact: true })).toBeVisible();
  await expect(page.getByRole('main').getByRole('button', { name: 'Thống kê nghỉ phép', exact: true })).toHaveCount(0);
  await openSidebar.click();
  await statsItem.click();
  await expect(page).toHaveURL(/\?section=leave-statistics$/);
  await expect(page.getByRole('heading', { name: 'Thống kê nghỉ phép', level: 1 })).toBeVisible();
});

const leaveForStatistics = (number: number, startsAtUtc: string, endsAtUtc: string, officerId = ids.officer, status = 'APPROVED') => ({
  id: `eeeeeeee-eeee-4eee-8eee-${String(number).padStart(12, '0')}`,
  officerId, wardCode: 'P01', startsAtUtc, endsAtUtc, status, reason: 'Nghỉ phép', version: 1,
});

test('Thống kê đối soát nghỉ theo ca bằng leaveId, không hiện số giờ và đọc hết các trang', async ({ page }) => {
  const state = await mockWorkSchedules(page);
  state.statistics = query => ({ json: {
    ...yearlyStatistics(query).json,
    totals: { ...statTotals(7), approvedDays: 5, approvedHours: 84 },
  } });
  const shiftLeaves = [11, 22, 23, 25].map(day => leaveForStatistics(day, `2026-11-${day}T00:30:00Z`, `2026-11-${day}T04:30:00Z`));
  const wholeDays = [28, 29, 30].map(day => leaveForStatistics(day, `2026-11-${day - 1}T17:00:00Z`, `2026-11-${day}T17:00:00Z`));
  const shifts = shiftLeaves.map((leave, i) => ({
    ...leave, id: leaveForStatistics(100 + i, '', '').id, cancelledAtUtc: '2026-11-06T02:00:00Z',
  }));
  const requests = shiftLeaves.map((leave, i) => ({
    id: leaveForStatistics(200 + i, '', '').id, shiftId: shifts[i].id, officerId: ids.officer, wardCode: 'P01',
    originalStart: leave.startsAtUtc, originalEnd: leave.endsAtUtc, proposedStart: leave.startsAtUtc, proposedEnd: leave.endsAtUtc,
    originalVersion: 1, reason: 'Nghỉ', status: 'APPROVED', leaveId: leave.id, decidedBy: null, decidedAtUtc: null, decisionReason: null,
  }));
  const cancelled = leaveForStatistics(26, '2026-11-26T00:30:00Z', '2026-11-26T04:30:00Z', ids.officer, 'CANCELLED');
  const cancelledRequest = { ...requests[0], id: leaveForStatistics(204, '', '').id, shiftId: leaveForStatistics(104, '', '').id,
    leaveId: cancelled.id, originalStart: cancelled.startsAtUtc, originalEnd: cancelled.endsAtUtc };
  const oldRequests = Array.from({ length: 96 }, (_, index) => ({ ...requests[0],
    id: leaveForStatistics(300 + index, '', '').id, shiftId: leaveForStatistics(400 + index, '', '').id, leaveId: leaveForStatistics(500 + index, '', '').id,
    originalStart: '2026-10-10T00:30:00Z', originalEnd: '2026-10-10T04:30:00Z',
  }));
  await page.route('**/api/v1/staffing/shift-change-requests?*', route => {
    const params = new URL(route.request().url()).searchParams;
    const current = Number(params.get('page'));
    expect(params.get('status')).toBe('APPROVED');
    return authReply(route, { json: { items: current === 1 ? [...oldRequests, requests[0], requests[2], requests[3], cancelledRequest] : [requests[1]], page: current, pageSize: 100, total: 101 } });
  });
  await page.route('**/api/v1/staffing/leaves?*', route => authReply(route, { json: [...wholeDays, shiftLeaves[0], shiftLeaves[2], shiftLeaves[3], cancelled] }));
  await page.route(`**/api/v1/staffing/leaves/${shiftLeaves[1].id}`, route => authReply(route, { json: {
    leave: shiftLeaves[1], hasSubmittedDocx: false, submittedRevisionId: null, sha256: null,
  } }));
  await page.route('**/api/v1/staffing/shifts?*', route => {
    const workDays = [11, 22, 23, 25, 28, 29, 30];
    const afternoon = workDays.map(day => leaveForStatistics(600 + day, `2026-11-${day}T06:00:00Z`, `2026-11-${day}T${day === 30 ? '08' : '10'}:00:00Z`));
    const morning = [28, 29, 30].map(day => leaveForStatistics(700 + day, `2026-11-${day}T00:30:00Z`, `2026-11-${day}T04:30:00Z`));
    return authReply(route, { json: [...shifts, ...morning, ...afternoon] });
  });
  await page.goto('/officer?section=leave-statistics');
  const cards = page.getByRole('region', { name: 'Tổng hợp nghỉ phép tháng 11/2026' });
  await expect(cards.getByText('7', { exact: true })).toBeVisible();
  await expect(cards.getByText('5', { exact: true })).toBeVisible();
  await expect(cards.getByText('84', { exact: true })).toHaveCount(0);
  const table = page.getByRole('table', { name: 'Danh sách ngày nghỉ' });
  await expect(table.locator('tbody tr')).toHaveCount(7);
  await expect(table.getByRole('row', { name: /22\/11\/2026/ })).toContainText('07:30 – 11:30');
  await expect(table.getByRole('row', { name: /30\/11\/2026/ })).toContainText('13:00 – 15:00');
  await expect(table.getByRole('columnheader', { name: 'Số giờ nghỉ' })).toHaveCount(0);
  await expect(table.getByRole('row', { name: /26\/11\/2026/ })).toHaveCount(0);
  await expect(page.getByText('1 yêu cầu nghỉ theo ca đã duyệt có đơn nghỉ liên kết đã hủy.')).toBeVisible();
  await expect(page.getByText('5 ngày nghỉ', { exact: true })).toBeVisible();
});

test('Danh sách ngày nghỉ tách ngày qua ranh giới quý, gộp ca, phân trang và lọc cán bộ', async ({ page }) => {
  const state = await mockWorkSchedules(page, true);
  state.statistics = query => ({ json: { ...yearlyStatistics(query).json, totals: { ...statTotals(3), approvedDays: query.get('officerId') ? 1 : query.get('month') ? 2 : 13 } } });
  const longLeave = leaveForStatistics(1, '2026-09-29T17:00:00Z', '2026-10-10T17:00:00Z');
  const morning = leaveForStatistics(2, '2026-11-09T00:30:00Z', '2026-11-09T04:30:00Z');
  const afternoon = leaveForStatistics(3, '2026-11-09T06:00:00Z', '2026-11-09T10:00:00Z');
  const otherOfficer = leaveForStatistics(4, '2026-11-10T00:30:00', '2026-11-10T04:30:00', ids.officer2);
  const pending = leaveForStatistics(5, '2026-11-11T00:30:00Z', '2026-11-11T04:30:00Z', ids.officer, 'PENDING');
  await page.route('**/api/v1/staffing/shifts?*', route => authReply(route, { json: [morning, afternoon, otherOfficer] }));
  const ranges: [string, string][] = [];
  await page.route('**/api/v1/staffing/leaves?*', route => {
    const params = new URL(route.request().url()).searchParams;
    const from = params.get('from')!, to = params.get('to')!;
    ranges.push([from, to]);
    return authReply(route, { json: [longLeave, morning, afternoon, otherOfficer, pending].filter(leave =>
      Date.parse(leave.startsAtUtc.length === 19 ? leave.startsAtUtc + 'Z' : leave.startsAtUtc) < Date.parse(to) &&
      Date.parse(leave.endsAtUtc.length === 19 ? leave.endsAtUtc + 'Z' : leave.endsAtUtc) > Date.parse(from)) });
  });
  await page.goto('/manager?section=leaves&view=statistics');
  const section = page.getByRole('region', { name: 'Danh sách ngày nghỉ' });
  const table = section.getByRole('table');
  const rows = table.locator('tbody tr');
  await expect(rows).toHaveCount(2);
  await expect(section.getByText('2 ngày nghỉ theo cán bộ', { exact: true })).toBeVisible();
  await expect(rows.first()).toContainText('10/11/2026');
  await expect(rows.first()).toContainText('Thứ Ba');
  await expect(rows.first()).toContainText('Ca sáng');
  await expect(rows.first()).toContainText('07:30 – 11:30');
  await expect(rows.first()).toContainText('Đã duyệt');
  await expect(rows.nth(1)).toContainText('Cả ngày');
  await expect(rows.nth(1)).toContainText('13:00 – 17:00');
  await expect(section.getByText('2 ngày nghỉ', { exact: true })).toBeVisible();
  await page.getByRole('combobox', { name: 'Kỳ thống kê' }).selectOption('');
  await expect(rows).toHaveCount(10);
  await expect(section.getByText('13 ngày nghỉ', { exact: true })).toBeVisible();
  expect(ranges.slice(-4).sort((a, b) => a[0].localeCompare(b[0]))).toEqual([
    ['2025-12-31T17:00:00.000Z', '2026-03-31T17:00:00.000Z'],
    ['2026-03-31T17:00:00.000Z', '2026-06-30T17:00:00.000Z'],
    ['2026-06-30T17:00:00.000Z', '2026-09-30T17:00:00.000Z'],
    ['2026-09-30T17:00:00.000Z', '2026-12-31T17:00:00.000Z'],
  ]);
  await section.getByRole('button', { name: 'Trang sau' }).click();
  await expect(rows).toHaveCount(3);
  await expect(rows.last()).toContainText('30/09/2026');
  await expect(section.getByText('13 ngày nghỉ', { exact: true })).toBeVisible();
  await pickOfficer(page.getByRole('combobox', { name: 'Cán bộ' }), 'Cán bộ thứ hai');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('10/11/2026');
  await expect(section.getByText('1 ngày nghỉ', { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 320, height: 900 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(rows.first()).toContainText('Đã duyệt');
  await page.getByRole('combobox', { name: 'Năm', exact: true }).selectOption('2025');
  await expect(section.getByText('Chưa có ngày nghỉ đã duyệt trong kỳ này.')).toBeVisible();
});

test('Danh sách ngày nghỉ có trạng thái tải và thử lại, giữ số đơn và số ngày khi API chi tiết lỗi', async ({ page }) => {
  const state = await mockWorkSchedules(page);
  state.statistics = yearlyStatistics;
  let releaseRequest!: () => void;
  const pending = new Promise<void>(resolve => { releaseRequest = resolve; });
  await page.route('**/api/v1/staffing/leaves?*', route => authReply(route, { json: [] }));
  // Playwright xét route đăng ký sau trước.
  await page.route('**/api/v1/staffing/leaves?*', async route => {
    await pending;
    return authReply(route, { status: 503, json: { code: 'staffing.iam_unavailable' } });
  }, { times: 1 });
  await page.goto('/officer?section=leave-statistics');
  const section = page.getByRole('region', { name: 'Danh sách ngày nghỉ' });
  try {
    await expect(section.getByRole('status')).toContainText('Đang tải dữ liệu');
    await expect(section.getByRole('table')).toHaveCount(0);
  } finally {
    releaseRequest();
  }
  await expect(section.getByRole('alert')).toBeVisible();
  const summary = page.getByRole('region', { name: /Tổng hợp nghỉ phép/ });
  await expect(summary.getByText('—', { exact: true })).toHaveCount(0);
  await section.getByRole('button', { name: 'Thử lại' }).click();
  await expect(section.getByText('Chưa có ngày nghỉ đã duyệt trong kỳ này.')).toBeVisible();
  await expect(summary.getByText('—', { exact: true })).toHaveCount(0);
});

// Lịch mặc định 07/12/2026: ca sáng 07:30–11:30 và ca chiều 13:00–17:00 là hai bản ghi riêng → xin nghỉ/duyệt từng ca.
const morningId = 'eeeeeeee-eeee-4eee-8eee-000000000001', afternoonId = 'eeeeeeee-eeee-4eee-8eee-000000000002';
const defaultDay = (officerId: string) => [
  { shiftId: morningId, officerId, startsAt: '2026-11-09T00:30:00.000Z', endsAt: '2026-11-09T04:30:00.000Z', shiftVersion: 1 },
  { shiftId: afternoonId, officerId, startsAt: '2026-11-09T06:00:00.000Z', endsAt: '2026-11-09T10:00:00.000Z', shiftVersion: 2 },
];

test('Cán bộ xin nghỉ riêng ca sáng hoặc ca chiều của ngày lịch mặc định, gửi đúng shiftId/version từng ca', async ({ page }) => {
  const state = await mockWorkSchedules(page);
  state.slots = defaultDay(ids.officer);
  await page.goto('/officer?section=shifts&view=month');
  await page.getByRole('button', { name: /^Ngày 09\/11\/2026/ }).click();
  const requestButtons = page.getByRole('button', { name: 'Xin nghỉ theo ca', exact: true });
  await expect(requestButtons).toHaveCount(2);
  for (const [i, [shiftId, version, start, end]] of ([[morningId, 1, '07:30', '11:30'], [afternoonId, 2, '13:00', '17:00']] as const).entries()) {
    await page.getByRole('button', { name: 'Xin nghỉ theo ca', exact: true }).nth(i).click();
    const dialog = page.getByRole('dialog', { name: 'Xin nghỉ theo ca', exact: true });
    await expect(dialog).toContainText(start);
    await expect(dialog).toContainText(end);
    await expect(dialog).not.toContainText('4 giờ');
    await dialog.getByLabel('Lý do xin nghỉ').fill(`Nghỉ ca ${i ? 'chiều' : 'sáng'}`);
    await dialog.getByRole('button', { name: 'Gửi yêu cầu', exact: true }).click();
    await expect(dialog).not.toBeVisible();
    const posts = state.requests.filter(r => r.method === 'POST' && r.path.endsWith('/shift-change-requests'));
    expect(posts.at(-1)?.body).toEqual({ shiftId, expectedVersion: version, reason: `Nghỉ ca ${i ? 'chiều' : 'sáng'}` });
  }
});

test('Manager duyệt nghỉ ca sáng: chỉ ca sáng bị hủy, ca chiều cùng ngày giữ nguyên', async ({ page }) => {
  const state = await mockWorkSchedules(page, true);
  state.slots = defaultDay(ids.officer);
  state.changes.push(pendingShiftLeave(state, { shiftId: morningId, originalVersion: 1, reason: 'Nghỉ ca sáng' }));
  await page.goto('/manager?section=shifts&view=changes');
  const card = page.getByRole('row', { includeHidden: true }).filter({ hasText: '09/11/2026' });
  await expect(card).toContainText('07:30–11:30');
  await card.getByRole('button', { name: 'Chi tiết', exact: true }).click();
  await page.getByRole('dialog', { name: 'Chi tiết yêu cầu nghỉ theo ca', exact: true }).getByRole('button', { name: 'Duyệt yêu cầu nghỉ', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Duyệt yêu cầu nghỉ', exact: true });
  await form.getByLabel('Lý do duyệt').fill('Đồng ý');
  await form.getByRole('button', { name: 'Duyệt yêu cầu', exact: true }).click();
  await expect(form).not.toBeVisible();
  await expect(card).toContainText('Đã duyệt');
  expect(state.slots.map(s => s.shiftId)).toEqual([afternoonId]);
});

// Modal Tạo đơn xin nghỉ: hình thức "Nghỉ theo ca" dùng shift-change-requests, chọn ca thực tế, không Word.
test('Tạo đơn xin nghỉ: nghỉ theo ca chọn ca thực tế trong ngày, chặn ca đang chờ duyệt, gửi đúng payload rồi theo dõi được', async ({ page }) => {
  const state = await mockWorkSchedules(page);
  state.wordRequired = true; // Không áp dụng cho nghỉ theo ca.
  state.slots = defaultDay(ids.officer);
  state.changes.push(pendingShiftLeave(state, { id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', shiftId: afternoonId, originalStart: state.slots[1].startsAt, originalEnd: state.slots[1].endsAt, originalVersion: 2, reason: 'Nghỉ ca chiều' }));
  await page.goto('/officer?section=leaves');
  await page.locator('main header').getByRole('button', { name: 'Tạo đơn nghỉ phép', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Tạo đơn xin nghỉ', exact: true });
  const kinds = form.getByRole('radiogroup', { name: 'Hình thức nghỉ' });
  await expect(kinds.getByRole('radio')).toHaveCount(3);
  await expect(kinds).toContainText('Nghỉ theo ca');
  await expect(kinds).toContainText('Nghỉ 1 ngày');
  await expect(kinds).toContainText('Nghỉ nhiều ngày');
  await kinds.getByRole('radio', { name: 'Nghỉ theo ca', exact: true }).check();
  await expect(form.getByText('Soạn đơn Word trực tiếp')).toHaveCount(0);
  await expect(form.getByRole('button', { name: 'Tạo nháp Word', exact: true })).toHaveCount(0);
  await expect(form.locator('input[type="time"], input[type="file"], input[type="datetime-local"]')).toHaveCount(0);
  const submit = form.getByRole('button', { name: 'Gửi yêu cầu xin nghỉ', exact: true });
  await expect(submit).toBeDisabled();

  await form.getByLabel('Ngày nghỉ', { exact: true }).fill('2026-11-10');
  await expect(form.getByText('Bạn không có ca làm việc trong ngày này. Vui lòng chọn ngày khác.')).toBeVisible();

  await form.getByLabel('Ngày nghỉ', { exact: true }).fill('2026-11-09');
  const shifts = form.getByRole('radiogroup', { name: 'Ca làm việc ngày 09/11/2026' });
  await expect(shifts.getByRole('radio')).toHaveCount(2);
  await expect(shifts).toContainText('Ca sáng');
  await expect(shifts).toContainText('07:30 – 11:30');
  await expect(shifts).toContainText('Ca chiều');
  await expect(shifts).toContainText('13:00 – 17:00');
  await expect(shifts.getByRole('radio').nth(1)).toBeDisabled();
  await expect(shifts).toContainText('Đã có yêu cầu đang chờ duyệt');
  await shifts.getByRole('radio').nth(0).check();
  await expect(shifts.getByRole('radio').nth(0)).toBeChecked();
  await expect(shifts.getByText('07:30 – 11:30', { exact: true })).toBeVisible();
  await expect(form.getByRole('region', { name: 'Hạn mức nghỉ phép dự kiến' })).toContainText('0,5 ngày');
  await expect(submit).toBeDisabled();
  await form.getByLabel('Lý do xin nghỉ').fill('Có việc gia đình buổi sáng');
  await submit.dblclick();
  await expect(form).not.toBeVisible();
  const posts = state.requests.filter(r => r.method === 'POST' && r.path.endsWith('/shift-change-requests'));
  expect(posts).toHaveLength(1);
  expect(posts[0].body).toEqual({ shiftId: morningId, expectedVersion: 1, reason: 'Có việc gia đình buổi sáng' });
  expect(state.requests.some(r => r.path.includes('/leave-drafts') && r.method === 'POST')).toBe(false);
  // Ca chưa bị hủy cho đến khi Manager duyệt; trang chuyển sang danh sách yêu cầu nghỉ theo ca.
  expect(state.slots.map(s => s.shiftId)).toEqual([morningId, afternoonId]);
  await expect(page.getByRole('button', { name: 'Yêu cầu nghỉ theo ca', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const card = page.getByRole('row').filter({ hasText: '09/11/2026' }).filter({ hasText: 'Có việc gia đình buổi sáng' });
  await expect(card).toContainText('Chờ duyệt');
  await card.getByRole('button', { name: 'Chi tiết', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Chi tiết yêu cầu nghỉ theo ca', exact: true }).getByRole('button', { name: 'Hủy yêu cầu', exact: true })).toBeVisible();
});

test('Tạo đơn xin nghỉ theo ca: lỗi 409 schedule.changed giữ ngày, ca và lý do, không tự gửi lại', async ({ page }) => {
  const state = await mockWorkSchedules(page);
  state.slots = defaultDay(ids.officer);
  let posts = 0;
  await page.route('**/api/v1/staffing/shift-change-requests', route => {
    if (route.request().method() !== 'POST') return route.fallback();
    posts++; return authReply(route, { status: 409, json: { title: 'Conflict', status: 409, code: 'schedule.changed' } });
  });
  await page.goto('/officer?section=leaves');
  await page.locator('main header').getByRole('button', { name: 'Tạo đơn nghỉ phép', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Tạo đơn xin nghỉ', exact: true });
  await form.getByRole('radio', { name: 'Nghỉ theo ca', exact: true }).check();
  await form.getByLabel('Ngày nghỉ', { exact: true }).fill('2026-11-09');
  await form.getByRole('radiogroup', { name: 'Ca làm việc ngày 09/11/2026' }).getByRole('radio').nth(1).check();
  await form.getByLabel('Lý do xin nghỉ').fill('Nghỉ ca chiều');
  await form.getByRole('button', { name: 'Gửi yêu cầu xin nghỉ', exact: true }).click();
  await expect(form.getByRole('alert')).toContainText('Đơn hoặc ca làm đã thay đổi');
  await expect(form).toBeVisible();
  await expect(form.getByLabel('Lý do xin nghỉ')).toHaveValue('Nghỉ ca chiều');
  await expect(form.getByRole('radiogroup', { name: 'Ca làm việc ngày 09/11/2026' }).getByRole('radio').nth(1)).toBeChecked();
  expect(posts).toBe(1);
  // Nghỉ 1 ngày vẫn là luồng đơn nghỉ/Word như cũ.
  await form.getByRole('radio', { name: 'Nghỉ 1 ngày', exact: true }).check();
  await expect(form.getByRole('button', { name: 'Tạo nháp Word', exact: true })).toBeVisible();
  await expect(form.getByLabel('Lý do nghỉ')).toBeVisible();
});

test('Manager duyệt nghỉ ca chiều: chỉ ca chiều bị hủy, ca sáng cùng ngày giữ nguyên', async ({ page }) => {
  const state = await mockWorkSchedules(page, true);
  state.slots = defaultDay(ids.officer);
  state.changes.push(pendingShiftLeave(state, { shiftId: afternoonId, originalStart: state.slots[1].startsAt, originalEnd: state.slots[1].endsAt, originalVersion: 2, reason: 'Nghỉ ca chiều' }));
  await page.goto('/manager?section=shifts&view=changes');
  const card = page.getByRole('row', { includeHidden: true }).filter({ hasText: '09/11/2026' });
  await expect(card).toContainText('13:00–17:00');
  await card.getByRole('button', { name: 'Chi tiết', exact: true }).click();
  await page.getByRole('dialog', { name: 'Chi tiết yêu cầu nghỉ theo ca', exact: true }).getByRole('button', { name: 'Duyệt yêu cầu nghỉ', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Duyệt yêu cầu nghỉ', exact: true });
  await form.getByLabel('Lý do duyệt').fill('Đồng ý');
  await form.getByRole('button', { name: 'Duyệt yêu cầu', exact: true }).click();
  await expect(form).not.toBeVisible();
  expect(state.slots.map(s => s.shiftId)).toEqual([morningId]);
});

test('Wizard nháp: lưu thông tin lỗi không chuyển bước và giữ dữ liệu; lưu thành công gửi đúng khoảng trọn ngày', async ({ page }) => {
  const state = await mockWorkSchedules(page);
  addScheduledTestShift(state, '2026-11-08');
  addScheduledTestShift(state, '2026-11-09');
  let failOnce = true;
  await page.route(`**/api/v1/staffing/leave-drafts/${ids.draft}`, route => {
    if (route.request().method() === 'PATCH' && failOnce) { failOnce = false; return authReply(route, { status: 400, json: { title: 'Bad Request', status: 400, code: 'staffing.reason_required' } }); }
    return route.fallback();
  });
  await createDraft(page);
  const draft = page.getByRole('dialog', { name: 'Nháp đơn xin nghỉ', exact: true });
  await draft.getByRole('button', { name: 'Quay lại', exact: true }).click();
  const info = draft.getByRole('region', { name: 'Bước 1: Thông tin nghỉ' });
  await info.getByLabel('Đến ngày', { exact: true }).fill('2026-11-09');
  await info.getByLabel('Lý do nghỉ').fill('Nghỉ ba ngày');
  await draft.getByRole('button', { name: 'Lưu và tiếp tục', exact: true }).click();
  await expect(info.getByRole('alert')).toBeVisible();
  await expect(info).toBeVisible();
  await expect(info.getByLabel('Đến ngày', { exact: true })).toHaveValue('09/11/2026');
  await expect(info.getByLabel('Lý do nghỉ')).toHaveValue('Nghỉ ba ngày');
  await draft.getByRole('button', { name: 'Lưu và tiếp tục', exact: true }).click();
  await expect(draft.getByRole('region', { name: 'Bước 2: Soạn đơn Word', exact: true })).toBeVisible();
  // 07/11–09/11 trọn ngày: [07/11 00:00, 10/11 00:00) giờ Việt Nam.
  expect(state.startsAtUtc).toBe('2026-11-06T17:00:00.000Z');
  expect(state.endsAtUtc).toBe('2026-11-09T17:00:00.000Z');
  await expect(draft.getByRole('region', { name: 'Bước 2: Soạn đơn Word', exact: true })).toContainText('07/11/2026 – 09/11/2026');
  await page.setViewportSize({ width: 1366, height: 768 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/leave-draft-wizard-1366.png' });
});

test('Wizard nháp: mở lại nháp cũ vào bước 2, không suy đoán Word đã lưu; Word bắt buộc lưu trước khi nộp', async ({ page }) => {
  const state = await mockWorkSchedules(page); state.draftCreated = true;
  await page.goto('/officer?section=leaves');
  await page.getByRole('button', { name: 'Tiếp tục soạn đơn', exact: true }).click();
  const draft = page.getByRole('dialog', { name: 'Nháp đơn xin nghỉ', exact: true });
  await expect(draft.getByRole('region', { name: 'Bước 2: Soạn đơn Word', exact: true })).toBeVisible();
  await expect(draft.getByRole('region', { name: 'Tài liệu Word' })).toContainText('Chưa hoàn thành');
  await expect(draft.getByRole('button', { name: 'Tiếp tục', exact: true })).toBeDisabled();
  await expect(draft.getByRole('button', { name: /Bước 3: Kiểm tra và nộp/ })).toBeDisabled();
  await draft.getByRole('button', { name: 'Đóng hộp thoại', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Bỏ thay đổi chưa lưu?', exact: true })).toHaveCount(0);
  await expect(draft).not.toBeVisible();
  expect(state.deleted).toBe(false);
});

test('Chi tiết nghỉ phép: trọn ngày thứ Bảy, nhiều ngày, nghỉ theo ca và tiến trình thực tế', async ({ page }) => {
  const state = await mockWorkSchedules(page); state.submitted = true;
  // BE lưu [00:00 07/08/2027, 00:00 08/08/2027) giờ Việt Nam: một ngày trọn, không phải hai ngày.
  state.startsAtUtc = '2027-08-06T17:00:00Z'; state.endsAtUtc = '2027-08-07T17:00:00Z';
  let history: unknown[] = [];
  await page.route(`**/api/v1/staffing/leaves/${ids.leave}/history`, route => authReply(route, { json: history }));
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/officer?section=leaves');
  await page.getByRole('button', { name: 'Đơn đã gửi', exact: true }).click();
  const sent = page.getByRole('region', { name: 'Bảng đơn đã gửi' });
  await expect(sent).toContainText('07/08/2027Trọn ngày');
  await expect(sent).not.toContainText('08/08/2027');
  await sent.getByRole('button', { name: 'Xem chi tiết' }).click();
  const detail = page.getByRole('dialog', { name: 'Chi tiết nghỉ phép', exact: true });
  const info = detail.getByRole('region', { name: 'Thông tin nghỉ phép' });
  await expect(info).toContainText('Nghỉ một ngày');
  await expect(info).toContainText('07/08/2027 · Thứ Bảy');
  await expect(info).toContainText('Trọn ngày');
  await expect(info).not.toContainText('00:00');
  await expect(info).not.toContainText('08/08/2027');
  await expect(detail).toContainText('Chờ quản lý phê duyệt');
  await expect(detail.getByRole('button', { name: 'Đọc lại đơn' })).toHaveCount(0);
  await page.screenshot({ path: 'test-results/leave-detail-1366.png' });

  // Nhiều ngày: hiển thị Từ/Đến (đến ngày = mốc kết thúc − 1) và số ngày lịch; tải lại lấy lịch sử thực tế.
  state.startsAtUtc = '2027-08-08T17:00:00Z'; state.endsAtUtc = '2027-08-11T17:00:00Z'; state.status = 'REJECTED';
  history = [{ id: ids.monthly, actorId: '00000000-0000-0000-0000-0000000000aa', version: 1, fromStatus: 'PENDING', toStatus: 'REJECTED', reason: 'Thiếu người trực', createdAtUtc: '2026-11-06T03:00:00Z' }];
  await detail.getByRole('button', { name: 'Tải lại trạng thái' }).click();
  await expect(info).toContainText('Nghỉ nhiều ngày');
  await expect(info).toContainText('09/08/2027 · Thứ Hai');
  await expect(info).toContainText('11/08/2027 · Thứ Tư');
  await expect(info).toContainText('3 ngày');
  await expect(detail).toContainText('Đã từ chối');
  await expect(detail).toContainText('Quản lý phường · 06/11/2026 10:00');
  await expect(detail).toContainText('Lý do xử lý: Thiếu người trực');
  await expect(detail).not.toContainText('Chờ quản lý phê duyệt');
  await expect(detail.getByRole('button', { name: 'Hủy đơn', exact: true })).toHaveCount(0);
  await detail.getByRole('button', { name: 'Đóng', exact: true }).click();

  // Nghỉ theo ca đã duyệt: BE gắn leaveId lên yêu cầu nghỉ theo ca; không có khu vực Word.
  state.startsAtUtc = '2026-11-10T00:30:00Z'; state.endsAtUtc = '2026-11-10T04:30:00Z'; state.status = 'APPROVED'; history = [];
  state.changes.push({ id: ids.change, shiftId: ids.shift, officerId: ids.officer, wardCode: 'P01', originalStart: state.startsAtUtc, originalEnd: state.endsAtUtc, originalVersion: 3, proposedStart: state.startsAtUtc, proposedEnd: state.endsAtUtc, reason: state.reason, status: 'APPROVED', createdAtUtc: '2026-11-06T02:00:00Z', leaveId: ids.leave, decidedBy: null, decidedAtUtc: null, decisionReason: null });
  await page.getByRole('button', { name: 'Tải lại danh sách' }).click();
  await expect(sent).toContainText('07:30 – 11:30');
  await sent.getByRole('button', { name: 'Xem chi tiết' }).click();
  await expect(info).toContainText('Nghỉ theo ca');
  await expect(info).toContainText('Ca sáng');
  await expect(info).toContainText('07:30 – 11:30');
  await expect(info).not.toContainText('4 giờ');
  await expect(detail.getByRole('region', { name: 'Tài liệu đơn' })).toHaveCount(0);
  await expect(detail).not.toContainText('không kèm tệp Word');
});
