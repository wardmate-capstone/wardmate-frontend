import { addCalendarDays } from './calendarRules';
import { scheduleDay } from './scheduleCalendar';

/**
 * Ước tính số ngày nghỉ tính vào hạn mức, theo đúng quy tắc BE (LeaveStatisticsCalculator.CalculateDayLeaveWeight, 11/12/2026):
 * xét TỪNG ngày theo giờ Việt Nam và số ca thực tế cán bộ được phân công ngày đó —
 *  - ngày có ≥ 2 ca: nghỉ phủ một phần số ca → 0,5 ngày; phủ hết các ca → 1 ngày; không phủ ca nào → 0;
 *  - ngày có 0 hoặc 1 ca: có thời gian nghỉ trong ngày → 1 ngày.
 * Không dùng hệ số cố định (số ca × 0,5). Chỉ để hiển thị "dự kiến"; BE là nơi quyết định cuối cùng.
 */
export type ShiftInterval = { startsAt: string; endsAt: string };
export type LeaveDayEstimate = {
  total: number;
  /** Số ngày theo từng tháng (khóa yyyy-MM) để so với hạn mức tháng. */
  byMonth: Record<string, number>;
  days: { date: string; shifts: number; covered: number; weight: number }[];
  /** Ngày có thời gian nghỉ nhưng chưa có ca làm (BE từ chối đơn nghỉ/nháp: no_scheduled_shift). */
  unscheduled: string[];
};

const dayStart = (day: string) => Date.parse(`${day}T00:00:00+07:00`);

export function estimateLeaveDays(startsAt: string, endsAt: string, shifts: readonly ShiftInterval[]): LeaveDayEstimate {
  const start = Date.parse(startsAt), end = Date.parse(endsAt);
  const result: LeaveDayEstimate = { total: 0, byMonth: {}, days: [], unscheduled: [] };
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return result;
  const intervals = shifts.map(s => ({ start: Date.parse(s.startsAt), end: Date.parse(s.endsAt) })).filter(s => Number.isFinite(s.start) && s.end > s.start);
  for (let day = scheduleDay(new Date(start).toISOString()); dayStart(day) < end; day = addCalendarDays(day, 1)) {
    const from = Math.max(start, dayStart(day)), to = Math.min(end, dayStart(addCalendarDays(day, 1)));
    if (to <= from) continue;
    const dayShifts = intervals.filter(s => s.end > dayStart(day) && s.start < dayStart(addCalendarDays(day, 1)));
    const covered = dayShifts.filter(s => s.start < to && s.end > from).length;
    const weight = dayShifts.length >= 2 ? (covered === 0 ? 0 : covered < dayShifts.length ? 0.5 : 1) : 1;
    if (!dayShifts.length) result.unscheduled.push(day);
    result.days.push({ date: day, shifts: dayShifts.length, covered, weight });
    result.total += weight;
    result.byMonth[day.slice(0, 7)] = (result.byMonth[day.slice(0, 7)] ?? 0) + weight;
  }
  return result;
}
