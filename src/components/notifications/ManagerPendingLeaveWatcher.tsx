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
    const [leaves, changes] = await Promise.all([
      staffingApi.leaves(vietnamIso(`${addCalendarDays(today, -30)}T00:00`), vietnamIso(`${addCalendarDays(today, 365)}T00:00`), signal),
      workScheduleApi.changes(1, 'PENDING', signal, 100),
    ]);
    return { leaves: leaves.filter((l) => l.status === 'PENDING'), changes: changes.items };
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
    writeSeen(user.id, seen);
    // Tên cán bộ có thể tải sau; không chạy lại chỉ vì danh bạ đổi để tránh báo trùng.
  }, [enabled, user?.id, pending.data, addLocal]);

  return null;
}
