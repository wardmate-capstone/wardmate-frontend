import { addCalendarDays } from './calendarRules';
import { scheduleDay } from './scheduleCalendar';

/**
 * WF-WS-03/04 (BE STAFFING-LEAVE-AND-SHIFT-RULES-1207): theo giờ Việt Nam, tuần Thứ Hai–Chủ nhật.
 * - Ngày được thêm/sửa ca và còn ít nhất 1 ca: tổng thời lượng các ca bắt đầu trong ngày >= 8 giờ.
 * - Tổng thời lượng ca hoạt động giao với mỗi tuần <= 48 giờ (tính cả ca thuộc tháng bên cạnh).
 * Tính bằng phút nguyên để tránh lỗi làm tròn. BE vẫn là nơi kiểm tra cuối cùng.
 */
export const MIN_DAILY_MINUTES = 8 * 60;
export const MAX_WEEKLY_MINUTES = 48 * 60;

type Period = { startsAt: string; endsAt: string };

const dayStartMs = (day: string) => Date.parse(`${day}T00:00:00+07:00`);

export function periodMinutes(period: Period): number {
  const ms = Date.parse(period.endsAt) - Date.parse(period.startsAt);
  return Number.isFinite(ms) && ms > 0 ? Math.round(ms / 60000) : 0;
}

/** Thời lượng một dòng giờ "HH:mm" (có thể kết thúc ngày hôm sau); 0 khi giờ chưa hợp lệ. */
export function clockMinutes(start: string, end: string, nextDay: boolean): number {
  const parse = (value: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5)) : NaN;
  const value = parse(end) + (nextDay ? 1440 : 0) - parse(start);
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/** Thứ Hai của tuần chứa ngày (yyyy-MM-dd). */
export function weekStartOf(day: string): string {
  const offset = (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7;
  return addCalendarDays(day, -offset);
}

/** Các tuần (Thứ Hai) mà ca giao vào, kể cả ca qua đêm Chủ nhật sang tuần sau. */
export function coveredWeeks(period: Period): string[] {
  const first = weekStartOf(scheduleDay(period.startsAt));
  const last = weekStartOf(scheduleDay(new Date(Math.max(Date.parse(period.startsAt), Date.parse(period.endsAt) - 1)).toISOString()));
  const weeks = [first];
  while (weeks.at(-1)! < last) weeks.push(addCalendarDays(weeks.at(-1)!, 7));
  return weeks;
}

/** Tổng phút của các ca giao với tuần bắt đầu từ weekStart (chỉ phần giao nhau, giống BE). */
export function weekMinutes(periods: Period[], weekStart: string): number {
  const from = dayStartMs(weekStart), to = dayStartMs(addCalendarDays(weekStart, 7));
  return periods.reduce((sum, p) => {
    const start = Math.max(Date.parse(p.startsAt), from), end = Math.min(Date.parse(p.endsAt), to);
    return end > start ? sum + Math.round((end - start) / 60000) : sum;
  }, 0);
}

export function formatMinutes(total: number): string {
  const hours = Math.floor(total / 60), minutes = total % 60;
  if (!hours) return `${minutes} phút`;
  return minutes ? `${hours} giờ ${minutes} phút` : `${hours} giờ`;
}
