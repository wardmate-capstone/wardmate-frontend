import { addCalendarDays } from './calendarRules';
import { staffingApi } from './api/staffing';
import { workScheduleApi, type ShiftChangeStatus } from './api/workSchedules';
import { scheduleDay } from './scheduleCalendar';

/**
 * Ước tính số ngày nghỉ tính vào hạn mức, theo quy tắc BE (WF-WS-10, WF-WS-11 sửa 16/12/2026):
 * xét TỪNG ngày theo giờ Việt Nam và số ca thực tế cán bộ được phân công ngày đó —
 *  - ngày có ≥ 2 ca: nghỉ phủ một phần số ca → 0,5 ngày; phủ hết các ca → 1 ngày; không phủ ca nào → 0;
 *  - ngày có 1 ca: có thời gian nghỉ trong ngày → 1 ngày;
 *  - ngày không có ca (lễ, cuối tuần nằm giữa khoảng nghỉ) → 0.
 * Không dùng hệ số cố định (số ca × 0,5). Chỉ để hiển thị "dự kiến"; BE là nơi quyết định cuối cùng.
 */
export type ShiftInterval = { startsAt: string; endsAt: string };
export type LeaveDayEstimate = {
  total: number;
  /** Số ngày theo từng tháng (khóa yyyy-MM) để so với hạn mức tháng. */
  byMonth: Record<string, number>;
  days: { date: string; shifts: number; covered: number; weight: number }[];
};

const dayStart = (day: string) => Date.parse(`${day}T00:00:00+07:00`);
const asUtc = (value: string) => /(?:Z|[+-]\d{2}:\d{2})$/i.test(value) ? value : `${value}Z`;

export async function loadShiftChanges(status: ShiftChangeStatus | undefined, signal: AbortSignal) {
  const pageSize = 100;
  const first = await workScheduleApi.changes(1, status, signal, pageSize);
  const items = new Map(first.items.map(item => [item.id, item]));
  for (let page = 2; (page - 1) * first.pageSize < first.total; page++) {
    const result = await workScheduleApi.changes(page, status, signal, first.pageSize);
    for (const item of result.items) items.set(item.id, item);
  }
  return [...items.values()];
}
export const loadApprovedShiftChanges = (signal: AbortSignal) => loadShiftChanges('APPROVED', signal);

export async function loadLeaveQuotaSchedule(from: string, to: string, officerId: string, includePending: boolean, signal: AbortSignal) {
  const match = (id: string) => id.toLowerCase() === officerId.toLowerCase();
  // Giới hạn 93 ngày của API áp dụng sau khi mở rộng khoảng đến ranh giới ngày Việt Nam.
  const ranges = [[from, new Date(Math.min(Date.parse(to), Date.parse(from) + 93 * 86400000)).toISOString()]];
  if (Date.parse(ranges[0][1]) < Date.parse(to)) ranges.push([ranges[0][1], to]);
  const [batches, pending] = await Promise.all([
    Promise.all(ranges.map(([start, end]) => Promise.all([staffingApi.shifts(start, end, signal), staffingApi.leaves(start, end, signal)]))),
    includePending ? loadShiftChanges('PENDING', signal) : [],
  ]);
  const shifts = [...new Map(batches.flatMap(([items]) => items.filter(shift => match(shift.officerId)).map(shift => [shift.id, shift]))).values()];
  const leaves = batches.flatMap(([, items]) => items).filter(leave => match(leave.officerId));
  const cancelled = shifts.filter(shift => shift.cancelledAtUtc);
  const approvedShiftIds = new Set<string>();
  if (cancelled.length) {
    const changes = await loadApprovedShiftChanges(signal);
    const approvedLeaveIds = new Set(leaves.filter(leave => leave.status === 'APPROVED' && leave.officerId.toLowerCase() === officerId.toLowerCase())
      .map(leave => leave.id.toLowerCase()));
    // Duyệt đơn nghỉ tự hủy ca nằm trọn trong khoảng nghỉ; các ca đó vẫn tính vào ngày nghỉ (WF-WS-16).
    for (const shift of cancelled) {
      if (shift.cancelledByLeaveId && approvedLeaveIds.has(shift.cancelledByLeaveId.toLowerCase())) approvedShiftIds.add(shift.id.toLowerCase());
    }
    for (const change of changes) {
      if (change.status === 'APPROVED' && change.leaveId && change.officerId.toLowerCase() === officerId.toLowerCase() && approvedLeaveIds.has(change.leaveId.toLowerCase())) {
        approvedShiftIds.add(change.shiftId.toLowerCase());
      }
    }
  }
  const included = shifts.filter(shift => !shift.cancelledAtUtc || approvedShiftIds.has(shift.id.toLowerCase()));
  const activeLeaves = leaves.filter(leave => leave.status === 'APPROVED' || (includePending && leave.status === 'PENDING'))
    .map(leave => ({ startsAt: asUtc(leave.startsAtUtc), endsAt: asUtc(leave.endsAtUtc) }));
  return {
    shifts: included.map(shift => ({ startsAt: asUtc(shift.startsAtUtc), endsAt: asUtc(shift.endsAtUtc) })),
    activeShifts: included.filter(shift => !shift.cancelledAtUtc).map(shift => ({ startsAt: asUtc(shift.startsAtUtc), endsAt: asUtc(shift.endsAtUtc) })),
    activeLeaves,
    /** Chỉ đơn đã duyệt: để biết yêu cầu có vượt hạn mức khi chưa tính phần đang chờ hay không. */
    approvedLeaves: leaves.filter(leave => leave.status === 'APPROVED').map(leave => ({ startsAt: asUtc(leave.startsAtUtc), endsAt: asUtc(leave.endsAtUtc) })),
    pendingShiftIds: pending.filter(change => change.status === 'PENDING' && match(change.officerId)).map(change => change.shiftId.toLowerCase()),
    existing: activeLeaves.concat(pending.filter(change => change.status === 'PENDING' && match(change.officerId))
        .map(change => ({ startsAt: asUtc(change.originalStart), endsAt: asUtc(change.originalEnd) }))),
    excluded: cancelled.filter(shift => !approvedShiftIds.has(shift.id.toLowerCase()))
      .map(shift => ({ startsAt: asUtc(shift.startsAtUtc), endsAt: asUtc(shift.endsAtUtc) })),
  };
}

export function singleShiftAfterCancellation(estimate: LeaveDayEstimate | undefined, excluded: readonly ShiftInterval[]): string | undefined {
  return estimate?.days.find(day => day.shifts === 1 && day.covered === 1 && excluded.some(shift =>
    Date.parse(shift.startsAt) < dayStart(addCalendarDays(day.date, 1)) && Date.parse(shift.endsAt) > dayStart(day.date)))?.date;
}

export function estimateLeaveDays(startsAt: string, endsAt: string, shifts: readonly ShiftInterval[], existing: readonly ShiftInterval[] = []): LeaveDayEstimate {
  const start = Date.parse(startsAt), end = Date.parse(endsAt);
  const result: LeaveDayEstimate = { total: 0, byMonth: {}, days: [] };
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return result;
  const intervals = shifts.map(s => ({ start: Date.parse(s.startsAt), end: Date.parse(s.endsAt) })).filter(s => Number.isFinite(s.start) && s.end > s.start);
  const reserved = existing.map(s => ({ start: Date.parse(s.startsAt), end: Date.parse(s.endsAt) }));
  for (let day = scheduleDay(new Date(start).toISOString()); dayStart(day) < end; day = addCalendarDays(day, 1)) {
    const midnight = dayStart(day), tomorrow = dayStart(addCalendarDays(day, 1));
    const from = Math.max(start, midnight), to = Math.min(end, tomorrow);
    if (to <= from) continue;
    const dayShifts = intervals.filter(s => s.end > midnight && s.start < tomorrow);
    const covered = dayShifts.filter(s => s.start < to && s.end > from).length;
    const previous = reserved.map(s => ({ start: Math.max(s.start, midnight), end: Math.min(s.end, tomorrow) })).filter(s => s.end > s.start);
    const previousCount = dayShifts.filter(s => previous.some(p => p.start < s.end && p.end > s.start)).length;
    const combinedCount = dayShifts.filter(s => (s.start < to && s.end > from) || previous.some(p => p.start < s.end && p.end > s.start)).length;
    const weightFor = (count: number) => count === 0 ? 0 : count < dayShifts.length ? 0.5 : 1;
    const weight = dayShifts.length >= 2 ? weightFor(combinedCount) - weightFor(previousCount) : !dayShifts.length || previous.length ? 0 : 1;
    result.days.push({ date: day, shifts: dayShifts.length, covered, weight });
    result.total += weight;
    result.byMonth[day.slice(0, 7)] = (result.byMonth[day.slice(0, 7)] ?? 0) + weight;
  }
  return result;
}
