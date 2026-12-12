import { test, expect } from '@playwright/test';
import { mockWorkspaceAuth } from './fixtures/auth';
import { mockCatalog } from './fixtures/procedures';
import { mockAnalytics } from './fixtures/analytics';

test('Manager tổng quan: bố cục desktop/mobile và lối vào công việc điều hành', async ({ page }) => {
  await mockWorkspaceAuth(page, ['MANAGER'], ['workflow.dispatch.read', 'workflow.staffing.read', 'workflow.consultation.read']);
  await mockCatalog(page); await mockAnalytics(page);
  await page.goto('/manager');
  const dashboard = page.locator('.manager-overview');
  await expect(dashboard.getByRole('heading', { name: 'Cần theo dõi', exact: true })).toBeVisible();
  await expect(dashboard.locator('.manager-overview-watch .is-overdue')).toContainText('2');
  const work = dashboard.getByRole('region', { name: 'Công việc điều hành' });
  await expect(work.getByRole('button')).toHaveCount(4);
  for (const width of [1440, 1024, 768, 390, 360]) {
    await page.setViewportSize({ width, height: 1000 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await expect(dashboard.getByRole('button', { name: 'Làm mới dữ liệu' })).toBeVisible();
    await page.screenshot({ path: `test-results/manager-overview-${width}.png`, fullPage: true });
  }
  await work.getByRole('button', { name: /Duyệt nghỉ phép/ }).click();
  await expect(page.getByRole('main').getByRole('heading', { name: 'Duyệt nghỉ phép', exact: true }).first()).toBeVisible();
});

test('Manager tổng quan: giữ trạng thái rỗng và ẩn lối tắt khi không có quyền', async ({ page }) => {
  await mockWorkspaceAuth(page, ['MANAGER'], []);
  await mockCatalog(page); const state = await mockAnalytics(page); state.empty = true;
  await page.goto('/manager');
  const dashboard = page.locator('.manager-overview');
  await expect(dashboard.getByText('Chưa có đánh giá trong kỳ đã chọn.')).toBeVisible();
  await expect(dashboard.getByRole('region', { name: 'Công việc điều hành' })).toHaveCount(0);
  await expect(dashboard.getByRole('img', { name: 'Biểu đồ lượt hoạt động tiền kiểm', exact: true })).toHaveCount(0);
  await expect(dashboard.locator('.manager-overview-metric').first()).toContainText('0');
});

test('Manager đọc tên từ API phản hồi, không tra hồ sơ thừa và mở được góp ý dài', async ({ page }) => {
  await mockWorkspaceAuth(page, ['MANAGER']); await mockCatalog(page);
  const state = await mockAnalytics(page); state.enrichedFeedback = true;
  const extraLookups: string[] = [];
  page.on('request', request => { if (/\/api\/v1\/officer\/applications\/[^/?]+(?:\?|$)/.test(request.url())) extraLookups.push(request.url()); });
  await page.goto('/manager');
  await page.locator('aside').getByRole('button', { name: 'Báo cáo phản hồi', exact: true }).click();
  await expect(page.getByRole('cell', { name: 'Nguyễn Văn An', exact: true })).toBeVisible();
  await expect(page.getByText('HS-P01-2026-001', { exact: true })).toBeVisible();
  await expect(page.getByText('Chứng thực bản sao', { exact: true })).toBeVisible();
  expect(extraLookups).toHaveLength(0);
  await page.getByText('Xem đầy đủ góp ý', { exact: true }).click();
  await expect(page.getByText('Cán bộ hướng dẫn rõ ràng. '.repeat(15).trim(), { exact: true })).toBeVisible();
  await page.screenshot({ path: 'test-results/analytics-feedback-enriched-desktop.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 1000 });
  await expect.poll(async () => (await page.getByRole('dialog', { name: 'Góp ý của người dân', exact: true }).boundingBox())!.width).toBeLessThanOrEqual(390);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/analytics-feedback-enriched-mobile.png', fullPage: true });
});

test('Manager: đủ sáu GET, phân trang và dữ liệu thiếu/null', async ({ page }) => {
  await mockWorkspaceAuth(page, ['MANAGER']); await mockCatalog(page); const state = await mockAnalytics(page);
  await page.goto('/manager');
  await expect(page.getByRole('heading', { name: 'Kết quả tiền kiểm trong kỳ' })).toBeVisible();
  await expect(page.getByText('Chưa đủ dữ liệu tổng hợp:').first()).toBeVisible();
  await expect(page.getByText('Chưa đủ dữ liệu', { exact: true }).first()).toBeVisible();
  await page.locator('aside').getByRole('button', { name: 'Thống kê thủ tục', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Thống kê theo thủ tục' })).toBeVisible();
  await page.getByRole('button', { name: 'Trang sau' }).click();
  await expect(page.getByRole('navigation', { name: 'Phân trang thống kê' })).toContainText(/Trang\s*2\s*\/2\s*·\s*21\s*kết quả/);
  // Mục "Hiệu suất cán bộ" đã ẩn (FE-MANAGER-HIDE-PERF-OFFICERS-1212).
  await expect(page.locator('aside').getByRole('button', { name: 'Hiệu suất cán bộ', exact: true })).toHaveCount(0);
  await page.locator('aside').getByRole('button', { name: 'Báo cáo phản hồi', exact: true }).click();
  await expect(page.getByText('Hỗ trợ tận tình')).toBeVisible();
  // Mục "Mức độ hài lòng" đã ẩn (FE-MANAGER-HIDE-STATS-1212); feedback/summary vẫn được Tổng quan gọi.
  await expect(page.locator('aside').getByRole('button', { name: 'Mức độ hài lòng', exact: true })).toHaveCount(0);
  for (const route of ['overview', 'trends', 'procedures', 'feedback', 'feedback/summary']) expect(state.requests.some(item => item.path.endsWith('/analytics/' + route))).toBe(true);
});

test('Manager: 403 và response sai cấu trúc không hiện số liệu giả', async ({ page }) => {
  await mockWorkspaceAuth(page, ['MANAGER']); await mockCatalog(page); const state = await mockAnalytics(page); state.fail = 'analytics.forbidden';
  await page.goto('/manager'); await expect(page.getByText('Không có phạm vi phường phù hợp.').first()).toBeVisible();
  await expect(page.getByRole('img', { name: 'Biểu đồ lượt hoạt động tiền kiểm', exact: true })).toHaveCount(0);
  state.fail = ''; state.malformed = true; await page.getByRole('button', { name: 'Thử lại', exact: true }).first().click();
  await expect(page.getByText(/Dữ liệu không đúng định dạng/).first()).toBeVisible();
});

test.skip('Admin: xác nhận POST 202 rồi GET theo dõi job, validation ID', async ({ page }) => {
  await mockWorkspaceAuth(page, ['IT_ADMIN']); const state = await mockAnalytics(page);
  await page.goto('/admin'); await page.locator('aside').getByRole('button', { name: 'Cập nhật thống kê' }).click();
  await page.getByRole('main').getByRole('button', { name: 'Cập nhật thống kê', exact: true }).click();
  await page.getByRole('button', { name: 'Bắt đầu cập nhật' }).click();
  await expect(page.getByText('Trạng thái: Hoàn tất')).toBeVisible();
  expect(state.requests.filter(item => item.method === 'POST')).toHaveLength(1);
  expect(state.requests.some(item => item.path.endsWith('/jobs/123'))).toBe(true);
  await expect(page.getByText('Đã tổng hợp xong số liệu.', { exact: false })).toBeVisible();
  await page.screenshot({ path: 'test-results/admin-analytics-update-desktop.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(async () => (await page.getByRole('main').boundingBox())!.x).toBeLessThanOrEqual(1);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/admin-analytics-update-mobile.png', fullPage: true });
  await page.getByText('Tra cứu lần cập nhật cũ', { exact: true }).click();
  await page.getByLabel('Mã tác vụ', { exact: true }).fill('abc'); await page.getByRole('button', { name: 'Tra cứu' }).click();
  await expect(page.getByText('Mã tác vụ gồm 1–30 chữ số.')).toBeVisible();
});

test.skip('Admin: jobs_disabled giữ form và không báo hoàn tất', async ({ page }) => {
  await mockWorkspaceAuth(page, ['IT_ADMIN']); const state = await mockAnalytics(page); state.fail = 'analytics.jobs_disabled';
  await page.goto('/admin'); await page.locator('aside').getByRole('button', { name: 'Cập nhật thống kê' }).click();
  await page.getByRole('main').getByRole('button', { name: 'Cập nhật thống kê', exact: true }).click(); await page.getByRole('button', { name: 'Bắt đầu cập nhật' }).click();
  await expect(page.getByRole('alert')).toContainText('Chức năng chưa được bật.'); await expect(page.getByText('Trạng thái: Hoàn tất')).toHaveCount(0);
});

test('Schema: ngày biên, năm nhuận, rating, comment, page và giờ Việt Nam', async ({ page }) => {
  await mockWorkspaceAuth(page, ['MANAGER']); await mockAnalytics(page); await mockCatalog(page); await page.goto('/manager');
  const result = await page.evaluate(async () => {
    const m = await import('/src/lib/api/analytics.ts');
    return {
      leap: m.dateRangeSchema.safeParse({ from: '2024-01-01', to: '2024-12-31' }).success,
      long: m.dateRangeSchema.safeParse({ from: '2024-01-01', to: '2025-01-01' }).success,
      badDate: m.dateRangeSchema.safeParse({ from: '2025-02-29', to: '2025-03-01' }).success,
      reversed: m.dateRangeSchema.safeParse({ from: '2024-02-01', to: '2024-01-01' }).success,
      future: m.dateRangeSchema.safeParse({ from: '2099-01-01', to: '2099-01-02' }).success,
      ratings: [0, 1, 5, 6, 1.5].map(rating => m.feedbackInputSchema.safeParse({ rating, comment: '' }).success),
      lengths: [2000, 2001].map(length => m.feedbackInputSchema.safeParse({ rating: 5, comment: 'a'.repeat(length) }).success),
      page: [0, 1, 100001].map(page => m.analyticsQuerySchema.safeParse({ from: '2024-01-01', to: '2024-01-02', page, pageSize: 20 }).success),
    };
  });
  expect(result).toEqual({ leap: true, long: false, badDate: false, reversed: false, future: false, ratings: [false, true, true, false, false], lengths: [true, false], page: [false, true, false] });
});

test('Manager: đổi kỳ đưa trang về 1, từ chối khoảng ngày đảo ngược', async ({ page }) => {
  await mockWorkspaceAuth(page, ['MANAGER']); await mockCatalog(page); const state = await mockAnalytics(page);
  await page.goto('/manager'); await page.locator('aside').getByRole('button', { name: 'Thống kê thủ tục', exact: true }).click();
  await page.getByRole('button', { name: 'Trang sau' }).click(); await expect(page.getByRole('navigation', { name: 'Phân trang thống kê' })).toContainText(/Trang\s*2\s*\/2\s*·\s*21\s*kết quả/);
  await page.getByLabel('Từ ngày', { exact: true }).fill('2024-01-01'); await page.getByLabel('Đến ngày', { exact: true }).fill('2024-12-31'); await page.getByRole('button', { name: 'Áp dụng' }).click();
  await expect(page.getByRole('navigation', { name: 'Phân trang thống kê' })).toContainText(/Trang\s*1\s*\/2\s*·\s*21\s*kết quả/);
  expect(state.requests.some(item => item.query.get('from') === '2024-01-01' && item.query.get('to') === '2024-12-31' && item.query.get('page') === '1')).toBe(true);
  const before = state.requests.length;
  await page.getByLabel('Từ ngày', { exact: true }).fill('2025-01-01'); await page.getByRole('button', { name: 'Áp dụng' }).click();
  await expect(page.getByRole('alert')).toContainText('Ngày kết thúc phải từ ngày bắt đầu.'); expect(state.requests.length).toBe(before);
  const from = await page.getByLabel('Từ ngày', { exact: true }).boundingBox();
  const to = await page.getByLabel('Đến ngày', { exact: true }).boundingBox();
  const apply = await page.getByRole('button', { name: 'Áp dụng' }).boundingBox();
  expect(Math.abs(from!.y - to!.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(from!.y - apply!.y)).toBeLessThanOrEqual(2);
  await expect(page.getByLabel('Đến ngày', { exact: true })).toHaveAttribute('aria-invalid', 'true');
  await page.screenshot({ path: 'test-results/analytics-date-error-desktop.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(async () => (await page.getByRole('main').boundingBox())!.x).toBeLessThanOrEqual(1);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/analytics-date-error-mobile.png', fullPage: true });
});

test.skip('Admin: job còn xếp hàng không báo hoàn tất và cập nhật qua polling', async ({ page }) => {
  await mockWorkspaceAuth(page, ['IT_ADMIN']); const state = await mockAnalytics(page); state.jobState = 'Enqueued';
  await page.goto('/admin'); await page.locator('aside').getByRole('button', { name: 'Cập nhật thống kê' }).click();
  await page.getByRole('main').getByRole('button', { name: 'Cập nhật thống kê', exact: true }).click(); await page.getByRole('button', { name: 'Bắt đầu cập nhật' }).click();
  await expect(page.getByText('Trạng thái: Đã xếp hàng')).toBeVisible(); await expect(page.getByText('Trạng thái: Hoàn tất')).toHaveCount(0);
  state.jobState = 'Succeeded'; await expect(page.getByText('Trạng thái: Hoàn tất')).toBeVisible({ timeout: 10000 });
  expect(state.requests.filter(item => item.method === 'POST')).toHaveLength(1);
});

test('Manager: từ chối response sai kỳ, sai trang và xu hướng trùng ngày', async ({ page }) => {
  await mockWorkspaceAuth(page, ['MANAGER']); await mockCatalog(page); const state = await mockAnalytics(page); state.wrongPeriod = true;
  await page.goto('/manager'); await expect(page.getByText('Kỳ thống kê trả về không khớp bộ lọc. Vui lòng tải lại.').first()).toBeVisible();
  await expect(page.getByRole('img', { name: 'Biểu đồ lượt hoạt động tiền kiểm', exact: true })).toHaveCount(0);
  state.wrongPeriod = false; state.duplicateDay = true;
  await page.getByRole('button', { name: 'Làm mới dữ liệu' }).click();
  await expect(page.getByRole('heading', { name: 'Kết quả tiền kiểm trong kỳ' })).toBeVisible();
  await expect(page.getByText('Dữ liệu xu hướng thiếu hoặc trùng ngày. Vui lòng tải lại.')).toBeVisible();
  state.wrongPage = true;
  await page.locator('aside').getByRole('button', { name: 'Thống kê thủ tục', exact: true }).click();
  await expect(page.getByText('Trang thống kê trả về không khớp yêu cầu. Vui lòng tải lại.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Thống kê theo thủ tục' })).toHaveCount(0);
});

test('Validation: GUID .NET, GUID rỗng, pageSize và mã job tại biên', async ({ page }) => {
  await mockWorkspaceAuth(page, ['MANAGER']); await mockCatalog(page); await mockAnalytics(page); await page.goto('/manager');
  const result = await page.evaluate(async () => {
    const m = await import('/src/lib/api/analytics.ts');
    return {
      guid: ['10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000', 'not-an-id'].map(id => m.guidSchema.safeParse(id).success),
      pageSize: [0, 1, 100, 101].map(pageSize => m.analyticsQuerySchema.safeParse({ from: '2024-01-01', to: '2024-01-01', page: 1, pageSize }).success),
      job: ['', '1', '1'.repeat(30), '1'.repeat(31), '１２３', '-1'].map(id => m.jobIdSchema.safeParse(id).success),
      coverage: m.coverageSchema.safeParse({ from: '2024-01-01', to: '2024-01-02', missingDates: ['2024-01-03'], oldestSourceAtUtc: null, latestRefreshAtUtc: null, timeZone: 'Asia/Ho_Chi_Minh' }).success,
    };
  });
  expect(result).toEqual({ guid: [true, false, false], pageSize: [false, true, true, false], job: [false, true, true, false, false, false], coverage: false });
});

test.skip('Admin: lỗi ngày từ BE đóng xác nhận và focus đúng ô ngày', async ({ page }) => {
  await mockWorkspaceAuth(page, ['IT_ADMIN']); await mockAnalytics(page);
  await page.route('**/api/v1/analytics/jobs/rebuild', async route => {
    if (route.request().method() !== 'POST') return route.fallback();
    const { authReply } = await import('./fixtures/auth');
    return authReply(route, { status: 400, json: { title: 'Khoảng ngày chưa hợp lệ.', errors: { To: ['Kiểm tra lại ngày kết thúc.'] } } });
  });
  await page.goto('/admin'); await page.locator('aside').getByRole('button', { name: 'Cập nhật thống kê' }).click();
  await page.getByRole('main').getByRole('button', { name: 'Cập nhật thống kê', exact: true }).click(); await page.getByRole('button', { name: 'Bắt đầu cập nhật' }).click();
  await expect(page.getByRole('dialog', { name: 'Xác nhận cập nhật thống kê' })).toHaveCount(0);
  await expect(page.getByText('Kiểm tra lại ngày kết thúc.', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Đến ngày', { exact: true })).toBeFocused();
});

test('Admin: ẩn trang Cập nhật thống kê và Phát thông báo; URL cũ về Tổng quan, Tổng quan không gọi API phát thông báo', async ({ page }) => {
  await mockWorkspaceAuth(page, ['IT_ADMIN'], ['iam.profile.read', 'notifications.deliveries.read']); await mockAnalytics(page);
  const deliveryCalls: string[] = [];
  await page.route('**/api/v1/admin/notification-deliveries**', route => { deliveryCalls.push(route.request().url()); return route.fulfill({ status: 200, json: { items: [], page: 1, pageSize: 1, total: 0 } }); });
  for (const section of ['analytics-jobs', 'notification-deliveries']) {
    await page.goto(`/admin?section=${section}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Tổng quan', exact: true })).toBeVisible({ timeout: 30000 });
  }
  const aside = page.locator('aside');
  await expect(aside.getByRole('button', { name: 'Cập nhật thống kê', exact: true })).toHaveCount(0);
  await expect(aside.getByRole('button', { name: 'Phát thông báo', exact: true })).toHaveCount(0);
  expect(deliveryCalls).toHaveLength(0);
});
