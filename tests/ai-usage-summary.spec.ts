import { expect, test } from '@playwright/test';
import { mockWorkspaceAuth } from './fixtures/auth';
import { mockCatalog } from './fixtures/procedures';
import { mockAi } from './fixtures/aiKnowledge';

// AI-USAGE-STATS-1213: tách "tổng lượt" và "số người dùng duy nhất", dòng tổng không cộng cột người dùng.
const usage = (summary: Record<string, unknown> | null) => ({
  from: '2026-12-01', to: '2026-12-07', dailyRequestsPerUser: 30, dailyRequestsTotal: 500, maxOutputTokens: 4096, usedToday: 12,
  days: [{ date: '2026-12-01', operation: 'CHAT', success: 9, failed: 1, rejected: 0, promptTokens: 1, outputTokens: 1, totalTokens: 2 }],
  dailyGuestRequestsTotal: 200, dailyGuestRequestsPerIp: 10, guestUsedToday: 3, summary,
});
const summary = {
  from: '2026-12-01', to: '2026-12-07', days: 7, timeZone: 'UTC+07:00 (giờ Việt Nam)', periodStartUtc: '2026-11-30T17:00:00Z', periodEndUtc: '2026-12-07T17:00:00Z',
  dataSource: 'Nhật ký gọi AI của dịch vụ AIOCR.', generatedAtUtc: '2026-12-07T03:00:00Z',
  totalRequests: 128, success: 120, failed: 8, rejected: 5, uniqueUsers: 23, signedInRequests: 110, guestRequests: 18, chatRequests: 90, chatUniqueUsers: 17,
  byOperation: [
    { operation: 'CHAT', label: 'Trợ lý AI trả lời câu hỏi', requests: 90, success: 85, failed: 5, rejected: 3, uniqueUsers: 17, guestRequests: 18 },
    { operation: 'CITIZEN_ASSIST', label: 'Người dân nhờ AI rà soát hồ sơ', requests: 38, success: 35, failed: 3, rejected: 2, uniqueUsers: 15, guestRequests: 0 },
  ],
  byDate: [{ date: '2026-12-01', requests: 20, uniqueUsers: 7, guestRequests: 3, rejected: 0 }, { date: '2026-12-03', requests: 30, uniqueUsers: 9, guestRequests: 0, rejected: 1 }],
  definitions: [{ field: 'uniqueUsers', meaning: 'Một người hỏi 5 lần chỉ tính 1.' }],
};

async function openUsage(page: import('@playwright/test').Page, body: unknown) {
  await mockWorkspaceAuth(page, ['PROCEDURE_MANAGER']);
  await mockCatalog(page);
  const ai = await mockAi(page);
  ai.usage = body as Record<string, unknown>;
  await page.goto('/procedure-manager');
  await page.locator('aside').getByRole('button', { name: 'Dữ liệu kiến thức AI', exact: true }).click();
  await page.getByRole('tab', { name: 'Lượt dùng AI' }).click();
  return ai;
}

test('summary separates requests from unique users and never sums the user column', async ({ page }) => {
  const ai = await openUsage(page, usage(summary));
  await expect(page.getByText('Kỳ thống kê:')).toContainText('01/12/2026 – 07/12/2026 (7 ngày, giờ Việt Nam)');
  await expect(page.getByText('Tổng lượt sử dụng')).toBeVisible();
  await expect(page.getByText('Thành công 120 · Lỗi 8')).toBeVisible();
  await expect(page.getByText('Lượt của khách chưa đăng nhập')).toBeVisible();
  await page.getByRole('button', { name: 'Giải thích: Số người dùng duy nhất' }).click();
  await expect(page.getByText('Một người hỏi 5 lần chỉ tính 1.')).toBeVisible();
  // Dòng "Cả kỳ": 23 người (từ summary), không phải 17 + 15 = 32.
  const total = page.getByRole('row', { name: /Cả kỳ/ });
  await expect(total).toContainText('128');
  await expect(total).toContainText('23');
  await expect(total).not.toContainText('32');
  await expect(page.getByText('Số người mỗi ngày không cộng dồn được', { exact: false })).toBeVisible();
  await expect(page.getByText('Nguồn dữ liệu: Nhật ký gọi AI của dịch vụ AIOCR.')).toContainText('Cập nhật lúc 07/12/2026 10:00');
  await expect(page.getByText('Hạn mức hôm nay')).toBeVisible();
  await page.getByText('Token Gemini theo chức năng (theo dõi chi phí)').click();
  await expect(page.getByRole('row', { name: /Trợ lý hỏi đáp/ })).toContainText('2');
  await page.getByRole('button', { name: 'Hôm nay' }).click();
  await expect.poll(() => ai.requests.filter(r => r.path.endsWith('/usage')).some(r => r.query.get('from') === r.query.get('to'))).toBe(true);
});

test('old backend without summary keeps the previous tables', async ({ page }) => {
  await openUsage(page, usage(null));
  await expect(page.getByText('Tổng cộng')).toBeVisible();
  await expect(page.getByText('Tổng lượt sử dụng')).toHaveCount(0);
});
