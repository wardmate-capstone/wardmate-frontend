import { expect, test } from '@playwright/test';
import { authReply, mockWorkspaceAuth } from './fixtures/auth';
import { mockCatalog } from './fixtures/procedures';

const SEP = '\u001e';

test('thông báo mới kích hoạt Toast popup góc trên bên phải và cập nhật badge chuông realtime', async ({ page }) => {
  await mockCatalog(page);
  await mockWorkspaceAuth(page, ['REGISTERED_CITIZEN']);

  let connectionSocket: { send: (data: string) => void } | null = null;
  let initialLoaded = false;

  await page.route('**/api/analytics-system/hubs/notifications/negotiate*', (route) =>
    authReply(route, {
      json: {
        negotiateVersion: 1,
        connectionId: 'realtime-test',
        connectionToken: 'realtime-token',
        availableTransports: [{ transport: 'WebSockets', transferFormats: ['Text', 'Binary'] }],
      },
    })
  );

  await page.routeWebSocket(/\/api\/analytics-system\/hubs\/notifications/, (ws) => {
    connectionSocket = ws;
    ws.onMessage(async (raw) => {
      for (const frame of String(raw).split(SEP).filter(Boolean)) {
        const message = JSON.parse(frame);
        if (message.protocol) {
          ws.send('{}' + SEP);
          continue;
        }
        if (message.type !== 1) continue;
        if (message.target === 'GetNotifications') {
          ws.send(JSON.stringify({ type: 3, invocationId: message.invocationId, result: [] }) + SEP);
        } else if (message.target === 'GetUnreadCount') {
          ws.send(JSON.stringify({ type: 3, invocationId: message.invocationId, result: 0 }) + SEP);
          initialLoaded = true;
        }
      }
    });
  });

  await page.goto('/');

  // Chuông thông báo lúc đầu chưa có thông báo
  const bell = page.getByRole('button', { name: 'Thông báo', exact: true }).first();
  await expect(bell).toBeVisible();

  // Đợi WebSocket kết nối và hoàn tất tải dữ liệu ban đầu
  await expect.poll(() => Boolean(connectionSocket && initialLoaded)).toBe(true);

  // Giả lập backend bắn thông báo mới qua SignalR
  const newNotification = {
    id: 'notif-realtime-999',
    title: 'Hồ sơ đã được tiếp nhận tại quầy',
    content: 'Hồ sơ Đăng ký khai sinh HS-20261031-000041 đã được cán bộ Một cửa tiếp nhận.',
    type: 'DOCUMENTS_READY',
    isRead: false,
    applicationId: 'HS-20261031-000041',
    createdAt: new Date().toISOString(),
  };

  connectionSocket.send(
    JSON.stringify({
      type: 1,
      target: 'ReceiveNotification',
      arguments: [newNotification],
    }) + SEP
  );

  // 1. Kiểm tra Toast popup xuất hiện ở góc trên bên phải
  const toastPopup = page.getByText('Hồ sơ đã được tiếp nhận tại quầy');
  await expect(toastPopup).toBeVisible({ timeout: 5000 });
  await expect(page.getByText('Hồ sơ Đăng ký khai sinh HS-20261031-000041 đã được cán bộ Một cửa tiếp nhận.')).toBeVisible();

  // 2. Kiểm tra nút xem hồ sơ trong Toast
  const viewButton = page.getByRole('button', { name: 'Xem hồ sơ' });
  await expect(viewButton).toBeVisible();

  // 3. Kiểm tra badge số trên chuông nhảy số 1
  const updatedBell = page.getByRole('button', { name: /có 1 thông báo chưa đọc/ }).first();
  await expect(updatedBell).toBeVisible();
});

test('Ticker cán bộ dùng thông báo SignalR trong ngày, gộp nội dung trùng và mở đúng lịch ca', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mockCatalog(page);
  await mockWorkspaceAuth(page, ['FRONT_DESK_OFFICER'], ['iam.profile.read', 'workflow.staffing.read', 'workflow.queue.read']);
  await page.clock.setFixedTime(new Date('2026-11-18T02:00:00Z'));
  await page.route('**/api/v1/staffing/closures?*', route => authReply(route, { json: [] }));
  await page.route('**/api/analytics-system/hubs/notifications/negotiate*', route => authReply(route, { json: {
    negotiateVersion: 1, connectionId: 'ticker-test', connectionToken: 'ticker-token',
    availableTransports: [{ transport: 'WebSockets', transferFormats: ['Text', 'Binary'] }],
  } }));
  let sendNotification: ((notification: unknown) => void) | undefined;
  let loaded = false;
  await page.routeWebSocket(/\/api\/analytics-system\/hubs\/notifications/, ws => {
    sendNotification = notification => ws.send(JSON.stringify({ type: 1, target: 'ReceiveNotification', arguments: [notification] }) + SEP);
    ws.onMessage(raw => {
      for (const frame of String(raw).split(SEP).filter(Boolean)) {
        const message = JSON.parse(frame);
        if (message.protocol) ws.send('{}' + SEP);
        if (message.type !== 1) continue;
        let result: unknown;
        if (message.target === 'GetNotifications') result = [];
        if (message.target === 'GetUnreadCount') { result = 0; loaded = true; }
        ws.send(JSON.stringify({ type: 3, invocationId: message.invocationId, result }) + SEP);
      }
    });
  });
  await page.goto('/officer');
  await expect.poll(() => loaded).toBe(true);
  const ticker = page.getByRole('navigation', { name: 'Thông báo nghiệp vụ' });
  await expect(ticker).toHaveCount(0);
  const schedule = { id: 'shift-1', title: 'Cập nhật lịch và nghỉ phép', content: 'Lịch trực của bạn đã thay đổi.', type: 'SYSTEM_ALERT', isRead: false, createdAt: '2026-11-18T01:50:00Z' };
  sendNotification?.({ ...schedule, id: 'shift-old', createdAt: '2026-11-17T01:50:00Z' });
  sendNotification?.({ ...schedule, id: 'other-role', content: 'Có đơn nghỉ mới cần xem xét.' });
  sendNotification?.(schedule);
  sendNotification?.({ ...schedule, id: 'shift-2' });
  const change = ticker.getByRole('link', { name: schedule.content });
  await expect(change).toHaveCount(1);
  await expect(ticker.getByRole('link')).toHaveCount(1);
  const applicationId = '12345678-1234-4123-8123-123456789abc';
  sendNotification?.({ ...schedule, id: 'assigned', applicationId, type: 'ASSIGNED_OFFICER', title: 'Hồ sơ được giao cho bạn' });
  sendNotification?.({ ...schedule, id: 'assigned-again', applicationId: applicationId.toUpperCase(), type: 'ASSIGNED_OFFICER', title: 'Hồ sơ được phân công' });
  await expect(ticker.getByRole('link', { name: /Hồ sơ được/ })).toHaveCount(1);
  await expect(ticker.getByRole('link')).toHaveCount(2);
  await change.click();
  await expect(page).toHaveURL(/section=shifts&view=month/);
});
