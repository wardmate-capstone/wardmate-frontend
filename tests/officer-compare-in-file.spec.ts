import { test, expect, type Page } from '@playwright/test';
import JSZip from 'jszip';
import { authReply } from './fixtures/auth';
import { mockDocumentWorkflow, documentIds } from './fixtures/documentWorkflow';

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

// Tờ khai đủ dài để khung xem phải cuộn; dòng "Họ và tên" có Tab như mẫu Word thật (BE bỏ Tab khi so)
async function buildDocx(name: string, tail: string[]) {
  const p = (text: string) => `<w:p><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
  const filler = Array.from({ length: 60 }, (_, i) => p(`Nội dung mẫu số ${i + 1} giữ nguyên.`)).join('');
  const zip = new JSZip();
  zip.file('[Content_Types].xml', `<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`);
  zip.file('_rels/.rels', `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`);
  zip.file('word/document.xml', `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${p('ĐƠN ĐỀ NGHỊ KIỂM THỬ')}<w:p><w:r><w:t>Họ và tên:</w:t></w:r><w:r><w:tab/></w:r><w:r><w:t>${name}</w:t></w:r></w:p>${filler}${tail.map(p).join('')}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134"/></w:sectPr></w:body></w:document>`);
  return zip.generateAsync({ type: 'nodebuffer' });
}

/** Hai lần gửi: lần 2 sửa tên, sửa nơi cư trú, xóa một đoạn, thêm một đoạn. */
async function mockTwoSubmissions(page: Page) {
  const state = await mockDocumentWorkflow(page, 'officer', 'UNDER_REVIEW');
  state.version = 2;
  const snapshot = JSON.stringify({ formData: { procedureCode: 'TT01' }, checklists: [{ id: documentIds.checklist, title: 'Đơn kiểm thử', quantity: 1 }] });
  await page.route('**/applications/*/versions', route => authReply(route, { json: [1, 2].map(n => ({ id: `${documentIds.application.slice(0, -1)}${n}`, versionNumber: n, submittedBy: documentIds.citizen, submittedAt: '2026-12-10T01:00:00Z', snapshotData: snapshot })) }));
  const fileVersion = (n: number) => ({
    id: `20000000-0000-4000-8000-00000000000${n}`, checklistId: documentIds.checklist, sourceType: 'SUBMISSION', sourceId: documentIds.submission,
    applicationVersionNumber: n, fileName: 'to-khai.docx', fileSizeBytes: 2048, contentType: DOCX, sha256: `sha-${n}`, sourceUpdatedAtUtc: null, createdAtUtc: '2026-12-10T01:00:00Z',
  });
  await page.route('**/applications/*/file-versions?*', route => authReply(route, { json: [fileVersion(Number(new URL(route.request().url()).searchParams.get('versionNumber')))] }));
  const prefix = `/docx/${documentIds.checklist}`;
  await page.route('**/applications/*/file-versions/diff?*', route => authReply(route, { json: [
    { fieldKey: `${prefix}/p/2`, fieldLabel: 'Đoạn 2', oldValue: 'Họ và tên:Nguyễn Văn A', newValue: 'Họ và tên:Nguyễn Văn B', hasChanged: true, oldExists: true, newExists: true },
    { fieldKey: `${prefix}/p-old/63`, fieldLabel: 'Đoạn 63 (bản cũ, đã xóa)', oldValue: 'Đoạn cũ bị bỏ.', newValue: null, hasChanged: true, oldExists: true, newExists: false },
    { fieldKey: `${prefix}/p/63`, fieldLabel: 'Đoạn 63', oldValue: 'Nơi cư trú: Phường Cũ', newValue: 'Nơi cư trú: Phường Mới', hasChanged: true, oldExists: true, newExists: true },
    { fieldKey: `${prefix}/p/64`, fieldLabel: 'Đoạn 64 (thêm mới)', oldValue: null, newValue: 'Cam kết bổ sung đã thêm.', hasChanged: true, oldExists: false, newExists: true },
  ] }));
  const v1 = await buildDocx('Nguyễn Văn A', ['Đoạn cũ bị bỏ.', 'Nơi cư trú: Phường Cũ']);
  const v2 = await buildDocx('Nguyễn Văn B', ['Nơi cư trú: Phường Mới', 'Cam kết bổ sung đã thêm.']);
  await page.route('**/applications/*/file-versions/*/download', route => authReply(route, { body: new URL(route.request().url()).pathname.endsWith(`${fileVersion(1).id}/download`) ? v1 : v2, contentType: DOCX }));
  return { state, v2 };
}

async function openWorkspace(page: Page) {
  await page.goto('/officer');
  await page.getByRole('button', { name: 'Tất cả hồ sơ', exact: true }).click();
  await page.getByRole('button', { name: 'Tiếp tục', exact: true }).click();
}

test('so sánh lần gửi: một nút mở 2 bản cạnh nhau, tô chỗ sửa ở cả hai bên và bấm để nhảy tới', async ({ page }, testInfo) => {
  const { state } = await mockTwoSubmissions(page);
  await openWorkspace(page);
  await page.getByRole('button', { name: /So sánh lần gửi/ }).first().click();
  await page.getByRole('button', { name: /Thay đổi khác, không có nhận xét/ }).click();
  // Gộp còn một nút cho tờ khai Word bị thay
  await expect(page.getByRole('button', { name: 'Mở 2 bản', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'So sánh 2 bản', exact: true }).click();

  const dialog = page.getByRole('dialog', { name: 'So sánh 2 bản tờ khai' });
  const oldPane = dialog.getByRole('region', { name: 'Lần gửi 1 (bản cũ)' }).frameLocator('iframe');
  const newPane = dialog.getByRole('region', { name: 'Lần gửi 2 (bản mới)' }).frameLocator('iframe');
  await expect(oldPane.getByText('ĐƠN ĐỀ NGHỊ KIỂM THỬ')).toBeVisible();
  await expect(newPane.getByText('ĐƠN ĐỀ NGHỊ KIỂM THỬ')).toBeVisible();
  await expect(dialog.getByText('4 chỗ thay đổi')).toBeVisible();
  // Bản cũ: 2 đoạn sửa + 1 đoạn xóa; bản mới: 2 đoạn sửa + 1 đoạn thêm
  await expect(oldPane.locator('p.wm-diff-modified')).toHaveCount(2);
  await expect(oldPane.locator('p.wm-diff-removed')).toHaveText('Đoạn cũ bị bỏ.');
  await expect(newPane.locator('p.wm-diff-modified')).toHaveCount(2);
  await expect(newPane.locator('p.wm-diff-added')).toHaveText('Cam kết bổ sung đã thêm.');

  const oldTarget = oldPane.locator('p.wm-diff-modified', { hasText: 'Phường Cũ' });
  const newTarget = newPane.locator('p.wm-diff-modified', { hasText: 'Phường Mới' });
  await expect(newTarget).not.toBeInViewport();
  await dialog.getByRole('button', { name: /^Đoạn 63 Đã sửa/ }).click();
  await expect(newTarget).toBeInViewport();
  await expect(oldTarget).toBeInViewport();
  await expect(newTarget).toHaveClass(/wm-diff-active/);
  await expect(oldTarget).toHaveClass(/wm-diff-active/);
  await page.screenshot({ path: testInfo.outputPath('so-sanh-2-ban.png') });

  // Đoạn đã xóa chỉ có ở bản cũ nhưng vẫn nhảy tới được bên đó
  await dialog.getByRole('button', { name: /Đoạn 63 \(bản cũ, đã xóa\)/ }).click();
  await expect(oldPane.locator('p.wm-diff-removed')).toHaveClass(/wm-diff-active/);
  await dialog.getByRole('button', { name: 'Chỗ thay đổi sau' }).click();
  await expect(dialog.getByRole('button', { name: /^Đoạn 63 Đã sửa/ })).toHaveAttribute('aria-current', 'true');
  expect(state.writes).toEqual([]);
});

test('chú thích tờ khai trực tuyến: bản cũ bên trái, chỗ sửa tô ngay trong bản đang mở, vẫn bình luận được', async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  const { state, v2 } = await mockTwoSubmissions(page);
  state.submissionStatus = 'Submitted';
  await page.route('**/officer/submissions/*/download-docx', route => authReply(route, { body: v2, contentType: DOCX }));
  await openWorkspace(page);
  await page.getByRole('button', { name: 'Tờ khai & giấy tờ', exact: true }).click();
  await page.getByRole('button', { name: 'Chú thích & nhận xét Word', exact: true }).click();
  await expect(page.getByText(/Chế độ: Soạn thảo/)).toBeVisible();

  // Có thay đổi: tự mở bản cũ + danh sách
  const previous = page.getByRole('region', { name: 'Lần gửi 1 (bản cũ)' });
  await expect(page.getByRole('button', { name: /So sánh lần gửi trước/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(previous.frameLocator('iframe').locator('p.wm-diff-removed')).toHaveText('Đoạn cũ bị bỏ.');
  const list = page.getByRole('complementary', { name: 'Chỗ thay đổi so với lần gửi trước' });
  await expect(list.getByText('4 chỗ thay đổi')).toBeVisible();

  // Bản đang mở: vùng tô của trình soạn thảo (chỉ lớp hiển thị)
  const editorArea = page.getByRole('main', { name: 'Vùng soạn thảo tờ khai' });
  await expect(editorArea.locator('[data-highlight-set="wmdiffmodified"] .docx-text-highlight').first()).toBeAttached({ timeout: 15_000 });
  // Tô không làm tài liệu thành "chưa lưu"
  await expect(page.getByText('Có thay đổi chưa lưu')).toHaveCount(0);

  await list.getByRole('button', { name: /^Đoạn 63 Đã sửa/ }).click();
  await expect(editorArea.locator('[data-highlight-set="wmdiffactive"] .docx-text-highlight').first()).toBeInViewport();
  await expect(previous.frameLocator('iframe').locator('p.wm-diff-active')).toContainText('Phường Cũ');
  await expect(previous.frameLocator('iframe').locator('p.wm-diff-active')).toBeInViewport();
  // Đoạn thêm mới (trang sau, thư viện chỉ vẽ trang đang hiện): nhảy tới thì thấy vùng tô xanh
  await list.getByRole('button', { name: /Đoạn 64/ }).click();
  await expect(editorArea.locator('[data-highlight-set="wmdiffadded"] .docx-text-highlight').first()).toBeInViewport();
  await expect(page.getByRole('button', { name: 'Thêm bình luận' })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('chu-thich-so-sanh.png') });
  expect(state.writes).toEqual([]);
});
