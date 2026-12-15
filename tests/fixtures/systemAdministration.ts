import type { Page } from '@playwright/test';
import { authReply, mockWorkspaceAuth } from './auth';

export const eventId = 'aaaaaaaa-0000-0000-0000-000000000001';
export const auditId = 'aaaaaaaa-0000-0000-0000-000000000002';
export const actorId = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
export const auditEvent = {
  eventId, source: 'workflow', schema: 'public', entity: 'applications', entityKey: { id: eventId }, action: 'UPDATE',
  before: { status: 'SUBMITTED', comment: '[REDACTED]' }, after: { status: 'UNDER_REVIEW', comment: '[REDACTED]' },
  actorId: null, clientIp: null, traceId: 'trace-audit-test', occurredAtUtc: '2026-11-03T01:30:00Z',
};
export const settingAudit = {
  id: auditId, actorId, action: 'system.setting.updated', entityKey: 'analytics.lookbackDays', previousValue: 7,
  newValue: 14, version: 1, reason: 'Điều chỉnh kỳ tổng hợp kiểm thử', clientIp: null, traceId: 'trace-setting-test', occurredAtUtc: '2026-11-03T02:30:00Z',
};
type MockSetting = { key: string; value: number; version: number; updatedBy: string | null; updatedAtUtc: string | null; group: string; service: string; label: string; unit: string; min: number; max: number; defaultValue: number; description: string; isDefault: boolean };
const row = (key: string, group: string, label: string, unit: string, min: number, max: number, value: number): MockSetting =>
  ({ key, value, version: 0, updatedBy: null, updatedAtUtc: null, group, service: 'TEST', label, unit, min, max, defaultValue: value, description: `Mô tả ${label}.`, isDefault: true });
/** Một phần danh mục SYS-SETTINGS-1212 đủ để thử từng loại ô nhập. */
export function catalog(): MockSetting[] {
  return [
    row('ai.dailyCitizenAssistPerUser', 'AI', 'Lượt AI rà soát hồ sơ của người dân mỗi ngày', 'lượt', 0, 1000, 3),
    row('ai.dailyRequestsTotal', 'AI', 'Tổng lượt AI toàn hệ thống mỗi ngày', 'lượt', 0, 1000000, 500),
    row('ai.maxOutputTokens', 'AI', 'Độ dài tối đa câu trả lời AI', 'token', 256, 8192, 4096),
    row('ai.reviewTemperaturePercent', 'AI', 'Độ ngẫu nhiên khi AI rà soát', '% (0–200; -1 = mặc định Gemini)', -1, 200, 20),
    row('deadline.workingMinutes', 'DEADLINE', 'Thời hạn tiền kiểm', 'phút làm việc', 60, 100000, 2700),
    row('deadline.dayStartMinute', 'DEADLINE', 'Giờ bắt đầu làm việc', 'phút từ 00:00 (UTC+07)', 0, 1439, 450),
    row('deadline.dayEndMinute', 'DEADLINE', 'Giờ kết thúc làm việc', 'phút từ 00:00 (UTC+07)', 1, 1440, 990),
    row('deadline.workingDaysMask', 'DEADLINE', 'Ngày làm việc trong tuần', 'mặt nạ bit', 1, 127, 31),
    row('deadline.pauseOnRevision', 'DEADLINE', 'Tạm dừng hạn khi chờ bổ sung', '0 = không, 1 = có', 0, 1, 1),
    row('file.supportingDocumentMaxMb', 'SYSTEM', 'Dung lượng giấy tờ kèm theo tối đa', 'MB', 1, 20, 20),
    row('auth.accessTokenMinutes', 'SYSTEM', 'Thời hạn phiên đăng nhập (access token)', 'phút', 1, 60, 15),
    row('analytics.lookbackDays', 'SYSTEM', 'Số ngày thống kê tính lại mỗi lần', 'ngày', 1, 366, 7),
  ];
}
export async function mockSystemAdministration(page: Page, permissions?: string[]) {
  await mockWorkspaceAuth(page, ['IT_ADMIN'], permissions);
  const state = {
    requests: [] as { method: string; path: string; query: Record<string, string>; body: unknown }[],
    settings: catalog(),
    listError: '', detailError: false, wrongDetail: false, wrongPage: false, invalidResponse: false,
    conflict: false, failAfterSave: false, validationError: false, empty: false,
  };
  await page.route('http://localhost:5000/api/analytics-system/api/v1/system/**', async route => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return authReply(route, { status: 204 });
    const url = new URL(request.url());
    const path = url.pathname;
    const method = request.method();
    const body = request.postData() ? request.postDataJSON() : null;
    state.requests.push({ method, path, query: Object.fromEntries(url.searchParams), body });
    const settingMatch = /\/settings\/([^/]+?)(\/reset)?$/.exec(path);
    if (settingMatch && (method === 'PUT' || method === 'POST')) {
      const index = state.settings.findIndex(item => item.key === decodeURIComponent(settingMatch[1]));
      if (index < 0) return authReply(route, { status: 404, json: { code: 'system.setting_not_found' } });
      const current = state.settings[index];
      if (state.conflict) {
        state.settings[index] = { ...current, value: current.key === 'deadline.workingMinutes' ? 3000 : current.value + 1, version: current.version + 1, isDefault: false, updatedBy: actorId, updatedAtUtc: '2026-12-12T02:00:00Z' };
        return authReply(route, { status: 409, json: { code: 'system.setting_conflict' } });
      }
      if (state.validationError) return authReply(route, { status: 400, json: { code: 'system.invalid_setting', detail: 'Giờ bắt đầu làm việc phải nhỏ hơn giờ kết thúc.' } });
      if (body.expectedVersion !== current.version) return authReply(route, { status: 409, json: { code: 'system.setting_conflict' } });
      state.settings[index] = settingMatch[2]
        ? { ...current, value: current.defaultValue, version: 0, isDefault: true, updatedBy: null, updatedAtUtc: null }
        : { ...current, value: body.value, version: current.version + 1, isDefault: false, updatedBy: actorId, updatedAtUtc: '2026-12-12T02:00:00Z' };
      if (state.failAfterSave) return authReply(route, { status: 503, json: {} });
      return authReply(route, { json: state.settings[index] });
    }
    if (path.endsWith('/settings')) return authReply(route, { json: state.settings });
    if (settingMatch) return authReply(route, { json: state.settings.find(item => item.key === decodeURIComponent(settingMatch[1])) });
    const business = path.includes('audit-events');
    const detail = /\/[0-9a-f-]{36}$/.test(path);
    if (detail) {
      if (state.detailError) return authReply(route, { status: 404, json: { code: business ? 'audit.not_found' : 'system.audit_not_found' } });
      return authReply(route, { json: business ? { ...auditEvent, eventId: state.wrongDetail ? auditId : path.split('/').at(-1) } : settingAudit });
    }
    if (state.listError) return authReply(route, { status: state.listError === 'analytics.forbidden' ? 403 : 503, json: { code: state.listError } });
    if (state.invalidResponse) return authReply(route, { json: { items: null } });
    const pageNumber = Number(url.searchParams.get('page') || 1);
    const pageSize = Number(url.searchParams.get('pageSize') || 20);
    const items = state.empty ? [] : business ? Array.from({ length: pageNumber === 1 ? pageSize : 1 }, (_, index) => ({ ...auditEvent, eventId: `aaaaaaaa-0000-0000-0000-${String((pageNumber - 1) * pageSize + index + 1).padStart(12, '0')}` })) : [settingAudit];
    return authReply(route, { json: { items, page: state.wrongPage ? pageNumber + 1 : pageNumber, pageSize, totalCount: state.empty ? 0 : business ? pageSize + 1 : 1, coverage: null, unassignedDeadlines: null } });
  });
  return state;
}
