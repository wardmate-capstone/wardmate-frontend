import { test, expect, type Page, type WebSocketRoute } from '@playwright/test';
import { authReply, mockWorkspaceAuth } from './fixtures/auth';

// Mock giao thức SignalR JSON (negotiate + WebSocket) của NotificationHub; không gọi BE thật.
const SEP = '\u001e';
const assigned = {
  id: 'nnnnnnnn-0000-4000-8000-000000000001', recipientUserId: 'ui-test', applicationId: 'aaaaaaaa-0000-4000-8000-000000000001',
  title: 'Hồ sơ được giao cho bạn', content: 'Hồ sơ HS-PC-01 có cập nhật. Vui lòng mở hồ sơ để xem chi tiết.',
  type: 'ASSIGNED_OFFICER', channel: 'IN_APP', isRead: false, readAt: null, actionUrl: null, createdAt: '2026-10-24T02:00:00Z',
};

async function mockHub(page: Page, options: { failNegotiate?: boolean; items?: unknown[]; unread?: number } = {}) {
  const hub = { invocations: [] as Array<{ target: string; arguments: unknown[] }>, socket: null as WebSocketRoute | null };
  await page.route('**/api/analytics-system/hubs/notifications/negotiate*', route => options.failNegotiate
    ? authReply(route, { status: 401, json: { code: 'auth.unauthorized' } })
    : authReply(route, { json: {
      negotiateVersion: 1, connectionId: 'c1', connectionToken: 't1',
      availableTransports: [{ transport: 'WebSockets', transferFormats: ['Text', 'Binary'] }],
    } }));
  await page.routeWebSocket(/\/api\/analytics-system\/hubs\/notifications/, ws => {
    hub.socket = ws;
    ws.onMessage(raw => {
      for (const frame of String(raw).split(SEP).filter(Boolean)) {
        const message = JSON.parse(frame);
        if (message.protocol) { ws.send('{}' + SEP); continue; }
        if (message.type !== 1) continue;
        hub.invocations.push({ target: message.target, arguments: message.arguments });
        const result = message.target === 'GetNotifications' ? (options.items ?? [assigned]) : message.target === 'GetUnreadCount' ? (options.unread ?? 1) : null;
        ws.send(JSON.stringify({ type: 3, invocationId: message.invocationId, result }) + SEP);
      }
    });
  });
  return hub;
}

/** Mục "Thông báo" trên sidebar (chuông trên header cũng tên "Thông báo" khi không có thông báo mới). */
const sidebarNotifications = (page: Page) => page.getByRole('complementary').getByRole('button', { name: 'Thông báo', exact: true });

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await mockWorkspaceAuth(page, ['FRONT_DESK_OFFICER']);
});

test('cán bộ nhận thông báo thật, thấy thông báo mới đẩy về và đánh dấu đã đọc', async ({ page }) => {
  const hub = await mockHub(page);
  await page.goto('/officer');
  // Vite vừa khởi động có thể còn "Đang tải phân hệ" vài giây.
  await expect(page.getByRole('button', { name: 'Thông báo, có 1 thông báo mới' })).toBeVisible({ timeout: 15_000 });

  await sidebarNotifications(page).click();
  const view = page.getByRole('region', { name: 'Danh sách thông báo ca trực' });
  await expect(view.getByText('Đang nhận thông báo mới tự động.')).toBeVisible();
  await expect(view.getByText('Hồ sơ được giao cho bạn')).toBeVisible();
  await expect(view.getByRole('button', { name: 'Mở hồ sơ' })).toBeVisible();

  hub.socket!.send(JSON.stringify({ type: 1, target: 'ReceiveNotification', arguments: [{
    ...assigned, id: 'nnnnnnnn-0000-4000-8000-000000000002', title: 'Có hồ sơ cần tiếp nhận', createdAt: '2026-10-24T03:00:00Z',
  }] }) + SEP);
  await expect(view.getByRole('listitem').first()).toContainText('Có hồ sơ cần tiếp nhận');

  // Toast "Hàng đợi phường" ở góc phải có thể che nút phía dưới: đóng trước khi bấm.
  await page.getByRole('button', { name: 'Đóng thông báo' }).click();
  // NOTIFY-READALL-01: một lệnh MarkAllRead(before) thay cho vòng lặp MarkRead từng thông báo.
  await view.getByRole('button', { name: 'Đánh dấu đã đọc tất cả' }).click();
  await expect.poll(() => hub.invocations.filter(x => x.target === 'MarkAllRead').map(x => x.arguments[0]))
    .toEqual(['2026-10-24T03:00:00Z']);
  await expect(view.getByRole('button', { name: 'Đánh dấu đã đọc tất cả' })).toBeDisabled();
});

test('mất kết nối máy chủ thông báo thì báo rõ, không hiện dữ liệu giả', async ({ page }) => {
  await mockHub(page, { failNegotiate: true });
  await page.goto('/officer');
  await sidebarNotifications(page).click({ timeout: 15_000 });
  const view = page.getByRole('region', { name: 'Danh sách thông báo ca trực' });
  await expect(view.getByText('Chưa cập nhật được thông báo mới. Hệ thống sẽ tự thử lại.')).toBeVisible();
  await expect(view.getByText('Chưa có thông báo.')).toBeVisible();
  await expect(view.getByRole('button', { name: 'Đánh dấu đã đọc tất cả' })).toBeDisabled();
});

test('FE-OFFICER-NOTIFY-1213: thông báo cần xử lý ngay nổi bật trên chuông, sidebar, tab trình duyệt, danh sách và toast', async ({ page }) => {
  const queue = { ...assigned, id: 'nnnnnnnn-0000-4000-8000-000000000003', applicationId: 'aaaaaaaa-0000-4000-8000-000000000003', title: 'Có hồ sơ cần tiếp nhận',
    content: 'Hồ sơ HS-PC-03 vừa được gửi và đang chờ cán bộ tiếp nhận.', type: 'APPLICATION_STATUS_CHANGED', createdAt: '2026-10-24T01:00:00Z' };
  const staffing = { ...assigned, id: 'nnnnnnnn-0000-4000-8000-000000000004', applicationId: null, title: 'Cập nhật lịch và nghỉ phép',
    content: 'Lịch trực của bạn đã thay đổi.', type: 'SYSTEM_ALERT', isRead: true, createdAt: '2026-10-24T00:00:00Z' };
  const hub = await mockHub(page, { items: [assigned, queue, staffing], unread: 2 });
  await page.goto('/officer');

  // Chuông header: nhãn nêu số cần xử lý ngay; sidebar có badge đỏ; tiêu đề tab có số chưa đọc.
  await expect(page.getByRole('button', { name: 'Thông báo, có 2 thông báo mới, 1 cần xử lý ngay' })).toBeVisible({ timeout: 15_000 });
  await expect(sidebarNotifications(page).locator('small.is-alert')).toHaveText('2');
  await expect(page).toHaveTitle(/^\(2\) Cán bộ Một cửa/);

  await sidebarNotifications(page).click();
  const view = page.getByRole('region', { name: 'Danh sách thông báo ca trực' });
  await expect(view.getByRole('alert')).toContainText('Bạn có 1 thông báo cần xử lý ngay');
  const items = view.getByRole('listitem');
  await expect(items).toHaveCount(3);
  await expect(items.nth(0)).toContainText('Cần xử lý ngay');
  await expect(items.nth(1)).toContainText('Hàng đợi phường');
  await expect(items.nth(2)).not.toContainText('Cần xử lý ngay');
  await page.screenshot({ path: 'test-results/officer-notifications-priority.png' });

  // Lọc "Cần xử lý ngay" chỉ còn hồ sơ được giao; đánh dấu đã đọc từng thông báo gọi MarkRead đúng mã.
  await view.getByRole('button', { name: /^Cần xử lý ngay/ }).click();
  await expect(items).toHaveCount(1);
  await view.getByRole('button', { name: 'Đánh dấu đã đọc: Hồ sơ được giao cho bạn' }).click();
  await expect.poll(() => hub.invocations.filter(x => x.target === 'MarkRead').map(x => x.arguments[0])).toEqual([assigned.id]);

  // Toast: hồ sơ được giao không tự tắt và có nhãn "Cần xử lý ngay"; nhiều hồ sơ mới vào hàng đợi được gộp lại.
  hub.socket!.send(JSON.stringify({ type: 1, target: 'ReceiveNotification', arguments: [{
    ...assigned, id: 'nnnnnnnn-0000-4000-8000-000000000010', title: 'Hồ sơ được giao cho bạn', createdAt: '2026-10-24T04:00:00Z',
  }] }) + SEP);
  const urgentToast = page.getByRole('alert').filter({ hasText: 'Vừa xong' });
  await expect(urgentToast).toContainText('Cần xử lý ngay');
  for (const n of [11, 12]) {
    hub.socket!.send(JSON.stringify({ type: 1, target: 'ReceiveNotification', arguments: [{
      ...queue, id: `nnnnnnnn-0000-4000-8000-0000000000${n}`, createdAt: `2026-10-24T04:${n}:00Z`,
    }] }) + SEP);
  }
  await expect(page.getByText('Có 2 hồ sơ mới cần tiếp nhận')).toBeVisible();
  await expect(page.getByText('Có hồ sơ cần tiếp nhận', { exact: true }).locator('xpath=ancestor::li[@data-sonner-toast]')).toHaveCount(0);
  await page.waitForTimeout(7_000);
  await expect(urgentToast).toBeVisible();
});
