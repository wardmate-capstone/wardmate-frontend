import { test, expect } from '@playwright/test';
import { authReply } from './fixtures/auth';
import { documentIds, mockDocumentWorkflow } from './fixtures/documentWorkflow';

test('điều phối khi FD1 đang mở hồ sơ chuyển màn hình sang chỉ xem', async ({ page }) => {
  test.setTimeout(60_000);
  const state = await mockDocumentWorkflow(page, 'officer', 'UNDER_REVIEW');
  state.submissionStatus = 'Submitted';
  await page.goto('/officer');
  await page.getByRole('button', { name: 'Tất cả hồ sơ', exact: true }).click();
  await page.clock.install();
  await page.getByRole('button', { name: 'Tiếp tục', exact: true }).click();
  // 13/12: bỏ tab "Nhận xét"; cán bộ nhận xét ngay tại từng mục.
  await page.getByRole('button', { name: 'Tờ khai & giấy tờ', exact: true }).click();
  await page.getByRole('button', { name: 'Nhận xét', exact: true }).first().click();
  await expect(page.getByLabel(/Nhận xét mới cho/)).toBeEnabled();
  await page.getByRole('button', { name: 'Hủy', exact: true }).click();
  const revisionButton = page.getByRole('button', { name: 'Yêu cầu bổ sung', exact: true });
  await expect(revisionButton).toBeEnabled();
  await page.getByRole('button', { name: 'Tờ khai & giấy tờ', exact: true }).click();
  await page.getByRole('button', { name: 'Chú thích & nhận xét Word', exact: true }).click();
  await expect(page.getByText(/Chế độ: Soạn thảo/)).toBeVisible();

  state.assignedOfficerId = '10000000-0000-4000-8000-000000000009';
  state.canMutate = false;
  await page.clock.fastForward(16_000);
  await expect(page.getByText('Chế độ: Chỉ đọc', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Đóng hộp thoại', exact: true }).click();
  await expect(page.getByText(/Chế độ chỉ xem/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Nhận xét', exact: true })).toHaveCount(0);
  await expect(revisionButton).toBeDisabled();
  expect(state.writes).toHaveLength(0);
});

test('FD1 bị từ chối lưu DOCX thì đọc lại quyền ngay và khóa thao tác khi canMutate là false', async ({ page }) => {
  const state = await mockDocumentWorkflow(page, 'officer', 'UNDER_REVIEW');
  state.submissionStatus = 'Submitted';
  state.canMutate = true;
  await page.route('**/officer/submissions/*/annotate-docx', route => {
    if (route.request().method() === 'OPTIONS') return authReply(route, { status: 204 });
    state.canMutate = false;
    return authReply(route, { status: 403, json: { code: 'document.application_forbidden', title: 'Hồ sơ không còn quyền ghi.' } });
  });
  await page.goto('/officer');
  await page.getByRole('button', { name: 'Tất cả hồ sơ', exact: true }).click();
  await page.clock.install();
  await page.getByRole('button', { name: 'Tiếp tục', exact: true }).click();
  await page.getByRole('button', { name: 'Tờ khai & giấy tờ', exact: true }).click();
  await page.getByLabel('Tải lên tờ khai Word có ghi chú').setInputFiles({ name: 'ghi-chu.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: Buffer.from('mock DOCX') });

  await expect(page.getByText(/Chế độ chỉ xem/)).toBeVisible({ timeout: 8_000 });
  await expect(page.getByRole('button', { name: 'Chú thích & nhận xét Word', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Yêu cầu bổ sung', exact: true })).toBeDisabled();
});

test('vòng bổ sung v1 → gửi lại v2 → duyệt, không PATCH khi NEED_REVISION', async ({ page }) => {
  test.setTimeout(60_000);
  const state = await mockDocumentWorkflow(page, 'officer', 'UNDER_REVIEW');
  state.submissionStatus = 'Submitted'; state.evidenceQuantity = 2; state.checklistStatus = 'COMPLETED';
  await page.goto('/officer');
  await page.getByRole('button', { name: 'Tất cả hồ sơ', exact: true }).click();
  await page.getByRole('button', { name: 'Tiếp tục', exact: true }).click();
  await page.getByRole('button', { name: 'Nhận xét: a/b~c', exact: true }).click();
  await page.getByLabel(/Nhận xét mới cho/).fill('Sửa thông tin đã kê khai');
  await page.getByRole('button', { name: 'Lưu nhận xét', exact: true }).click();
  await expect.poll(() => state.comments.length).toBe(1);
  expect(state.comments[0].targetId).toBe('/formData/a~1b~0c');
  await page.getByRole('button', { name: 'Yêu cầu bổ sung', exact: true }).click();
  const revision = page.getByRole('dialog', { name: 'Yêu cầu bổ sung hồ sơ' });
  await revision.getByRole('button', { name: 'Xác nhận quyết định' }).click();
  await expect(revision.getByRole('alert')).toContainText('Nhập lý do');
  await revision.getByLabel('Lý do').fill('Rà soát lại thông tin bản khai');
  await revision.getByRole('button', { name: 'Xác nhận quyết định' }).click();
  await expect.poll(() => state.status).toBe('NEED_REVISION');
  state.actor = 'citizen';
  await page.goto('/citizen?section=dossiers_all');
  await page.getByRole('button', { name: 'Chi tiết', exact: true }).click();
  const form = page.locator(`#checklist-${documentIds.checklist}`);
  const writesBefore = state.writes.length;
  await form.getByLabel('Thay tệp Word đã điền').setInputFiles({ name: 'to-khai.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: Buffer.from('corrected-docx') });
  await expect(form.getByText('Bản nháp', { exact: true })).toBeVisible();
  await form.getByRole('button', { name: 'Xác nhận tờ khai', exact: true }).click();
  await expect(form.getByText('Đã xác nhận', { exact: true })).toBeVisible();
  expect(state.writes.slice(writesBefore).some(x => x.path.includes('/checklists/'))).toBe(false);
  await page.getByRole('button', { name: 'Gửi lại hồ sơ đã sửa', exact: true }).first().click();
  const confirm = page.getByRole('dialog', { name: 'Xác nhận gửi lại hồ sơ' });
  await confirm.getByRole('checkbox').check();
  await confirm.getByRole('button', { name: 'Xác nhận gửi', exact: true }).click();
  await expect.poll(() => state.version).toBe(2);
  const resubmit = state.writes.find(x => x.path.endsWith('/resubmit'))!;
  expect(JSON.parse(resubmit.body).expectedVersionNumber).toBe(1);
  expect(JSON.parse(resubmit.body).checklists.map((x: { id: string }) => x.id)).toEqual([documentIds.checklist, documentIds.evidence]);
  expect(state.comments[0].status).toBe('RESOLVED');
  state.actor = 'officer';
  await page.goto('/officer');
  await page.getByRole('button', { name: 'Tất cả hồ sơ', exact: true }).click();
  await page.getByRole('button', { name: 'Xem lại', exact: true }).click();
  await page.getByRole('button', { name: 'Xác nhận giấy tờ sẵn sàng', exact: true }).click();
  await page.getByRole('button', { name: 'Xác nhận quyết định' }).click();
  await expect.poll(() => state.status).toBe('DOCUMENTS_READY');
  expect(state.writes.filter(x => x.path.endsWith('/confirm-readiness'))).toHaveLength(1);
  expect(state.writes.filter(x => x.path.includes('/officer/submissions/') && /request-revision|confirm-readiness/.test(x.path))).toHaveLength(2);
  expect(state.writes.filter(x => /officer\/applications\/.+\/(request-revision|confirm-readiness)$/.test(x.path))).toHaveLength(0);
});

test('validation file chặn tệp rỗng, sai đuôi và quá 20 MiB trước upload', async ({ page }) => {
  const state = await mockDocumentWorkflow(page);
  await page.goto('/citizen?section=dossiers_all');
  await page.getByRole('button', { name: 'Chi tiết', exact: true }).click();
  const form = page.locator(`#checklist-${documentIds.checklist}`);
  const upload = form.getByLabel('Tải lên tệp Word đã điền');
  await upload.setInputFiles({ name: 'rong.docx', mimeType: 'application/octet-stream', buffer: Buffer.alloc(0) });
  await expect(form.getByRole('alert')).toContainText('không có nội dung');
  await upload.setInputFiles({ name: 'sai.pdf', mimeType: 'application/pdf', buffer: Buffer.from('abc') });
  await expect(form.getByRole('alert')).toContainText('chọn tệp DOCX');
  await upload.setInputFiles({ name: 'qua-lon.docx', mimeType: 'application/octet-stream', buffer: Buffer.alloc(20 * 1024 * 1024 + 1) });
  await expect(form.getByRole('alert')).toContainText('20 MB');
  expect(state.writes).toHaveLength(0);
  await page.setViewportSize({ width: 360, height: 800 });
  await expect.poll(() => page.locator('#citizen-main').evaluate(element => element.getBoundingClientRect().width)).toBeGreaterThan(300);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/document-validation-mobile.png', fullPage: true });
});
