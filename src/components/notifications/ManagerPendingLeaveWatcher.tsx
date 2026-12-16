import { useEffect } from 'react';
import { staffingApi } from '@/lib/api/staffing';
import { workScheduleApi } from '@/lib/api/workSchedules';
import { addCalendarDays, vietnamToday } from '@/lib/calendarRules';
import { calendarDate, scheduleDay, scheduleTime } from '@/lib/scheduleCalendar';
import { vietnamIso } from '@/lib/staffingValidation';
import { useNotificationStore } from '@/stores/notificationStore';
import { useStaffAccess, useStaffDirectory, useStaffQuery } from '@/components/staffing/shared';

/** Kiểm tra đơn chờ duyệt mỗi 30 giây khi trang Manager đang mở. */
const POLL_MS = 30_000;
/** Lần đầu trên trình duyệt này: chỉ báo đơn gửi trong 24 giờ gần nhất, tránh báo dồn đơn cũ. */
const FIRST_RUN_WINDOW_MS = 24 * 60 * 60 * 1000;
/** Số đoạn 92 ngày cần đọc đơn nghỉ (BE giới hạn 93 ngày mỗi lần gọi). */
const LEAVE_CHUNKS = 4;
const seenKey = (userId: string) => `wardmate.pendingLeaveSeen.${userId}`;

function readSeen(userId: string): Set<string> | null {
  try { const raw = localStorage.getItem(seenKey(userId)); return raw ? new Set(JSON.parse(raw) as string[]) : null; } catch { return null; }
}
function writeSeen(userId: string, ids: Iterable<string>) {
  try { localStorage.setItem(seenKey(userId), JSON.stringify([...ids].slice(-500))); } catch { /* bỏ qua */ }
}

/**
 * BE chưa đẩy thông báo realtime đơn nghỉ/nghỉ theo ca cho Manager, nên FE tự kiểm tra danh sách chờ duyệt.
 * Đơn mới → toast "Có đơn nghỉ phép cần xử lý" và lưu vào chuông (thông báo cục bộ trên trình duyệt này).
 */
export function ManagerPendingLeaveWatcher() {
  const { user, manager, can } = useStaffAccess();
  const enabled = Boolean(user && manager && can('workflow.staffing.manage'));
  const directory = useStaffDirectory(enabled);
  const addLocal = useNotificationStore((s) => s.addLocalNotification);
  const today = vietnamToday();
  const pending = useStaffQuery(['manager-pending-leave-watch', today], async (signal) => {
    // BE GET /staffing/leaves chỉ nhận khoảng tối đa 93 ngày → chia thành các đoạn 92 ngày (≈ 7 ngày trước đến 1 năm tới).
    const ranges = Array.from({ length: LEAVE_CHUNKS }, (_, i) => addCalendarDays(today, -7 + i * 92));
    // Hai nguồn độc lập: một nguồn lỗi không làm mất thông báo của nguồn còn lại.
    const [leaveResults, changes, consultations] = await Promise.all([
      Promise.allSettled(ranges.map((from) => staffingApi.leaves(vietnamIso(`${from}T00:00`), vietnamIso(`${addCalendarDays(from, 92)}T00:00`), signal))),
      workScheduleApi.changes(1, 'PENDING', signal, 100).then((r) => r.items).catch(() => null),
      // Yêu cầu tham vấn cán bộ gửi lên, đang chờ Manager điều phối (20 yêu cầu mới nhất).
      staffingApi.inbox(1, signal, 'PENDING_DISPATCH').then((r) => r.items).catch(() => null),
    ]);
    const leaves = new Map<string, Awaited<ReturnType<typeof staffingApi.leaves>>[number]>();
    for (const result of leaveResults) if (result.status === 'fulfilled') for (const leave of result.value) if (leave.status === 'PENDING') leaves.set(leave.id, leave);
    if (changes === null && consultations === null && leaveResults.every((r) => r.status === 'rejected')) throw new Error('Chưa kiểm tra được đơn chờ xử lý.');
    return { leaves: [...leaves.values()], changes: changes ?? [], consultations: consultations ?? [] };
  }, enabled, POLL_MS);

  useEffect(() => {
    if (!enabled || !user || !pending.data) return;
    const name = (id: string) => { const o = directory.data?.find((x) => x.id.toLowerCase() === id.toLowerCase()); return o?.fullName || o?.username || 'Cán bộ'; };
    const stored = readSeen(user.id);
    const seen = stored ?? new Set<string>();
    const fresh = (createdAt?: string | null) => stored !== null || (createdAt ? Date.now() - Date.parse(createdAt) <= FIRST_RUN_WINDOW_MS : false);
    for (const leave of pending.data.leaves) {
      const key = `leave:${leave.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (!fresh(leave.createdAtUtc)) continue;
      const from = calendarDate(scheduleDay(leave.startsAtUtc)), to = calendarDate(scheduleDay(new Date(Date.parse(leave.endsAtUtc) - 1).toISOString()));
      addLocal({
        id: `local-leave-${leave.id}`, type: 'SYSTEM_ALERT', title: 'Có đơn nghỉ phép cần xử lý',
        content: `${name(leave.officerId)} xin nghỉ ${from === to ? from : `${from} – ${to}`}.`,
        actionUrl: '/manager?section=leaves', createdAt: leave.createdAtUtc || new Date().toISOString(),
      });
    }
    for (const change of pending.data.changes) {
      const key = `shift:${change.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (!fresh(change.createdAtUtc)) continue;
      addLocal({
        id: `local-shift-${change.id}`, type: 'SYSTEM_ALERT', title: 'Có đơn nghỉ theo ca cần xử lý',
        content: `${name(change.officerId)} xin nghỉ ca ${scheduleTime(change.originalStart)}–${scheduleTime(change.originalEnd)} ngày ${calendarDate(scheduleDay(change.originalStart))}.`,
        actionUrl: '/manager?section=leaves&view=changes', createdAt: change.createdAtUtc || new Date().toISOString(),
      });
    }
    for (const item of pending.data.consultations) {
      const key = `consult:${item.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (!fresh(item.createdAtUtc)) continue;
      addLocal({
        id: `local-consult-${item.id}`, type: 'SYSTEM_ALERT', title: 'Có yêu cầu tham vấn cần điều phối',
        content: `${name(item.requestedBy)}: ${item.question.length > 90 ? item.question.slice(0, 90) + '…' : item.question}`,
        actionUrl: '/manager?section=consultations', createdAt: item.createdAtUtc,
      });
    }
    writeSeen(user.id, seen);
    // Tên cán bộ có thể tải sau; không chạy lại chỉ vì danh bạ đổi để tránh báo trùng.
  }, [enabled, user?.id, pending.data, addLocal]);

  return null;
}
