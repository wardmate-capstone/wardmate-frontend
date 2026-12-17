import { pickOption } from './fixtures/listSelect';
import { expect, test, type Page } from '@playwright/test';
import { authReply } from './fixtures/auth';
import { documentIds, mockDocumentWorkflow } from './fixtures/documentWorkflow';

// REVIEW-AI-DEADLINE-1213: cán bộ thêm nhận xét từ gợi ý AI; danh sách hiện kết quả hạn tiền kiểm.
const findings = [
  { id: 'F1', kind: 'MISSING', message: 'Chưa có bản gốc giấy tờ.', suggestedComment: 'Đề nghị Ông/Bà bổ sung bản gốc giấy tờ.', targetType: 'CHECKLIST_ITEM', targetId: documentIds.evidence, targetLabel: 'Giấy tờ thử nghiệm' },
  { id: 'F2', kind: 'ISSUE', message: 'Ngày sinh ghi sai định dạng.', suggestedComment: 'Đề nghị ghi ngày sinh theo dạng ngày/tháng/năm.', targetType: null, targetId: null, targetLabel: null },
  { id: 'F3', kind: 'ISSUE', message: 'Tờ khai chưa ký tên.', suggestedComment: 'Đề nghị Ông/Bà ký tên vào tờ khai.', targetType: 'CHECKLIST_ITEM', targetId: documentIds.checklist, targetLabel: 'Tờ khai thử nghiệm' },
];

async function openAiReview(page: Page) {
  const state = await mockDocumentWorkflow(page, 'officer', 'UNDER_REVIEW');
  state.submissionStatus = 'Submitted';
  await page.route(`**/api/v1/ai-ocr/applications/${documentIds.application}/dossier-assist`, route => authReply(route, { json: {
    applicationId: documentIds.application, analyzedAt: '2026-12-13T03:00:00Z', applicationStatus: 'UNDER_REVIEW', model: 'gemini',
    overallAssessment: 'NEEDS_ATTENTION', summary: 'AI gợi ý xem 2 điểm.', files: [], extractedFields: [], crossChecks: [],
    missingItems: [], issues: [], findings, suggestedComment: '', disclaimer: 'AI chỉ hỗ trợ.',
  } }));
  await page.goto('/officer');
  await page.getByRole('button', { name: 'Tất cả hồ sơ', exact: true }).click();
  await page.getByRole('button', { name: 'Tiếp tục', exact: true }).click();
  await page.getByRole('button', { name: /Tờ khai & giấy tờ/ }).click();
  await page.getByRole('button', { name: 'Rà soát', exact: true }).click();
  await expect(page.getByText('Chưa có bản gốc giấy tờ.')).toBeVisible();
  return state;
}

test('thêm một nhận xét từ gợi ý AI: sửa được nội dung, gửi nguồn AI_SUGGESTION, điểm chung phải chọn mục', async ({ page }) => {
  const state = await openAiReview(page);

  await page.getByRole('button', { name: 'Thêm nhận xét', exact: true }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Thêm nhận xét' });
  await expect(dialog.getByText('Giấy tờ thử nghiệm', { exact: true })).toBeVisible();
  const text = dialog.getByLabel('Nội dung gửi người dân');
  await expect(text).toHaveValue('Đề nghị Ông/Bà bổ sung bản gốc giấy tờ.');
  await text.fill('Đề nghị Ông/Bà bổ sung bản gốc giấy tờ (bản chính).');
  await dialog.getByRole('button', { name: 'Lưu nhận xét' }).click();
  await expect(dialog).toBeHidden();
  expect(state.comments.at(-1)).toMatchObject({ targetType: 'CHECKLIST_ITEM', targetId: documentIds.evidence, source: 'AI_SUGGESTION', commentText: 'Đề nghị Ông/Bà bổ sung bản gốc giấy tờ (bản chính).' });
  await expect(page.getByText('Đã thêm', { exact: true })).toBeVisible();
  await expect(page.getByText('Từ gợi ý AI').first()).toBeVisible();

  // Điểm chung: AI chưa gắn mục → cán bộ chọn mục rồi mới lưu được.
  await page.getByRole('button', { name: 'Thêm nhận xét', exact: true }).last().click();
  await dialog.getByRole('button', { name: 'Lưu nhận xét' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Chọn mục cần nhận xét.');
  await pickOption(dialog.getByLabel('Mục cần sửa'), 'Tờ khai thử nghiệm');
  await dialog.getByRole('button', { name: 'Lưu nhận xét' }).click();
  await expect(dialog).toBeHidden();
  expect(state.comments.at(-1)).toMatchObject({ targetId: documentIds.checklist, source: 'AI_SUGGESTION' });
  await expect(page.getByText('Đã thêm', { exact: true })).toHaveCount(2);
});

test('thêm tất cả: chỉ gồm điểm đã có mục; lỗi 400 hiện chi tiết và không thêm gì', async ({ page }) => {
  const state = await openAiReview(page);
  const batches: unknown[] = [];
  let fail = true;
  await page.route('**/comments/batch', async route => {
    const body = route.request().postDataJSON() as { comments: Record<string, unknown>[] };
    batches.push(body);
    if (fail) return authReply(route, { status: 400, json: { code: 'application.invalid_target', detail: 'Mục "Giấy tờ thử nghiệm" không còn trong phiên bản hồ sơ.' } });
    body.comments.forEach(c => state.comments.push({ id: documentIds.supporting, applicationVersionId: documentIds.supporting, ...c, officerId: documentIds.officer, status: 'OPEN', createdAt: '2026-12-13T03:00:00Z', updatedAt: '2026-12-13T03:00:00Z' }));
    return route.fallback();
  });

  await page.getByRole('button', { name: 'Thêm 2 nhận xét' }).click();
  const dialog = page.getByRole('dialog', { name: 'Thêm 2 nhận xét' });
  await dialog.getByRole('button', { name: 'Lưu 2 nhận xét' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Mục "Giấy tờ thử nghiệm" không còn trong phiên bản hồ sơ.');
  expect(state.comments).toHaveLength(0);

  fail = false;
  await dialog.getByRole('button', { name: 'Lưu 2 nhận xét' }).click();
  await expect(dialog).toBeHidden();
  expect(batches.at(-1)).toMatchObject({ comments: [
    { targetId: documentIds.evidence, source: 'AI_SUGGESTION', commentText: 'Đề nghị Ông/Bà bổ sung bản gốc giấy tờ.' },
    { targetId: documentIds.checklist, source: 'AI_SUGGESTION' },
  ] });
  await expect(page.getByText('Đã thêm', { exact: true })).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'Thêm 2 nhận xét' })).toHaveCount(0);
});

test('danh sách cán bộ: nhãn "Hoàn thành trễ" và lọc theo hạn tiền kiểm', async ({ page }) => {
  await mockDocumentWorkflow(page, 'officer', 'DOCUMENTS_READY');
  const outcomes: (string | null)[] = [];
  await page.route(url => url.pathname.endsWith('/api/v1/officer/applications'), route => {
    outcomes.push(new URL(route.request().url()).searchParams.get('DeadlineOutcome'));
    return authReply(route, { json: { page: 1, pageSize: 50, total: 1, items: [{
      id: documentIds.application, applicationCode: 'HS-TRE-01', procedureId: documentIds.template, procedureTitle: 'Thủ tục thử nghiệm',
      status: 'DOCUMENTS_READY', createdAt: '2026-12-10T02:00:00Z', submittedAt: '2026-12-10T02:00:00Z', assignedOfficerId: documentIds.officer,
      dueAtUtc: '2026-12-11T10:00:00Z', deadlineOutcome: 'LATE',
    }] } });
  });
  await page.goto('/officer');
  await page.getByRole('button', { name: 'Tất cả hồ sơ', exact: true }).click();
  await expect(page.locator('table').getByText('Hoàn thành trễ', { exact: true })).toBeVisible();
  await page.getByLabel('Hạn tiền kiểm').selectOption({ label: 'Hoàn thành trễ' });
  await expect.poll(() => outcomes.at(-1)).toBe('LATE');

  // Đổi mục: bộ lọc về "Tất cả" và chỉ còn lựa chọn phù hợp với mục đó.
  await page.getByRole('button', { name: 'Chờ tiền kiểm', exact: true }).click();
  await expect(page.getByLabel('Hạn tiền kiểm')).toHaveValue('');
  await expect(page.getByLabel('Hạn tiền kiểm').locator('option')).toHaveText(['Tất cả', 'Đang quá hạn']);
  await expect.poll(() => outcomes.at(-1)).toBeNull();
  await page.getByRole('button', { name: 'Giấy tờ sẵn sàng', exact: true }).click();
  await expect(page.getByLabel('Hạn tiền kiểm').locator('option')).toHaveText(['Tất cả', 'Hoàn thành trễ']);
});
