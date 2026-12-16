import { expect, test } from '@playwright/test';
import { authReply } from './fixtures/auth';
import { documentIds, mockDocumentWorkflow } from './fixtures/documentWorkflow';
import { groupByItem, shortenQuotedTitle, splitSentences } from '../src/components/documents/aiReviewText';

// 16/12: câu trả lời của AI hiện theo từng mục, không viết liền thành một đoạn.
const summary = "Hồ sơ có tờ khai mẫu 09/ĐK nhưng bị bỏ trống một số thông tin quan trọng. Mục 'Bản gốc Giấy chứng nhận đã cấp' bị nộp nhầm tệp hình ảnh kiến trúc hệ thống phần mềm thay vì giấy chứng nhận thực tế. Ngoài ra, biểu mẫu có chứa một số thông tin chưa được điền đầy đủ theo quy định.";

test('tách câu: giữ nguyên tên mục trong ngoặc, số thứ tự, chữ viết tắt và tên tệp', () => {
  expect(splitSentences(summary)).toHaveLength(3);
  expect(splitSentences(summary).join(' ')).toBe(summary);
  expect(splitSentences('Mục "Bản sao. Có chứng thực" còn thiếu. Cần nộp tại TP. Hồ Chí Minh.')).toEqual(['Mục "Bản sao. Có chứng thực" còn thiếu.', 'Cần nộp tại TP. Hồ Chí Minh.']);
  expect(splitSentences('Xem tệp anh.png ngày 1.2.2026.')).toHaveLength(1);
  expect(splitSentences('- Thiếu chữ ký\n- Thiếu ngày sinh')).toEqual(['Thiếu chữ ký', 'Thiếu ngày sinh']);
  expect(shortenQuotedTitle("Mục 'Giấy A' bị mờ.", 'Giấy A')).toBe('Mục này bị mờ.');
  expect(groupByItem([{ text: 1 }, { text: 2, where: 'A', checklistId: 'a' }, { text: 3, where: 'A', checklistId: 'a' }] as { text: number; where?: string; checklistId?: string }[])
    .map(group => [group.title, group.points.length])).toEqual([['A', 2], ['', 1]]);
});

const evidence = { targetType: 'CHECKLIST_ITEM', targetId: documentIds.evidence, targetLabel: 'Giấy tờ thử nghiệm' };
const form = { targetType: 'CHECKLIST_ITEM', targetId: documentIds.checklist, targetLabel: 'Tờ khai thử nghiệm' };
const findings = [
  { id: 'F1', kind: 'ISSUE', message: "Mục 'Giấy tờ thử nghiệm' nộp nhầm ảnh kiến trúc phần mềm.", suggestedComment: 'Đề nghị nộp đúng giấy tờ.', ...evidence },
  { id: 'F2', kind: 'ISSUE', message: 'Bỏ trống số điện thoại. Bỏ trống ngày ký.', suggestedComment: 'Đề nghị điền đủ.', ...form },
  { id: 'F3', kind: 'ISSUE', message: 'Chưa ký tên.', suggestedComment: 'Đề nghị ký tên.', ...form },
];

for (const withFindings of [true, false]) {
  test(`cán bộ: AI trả lời theo từng mục (${withFindings ? 'có điểm' : 'chỉ có tóm tắt'})`, async ({ page }) => {
    const state = await mockDocumentWorkflow(page, 'officer', 'UNDER_REVIEW');
    state.submissionStatus = 'Submitted';
    await page.route(`**/api/v1/ai-ocr/applications/${documentIds.application}/dossier-assist`, route => authReply(route, { json: {
      applicationId: documentIds.application, analyzedAt: '2026-12-16T03:00:00Z', applicationStatus: 'UNDER_REVIEW', model: 'gemini',
      overallAssessment: 'NEEDS_ATTENTION', summary, files: [], extractedFields: [], crossChecks: [],
      missingItems: [], issues: [], findings: withFindings ? findings : [], suggestedComment: '', disclaimer: 'AI chỉ hỗ trợ.',
    } }));
    await page.goto('/officer');
    await page.getByRole('button', { name: 'Tất cả hồ sơ', exact: true }).click();
    await page.getByRole('button', { name: 'Tiếp tục', exact: true }).click();
    await page.getByRole('button', { name: /Tờ khai & giấy tờ/ }).click();
    await page.getByRole('button', { name: 'Rà soát', exact: true }).click();
    const card = page.locator('section').filter({ has: page.getByRole('heading', { name: 'AI hỗ trợ rà soát hồ sơ', exact: true }) }).last();
    const first = card.getByRole('listitem').filter({ hasText: 'Hồ sơ có tờ khai mẫu 09/ĐK' }).last();
    if (withFindings) {
      await expect(card.getByRole('heading', { level: 4 })).toHaveText(['Giấy tờ thử nghiệm', 'Tờ khai thử nghiệm']);
      await expect(card.getByText('Mục này nộp nhầm ảnh kiến trúc phần mềm.')).toBeVisible();
      await expect(first).toBeHidden();
      await card.getByText('Tóm tắt của AI', { exact: true }).click();
    }
    await expect(first).toHaveText('Hồ sơ có tờ khai mẫu 09/ĐK nhưng bị bỏ trống một số thông tin quan trọng.');
    await page.evaluate(() => document.querySelectorAll('header, [data-sonner-toaster]').forEach(node => { (node as HTMLElement).style.display = 'none'; }));
    await card.screenshot({ path: test.info().outputPath('card.png') });
  });
}

test('người dân: việc cần sửa gom theo từng mục', async ({ page }) => {
  await mockDocumentWorkflow(page);
  await page.route('**/citizen-assist', route => authReply(route, { json: {
    applicationId: documentIds.application, analyzedAt: '2026-12-16T03:00:00Z', applicationStatus: 'DRAFT', overall: 'HAS_POINTS_TO_REVIEW',
    summary, missingRequired: [], crossChecks: [], disclaimer: null, cached: false,
    generalPoints: [{ severity: 'SHOULD_REVIEW', message: 'Biểu mẫu chưa điền đủ.', howToFix: 'Điền đủ các ô còn trống.' }],
    items: [{ checklistId: documentIds.evidence, title: 'Giấy tờ minh chứng', required: true, files: [], points: [
      { severity: 'SHOULD_REVIEW', message: 'Ảnh bị mờ.', howToFix: 'Chụp lại ảnh rõ nét hơn.' },
      { severity: 'SHOULD_REVIEW', message: 'Thiếu mặt sau.', howToFix: 'Tải thêm ảnh mặt sau.' }] }],
  } }));
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/citizen?section=dossiers_all');
  await page.getByRole('button', { name: 'Chi tiết', exact: true }).click();
  await page.getByRole('button', { name: 'AI hỗ trợ rà soát' }).first().click();
  const card = page.getByRole('region', { name: 'AI hỗ trợ rà soát hồ sơ' });
  await expect(card.getByRole('heading', { level: 4 })).toHaveText(['Giấy tờ minh chứng', 'Chung cho cả hồ sơ']);
  await expect(card.getByText('Tải thêm ảnh mặt sau.')).toBeVisible();
  await page.evaluate(() => document.querySelectorAll('header, [data-sonner-toaster]').forEach(node => { (node as HTMLElement).style.display = 'none'; }));
    await card.screenshot({ path: test.info().outputPath('card.png') });
});
