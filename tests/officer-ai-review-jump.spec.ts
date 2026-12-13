import { expect, test } from '@playwright/test';
import { authReply } from './fixtures/auth';
import { documentIds, mockDocumentWorkflow } from './fixtures/documentWorkflow';

// 13/12: cán bộ Một cửa bấm điểm AI rà soát thì cuộn tới đúng mục giấy tờ; câu trả lời hiện rõ.
test('cán bộ bấm điểm AI rà soát thì cuộn tới đúng mục giấy tờ', async ({ page }) => {
  const state = await mockDocumentWorkflow(page, 'officer', 'UNDER_REVIEW');
  state.submissionStatus = 'Submitted';
  await page.route(`**/api/v1/ai-ocr/applications/${documentIds.application}/dossier-assist`, route => authReply(route, { json: {
    applicationId: documentIds.application, analyzedAt: '2026-12-13T03:00:00Z', applicationStatus: 'UNDER_REVIEW', model: 'gemini',
    overallAssessment: 'NEEDS_ATTENTION', summary: 'Còn thiếu 1 giấy tờ.', files: [], extractedFields: [], crossChecks: [],
    missingItems: ['Giấy tờ thử nghiệm'], issues: [], suggestedComment: '', disclaimer: 'AI chỉ hỗ trợ.',
  } }));
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.goto('/officer');
  await page.getByRole('button', { name: 'Tất cả hồ sơ', exact: true }).click();
  await page.getByRole('button', { name: 'Tiếp tục', exact: true }).click();
  await page.getByRole('button', { name: /Tờ khai & giấy tờ/ }).click();
  await page.getByRole('button', { name: 'Rà soát', exact: true }).click();
  await expect(page.getByText('Thiếu giấy tờ', { exact: true })).toBeVisible();
  await expect(page.getByText('Chưa có tệp cho mục này.', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Đến mục: Giấy tờ thử nghiệm' }).click();
  await expect(page.locator(`#comment-target-${documentIds.evidence}`)).toBeInViewport();
});
