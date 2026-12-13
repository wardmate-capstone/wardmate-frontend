import { expect, test } from '@playwright/test';
import { authReply } from './fixtures/auth';
import { documentIds, mockDocumentWorkflow } from './fixtures/documentWorkflow';

// 13/12: bấm điểm AI gợi ý thì cuộn tới đúng mục giấy tờ (danh sách dài không phải tự lướt tìm).
test('bấm điểm AI gợi ý thì cuộn và đặt focus vào đúng mục giấy tờ', async ({ page }) => {
  await mockDocumentWorkflow(page);
  await page.route('**/citizen-assist', route => authReply(route, { json: {
    applicationId: documentIds.application, analyzedAt: '2026-12-13T03:00:00Z', applicationStatus: 'DRAFT', overall: 'HAS_POINTS_TO_REVIEW',
    summary: 'AI gợi ý bạn xem lại 1 điểm.', missingRequired: [], generalPoints: [], crossChecks: [], disclaimer: null, cached: false,
    items: [{ checklistId: documentIds.evidence, title: 'Giấy tờ minh chứng', required: true, files: [],
      points: [{ severity: 'SHOULD_REVIEW', message: 'Ảnh bị mờ.', howToFix: 'Chụp lại ảnh rõ nét hơn.' }] }],
  } }));
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.goto('/citizen?section=dossiers_all');
  await page.getByRole('button', { name: 'Chi tiết', exact: true }).click();
  await page.getByRole('button', { name: 'AI hỗ trợ rà soát' }).first().click();
  // Lý do ("AI thấy") và cách sửa hiện rõ; nút đến mục tách riêng.
  await expect(page.getByText('AI thấy', { exact: true })).toBeVisible();
  await expect(page.getByText('Ảnh bị mờ.', { exact: true })).toBeVisible();
  await expect(page.getByText('Chụp lại ảnh rõ nét hơn.', { exact: true })).toBeVisible();
  const point = page.getByRole('button', { name: 'Đến mục: Giấy tờ minh chứng' });
  await point.click();
  const target = page.locator(`#checklist-${documentIds.evidence}`);
  await expect(target).toBeFocused();
  await expect(target).toBeInViewport();
});
