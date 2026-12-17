import { test, expect } from '@playwright/test';
import { authReply, mockWorkspaceAuth } from './fixtures/auth';
import { mockCatalog } from './fixtures/procedures';
import { mockAnalytics } from './fixtures/analytics';

// DISPATCH-SEARCH-01: server tìm (không dấu, mọi từ phải khớp), sắp xếp theo sort và lọc status; mock làm giống BE (23 hồ sơ)
const rows = Array.from({ length: 23 }, (_, i) => ({ id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`, applicationCode: `HS-${String(i + 1).padStart(3, '0')}`, procedureId: '00000000-0000-4000-8000-999999999999', procedureTitle: `Thủ tục số ${i + 1}`, status: i === 4 ? 'UNDER_REVIEW' : 'SUBMITTED', assignedOfficerId: null, assignmentVersion: 0 }));
const fold = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase();

test('Điều phối hồ sơ: mới nhất lên đầu, phân trang đúng và không lặp tiêu đề', async ({ page }) => {
  await mockWorkspaceAuth(page, ['MANAGER'], ['iam.profile.read', 'workflow.dispatch.read', 'workflow.dispatch.write']);
  await mockCatalog(page);
  await page.route('**/api/v1/manager/applications/stranded', route => authReply(route, { json: [] }));
  await mockAnalytics(page);
  await page.route('**/api/v1/manager/officers?*', route => authReply(route, { json: { items: [], page: 1, pageSize: 100, total: 0 } }));
  const requests: URL[] = [];
  await page.route('**/api/v1/manager/applications?*', route => {
    const url = new URL(route.request().url());
    requests.push(url);
    const p = Number(url.searchParams.get('page')); const size = Number(url.searchParams.get('pageSize'));
    const words = fold(url.searchParams.get('search') ?? '').split(/\s+/).filter(Boolean);
    const status = url.searchParams.get('status')?.toUpperCase();
    let list = rows.filter(r => (!status || r.status === status) && words.every(w => fold(`${r.applicationCode} ${r.procedureTitle}`).includes(w)));
    if (url.searchParams.get('sort') === 'createdAt_desc') list = [...list].reverse();
    return authReply(route, { json: { items: list.slice((p - 1) * size, p * size), page: p, pageSize: size, total: list.length } });
  });
  await page.goto('/manager?section=dispatch');
  const table = page.getByRole('table');
  await expect(table.getByRole('row').nth(1)).toContainText('HS-023');
  await expect(table.getByRole('row').nth(10)).toContainText('HS-014');
  await expect(page.getByRole('heading', { name: 'Danh sách hồ sơ điều phối' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Điều phối hồ sơ', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Trang sau', exact: true }).click();
  await page.getByRole('button', { name: 'Trang sau', exact: true }).click();
  await expect(page.getByRole('navigation', { name: 'Phân trang' })).toContainText('Trang 3/3 · 23 mục');
  await expect(table.getByRole('row')).toHaveCount(4);
  await expect(table.getByRole('row').nth(1)).toContainText('HS-003');
  await expect(table.getByRole('row').nth(3)).toContainText('HS-001');

  // Tìm không dấu vẫn khớp tên có dấu; kết quả mới nhất lên đầu và quay về trang 1
  await page.getByRole('searchbox', { name: 'Tìm hồ sơ điều phối' }).fill('thu tuc so 7');
  await expect(page.getByText('Tìm thấy 2 hồ sơ khớp “thu tuc so 7”.')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Phân trang' })).toContainText('Trang 1/1 · 2 mục');
  await expect(table.getByRole('row').nth(1)).toContainText('HS-017');
  await expect(table.getByRole('row').nth(2)).toContainText('HS-007');
  await page.getByRole('searchbox', { name: 'Tìm hồ sơ điều phối' }).fill('HS-007');
  await expect(table.getByRole('row')).toHaveCount(2);
  await expect(table.getByRole('row').nth(1)).toContainText('Thủ tục số 7');
  await page.getByRole('searchbox', { name: 'Tìm hồ sơ điều phối' }).fill('không tồn tại');
  await expect(page.getByText('Không có hồ sơ nào khớp “không tồn tại”.', { exact: false })).toBeVisible();
  await page.getByRole('searchbox', { name: 'Tìm hồ sơ điều phối' }).fill('');
  await expect(table.getByRole('row').nth(1)).toContainText('HS-023');

  // Lọc trạng thái gửi lên server và quay về trang 1
  await page.getByLabel('Lọc theo trạng thái hồ sơ').selectOption('UNDER_REVIEW');
  await expect(table.getByRole('row')).toHaveCount(2);
  await expect(table.getByRole('row').nth(1)).toContainText('HS-005');

  // Mỗi trang chỉ một lần gọi, luôn kèm sort mới nhất trước; từ khóa gửi nguyên văn cho server
  expect(requests.every(url => url.searchParams.get('sort') === 'createdAt_desc')).toBe(true);
  expect(requests.every(url => Number(url.searchParams.get('pageSize')) <= 100)).toBe(true);
  expect(requests.some(url => url.searchParams.get('search') === 'thu tuc so 7')).toBe(true);
  expect(requests.at(-1)?.searchParams.get('status')).toBe('UNDER_REVIEW');
});

test('Làm mới sau ô trạng thái, giữ bộ lọc và giữ bảng khi tải lại lỗi', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockWorkspaceAuth(page, ['MANAGER'], ['iam.profile.read', 'iam.accounts.read', 'workflow.dispatch.read', 'workflow.dispatch.write']);
  await mockCatalog(page);
  await page.route('**/api/v1/manager/applications/stranded', route => authReply(route, { json: [] }));
  await mockAnalytics(page);
  const officerId = '00000000-0000-4000-8000-100000000001';
  let title = 'Thủ tục trước khi làm mới';
  let newOfficerName = '';
  let shouldFail = false;
  let directoryReads = 0;
  const params: URLSearchParams[] = [];
  await page.route('**/api/v1/manager/officers?*', route => {
    if (route.request().method() === 'OPTIONS') return authReply(route, { status: 204 });
    directoryReads++;
    return authReply(route, { json: {
      items: newOfficerName ? [{ id: officerId, username: 'officer', fullName: newOfficerName }] : [],
      page: 1, pageSize: 100, total: Number(Boolean(newOfficerName)),
    } });
  });
  await page.route('**/api/v1/manager/applications?*', route => {
    if (route.request().method() === 'OPTIONS') return authReply(route, { status: 204 });
    params.push(new URL(route.request().url()).searchParams);
    if (shouldFail) return authReply(route, { status: 503, json: { code: 'dispatch.unavailable' } });
    return authReply(route, { json: {
      items: [{ ...rows[4], procedureTitle: title, assignedOfficerId: officerId, assignedOfficerName: 'Cán bộ trong hồ sơ' }],
      page: 1, pageSize: 10, total: 1,
    } });
  });

  await page.goto('/manager?section=dispatch');
  const toolbar = page.getByRole('search').filter({ has: page.getByRole('combobox', { name: 'Lọc theo trạng thái hồ sơ' }) });
  const status = toolbar.getByRole('combobox');
  const refresh = toolbar.getByRole('button', { name: 'Làm mới', exact: true });
  await status.selectOption('UNDER_REVIEW');
  await toolbar.getByRole('searchbox').fill('HS-005');
  const table = page.getByRole('table', { name: 'Danh sách hồ sơ điều phối' });
  await expect(page.getByText('Tìm thấy 1 hồ sơ khớp “HS-005”.')).toBeVisible();
  await expect(table).toContainText('Cán bộ trong hồ sơ');
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(() => toolbar.evaluate(el => {
      const filter = el.querySelector('select');
      const button = filter?.parentElement?.nextElementSibling;
      if (!filter || !(button instanceof HTMLButtonElement)) return false;
      const filterBox = filter.getBoundingClientRect();
      const buttonBox = button.getBoundingClientRect();
      return buttonBox.left >= filterBox.right && Math.abs(buttonBox.top - filterBox.top) < 2;
    })).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }

  shouldFail = true;
  await refresh.click();
  await expect(page.getByRole('alert')).toContainText('Đang hiển thị dữ liệu đã tải trước đó.');
  await expect(table).toContainText(title);
  await expect(table.getByRole('button', { name: 'Chuyển cán bộ' })).toBeDisabled();

  shouldFail = false;
  title = 'Thủ tục sau khi làm mới';
  newOfficerName = 'Cán bộ tên mới';
  const readsBeforeRetry = directoryReads;
  await refresh.click();
  await expect(table).toContainText(title);
  await expect(table).toContainText(newOfficerName);
  await expect(table.getByRole('button', { name: 'Chuyển cán bộ' })).toBeEnabled();
  await expect(page.getByRole('alert').filter({ hasText: 'Chưa làm mới được danh sách' })).toHaveCount(0);
  await expect(toolbar.getByRole('searchbox')).toHaveValue('HS-005');
  await expect(status).toHaveValue('UNDER_REVIEW');
  expect(directoryReads).toBeGreaterThan(readsBeforeRetry);
  expect(params.at(-1)?.get('search')).toBe('HS-005');
  expect(params.at(-1)?.get('status')).toBe('UNDER_REVIEW');
  expect(params.at(-1)?.get('page')).toBe('1');
});
